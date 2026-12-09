"""Admit, claim and finish career runs without a connection across the provider call."""

import asyncio
import logging
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import httpx
from pydantic import SecretStr
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.career import repository
from src.career.answers import Refused, lock_and_retire
from src.career.assets import load_assets
from src.career.catalogue import CATALOGUE
from src.career.grounding import StoredDirection, ground
from src.career.inputs import (
    CareerInputs, SourceRecord, answers_fp, answers_payload, build_context, build_records, profile_fp, read_inputs,
)
from src.career.models import CareerAnswers, CareerResult, CareerRun, CareerRunOutcome as Outcome
from src.career.schemas import Answers, State
from src.database import SessionMaker
from src.matching.openrouter import OpenRouterClient, OpenRouterError
from src.profile_analysis.repository import lock_profile

_LOG = logging.getLogger(__name__)
_DEADLINE = timedelta(seconds=120)
_CLAIM_MARGIN = timedelta(seconds=10)
_UNAVAILABLE = {401, 402, 403, 404}


def _now() -> datetime:
    return datetime.now(UTC)


@dataclass(frozen=True)
class Job:
    id: UUID
    profile_id: int
    deadline_at: datetime


@dataclass(frozen=True, repr=False)
class Claim:
    records: list[dict[str, Any]]
    sources: dict[str, SourceRecord]
    answers: Answers
    profile_fp: str
    answers_fp: str
    context: dict[str, Any]

    @classmethod
    def from_inputs(cls, inputs: CareerInputs, answers: Answers) -> 'Claim':
        records, sources = build_records(inputs)
        return cls(records, sources, answers, profile_fp(inputs, CATALOGUE.version), answers_fp(answers),
                   build_context(inputs))

    def payload(self) -> dict[str, Any]:
        catalogue = []
        for direction in CATALOGUE.directions:
            row: dict[str, Any] = {'id': direction.id, 'summary': direction.summary}
            if direction.group:
                row['group'] = direction.group
                row['markers'] = [name for marker in direction.markers for name in (marker.name, *marker.aliases)]
            if direction.catch_all:
                row['catch_all'] = True
            catalogue.append(row)
        student: dict[str, Any] = {'records': self.records}
        if self.context:
            student['context'] = self.context
        return {'catalogue': catalogue, 'student': student, 'answers': answers_payload(self.answers, CATALOGUE)}


def _unfinished(job: Job):
    return CareerRun.id == job.id, *repository.open_runs(job.profile_id)


