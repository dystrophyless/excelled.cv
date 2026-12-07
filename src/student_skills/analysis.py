"""Admit and run CV analyses without holding a connection during PDF checks or extraction."""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from time import monotonic

import httpx
from pydantic import SecretStr
from sqlalchemy import delete, insert, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.cv.models import StudentCv
from src.database import SessionMaker
from src.profile_analysis.inputs import private_literals
from src.profiles.models import StudentProfile
from src.skills.models import Skill
from src.skills.normalize import skill_key
from src.student_skills import repository, scaledown
from src.student_skills.models import CvAnalysis, StudentSkill, StudentSkillSuggestion
from src.student_skills.models import CvAnalysisOutcome as Outcome
from src.student_skills.names import filter_suggestions, normalize
from src.student_skills.pdf_check import check_pdf
from src.student_skills.pdf_redact import redact_pdf
from src.users.models import User

_LOG = logging.getLogger(__name__)
_DEADLINE = timedelta(seconds=180)
_FINISH_MARGIN = timedelta(seconds=3)


class StartRefused(Exception):
    def __init__(self, code: str, *, resets_at: datetime | None = None):
        self.code = code
        self.resets_at = resets_at


@dataclass(frozen=True)
class Job:
    id: uuid.UUID
    profile_id: int
    cv_id: uuid.UUID
    deadline_at: datetime


def _now() -> datetime:
    return datetime.now(UTC)


async def _current_cv_id(db: AsyncSession, profile_id: int) -> uuid.UUID | None:
    return await db.scalar(select(StudentCv.id).where(StudentCv.profile_id == profile_id))


def _unfinished(job: Job):
    return (CvAnalysis.id == job.id, CvAnalysis.finished_at.is_(None))


