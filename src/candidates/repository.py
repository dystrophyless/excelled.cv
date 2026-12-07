"""Employer candidate reads: eligibility and returned data come from one snapshot."""

from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import Row, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from src.candidates.cursor import CursorKey
from src.candidates.schemas import (
    CandidateContacts, CandidateCv, CandidateItem, CandidateOut, CandidateSkill, CandidateState,
    CandidateVacancy, CandidatesVacancy, candidate_match,
)
from src.cv.models import StudentCv
from src.database import SessionMaker
from src.matching.score import MIN_PERCENT, Score, score
from src.profiles.models import StudentProfile
from src.profiles.schemas import LanguageOut, ProjectOut
from src.student_skills.models import StudentSkill
from src.users.models import User
from src.vacancies.models import SkillKind, Vacancy
from src.vacancies.repository import load_skill_rows
from src.vacancies.rules import visible_in_search

_READ_ONLY = text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
_MAX_ID = 2**31 - 1  # Vacancy.id and StudentProfile.id are PostgreSQL INTEGER columns.
_ITEM_FIELDS = ("full_name", "degree", "major", "university", "study_year", "graduated", "city")


class VacancyNotFound(LookupError):
    """The vacancy is missing or owned by a different employer."""


@dataclass
class CandidatesSnapshot:
    state: CandidateState
    vacancy: CandidatesVacancy
    total: int | None = None
    items: list[CandidateItem] = field(default_factory=list)
    next_key: CursorKey | None = None


@dataclass
class CandidateSnapshot:
    candidate: CandidateOut
    cv_bytes: bytes | None = None


async def _owned_vacancy(db: AsyncSession, employer_id: int, vacancy_id: int, now: datetime) -> Row | None:
    return (await db.execute(
        select(Vacancy.id, Vacancy.title, Vacancy.status, Vacancy.closed_by, Vacancy.field,
               visible_in_search(now).label("is_open"))
        .where(Vacancy.id == vacancy_id, Vacancy.employer_id == employer_id)
    )).one_or_none()


def _eligible_rows(vacancy_skills: list[tuple[str, str, SkillKind]]):
    shared_skill = aliased(StudentSkill)
    has_shared_key = (
        select(1).where(shared_skill.profile_id == StudentProfile.id,
                        shared_skill.key.in_([key for key, _, _ in vacancy_skills]))
        .correlate(StudentProfile).exists()
    )
    return (
        select(StudentProfile.id, StudentProfile.looking_for_fields, StudentProfile.updated_at,
               *(getattr(StudentProfile, name) for name in _ITEM_FIELDS),
               func.array_agg(StudentSkill.key).label("skill_keys"))
        .join(StudentSkill, StudentSkill.profile_id == StudentProfile.id)
        .where(StudentProfile.visible_to_employers, StudentProfile.visibility_told_at.is_not(None), has_shared_key)
        .group_by(StudentProfile.id)
    )


def _qualifying_score(row: Row, vacancy: Row, skills: list[tuple[str, str, SkillKind]]) -> Score | None:
    result = score(row.skill_keys, row.looking_for_fields, skills, vacancy.field)
    return result if result is not None and result.percent >= MIN_PERCENT else None


def _item_fields(row: Row, result: Score) -> dict:
    return dict(profile_id=row.id, match=candidate_match(result),
                **{name: getattr(row, name) for name in _ITEM_FIELDS})


async def read_candidates(
    employer_id: int, vacancy_id: int, now: datetime, after: CursorKey | None, limit: int,
) -> CandidatesSnapshot:
    """Run after vacancy_db's guard in a fresh transaction, never in the guard's session."""
    if not 1 <= vacancy_id <= _MAX_ID:
        raise VacancyNotFound
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        vacancy = await _owned_vacancy(db, employer_id, vacancy_id, now)
        if vacancy is None:
            raise VacancyNotFound
        summary = CandidatesVacancy.model_validate(vacancy, from_attributes=True)
        if not vacancy.is_open:
            return CandidatesSnapshot("not_open", summary)
        skills = (await load_skill_rows(db, [vacancy_id])).get(vacancy_id, [])
        if not skills:
            return CandidatesSnapshot("not_enough_data", summary)

        ranked = []
        for row in (await db.execute(_eligible_rows(skills))):
            if (result := _qualifying_score(row, vacancy, skills)) is not None:
                ranked.append((CursorKey(result.percent, row.updated_at, row.id), row, result))
        ranked.sort(key=lambda entry: entry[0], reverse=True)
        total = len(ranked)
        if not total and after is None:
            return CandidatesSnapshot("no_candidates", summary, total=0)
        remaining = ranked if after is None else [entry for entry in ranked if entry[0] < after]
        page = remaining[:limit]
        next_key = page[-1][0] if page and len(remaining) > limit else None
        return CandidatesSnapshot("candidates", summary, total,
                                  [CandidateItem(**_item_fields(row, result)) for _, row, result in page], next_key)


async def read_candidate(
    employer_id: int, vacancy_id: int, profile_id: int, now: datetime, with_cv_bytes: bool,
) -> CandidateSnapshot | None:
    """Return no detail for any failed check, including a missing CV when downloading."""
    if not (1 <= vacancy_id <= _MAX_ID and 1 <= profile_id <= _MAX_ID):
        return None
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        vacancy = await _owned_vacancy(db, employer_id, vacancy_id, now)
        if vacancy is None or not vacancy.is_open:
            return None
        skills = (await load_skill_rows(db, [vacancy_id])).get(vacancy_id, [])
        if not skills:
            return None
        row = (await db.execute(_eligible_rows(skills).where(StudentProfile.id == profile_id))).one_or_none()
        if row is None or (result := _qualifying_score(row, vacancy, skills)) is None:
            return None
        profile, email = (await db.execute(
            select(StudentProfile, User.email).join(User, User.id == StudentProfile.user_id)
            .where(StudentProfile.id == profile_id)
        )).one()
        names = await db.scalars(
            select(StudentSkill.name).where(StudentSkill.profile_id == profile_id)
            .order_by(StudentSkill.position, StudentSkill.key)
        )
        cv_columns = [StudentCv.file_name, StudentCv.size_bytes, StudentCv.uploaded_at]
        if with_cv_bytes:
            cv_columns.append(StudentCv.content)
        cv = (await db.execute(select(*cv_columns).where(StudentCv.profile_id == profile_id))).one_or_none()
        if with_cv_bytes and cv is None:
            return None
        candidate = CandidateOut(
            **_item_fields(row, result), vacancy=CandidateVacancy(id=vacancy.id, title=vacancy.title),
            gpa=str(profile.gpa) if profile.gpa is not None else None, about=profile.about,
            looking_for_fields=profile.looking_for_fields, position_types=profile.position_types,
            projects=[ProjectOut.model_validate(project, from_attributes=True) for project in profile.projects],
            languages=[LanguageOut.model_validate(language, from_attributes=True) for language in profile.languages],
            skills=[CandidateSkill(name=name) for name in names], email=email,
            contacts=CandidateContacts.model_validate(profile, from_attributes=True),
            cv=CandidateCv.model_validate(cv, from_attributes=True) if cv is not None else None,
        )
        return CandidateSnapshot(candidate, cv.content if with_cv_bytes else None)
