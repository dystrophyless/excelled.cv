"""Scoped match facts and the allowlist for the AI request (FR-015, research R10)."""

from collections.abc import Iterable
from dataclasses import dataclass

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import LABELS, VacancyField
from src.matching.scrub import scrub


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
    skill_names: tuple[str, ...] = ()  # Local scrubber vocabulary only.


async def build_ai_input(
    db: AsyncSession, profile_id: int, opportunities: Iterable[AiOpportunity], *,
    catalogue_skill_names: Iterable[str] | None = None,
) -> dict | None:
    """Build the request body in the caller's transaction; None if the profile is gone.

    The reason worker must call this in the same repeatable-read snapshot as its marker checks.
    """
    from src.profiles.models import StudentProfile, StudentProject
    from src.skills.models import Skill
    from src.student_skills.models import StudentSkill

    profile = (await db.execute(
        select(
            StudentProfile.full_name, StudentProfile.degree, StudentProfile.university, StudentProfile.major,
            StudentProfile.study_year, StudentProfile.graduated, StudentProfile.about,
        ).where(StudentProfile.id == profile_id)
    )).one_or_none()
    if profile is None:
        return None
    skill_names = await db.scalars(select(StudentSkill.name).where(StudentSkill.profile_id == profile_id))
    projects = (await db.execute(
        select(StudentProject.title, StudentProject.description)
        .where(StudentProject.profile_id == profile_id)
        .order_by(StudentProject.position)
    )).all()
    if catalogue_skill_names is None:
        catalogue_skill_names = await db.scalars(select(Skill.name))
    return build_ai_payload(profile, projects, opportunities, scrub_skill_names=(*catalogue_skill_names, *skill_names))


def build_ai_payload(
    profile, projects, opportunities: Iterable[AiOpportunity], *,
    scrub_skill_names: Iterable[str] = (),
) -> dict:
    """Build the allowlisted request from ordered snapshot rows (or invented wire-check data).

    Source IDs are local to the request and deterministic for the same facts. Only the references,
    not the keys used to join them, leave the server.
    """
    opportunities = tuple(opportunities)
    skill_names = {name.casefold() for name in scrub_skill_names}
    for item in opportunities:
        skill_names.update(name.casefold() for name in item.skill_names)

    def clean(text: str) -> str:
        return scrub(text, profile.full_name, skill_names=skill_names)

    student_records = []

    def student_record(kind: str, **facts) -> None:
        source_id = f"s{len(student_records) + 1}"
        student_records.append({"source_id": source_id, "kind": kind, **facts})

    if profile.about is not None:
        student_record("about", about=clean(profile.about))
    for title, description in projects:
        student_record("project", title=clean(title), description=clean(description) if description is not None else None)
    student_record(
        "education", degree=clean(LABELS[profile.degree]), university=clean(profile.university),
        major=clean(profile.major), study_year=profile.study_year, graduated=profile.graduated,
    )

    roles = [{"id": item.id, "records": [{
        "source_id": f"o{item.id}.d", "kind": "description",
        "description": clean(item.description),
    }]} for item in opportunities]
    return {"student": {"records": student_records}, "opportunities": roles}
