"""Explicit public response fields for the employer's candidate views."""

from typing import Literal

from pydantic import BaseModel

from src.catalog.enums import City, Degree, VacancyField, VacancyType
from src.matching.match_out import MatchOut
from src.matching.score import Score
from src.profiles.schemas import ExperienceOut, LanguageOut, ProjectOut
from src.vacancies.models import ClosedBy, VacancyStatus
from src.vacancies.schemas import UtcDatetime

CandidateState = Literal["candidates", "no_candidates", "not_enough_data", "not_open"]


def candidate_match(result: Score) -> MatchOut:
    # Use the 010 response unchanged, without attaching the student's private AI reason.
    return MatchOut.from_score(result, has_skills=True, field_match=result.field_match)


class CandidateVacancy(BaseModel):
    id: int
    title: str


class CandidatesVacancy(CandidateVacancy):
    status: VacancyStatus
    closed_by: ClosedBy | None


class CandidateItem(BaseModel):
    profile_id: int
    full_name: str
    degree: Degree
    major: str
    university: str
    study_year: int | None
    graduated: bool
    city: City | None
    match: MatchOut


class CandidatesOut(BaseModel):
    state: CandidateState
    vacancy: CandidatesVacancy
    total: int | None
    items: list[CandidateItem]
    next_cursor: str | None


class CandidateSkill(BaseModel):
    name: str


class CandidateContacts(BaseModel):
    phone: str | None
    whatsapp: str | None
    telegram: str | None
    linkedin_url: str | None
    github_url: str | None
    website_url: str | None


class CandidateCv(BaseModel):
    file_name: str
    size_bytes: int
    uploaded_at: UtcDatetime


class CandidateOut(CandidateItem):
    vacancy: CandidateVacancy
    gpa: str | None
    about: str | None
    looking_for_fields: list[VacancyField]
    position_types: list[VacancyType]
    projects: list[ProjectOut]
    experiences: list[ExperienceOut]
    languages: list[LanguageOut]
    skills: list[CandidateSkill]
    email: str
    contacts: CandidateContacts
    cv: CandidateCv | None
