"""Shared student-facing vacancy selection and projection for Browse and Matches."""

from datetime import datetime

from sqlalchemy import Select, and_, select

from src.applications.models import Application, ApplicationStage
from src.applications.schemas import ApplicationBrief, OpportunityState
from src.matching.match_out import MatchOut
from src.profiles.models import CompanyProfile
from src.vacancies import rules
from src.vacancies.models import SkillKind, Vacancy, VacancyStatus
from src.vacancies.schemas import salary_out


def with_company(*columns) -> Select:
    """The inner join drops owners without a company profile to show."""
    return select(*columns).select_from(Vacancy).join(CompanyProfile, CompanyProfile.user_id == Vacancy.employer_id)


def active(now: datetime, *columns) -> Select:
    return with_company(*columns).where(rules.visible_in_search(now))


def with_live_application(query: Select, profile_id: int) -> Select:
    # Only the client's brief, neither personal content nor another student's history.
    return query.outerjoin(Application, and_(
        Application.vacancy_id == Vacancy.id, Application.profile_id == profile_id,
        Application.stage != ApplicationStage.withdrawn,
    )).add_columns(Application.id.label("application_id"), Application.stage.label("application_stage"),
                  Application.applied_at.label("application_applied_at"))


def application_brief(row) -> ApplicationBrief | None:
    if row.application_id is None:
        return None
    return ApplicationBrief(id=row.application_id, stage=row.application_stage, applied_at=row.application_applied_at)


def opportunity_state(vacancy: Vacancy, now: datetime) -> OpportunityState:
    if rules.accepting_applications(vacancy, now):
        return "accepting"
    if vacancy.status == VacancyStatus.paused and (vacancy.closes_at is None or vacancy.closes_at > now):
        return "paused"
    return "closed"


def opportunity_fields(
    vacancy: Vacancy, skills: list[tuple[str, str, SkillKind]], match: MatchOut, application: ApplicationBrief | None,
) -> dict:
    return {
        "id": vacancy.id,
        "title": vacancy.title,
        "type": vacancy.type,
        "field": vacancy.field,
        "city": vacancy.city,
        "format": vacancy.format,
        "duration": vacancy.duration,
        "salary": salary_out(vacancy.salary_min, vacancy.salary_max, vacancy.salary_currency),
        "apply_by": vacancy.apply_by,
        "published_at": vacancy.published_at,
        "required_skills": [name for _, name, kind in skills if kind == SkillKind.required],
        "nice_skills": [name for _, name, kind in skills if kind == SkillKind.nice],
        "match": match,
        "application": application,
    }
