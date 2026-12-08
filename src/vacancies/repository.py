"""Owner-scoped queries (research R4: not found and not yours are the same `None`) and versioned writes (R3)."""

from collections import defaultdict

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications.models import Application, ApplicationStage
from src.skills.models import Skill
from src.skills.repository import upsert_skills
from src.skills.normalize import skill_key
from src.vacancies.models import SkillKind, Vacancy, VacancySkill, VacancyStatus
from src.vacancies.schemas import Counts, VacancyOut, salary_out


async def get_own(db: AsyncSession, vacancy_id: int, employer_id: int) -> Vacancy | None:
    return (
        await db.execute(
            select(Vacancy)
            .where(Vacancy.id == vacancy_id, Vacancy.employer_id == employer_id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()


async def load_skill_rows(
    db: AsyncSession, vacancy_ids: list[int]
) -> dict[int, list[tuple[str, str, SkillKind]]]:
    """Vacancy id → (canonical key, display name, kind), in entry order."""
    if not vacancy_ids:
        return {}
    rows = (
        await db.execute(
            select(VacancySkill.vacancy_id, Skill.key, Skill.name, VacancySkill.kind)
            .join(Skill, Skill.id == VacancySkill.skill_id)
            .where(VacancySkill.vacancy_id.in_(vacancy_ids))
            .order_by(VacancySkill.vacancy_id, VacancySkill.position)
        )
    ).all()
    grouped: dict[int, list[tuple[str, str, SkillKind]]] = defaultdict(list)
    for vacancy_id, key, name, kind in rows:
        grouped[vacancy_id].append((key, name, kind))
    return grouped


async def load_skills(db: AsyncSession, vacancy_ids: list[int]) -> dict[int, tuple[list[str], list[str]]]:
    """Vacancy id → (required names, nice names), in entry order."""
    return {
        vacancy_id: (
            [name for _, name, kind in skills if kind == SkillKind.required],
            [name for _, name, kind in skills if kind == SkillKind.nice],
        )
        for vacancy_id, skills in (await load_skill_rows(db, vacancy_ids)).items()
    }


def to_out(
    vacancy: Vacancy, required: list[str], nice: list[str], *,
    has_applications: bool, applicants: int, new_applicants: int,
) -> VacancyOut:
    return VacancyOut(
        id=vacancy.id,
        title=vacancy.title,
        type=vacancy.type,
        field=vacancy.field,
        city=vacancy.city,
        format=vacancy.format,
        description=vacancy.description,
        duration=vacancy.duration,
        salary=salary_out(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency),
        apply_by=vacancy.apply_by,
        closes_at=vacancy.closes_at,
        required_skills=required,
        nice_skills=nice,
        status=vacancy.status,
        published_at=vacancy.published_at,
        closed_at=vacancy.closed_at,
        closed_by=vacancy.closed_by,
        has_applications=has_applications,
        applicants=applicants,
        new_applicants=new_applicants,
        version=vacancy.version,
        created_at=vacancy.created_at,
        updated_at=vacancy.updated_at,
    )


def _has_applications(vacancy_id):
    return select(1).where(Application.vacancy_id == vacancy_id).correlate(Vacancy).exists()


def _applicant_count(vacancy_id, condition):
    return (select(func.count()).select_from(Application)
            .where(Application.vacancy_id == vacancy_id, condition)
            .correlate(Vacancy).scalar_subquery())


def _application_projection(vacancy_id):
    return (
        _has_applications(vacancy_id),
        _applicant_count(vacancy_id, Application.stage != ApplicationStage.withdrawn),
        _applicant_count(vacancy_id, Application.stage == ApplicationStage.new),
    )


async def has_applications(db: AsyncSession, vacancy_id: int) -> bool:
    return (await db.execute(select(_has_applications(vacancy_id)))).scalar_one()


async def out_for(db: AsyncSession, vacancy: Vacancy) -> VacancyOut:
    required, nice = (await load_skills(db, [vacancy.id])).get(vacancy.id, ([], []))
    has_apps, applicants, new_applicants = (await db.execute(
        select(*_application_projection(vacancy.id))
    )).one()
    return to_out(vacancy, required, nice, has_applications=has_apps,
                  applicants=applicants, new_applicants=new_applicants)


def escape_like(text: str) -> str:
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


async def list_own(
    db: AsyncSession,
    employer_id: int,
    status: VacancyStatus | None,
    query: str,
) -> list[VacancyOut]:
    statement = select(Vacancy, *_application_projection(Vacancy.id)).where(Vacancy.employer_id == employer_id)
    if status is not None:
        statement = statement.where(Vacancy.status == status)
    if query.strip():
        statement = statement.where(Vacancy.title.ilike(f"%{escape_like(query.strip())}%", escape="\\"))
    vacancies = (await db.execute(
        statement.order_by(Vacancy.updated_at.desc(), Vacancy.id.desc()).execution_options(populate_existing=True)
    )).all()
    skills = await load_skills(db, [vacancy.id for vacancy, *_ in vacancies])
    return [to_out(vacancy, *skills.get(vacancy.id, ([], [])), has_applications=has_apps,
                   applicants=applicants, new_applicants=new_applicants)
            for vacancy, has_apps, applicants, new_applicants in vacancies]


async def counts_own(db: AsyncSession, employer_id: int) -> Counts:
    """Group counts for the status filter; they ignore the search text and the selected group."""
    rows = (
        await db.execute(
            select(Vacancy.status, func.count()).where(Vacancy.employer_id == employer_id).group_by(Vacancy.status)
        )
    ).all()
    by_status = {status: count for status, count in rows}
    return Counts(
        all=sum(by_status.values()),
        draft=by_status.get(VacancyStatus.draft, 0),
        open=by_status.get(VacancyStatus.open, 0),
        paused=by_status.get(VacancyStatus.paused, 0),
        closed=by_status.get(VacancyStatus.closed, 0),
    )


async def set_skills(db: AsyncSession, vacancy_id: int, required: list[str], nice: list[str]) -> None:
    """Replace a vacancy's skills. `required` / `nice` are already resolved (rules.resolve_skills)."""
    await db.execute(delete(VacancySkill).where(VacancySkill.vacancy_id == vacancy_id))
    skills = await upsert_skills(db, required + nice)
    for kind, names in ((SkillKind.required, required), (SkillKind.nice, nice)):
        for position, name in enumerate(names):
            db.add(
                VacancySkill(
                    vacancy_id=vacancy_id,
                    skill_id=skills[skill_key(name)].id,
                    kind=kind,
                    position=position,
                )
            )


async def update_versioned(
    db: AsyncSession,
    vacancy_id: int,
    employer_id: int,
    version: int,
    values: dict,
    *conditions,
) -> Vacancy | None:
    """`UPDATE … WHERE id AND owner AND version [AND conditions]`; bumps the version. None when nothing matched —
    the caller then looks at the current row to tell not-found / conflict / invalid transition apart."""
    return (
        await db.execute(
            update(Vacancy)
            .where(
                Vacancy.id == vacancy_id,
                Vacancy.employer_id == employer_id,
                Vacancy.version == version,
                *conditions,
            )
            .values(**values, version=Vacancy.version + 1)
            .returning(Vacancy)
            .execution_options(populate_existing=True)
        )
    ).scalar_one_or_none()


async def delete_empty(db: AsyncSession, vacancy_id: int, employer_id: int, version: int) -> bool:
    result = await db.execute(
        delete(Vacancy).where(Vacancy.id == vacancy_id, Vacancy.employer_id == employer_id,
                              Vacancy.version == version, ~_has_applications(Vacancy.id))
        .execution_options(synchronize_session=False)
    )
    return result.rowcount == 1


async def lock_for_delete(db: AsyncSession, vacancy_id: int, employer_id: int) -> Vacancy | None:
    return (await db.execute(
        select(Vacancy).where(Vacancy.id == vacancy_id, Vacancy.employer_id == employer_id)
        .with_for_update(of=Vacancy).execution_options(populate_existing=True)
    )).scalar_one_or_none()
