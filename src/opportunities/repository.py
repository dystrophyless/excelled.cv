"""Read-only student queries over vacancies and their companies."""

from dataclasses import dataclass, field
from datetime import datetime

from sqlalchemy import and_, exists, false, func, or_, text
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications.models import Application
from src.catalog.enums import City, VacancyField, WorkFormat
from src.matching.facts import StudentFacts, load_student_facts
from src.matching.match_out import MatchOut
from src.matching.models import MatchReason
from src.matching.repository import MatchMarkers, current_reason
from src.matching.score import score
from src.opportunities.read_model import (
    active, application_brief, opportunity_fields, opportunity_state, with_company, with_live_application,
)
from src.opportunities.schemas import (
    KIND_TYPES,
    CompanyName,
    CompanyOut,
    OpportunityItem,
    OpportunityKind,
    OpportunityListOut,
    OpportunityOut,
    OpportunitySort,
)
from src.profiles.models import CompanyProfile
from src.skills.models import Skill
from src.vacancies import rules
from src.vacancies.models import SkillKind, Vacancy, VacancySkill, VacancyStatus
from src.vacancies.repository import escape_like, load_skill_rows

PAGE_SIZE = 10
MAX_WORDS = 8
MAX_ID = 2**31 - 1  # the id column is int4

ORDER = {
    OpportunitySort.newest: (Vacancy.published_at.desc(), Vacancy.id.desc()),
    OpportunitySort.closing: (Vacancy.closes_at.asc(), Vacancy.id.desc()),
}


@dataclass(frozen=True)
class Filters:
    q: str = ""
    kind: OpportunityKind | None = None
    formats: list[WorkFormat] = field(default_factory=list)
    cities: list[City] = field(default_factory=list)
    fields: list[VacancyField] = field(default_factory=list)


def _word_matches(word: str):
    pattern = f"%{escape_like(word)}%"
    return or_(
        Vacancy.title.ilike(pattern, escape="\\"),
        CompanyProfile.name.ilike(pattern, escape="\\"),
        exists()
        .where(
            VacancySkill.vacancy_id == Vacancy.id,
            Skill.id == VacancySkill.skill_id,
            Skill.name.ilike(pattern, escape="\\"),
        )
        .correlate(Vacancy),
    )


def _conditions(filters: Filters) -> list:
    if "\x00" in filters.q:  # PostgreSQL text cannot hold it, so nothing can match
        return [false()]
    conditions = []
    words = filters.q.split()[:MAX_WORDS]
    if words:
        conditions.append(and_(*(_word_matches(word) for word in words)))
    if filters.kind is not None:
        conditions.append(Vacancy.type.in_(KIND_TYPES[filters.kind]))
    for column, values in (
        (Vacancy.format, filters.formats),
        (Vacancy.city, filters.cities),
        (Vacancy.field, filters.fields),
    ):
        if values:
            conditions.append(column.in_(values))
    return conditions


def _match(vacancy: Vacancy, skills: list[tuple[str, str, SkillKind]], student: StudentFacts | None) -> MatchOut:
    keys = student.skill_keys if student is not None else ()
    fields = student.looking_for_fields if student is not None else ()
    result = score(keys, fields, skills, vacancy.field) if keys else None
    return MatchOut.from_score(result, has_skills=bool(keys), field_match=vacancy.field in fields)


async def list_active(
    db: AsyncSession, profile_id: int, now: datetime, filters: Filters, sort: OpportunitySort, page: int
) -> OpportunityListOut:
    conditions = _conditions(filters)
    total = await db.scalar(active(now, func.count()).where(*conditions)) or 0
    page = min(page, max(1, -(-total // PAGE_SIZE)))

    rows = (
        await db.execute(
            with_live_application(active(now, Vacancy, CompanyProfile.name), profile_id)
            .where(*conditions)
            .order_by(*ORDER[sort])
            .limit(PAGE_SIZE)
            .offset((page - 1) * PAGE_SIZE)
            .execution_options(populate_existing=True)
        )
    ).all()
    skills = await load_skill_rows(db, [row[0].id for row in rows])
    student = await load_student_facts(db, profile_id) if rows else None
    items = []
    for row in rows:
        vacancy, company = row[:2]
        vacancy_skills = skills.get(vacancy.id, [])
        match = _match(vacancy, vacancy_skills, student)
        items.append(OpportunityItem(
            **opportunity_fields(vacancy, vacancy_skills, match, application_brief(row)),
            company=CompanyName(name=company),
        ))
    return OpportunityListOut(items=items, total=total, page=page, page_size=PAGE_SIZE)


async def get_visible(
    db: AsyncSession, profile_id: int, now: datetime, vacancy_id: int, *, reasons_enabled: bool,
) -> OpportunityOut | None:
    if not 0 < vacancy_id <= MAX_ID:
        return None
    if reasons_enabled:
        # The deadline sweep committed. Read the facts, markers and reason in one snapshot.
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"))
    # Any of the caller's history (including withdrawn) permits an inactive detail, never a draft.
    has_history = exists().where(Application.vacancy_id == Vacancy.id, Application.profile_id == profile_id).correlate(Vacancy)
    row = (
        await db.execute(
            with_live_application(with_company(Vacancy, CompanyProfile), profile_id)
            .where(Vacancy.id == vacancy_id, Vacancy.status != VacancyStatus.draft,
                   or_(rules.visible_in_search(now), has_history))
            .execution_options(populate_existing=True)
        )
    ).one_or_none()
    if row is None:
        return None
    vacancy, company = row[:2]
    skills = (await load_skill_rows(db, [vacancy.id])).get(vacancy.id, [])
    student = await load_student_facts(db, profile_id)
    match = _match(vacancy, skills, student)
    if reasons_enabled and student is not None and match.status == "scored":
        stored = await db.get(MatchReason, (profile_id, vacancy.id))
        markers = MatchMarkers(vacancy.version, student.profile_version, student.skills_version)
        match.reason = current_reason(stored, markers)
    return OpportunityOut(
        **opportunity_fields(vacancy, skills, match, application_brief(row)),
        state=opportunity_state(vacancy, now),
        description=vacancy.description,
        company=CompanyOut.model_validate(company, from_attributes=True),
    )
