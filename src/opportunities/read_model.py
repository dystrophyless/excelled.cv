"""Shared student-facing vacancy selection and projection for Browse and Matches."""

from datetime import datetime

from sqlalchemy import Select, select

from src.matching.schemas import MatchOut
from src.profiles.models import CompanyProfile
from src.vacancies import rules
from src.vacancies.models import SkillKind, Vacancy
from src.vacancies.schemas import salary_out


def active(now: datetime, *columns) -> Select:
    """Active vacancies with a company to show; the inner join drops owners without a company profile."""
    return (
        select(*columns)
        .select_from(Vacancy)
        .join(CompanyProfile, CompanyProfile.user_id == Vacancy.employer_id)
        .where(rules.visible_in_search(now))
    )


def opportunity_fields(vacancy: Vacancy, skills: list[tuple[str, str, SkillKind]], match: MatchOut) -> dict:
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
    }
