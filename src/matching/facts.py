"""Scoped match facts and the allowlist for the AI request (FR-015, research R10)."""

import asyncio
from collections.abc import Iterable, Sequence
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import LABELS, VacancyField
from src.profile_analysis.inputs import masker, row_private_values


@dataclass(frozen=True)
class StudentFacts:
    skills: tuple[tuple[str, str], ...]  # (key, display name) in profile order
    looking_for_fields: tuple[VacancyField, ...]
    profile_version: int
    skills_version: int

    @property
    def skill_keys(self) -> tuple[str, ...]:
        return tuple(key for key, _ in self.skills)


async def load_student_facts(db: AsyncSession, profile_id: int) -> StudentFacts | None:
    """Read scoring inputs and both markers together, without loading any profile text."""
    from src.profiles.models import StudentProfile
    from src.student_skills.models import StudentSkill, StudentSkillState

    rows = (await db.execute(
        select(
            StudentProfile.looking_for_fields, StudentProfile.version,
            func.coalesce(StudentSkillState.skills_version, 1), StudentSkill.key, StudentSkill.name,
        )
        .select_from(StudentProfile)
        .outerjoin(StudentSkillState, StudentSkillState.profile_id == StudentProfile.id)
        .outerjoin(StudentSkill, StudentSkill.profile_id == StudentProfile.id)
        .where(StudentProfile.id == profile_id)
        .order_by(StudentSkill.position)
    )).all()
    if not rows:
        return None
    fields, profile_version, skills_version, _, _ = rows[0]
    return StudentFacts(
        skills=tuple((key, name) for _, _, _, key, name in rows if key is not None),
        looking_for_fields=tuple(fields),
        profile_version=profile_version,
        skills_version=skills_version,
    )


@dataclass(frozen=True)
class AiOpportunity:
    id: int
    description: str


async def build_ai_input(db: AsyncSession, profile_id: int, opportunities: Iterable[AiOpportunity]) -> dict | None:
    """Build the request body in the caller's transaction; None if the profile is gone.

    The reason worker must call this in the same repeatable-read snapshot as its marker checks. The text is
    masked with the profile analysis masking, from the same stored private values (research R3).
    """
    from src.cv.models import StudentCv
    from src.profiles.models import (
        StudentExperience,
        StudentProfile,
        StudentProject,
        experience_order,
        experience_period,
    )
    from src.users.models import User

    p = StudentProfile
    profile = (await db.execute(
        select(
            p.full_name, p.degree, p.university, p.major, p.study_year, p.graduated, p.about,
            p.city, p.phone, p.whatsapp, p.telegram, p.linkedin_url, p.github_url, p.website_url,
            select(User.email).where(User.id == p.user_id).scalar_subquery().label("email"),
            select(StudentCv.file_name).where(StudentCv.profile_id == p.id).scalar_subquery().label("cv_name"),
        ).where(p.id == profile_id)
    )).one_or_none()
    if profile is None:
        return None
    projects = (await db.execute(
        select(StudentProject.title, StudentProject.description)
        .where(StudentProject.profile_id == profile_id)
        .order_by(StudentProject.position)
    )).all()
    experiences = [
        (e.role, e.organisation, experience_period(e.start_month, e.end_month), e.description)
        for e in (await db.execute(
            select(StudentExperience.role, StudentExperience.organisation, StudentExperience.start_month,
                   StudentExperience.end_month, StudentExperience.description)
            .where(StudentExperience.profile_id == profile_id).order_by(*experience_order())
        )).all()
    ]
    opportunities = tuple(opportunities)
    # Masking is CPU work on up to 10 descriptions of 5000 characters: keep the event loop free.
    return await asyncio.to_thread(
        build_ai_payload, profile, projects, opportunities, private=row_private_values(profile),
        experiences=experiences,
    )


def build_ai_payload(
    profile, projects, opportunities: Iterable[AiOpportunity], *, private=None,
    experiences: Sequence[tuple[str, str, str, str | None]] = (),
) -> dict:
    """Build the allowlisted request from ordered snapshot rows (or invented wire-check data).

    Source IDs are local to the request and deterministic for the same facts. Only the references,
    not the keys used to join them, leave the server.
    """
    clean = masker(profile.full_name, private)
    opportunities = tuple(opportunities)
    student_records = []

    def student_record(kind: str, **facts) -> None:
        source_id = f"s{len(student_records) + 1}"
        student_records.append({"source_id": source_id, "kind": kind, **facts})

    if profile.about is not None:
        student_record("about", about=clean(profile.about))
    for title, description in projects:
        student_record("project", title=clean(title), description=clean(description) if description is not None else None)
    for role, organisation, period, description in experiences:  # canonical order, after the projects
        student_record(
            "experience", role=clean(role), organisation=clean(organisation), period=period,
            description=clean(description) if description is not None else None,
        )
    student_record(
        "education", degree=clean(LABELS[profile.degree]), university=clean(profile.university),
        major=clean(profile.major), study_year=profile.study_year, graduated=profile.graduated,
    )

    roles = [{"id": item.id, "records": [{
        "source_id": f"o{item.id}.d", "kind": "description",
        "description": clean(item.description),
    }]} for item in opportunities]
    return {"student": {"records": student_records}, "opportunities": roles}
