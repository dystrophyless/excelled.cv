"""Admit and finish versioned match-reason batches without keeping a connection during AI calls."""

import asyncio
import logging
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta

import httpx
from pydantic import SecretStr
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.database import SessionMaker
from src.matching.facts import AiOpportunity, StudentFacts, build_ai_input, load_student_facts
from src.matching.grounding import GroundingOutcome, judge_reasons
from src.matching.models import ClaimedPair, MatchReason, MatchRun
from src.matching.models import MatchReasonStatus as Status
from src.matching.models import MatchRunOutcome as Outcome
from src.matching.openrouter import OpenRouterClient, OpenRouterError
from src.matching.repository import MatchMarkers, MatchesSnapshot, current_reason, needs_sentence, read_matches
from src.opportunities.read_model import active
from src.profiles.models import StudentProfile
from src.vacancies.models import Vacancy
from src.vacancies.rules import accepting_applications

_LOG = logging.getLogger(__name__)
_DEADLINE = timedelta(seconds=150)
_WINDOW = timedelta(hours=24)
_DAILY_RUNS = 12
_MIN_SEND_SECONDS = 10
_FINISH_MARGIN_SECONDS = 5


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    profile_id: int


@dataclass(frozen=True)
class Prepared:
    payload: dict
    deadline_at: datetime


def _now() -> datetime:
    return datetime.now(UTC)


async def _lock_profile(db: AsyncSession, profile_id: int) -> bool:
    # Same lock/order as the skills writer, but matching must not create skill state.
    return (await db.scalar(select(StudentProfile.id).where(StudentProfile.id == profile_id).with_for_update())) is not None


async def _lock_vacancies(db: AsyncSession, ids: Iterable[int]) -> set[int]:
    # Lock parents first, even when inactive. DELETE can otherwise cascade away a reason
    # after the ORM has loaded it, rolling back the outcomes of unrelated reasons in the batch.
    return set(await db.scalars(select(Vacancy.id).where(Vacancy.id.in_(ids)).order_by(Vacancy.id)
                                .with_for_update(read=True, of=Vacancy)))


def _run_vacancy_ids(run: MatchRun) -> set[int]:
    return {pair["vacancy_id"] for pair in run.pairs}


async def _claimed(db: AsyncSession, run: MatchRun, locked_ids: set[int]) -> dict[int, MatchReason]:
    rows = await db.scalars(select(MatchReason).where(
        MatchReason.profile_id == run.profile_id, MatchReason.run_id == run.id, MatchReason.vacancy_id.in_(locked_ids),
    ))
    return {row.vacancy_id: row for row in rows}


async def _visible(db: AsyncSession, ids: Iterable[int], now: datetime, *, lock: bool = False) -> dict[int, Vacancy]:
    query = active(now, Vacancy).where(Vacancy.id.in_(ids)).order_by(Vacancy.id)
    if lock:
        query = query.with_for_update(read=True, of=Vacancy)
    return {row.id: row for row in await db.scalars(query)}


def _markers(student: StudentFacts | None, vacancy: Vacancy | None) -> MatchMarkers | None:
    if student is None or vacancy is None:
        return None
    return MatchMarkers(vacancy.version, student.profile_version, student.skills_version)


def _claimed_markers(pair: ClaimedPair) -> MatchMarkers:
    return MatchMarkers(pair["vacancy_version"], pair["profile_version"], pair["skills_version"])


def _set_result(row: MatchReason, status: Status, now: datetime, *, result: GroundingOutcome | None = None,
                retry_at: datetime | None = None) -> None:
    row.status = status
    row.run_id = None
    row.reason = result.reason if result else None
    row.evidence = result.evidence if result else None
    row.retry_at = retry_at
    row.written_at = now


def _record_failure(row: MatchReason, now: datetime) -> None:
    row.attempts += 1
    if row.attempts >= 3:
        _set_result(row, Status.unavailable, now)
    else:
        _set_result(row, Status.failed, now, retry_at=now + timedelta(minutes=2 ** row.attempts))


