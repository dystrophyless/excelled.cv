"""Shared write locks and the student skills snapshot (007 research R5–R6)."""

import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, func, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.cv.models import StudentCv
from src.database import SessionMaker
from src.profiles.models import StudentProfile
from src.skills.normalize import MAX_NAME_LENGTH
from src.student_skills.models import CvAnalysis, CvAnalysisOutcome, StudentSkill, StudentSkillState, StudentSkillSuggestion
from src.student_skills.pdf_check import MAX_PAGES

MAX_SKILLS = 100
DAILY_ANALYSES = 5
ANALYSIS_WINDOW = timedelta(hours=24)


async def lock_profile_state(db: AsyncSession, profile_id: int) -> StudentSkillState | None:
    """Lock profile, then state. Call before touching child rows. Caller ends the transaction."""
    profile = await db.scalar(select(StudentProfile.id).where(StudentProfile.id == profile_id).with_for_update())
    if profile is None:
        return None
    await db.execute(
        insert(StudentSkillState).values(profile_id=profile_id).on_conflict_do_nothing(index_elements=["profile_id"])
    )
    return (
        await db.scalars(
            select(StudentSkillState)
            .where(StudentSkillState.profile_id == profile_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
    ).one()


async def invalidate_cv_suggestions(db: AsyncSession, state: StudentSkillState, cv_id: uuid.UUID) -> None:
    """After a successful CV replace/remove, invalidate drafts even if no suggestions were stored."""
    await db.execute(
        delete(StudentSkillSuggestion).where(
            StudentSkillSuggestion.profile_id == state.profile_id, StudentSkillSuggestion.cv_id == cv_id
        )
    )
    state.suggestions_version += 1


async def analysis_allowance(db: AsyncSession, profile_id: int, now: datetime) -> tuple[int, datetime | None]:
    """Count dispatch claims in (now - 24 h, now], including claims for previous CVs."""
    count, oldest = (
        await db.execute(
            select(func.count(), func.min(CvAnalysis.sent_at)).where(
                CvAnalysis.profile_id == profile_id, CvAnalysis.sent_at > now - ANALYSIS_WINDOW, CvAnalysis.sent_at <= now
            )
        )
    ).one()
    if count >= DAILY_ANALYSES:
        return 0, (oldest + ANALYSIS_WINDOW).astimezone(UTC)
    return DAILY_ANALYSES - count, None


async def read_state(profile_id: int, *, account_id: int, available: bool, now: datetime | None = None) -> dict:
    """Read the contract State on a fresh connection/transaction, not the auth or write session.

    Call after a writer has committed or rolled back. `now` can be injected for deterministic tests.
    """
    async with SessionMaker.begin() as db:
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
        return await _read_snapshot(db, profile_id, account_id=account_id, available=available, now=now)


async def _read_snapshot(
    db: AsyncSession, profile_id: int, *, account_id: int, available: bool, now: datetime | None
) -> dict:
    if now is None:
        now = await db.scalar(select(func.transaction_timestamp()))
    now = now.astimezone(UTC)
    versions = (
        await db.execute(
            select(StudentSkillState.skills_version, StudentSkillState.suggestions_version).where(
                StudentSkillState.profile_id == profile_id
            )
        )
    ).one_or_none()
    skills_version, suggestions_version = versions if versions else (1, 1)
    cv = (
        await db.execute(
            select(StudentCv.id, StudentCv.file_name, StudentCv.size_bytes, StudentCv.uploaded_at)
            .where(StudentCv.profile_id == profile_id)
        )
    ).mappings().one_or_none()
    cv_id = cv["id"] if cv is not None else None
    skills = (await db.scalars(
        select(StudentSkill.name).where(StudentSkill.profile_id == profile_id).order_by(StudentSkill.position, StudentSkill.key)
    )).all()
    suggestions = [] if cv_id is None else (await db.scalars(
        select(StudentSkillSuggestion.name)
        .where(StudentSkillSuggestion.profile_id == profile_id, StudentSkillSuggestion.cv_id == cv_id)
        .order_by(StudentSkillSuggestion.position, StudentSkillSuggestion.key)
    )).all()
    pending = await db.scalar(
        select(CvAnalysis).where(CvAnalysis.profile_id == profile_id, CvAnalysis.finished_at.is_(None))
    )
    latest = await db.scalar(
        select(CvAnalysis)
        .where(
            CvAnalysis.profile_id == profile_id,
            CvAnalysis.finished_at.is_not(None),
        )
        .order_by(CvAnalysis.finished_at.desc(), CvAnalysis.started_at.desc(), CvAnalysis.id.desc())
        .limit(1)
    )
    running = last = None
    # The latest finished analysis of the profile, an expired pending one counted as failed (contract: `last`).
    finished = None if latest is None else dict(
        id=latest.id, cv_id=latest.cv_id, outcome=latest.outcome, finished_at=latest.finished_at.astimezone(UTC))
    if pending is not None:
        if pending.deadline_at > now:
            running = dict(id=pending.id, started_at=pending.started_at.astimezone(UTC),
                           sent_at=None if pending.sent_at is None else pending.sent_at.astimezone(UTC))
        elif finished is None or pending.deadline_at.astimezone(UTC) >= finished["finished_at"]:
            finished = dict(id=pending.id, cv_id=pending.cv_id, outcome=CvAnalysisOutcome.failed,
                            finished_at=pending.deadline_at.astimezone(UTC))
    if finished is not None and (
        finished["cv_id"] == cv_id
        or (finished["outcome"] == CvAnalysisOutcome.cv_changed
            and (cv is None or finished["finished_at"] >= cv["uploaded_at"].astimezone(UTC)))
    ):
        last = finished

    remaining, resets_at = await analysis_allowance(db, profile_id, now)
    return {
        "account_id": account_id,
        "skills_version": skills_version,
        "suggestions_version": suggestions_version,
        "skills": list(skills),
        "suggestions": list(suggestions),
        "cv": None if cv is None else dict(cv, uploaded_at=cv["uploaded_at"].astimezone(UTC)),
        "analysis": dict(available=available, running=running, last=last, remaining=remaining, resets_at=resets_at),
        "limits": dict(max_skills=MAX_SKILLS, max_length=MAX_NAME_LENGTH, max_pages=MAX_PAGES, daily_analyses=DAILY_ANALYSES),
        "now": now,
    }
