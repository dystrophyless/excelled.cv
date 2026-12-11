"""Profile lock, rolling dispatch limit, and consistent API snapshots (R7–R9)."""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta

from sqlalchemy import case, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import ACCEPTED_FIELDS, FIELD_LABELS
from src.database import SessionMaker
from src.profile_analysis.inputs import read_inputs
from src.profile_analysis.models import (
    ProfileAnalysis,
    ProfileAnalysisRun,
    ProfileRefinementCall,
)
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome
from src.profiles.models import StudentExperience, StudentProfile, StudentProject
from src.student_skills.models import StudentSkill

MIN_SKILLS = 5
MIN_PROJECTS = 1
DAILY_ANALYSES = 5
DAILY_REFINEMENTS = 20
REFINEMENT_RESERVATION_WINDOW = timedelta(seconds=120 + 30)
ANALYSIS_WINDOW = timedelta(hours=24)


async def lock_profile(db: AsyncSession, profile_id: int) -> bool:
    return await db.scalar(select(StudentProfile.id).where(StudentProfile.id == profile_id).with_for_update()) is not None


def meets_requirements(skills_count: int, evidence_count: int) -> bool:
    """`evidence_count` = projects + work experience entries (015 FR-009): both are equal evidence."""
    return skills_count >= MIN_SKILLS and evidence_count >= MIN_PROJECTS


async def is_complete(db: AsyncSession, profile_id: int) -> bool:
    """Check saved children of an existing, locked profile."""
    skills = select(func.count()).select_from(StudentSkill).where(StudentSkill.profile_id == profile_id)
    projects = select(func.count()).select_from(StudentProject).where(StudentProject.profile_id == profile_id)
    experiences = select(func.count()).select_from(StudentExperience).where(StudentExperience.profile_id == profile_id)
    skills_count, projects_count, experiences_count = (await db.execute(
        select(skills.scalar_subquery(), projects.scalar_subquery(), experiences.scalar_subquery())
    )).one()
    return meets_requirements(skills_count, projects_count + experiences_count)


async def allowance(db: AsyncSession, profile_id: int, now: datetime) -> tuple[int, datetime | None]:
    count, oldest = (await db.execute(
        select(func.count(), func.min(ProfileAnalysisRun.sent_at)).where(
            ProfileAnalysisRun.profile_id == profile_id, ProfileAnalysisRun.sent_at > now - ANALYSIS_WINDOW,
        )
    )).one()
    return max(0, DAILY_ANALYSES - count), (oldest + ANALYSIS_WINDOW).astimezone(UTC) if oldest else None


async def refinement_allowance(db: AsyncSession, profile_id: int, now: datetime) -> tuple[int, datetime | None]:
    calls = ProfileRefinementCall
    expires_at = calls.started_at + case(
        (calls.finished_at.is_(None), REFINEMENT_RESERVATION_WINDOW), else_=ANALYSIS_WINDOW,
    )
    count, reset = (await db.execute(select(func.count(), func.min(expires_at)).where(
        calls.profile_id == profile_id, calls.started_at > now - ANALYSIS_WINDOW, expires_at > now,
    ))).one()
    return max(0, DAILY_REFINEMENTS - count), reset.astimezone(UTC) if reset else None


async def read_state(profile_id: int, *, account_id: int, available: bool, clock: Callable[[], datetime]) -> dict | None:
    async with SessionMaker.begin() as db:
        await db.execute(text('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY'))
        # SET TRANSACTION configures isolation but does not acquire the MVCC snapshot.
        await db.execute(text('SELECT pg_current_snapshot()'))
        now = clock().astimezone(UTC)
        inputs = await read_inputs(db, profile_id)
        if inputs is None:
            return None
        skills_count = len(inputs.raw_skills)
        projects_count = len(inputs.payload['projects'])
        experiences_count = len(inputs.payload.get('experience', []))
        complete = meets_requirements(skills_count, projects_count + experiences_count)
        saved = await db.get(ProfileAnalysis, profile_id)
        analysis = None if saved is None or not complete else dict(
            made_at=saved.made_at.astimezone(UTC), out_of_date=saved.fingerprint != inputs.fingerprint,
            notes=saved.notes, strengths=saved.strengths, improvements=saved.improvements, hidden=saved.hidden,
        )
        runs = select(ProfileAnalysisRun).where(ProfileAnalysisRun.profile_id == profile_id)
        pending = await db.scalar(runs.where(ProfileAnalysisRun.finished_at.is_(None)))
        latest = await db.scalar(runs.where(ProfileAnalysisRun.finished_at.is_not(None)).order_by(
            ProfileAnalysisRun.finished_at.desc(), ProfileAnalysisRun.started_at.desc(), ProfileAnalysisRun.id.desc(),
        ).limit(1))
        last = None if latest is None else dict(
            id=latest.id, outcome=latest.outcome, finished_at=latest.finished_at.astimezone(UTC),
        )
        running = None
        if pending is not None:
            if pending.deadline_at > now:
                running = dict(id=pending.id, started_at=pending.started_at.astimezone(UTC),
                               sent_at=pending.sent_at.astimezone(UTC) if pending.sent_at else None)
            elif last is None or pending.deadline_at >= last['finished_at']:
                last = dict(id=pending.id, outcome=Outcome.failed, finished_at=pending.deadline_at.astimezone(UTC))
        remaining, resets_at = await allowance(db, profile_id, now)
        refinements, refinement_reset = await refinement_allowance(db, profile_id, now)
        return dict(
            account_id=account_id, complete=complete, skills_count=skills_count, projects_count=projects_count,
            experiences_count=experiences_count, has_saved=saved is not None,
            fields=[field for field in ACCEPTED_FIELDS if FIELD_LABELS[field] in inputs.payload['fields']], analysis=analysis,
            run=dict(available=available, running=running, last=last, remaining=remaining, resets_at=resets_at),
            refinements=dict(remaining=refinements, resets_at=refinement_reset),
            limits=dict(min_skills=MIN_SKILLS, min_projects=MIN_PROJECTS, daily_analyses=DAILY_ANALYSES,
                        daily_refinements=DAILY_REFINEMENTS), now=now,
        )
