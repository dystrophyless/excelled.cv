"""Admit, claim and finish analyses without holding a connection across the AI call."""

import asyncio
import logging
import uuid
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import httpx
from sqlalchemy import delete, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import SessionMaker
from src.profile_analysis import client, repository
from src.profile_analysis.inputs import AnalysisInputs, read_inputs
from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome

_LOG = logging.getLogger(__name__)
_DEADLINE = timedelta(seconds=60)
_CLAIM_MARGIN = timedelta(seconds=10)
_NEURALDEEP_CAPACITY = 3


class Refused(Exception):
    def __init__(self, code: str, *, resets_at: datetime | None = None):
        self.code = code
        self.resets_at = resets_at


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    profile_id: int
    deadline_at: datetime


def _now() -> datetime:
    return datetime.now(UTC)


def _unfinished(job: Job):
    return ProfileAnalysisRun.id == job.id, ProfileAnalysisRun.finished_at.is_(None)


class ProfileAnalysisService:
    def __init__(self, *, clock: Callable[[], datetime] = _now, transport: httpx.AsyncBaseTransport | None = None):
        self.clock = clock
        self.transport = transport
        self.capacity = 4
        self.tasks: set[asyncio.Task[None]] = set()
        self._reserved = 0

    async def shutdown(self) -> None:
        tasks = tuple(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def _check_complete(self, db: AsyncSession, profile_id: int) -> None:
        code = None
        if not await repository.lock_profile(db, profile_id):
            code = 'student_profile_required'
        elif not await repository.is_complete(db, profile_id):
            code = 'profile_incomplete'
        if code is not None:
            await db.rollback()
            raise Refused(code)

    async def start(
        self, db: AsyncSession, profile_id: int, account_id: int, expected_made_at: datetime | None,
        provider: client.Provider, *, auto: bool = False,
    ) -> dict | None:
        await self._check_complete(db, profile_id)
        now = self.clock()
        runs = ProfileAnalysisRun
        retired = await db.execute(update(runs).where(
            runs.profile_id == profile_id, runs.finished_at.is_(None), runs.deadline_at <= now,
        ).values(finished_at=runs.deadline_at, outcome=Outcome.failed))

        async def refuse(code: str, *, resets_at: datetime | None = None):
            if retired.rowcount:
                await db.commit()
            else:
                await db.rollback()
            raise Refused(code, resets_at=resets_at)

        if await db.scalar(select(runs.id).where(runs.profile_id == profile_id, runs.finished_at.is_(None))) is not None:
            await refuse('analysis_running')
        made_at = await db.scalar(select(ProfileAnalysis.made_at).where(ProfileAnalysis.profile_id == profile_id))
        if expected_made_at != made_at:
            await refuse('analysis_changed')
        if auto:
            failed = select(runs.id).where(
                runs.profile_id == profile_id, runs.finished_at.is_not(None),
                runs.outcome.in_((Outcome.failed, Outcome.unavailable)),
            )
            if made_at is not None:
                failed = failed.where(runs.finished_at > made_at)
            if await db.scalar(select(exists(failed))):
                await refuse('analysis_changed')
        remaining, resets_at = await repository.allowance(db, profile_id, now)
        if remaining == 0:
            await refuse('analysis_limit', resets_at=resets_at)
        capacity = min(self.capacity, _NEURALDEEP_CAPACITY) if provider.name == 'neuraldeep' else self.capacity
        if len(self.tasks) + self._reserved >= capacity:
            await refuse('analysis_busy')

        # Keep the slot through commit and the 202 snapshot; no await between checking and reserving it.
        self._reserved += 1
        try:
            await db.execute(delete(runs).where(
                runs.profile_id == profile_id, runs.finished_at.is_not(None),
                func.coalesce(runs.sent_at, runs.started_at) < now - repository.ANALYSIS_WINDOW,
            ))
            started = self.clock()
            job = Job(uuid.uuid4(), profile_id, started + _DEADLINE)
            db.add(runs(id=job.id, profile_id=profile_id, started_at=started, deadline_at=job.deadline_at))
            await db.commit()
            try:
                return await repository.read_state(profile_id, account_id=account_id, available=True, clock=self.clock)
            finally:
                worker = self._run(job, provider)
                try:
                    task = asyncio.create_task(worker)
                except Exception:
                    worker.close()
                    await self._finish(job, client.AnalysisResult(Outcome.failed), None)
                    raise
                self.tasks.add(task)
                task.add_done_callback(self.tasks.discard)
        finally:
            self._reserved -= 1

    async def replace_hidden(self, db: AsyncSession, profile_id: int, made_at: datetime, ids: list[str]) -> None:
        await self._check_complete(db, profile_id)
        saved = await db.get(ProfileAnalysis, profile_id)
        if saved is None or saved.made_at != made_at:
            await db.rollback()
            raise Refused('analysis_changed')
        if not set(ids) <= {step['id'] for step in saved.improvements}:
            await db.rollback()
            raise Refused('malformed')
        saved.hidden = list(dict.fromkeys(ids))
        await db.commit()

    async def _run(self, job: Job, provider: client.Provider) -> None:
        inputs = None
        result = client.AnalysisResult(Outcome.failed)
        try:
            claim = await self._claim(job, provider)
            if claim is None:
                return
            inputs, request = claim
            result = await client.analyze(
                request, job.deadline_at, fields=inputs.payload['fields'], skills=inputs.raw_skills,
                now=self.clock, run_id=job.id, transport=self.transport,
            )
        except Exception as exc:
            _LOG.warning('Profile analysis %s failed: %s', job.id, type(exc).__name__)
        try:
            await self._finish(job, result, inputs)
        except Exception as exc:
            _LOG.warning('Profile analysis %s could not finish: %s', job.id, type(exc).__name__)

    async def _claim(self, job: Job, provider: client.Provider) -> tuple[AnalysisInputs, httpx.Request] | None:
        async with SessionMaker.begin() as db:
            if not await repository.lock_profile(db, job.profile_id):
                return None
            unclaimed = (*_unfinished(job), ProfileAnalysisRun.sent_at.is_(None))
            if await db.scalar(select(ProfileAnalysisRun.id).where(*unclaimed)) is None:
                return None
            now = self.clock()
            outcome = None
            inputs = request = None
            if job.deadline_at - now < _CLAIM_MARGIN:
                outcome = Outcome.failed
            elif not await repository.is_complete(db, job.profile_id):
                outcome = Outcome.incomplete
            else:
                inputs = await read_inputs(db, job.profile_id, now)
                if inputs is not None:
                    try:
                        request = client.prepare_request(inputs.payload, provider, saved_skills=inputs.raw_skills)
                    except (ValueError, TypeError) as exc:
                        _LOG.warning('Profile analysis %s request rejected: %s', job.id, type(exc).__name__)
                # Allowance excludes this unclaimed run. Its dispatch would consume one slot.
                remaining, _ = await repository.allowance(db, job.profile_id, self.clock())
                now = self.clock()
                if request is None or remaining == 0 or job.deadline_at - now < _CLAIM_MARGIN:
                    outcome = Outcome.failed
            statement = update(ProfileAnalysisRun).where(*unclaimed)
            if outcome is not None:
                await db.execute(statement.values(finished_at=min(now, job.deadline_at), outcome=outcome))
                return None
            assert inputs is not None and request is not None
            await db.execute(statement.values(sent_at=now))
            return inputs, request

    async def _finish(self, job: Job, result: client.AnalysisResult, inputs: AnalysisInputs | None) -> None:
        async with SessionMaker.begin() as db:
            if not await repository.lock_profile(db, job.profile_id):
                return
            now = self.clock()
            if result.confirmed_unsent:
                # Refund only our own claim, even when another POST has already retired it.
                await db.execute(update(ProfileAnalysisRun).where(ProfileAnalysisRun.id == job.id).values(sent_at=None))
            finished = await db.scalar(update(ProfileAnalysisRun).where(
                *_unfinished(job), ProfileAnalysisRun.deadline_at > now,
            ).values(finished_at=now, outcome=result.outcome).returning(ProfileAnalysisRun.id))
            if finished is not None and result.outcome == Outcome.done:
                assert inputs is not None and result.answer is not None
                saved = dict(made_at=now, fingerprint=inputs.fingerprint, notes=result.answer.notes,
                             strengths=result.answer.strengths, improvements=result.answer.improvements, hidden=[])
                await db.execute(insert(ProfileAnalysis).values(profile_id=job.profile_id, **saved).on_conflict_do_update(
                    index_elements=[ProfileAnalysis.profile_id], set_=saved,
                ))