class ReasonService:
    """One service per app. Clock, key and HTTP transport can be injected without any network access."""

    def __init__(
        self, *, clock: Callable[[], datetime] = _now, api_key: SecretStr | str | None = None,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.clock = clock
        self._api_key = api_key
        self.transport = transport
        self.capacity = 4
        self.tasks: set[asyncio.Task[None]] = set()
        self._reserved = 0

    @property
    def api_key(self) -> SecretStr | None:
        """The provider key, or None when AI reasons are off (unset or empty)."""
        key = settings.openrouter_api_key if self._api_key is None else self._api_key
        if isinstance(key, str):
            key = SecretStr(key)
        return key if key is not None and key.get_secret_value() else None

    @property
    def enabled(self) -> bool:
        return self.api_key is not None

    async def shutdown(self) -> None:
        tasks = tuple(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def read_and_admit(self, profile_id: int) -> tuple[MatchesSnapshot, bool]:
        key = self.api_key
        while True:
            snapshot = await read_matches(profile_id, self.clock())
            if not key:
                return snapshot, False
            pending = await self._admit(profile_id, snapshot, key)
            if pending is not None:
                return snapshot, pending

    async def _admit(self, profile_id: int, snapshot: MatchesSnapshot, key: SecretStr) -> bool | None:
        """Sweep/admit in a short write transaction. None requests a fresh response snapshot."""
        reserved = False
        job = None
        try:
            async with SessionMaker.begin() as db:
                if not await _lock_profile(db, profile_id):
                    return False
                now = self.clock()
                run = await db.scalar(select(MatchRun).where(
                    MatchRun.profile_id == profile_id, MatchRun.finished_at.is_(None),
                ))
                if run is not None and run.deadline_at <= now:
                    # Reserve the run and candidate locks in one order, including possible new claims below.
                    locked_ids = await _lock_vacancies(db, _run_vacancy_ids(run) | {pair.opportunity.id for pair in snapshot.pairs})
                    for row in (await _claimed(db, run, locked_ids)).values():
                        _record_failure(row, now)
                    run.finished_at, run.outcome = now, Outcome.timed_out
                    await db.flush()
                    run = None

                fallback = [pair for pair in snapshot.pairs if current_reason(pair.stored_reason, pair.markers) is None]
                if not fallback:
                    return False
                ids = [pair.opportunity.id for pair in fallback]
                reasons = {row.vacancy_id: row for row in await db.scalars(select(MatchReason).where(
                    MatchReason.profile_id == profile_id, MatchReason.vacancy_id.in_(ids),
                ))}
                if any(current_reason(reasons.get(pair.opportunity.id), pair.markers) is not None for pair in fallback):
                    # A worker finished between snapshot and admission. Don't send a fallback with no poll to replace it.
                    return None
                count = await db.scalar(select(func.count()).select_from(MatchRun).where(
                    MatchRun.profile_id == profile_id, MatchRun.started_at > now - _WINDOW, MatchRun.started_at <= now,
                ))
                eligible = [pair for pair in fallback if needs_sentence(
                    replace(pair, stored_reason=reasons.get(pair.opportunity.id)), now,
                )]
                pending = (count < _DAILY_RUNS and bool(eligible)) or (run is not None and any(
                    row.run_id == run.id for row in reasons.values()
                ))
                if not eligible or run is not None or count >= _DAILY_RUNS or len(self.tasks) + self._reserved >= self.capacity:
                    return pending

                # A request snapshot may predate another writer. Recheck against live inputs before claiming.
                student = await load_student_facts(db, profile_id)
                vacancies = await _visible(db, (pair.opportunity.id for pair in eligible), self.clock(), lock=True)
                pairs = [
                    ClaimedPair(vacancy_id=pair.opportunity.id, vacancy_version=pair.markers.vacancy_version,
                                profile_version=pair.markers.profile_version, skills_version=pair.markers.skills_version)
                    for pair in eligible if pair.markers == _markers(student, vacancies.get(pair.opportunity.id))
                ]
                # Recheck capacity after the queries, then reserve without yielding through task creation.
                if pairs and len(self.tasks) + self._reserved < self.capacity:
                    self._reserved += 1
                    reserved = True
                    job = Job(uuid.uuid4(), profile_id)
                    await self._claim(db, job, pairs, reasons, self.clock())
            if job is not None:
                task = asyncio.create_task(self._run(job, key))
                self.tasks.add(task)
                task.add_done_callback(self.tasks.discard)
            return pending
        finally:
            if reserved:
                self._reserved -= 1

    async def _claim(self, db: AsyncSession, job: Job, pairs: list[ClaimedPair], reasons: dict[int, MatchReason],
                     now: datetime) -> None:
        db.add(MatchRun(id=job.id, profile_id=job.profile_id, started_at=now, deadline_at=now + _DEADLINE, pairs=pairs))
        await db.flush()
        for pair in pairs:
            row = reasons.get(pair["vacancy_id"])
            markers = _claimed_markers(pair)
            if row is None:
                row = MatchReason(profile_id=job.profile_id, vacancy_id=pair["vacancy_id"], attempts=0)
                db.add(row)
            elif not markers.matches(row):
                row.attempts = 0
            _set_result(row, Status.running, now)
            row.run_id = job.id
            row.profile_version, row.skills_version = markers.profile_version, markers.skills_version
            row.vacancy_version = markers.vacancy_version

    async def _run(self, job: Job, key: SecretStr) -> None:
        result = {}
        outcome = Outcome.failed
        try:
            # A REPEATABLE READ row lock may see a concurrent profile update/sweep. Retry from a fresh snapshot.
            try:
                prepared = await self._prepare(job)
            except DBAPIError as exc:
                if getattr(exc.orig, "sqlstate", None) != "40001":
                    raise
                prepared = await self._prepare(job)
            if prepared is None:
                return
            remaining = (prepared.deadline_at - self.clock()).total_seconds()
            if remaining < _MIN_SEND_SECONDS:
                return
            timeout = min(120.0, remaining - _FINISH_MARGIN_SECONDS)
            async with asyncio.timeout(timeout):
                answer = await OpenRouterClient(api_key=key, transport=self.transport).complete(
                    str(job.id), prepared.payload, timeout=timeout,
                )
            result = judge_reasons(prepared.payload["student"], prepared.payload["opportunities"], answer)
            outcome = Outcome.written
        except TimeoutError:
            outcome = Outcome.timed_out
        except OpenRouterError as exc:
            if exc.args == ("timeout",):
                outcome = Outcome.timed_out
        except Exception as exc:
            _LOG.warning("Match run %s failed: %s", job.id, type(exc).__name__)
        try:
            await self._finish(job, outcome, result)
        except Exception as exc:
            _LOG.warning("Match run %s could not finish: %s", job.id, type(exc).__name__)

    async def _unfinished(self, db: AsyncSession, job: Job) -> MatchRun | None:
        return await db.scalar(select(MatchRun).where(
            MatchRun.id == job.id, MatchRun.profile_id == job.profile_id, MatchRun.finished_at.is_(None),
        ).with_for_update())

    async def _prepare(self, job: Job) -> Prepared | None:
        async with SessionMaker.begin() as db:
            await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
            if not await _lock_profile(db, job.profile_id):
                return None
            run = await self._unfinished(db, job)
            if run is None or (run.deadline_at - self.clock()).total_seconds() < _MIN_SEND_SECONDS:
                return None
            locked_ids = await _lock_vacancies(db, _run_vacancy_ids(run))
            held = await _claimed(db, run, locked_ids)
            vacancies = await _visible(db, held.keys(), self.clock())
            student = await load_student_facts(db, job.profile_id)
            versions = {pair["vacancy_id"]: _claimed_markers(pair) for pair in run.pairs}
            send = [vacancy_id for vacancy_id, markers in versions.items()
                    if vacancy_id in held and markers.matches(held[vacancy_id])
                    and markers == _markers(student, vacancies.get(vacancy_id))]
            payload = None
            if send:
                items = [AiOpportunity(id=vacancy.id, description=vacancy.description)
                         for vacancy in (vacancies[vacancy_id] for vacancy_id in send)]
                payload = await build_ai_input(db, job.profile_id, items)

            now = self.clock()
            if (run.deadline_at - now).total_seconds() < _MIN_SEND_SECONDS:
                return None
            send = {vacancy_id for vacancy_id in send if accepting_applications(vacancies[vacancy_id], now)} if payload else set()
            for vacancy_id, row in held.items():
                if vacancy_id not in send:
                    _set_result(row, Status.failed, now, retry_at=now)
            if not send:
                run.finished_at, run.outcome = now, Outcome.written
                return None
            payload["opportunities"] = [item for item in payload["opportunities"] if item["id"] in send]
            return Prepared(payload, run.deadline_at)

    async def _finish(self, job: Job, outcome: Outcome, results: dict[int, GroundingOutcome]) -> None:
        async with SessionMaker.begin() as db:
            if not await _lock_profile(db, job.profile_id):
                return
            run = await self._unfinished(db, job)
            if run is None or self.clock() >= run.deadline_at:
                return
            locked_ids = await _lock_vacancies(db, _run_vacancy_ids(run))
            held = await _claimed(db, run, locked_ids)
            student = await load_student_facts(db, job.profile_id)
            vacancies = await _visible(db, held.keys(), self.clock())
            now = self.clock()
            if now >= run.deadline_at:
                return
            versions = {pair["vacancy_id"]: _claimed_markers(pair) for pair in run.pairs}
            for vacancy_id, row in held.items():
                markers = versions.get(vacancy_id)
                vacancy = vacancies.get(vacancy_id)
                result = results.get(vacancy_id)
                if (markers is None or not markers.matches(row) or markers != _markers(student, vacancy)
                        or not accepting_applications(vacancy, now)):
                    _set_result(row, Status.failed, now, retry_at=now)
                elif result is None or result.status == "failed":
                    _record_failure(row, now)
                else:
                    _set_result(row, Status(result.status), now, result=result)
            run.finished_at, run.outcome = now, outcome