class AnalysisService:
    """One instance per app; the clock, checker, extractor and transport can be replaced in tests."""

    def __init__(
        self,
        *,
        clock: Callable[[], datetime] = _now,
        checker: Callable[[bytes], Awaitable[Outcome | None]] = check_pdf,
        redactor: Callable[[bytes, str | None, dict], Awaitable[bytes]] = redact_pdf,
        extractor: Callable[..., Awaitable[scaledown.ExtractionResult]] = scaledown.extract,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self.clock = clock
        self.checker = checker
        self.redactor = redactor
        self.extractor = extractor
        self.transport = transport
        self.capacity = 4
        self.tasks: set[asyncio.Task[None]] = set()
        self._reserved = 0

    async def shutdown(self) -> None:
        tasks = tuple(self.tasks)
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)

    async def start(self, db: AsyncSession, profile_id: int, account_id: int, cv_id: uuid.UUID, key: SecretStr) -> dict:
        if await repository.lock_profile_state(db, profile_id) is None:
            await db.rollback()
            raise StartRefused("student_profile_required")
        if await _current_cv_id(db, profile_id) != cv_id:
            await db.rollback()
            raise StartRefused("cv_changed")

        now = self.clock()
        retired = await db.execute(
            update(CvAnalysis)
            .where(CvAnalysis.profile_id == profile_id, CvAnalysis.finished_at.is_(None), CvAnalysis.deadline_at <= now)
            .values(finished_at=CvAnalysis.deadline_at, outcome=Outcome.failed)
        )
        running = await db.scalar(
            select(CvAnalysis.id).where(CvAnalysis.profile_id == profile_id, CvAnalysis.finished_at.is_(None))
        )
        if running is not None:
            await db.rollback()
            raise StartRefused("analysis_running")
        remaining, resets_at = await repository.analysis_allowance(db, profile_id, now)
        if remaining == 0 or len(self.tasks) + self._reserved >= self.capacity:
            if retired.rowcount:
                await db.commit()
            else:
                await db.rollback()
            if remaining == 0:
                raise StartRefused("analysis_limit", resets_at=resets_at)
            raise StartRefused("analysis_busy")

        # No await between checking capacity and reserving it. Keep that slot even while committing.
        self._reserved += 1
        try:
            cutoff = now - repository.ANALYSIS_WINDOW
            await db.execute(
                delete(CvAnalysis).where(
                    CvAnalysis.profile_id == profile_id,
                    CvAnalysis.finished_at.is_not(None),
                    CvAnalysis.started_at < cutoff,
                    # A delayed dispatch can still be inside the rolling window after its start ages out.
                    or_(CvAnalysis.sent_at.is_(None), CvAnalysis.sent_at <= cutoff),
                )
            )
            started = self.clock()
            job = Job(uuid.uuid4(), profile_id, cv_id, started + _DEADLINE)
            db.add(CvAnalysis(id=job.id, profile_id=profile_id, cv_id=cv_id, started_at=started, deadline_at=job.deadline_at))
            await db.commit()
            try:
                # Take the 202 snapshot before a fast worker can finish the row.
                return await repository.read_state(profile_id, account_id=account_id, available=True, now=self.clock())
            finally:
                task = asyncio.create_task(self._run(job, key))
                self.tasks.add(task)
                task.add_done_callback(self.tasks.discard)
        finally:
            self._reserved -= 1

    async def _run(self, job: Job, key: SecretStr) -> None:
        begin = monotonic()
        result = scaledown.ExtractionResult(Outcome.failed)
        try:
            full_name, private = None, {}
            async with SessionMaker() as db:
                row = (await db.execute(
                    select(StudentCv.content, StudentProfile, User.email)
                    .join(StudentProfile, StudentProfile.id == StudentCv.profile_id)
                    .join(User, User.id == StudentProfile.user_id)
                    .where(StudentCv.profile_id == job.profile_id, StudentCv.id == job.cv_id)
                )).one_or_none() if self.clock() < job.deadline_at else None
                pdf = None
                if row is not None:
                    pdf, profile, email = row
                    full_name = profile.full_name
                    private = private_literals(
                        email=email, phone=profile.phone, whatsapp=profile.whatsapp, telegram=profile.telegram,
                        links=(profile.linkedin_url, profile.github_url, profile.website_url),
                    )
            if pdf is None:
                # Claim logic distinguishes expiration, CV changes and a deleted profile.
                await self._claim(job, can_send=False)
                return
            check = await self.checker(pdf)
            if check is not None:
                result = scaledown.ExtractionResult(check)
            else:
                # Fail closed: a file that could not be redacted is never sent. The attempt still takes
                # a place in the allowance (it held a worker slot), so failing files cannot be retried endlessly.
                upload = None
                try:
                    upload = await self.redactor(pdf, full_name, private)
                except Exception as exc:
                    _LOG.warning("CV analysis %s: redaction failed: %s", job.id, type(exc).__name__)
                if not await self._claim(job):
                    return
                timeout = (job.deadline_at - self.clock() - _FINISH_MARGIN).total_seconds()
                if timeout > 0 and upload is not None:
                    # HTTPX limits individual I/O operations; also bound the entire call.
                    async with asyncio.timeout(timeout):
                        result = await self.extractor(upload, key, timeout, transport=self.transport)
        except Exception as exc:
            _LOG.warning("CV analysis %s failed: %s", job.id, type(exc).__name__)

        try:
            outcome = await self._finish(job, result)
            if outcome is not None:
                _LOG.info("CV analysis %s: %s in %.3fs", job.id, outcome.value, monotonic() - begin)
        except Exception as exc:
            # Avoid logging exceptions/tracebacks from code handling PDFs, keys or names.
            _LOG.warning("CV analysis %s could not finish: %s", job.id, type(exc).__name__)

    async def _claim(self, job: Job, *, can_send: bool = True) -> bool:
        async with SessionMaker.begin() as db:
            if await repository.lock_profile_state(db, job.profile_id) is None:
                return False
            current_cv = await _current_cv_id(db, job.profile_id)
            now = self.clock()
            if job.deadline_at <= now:
                values = dict(finished_at=job.deadline_at, outcome=Outcome.failed)
            elif current_cv != job.cv_id:
                values = dict(finished_at=now, outcome=Outcome.cv_changed)
            elif not can_send or job.deadline_at - now <= _FINISH_MARGIN:
                values = dict(finished_at=now, outcome=Outcome.failed)
            else:
                values = dict(sent_at=now)
            claimed = await db.scalar(
                update(CvAnalysis)
                .where(*_unfinished(job), CvAnalysis.sent_at.is_(None))
                .values(**values)
                .returning(CvAnalysis.id)
            )
            return claimed is not None and "sent_at" in values

    async def _finish(self, job: Job, result: scaledown.ExtractionResult) -> Outcome | None:
        async with SessionMaker.begin() as db:
            state = await repository.lock_profile_state(db, job.profile_id)
            if state is None or self.clock() >= job.deadline_at:
                return None
            outcome = result.outcome
            suggestions = None
            if await _current_cv_id(db, job.profile_id) != job.cv_id:
                outcome = Outcome.cv_changed
            elif outcome == Outcome.found:
                suggestions = await _suggestions(db, job.profile_id, result.names)
                if not suggestions:
                    outcome = Outcome.nothing_found
            elif outcome == Outcome.nothing_found:
                suggestions = []

            now = self.clock()
            values = dict(finished_at=now, outcome=outcome)
            if result.connect_error:
                values["sent_at"] = None
            finished = await db.scalar(
                update(CvAnalysis)
                .where(*_unfinished(job), CvAnalysis.deadline_at > now)
                .values(**values)
                .returning(CvAnalysis.id)
            )
            if finished is None:
                return None
            if suggestions is not None and await _replace_suggestions(db, job, suggestions):
                state.suggestions_version += 1
            return outcome


MAX_CANDIDATES = 200


def _capped(candidates: list[str]) -> list[str]:
    """Deduplicated by key, in the order received, at most MAX_CANDIDATES (research R8)."""
    unique: dict[str, str] = {}
    for name in candidates:
        key = skill_key(normalize(name))
        if key and key not in unique:
            unique[key] = name
            if len(unique) == MAX_CANDIDATES:
                break
    return list(unique.values())


async def _suggestions(db: AsyncSession, profile_id: int, candidates: list[str]) -> list[str]:
    saved = (await db.scalars(select(StudentSkill.name).where(StudentSkill.profile_id == profile_id))).all()
    candidates = _capped(candidates)
    keys = {skill_key(normalize(name)) for name in candidates}
    known = dict((await db.execute(select(Skill.key, Skill.name).where(Skill.key.in_(keys)))).tuples().all())
    return filter_suggestions(candidates, saved, known)


async def _replace_suggestions(db: AsyncSession, job: Job, names: list[str]) -> bool:
    previous = (await db.execute(
        select(StudentSkillSuggestion.cv_id, StudentSkillSuggestion.name)
        .where(StudentSkillSuggestion.profile_id == job.profile_id)
        .order_by(StudentSkillSuggestion.position)
    )).all()
    if previous == [(job.cv_id, name) for name in names]:
        return False
    await db.execute(delete(StudentSkillSuggestion).where(StudentSkillSuggestion.profile_id == job.profile_id))
    if names:
        await db.execute(insert(StudentSkillSuggestion), [
            dict(profile_id=job.profile_id, cv_id=job.cv_id, key=skill_key(name), name=name, position=position)
            for position, name in enumerate(names)
        ])
    return True