class CareerService:
    def __init__(self, *, clock: Callable[[], datetime] = _now, transport: httpx.AsyncBaseTransport | None = None):
        self.clock = clock
        self.transport = transport
        self.capacity = 8
        self.tasks: set[asyncio.Task[None]] = set()
        self._reserved = 0
        self._assets = load_assets()

    async def shutdown(self) -> None:
        tasks = tuple(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def start(self, db: AsyncSession, profile_id: int, account_id: int, expected_made_at: datetime | None,
                    answers_revision: int, key: SecretStr) -> State:
        now, retired = await lock_and_retire(db, profile_id, self.clock)

        async def refuse(code: str, *, resets_at: datetime | None = None):
            if retired:
                await db.commit()
            else:
                await db.rollback()
            raise Refused(code, resets_at=resets_at)

        revision = await db.scalar(select(CareerAnswers.revision).where(CareerAnswers.profile_id == profile_id))
        if revision is None:
            await refuse('answers_required')
        if await db.scalar(select(CareerRun.id).where(*repository.open_runs(profile_id))) is not None:
            await refuse('career_running')
        if revision != answers_revision:
            await refuse('answers_changed')
        made_at = await db.scalar(select(CareerResult.made_at).where(CareerResult.profile_id == profile_id))
        if expected_made_at != made_at:
            await refuse('career_changed')
        remaining, resets_at = await repository.allowance(db, profile_id, now)
        if remaining == 0:
            await refuse('career_limit', resets_at=resets_at)
        if len(self.tasks) + self._reserved >= self.capacity:
            await refuse('career_busy')

        self._reserved += 1
        try:
            await db.execute(delete(CareerRun).where(
                CareerRun.profile_id == profile_id, CareerRun.started_at < now - repository.RUN_WINDOW,
                CareerRun.finished_at.is_not(None),
            ))
            job = Job(uuid4(), profile_id, now + _DEADLINE)
            db.add(CareerRun(id=job.id, profile_id=profile_id, started_at=now, deadline_at=job.deadline_at))
            # Capture the accepted state before commit/dispatch so the 202 always names this pending run.
            state = await repository.build_state(db, profile_id, account_id=account_id, available=True, now=now)
            assert state is not None
            await db.commit()
            task = asyncio.create_task(self._run(job, key))
            self.tasks.add(task)
            task.add_done_callback(self.tasks.discard)
            return state
        finally:
            self._reserved -= 1

    async def _run(self, job: Job, key: SecretStr) -> None:
        claim = directions = None
        outcome = Outcome.failed
        client = OpenRouterClient(api_key=key, transport=self.transport, assets=self._assets)
        try:
            claim = await self._claim(job)
            if claim is None:
                return
            answer = await client.complete(str(job.id), claim.payload(),
                                           timeout=(job.deadline_at - self.clock()).total_seconds())
            directions = ground(answer, claim.records, claim.sources, claim.answers, CATALOGUE)
            outcome = Outcome.done
        except OpenRouterError:
            if client.last_call.get('http_status') in _UNAVAILABLE:
                outcome = Outcome.unavailable
        except Exception:
            _LOG.warning('Career run %s failed', job.id)
        try:
            await self._finish(job, outcome, claim, directions)
        except Exception:
            _LOG.warning('Career run %s could not finish', job.id)

    async def _claim(self, job: Job) -> Claim | None:
        async with SessionMaker.begin() as db:
            if not await lock_profile(db, job.profile_id):
                return None
            unclaimed = (*_unfinished(job), CareerRun.sent_at.is_(None))
            if await db.scalar(select(CareerRun.id).where(*unclaimed)) is None:
                return None
            now = self.clock()
            if now >= job.deadline_at:
                return None
            inputs = saved = claim = None
            if job.deadline_at - now >= _CLAIM_MARGIN:
                inputs = await read_inputs(db, job.profile_id)
                saved = await db.get(CareerAnswers, job.profile_id)
                if inputs is not None and saved is not None:
                    answers = Answers.model_validate(saved, from_attributes=True)
                    claim = Claim.from_inputs(inputs, answers)
            now = self.clock()
            if now >= job.deadline_at:
                return None
            statement = update(CareerRun).where(*unclaimed)
            if claim is None or job.deadline_at - now < _CLAIM_MARGIN:
                await db.execute(statement.values(finished_at=now, outcome=Outcome.failed))
                return None
            await db.execute(statement.values(sent_at=now))
            return claim

    async def _finish(self, job: Job, outcome: Outcome, claim: Claim | None,
                      directions: list[StoredDirection] | None) -> None:
        async with SessionMaker.begin() as db:
            if not await lock_profile(db, job.profile_id):
                return
            unfinished = _unfinished(job)
            if await db.scalar(select(CareerRun.id).where(*unfinished).with_for_update()) is None:
                return

            # PostgreSQL now() is fixed at transaction start. Read its live clock after locks,
            # and again after the upsert, which can wait on a conflicting result row.
            live_time = select(func.clock_timestamp().label('ts')).cte('completion_time')
            on_time = CareerRun.deadline_at > live_time.c.ts
            finish = update(CareerRun).where(*unfinished, on_time).values(
                finished_at=live_time.c.ts, outcome=outcome,
            ).returning(CareerRun.id)
            if outcome != Outcome.done:
                if await db.scalar(finish) is not None:
                    return
            elif await db.scalar(select(CareerRun.id).where(*unfinished, on_time)) is not None:
                assert claim is not None and directions is not None
                values = dict(made_at=func.clock_timestamp(), catalogue_version=CATALOGUE.version,
                              profile_fp=claim.profile_fp, answers_fp=claim.answers_fp,
                              not_sure=claim.answers.not_sure, directions=directions)
                async with db.begin_nested() as result_write:
                    await db.execute(insert(CareerResult).values(profile_id=job.profile_id, **values).on_conflict_do_update(
                        index_elements=[CareerResult.profile_id], set_=values,
                    ))
                    if await db.scalar(finish) is not None:
                        return
                    # Leave the existing result untouched if its save finished after the deadline.
                    await result_write.rollback()
            await db.execute(update(CareerRun).where(*unfinished).values(
                finished_at=CareerRun.deadline_at, outcome=Outcome.failed,
            ))
