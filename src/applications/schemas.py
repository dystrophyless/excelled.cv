"""Explicit request and response contracts for student applications and employer applicants."""

import re
from datetime import datetime
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, Field, StrictInt, StringConstraints, ValidationInfo
from pydantic import field_validator, model_validator

from src.applications.models import ApplicationStage
from src.candidates.schemas import CandidateContacts, CandidateSkill, CandidateVacancy
from src.catalog.enums import City, Degree, VacancyField, VacancyType
from src.matching.match_out import MatchOut
from src.profiles.schemas import ExperienceOut, LanguageOut, ProjectOut
from src.vacancies.schemas import UtcDatetime

LiveStage = Literal[
    ApplicationStage.new, ApplicationStage.shortlisted, ApplicationStage.interview,
    ApplicationStage.offer, ApplicationStage.hired, ApplicationStage.rejected,
]
OpportunityState = Literal["accepting", "paused", "closed"]

_URL_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*:", re.IGNORECASE)
_ISO_OFFSET = re.compile(r"^\d{4}-\d{2}-\d{2}[Tt ]\d{2}:\d{2}.*(?:[Zz]|[+-]\d{2}:?\d{2})$")


def _no_nul(value: str | None) -> str | None:
    if value is not None and "\x00" in value:
        raise ValueError("Text must not contain a NUL character.")
    return value


class ApplyIn(BaseModel):
    note: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)] | None = None
    cv_id: UUID

    @field_validator("note")
    @classmethod
    def normalise_note(cls, value: str | None) -> str | None:
        return _no_nul(value) or None


class VersionIn(BaseModel):
    version: Annotated[StrictInt, Field(ge=1)]


class InterviewIn(BaseModel):
    at: AwareDatetime
    location: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    note: str | None = Field(default=None, max_length=500)

    @field_validator("at", mode="before")
    @classmethod
    def require_explicit_offset(cls, value):
        # Pydantic also accepts numeric epoch inputs; those don't carry the employer's offset.
        if not isinstance(value, datetime) and (not isinstance(value, str) or not _ISO_OFFSET.fullmatch(value)):
            raise ValueError("Use an ISO date and time with an explicit UTC offset.")
        return value

    @field_validator("location")
    @classmethod
    def validate_location(cls, value: str) -> str:
        _no_nul(value)
        if _URL_SCHEME.match(value) or value.startswith("//"):
            try:
                url = urlsplit(value)
                valid = (
                    url.scheme in ("http", "https") and url.hostname is not None
                    and "\\" not in value and not any(c.isspace() or ord(c) < 32 for c in value)
                )
                url.port  # Reject malformed ports.
            except ValueError:
                valid = False
            if not valid:
                raise ValueError("Use a place or an HTTP(S) URL.")
        return value

    @field_validator("note")
    @classmethod
    def validate_note(cls, value: str | None) -> str | None:
        return _no_nul(value)


class StageIn(VersionIn):
    stage: LiveStage
    interview: InterviewIn | None = None

    @model_validator(mode="before")
    @classmethod
    def ignore_unneeded_interview(cls, value):
        if isinstance(value, dict) and value.get("stage") != ApplicationStage.interview and "interview" in value:
            return value | {"interview": None}
        # Requiredness and future time are checked for real changes, after access/version/no-op checks.
        return value


class ApplicationBrief(BaseModel):
    id: int
    stage: ApplicationStage
    applied_at: UtcDatetime


class CvOut(BaseModel):
    file_name: str
    size_bytes: int


class SentCvOut(CvOut):
    copied_at: UtcDatetime


class InterviewOut(BaseModel):
    at: UtcDatetime
    location: str
    note: str | None


class ApplicationOpportunity(BaseModel):
    id: int
    title: str
    company: str
    state: OpportunityState


class ApplicationOut(ApplicationBrief):
    version: int
    stage_changed_at: UtcDatetime
    withdrawn_at: UtcDatetime | None
    note: str | None
    cv: CvOut
    interview: InterviewOut | None = None
    opportunity: ApplicationOpportunity

    @field_validator("interview", mode="before")
    @classmethod
    def hide_old_interview(cls, value, info: ValidationInfo):
        return value if info.data.get("stage") == ApplicationStage.interview else None


class ApplicationsOut(BaseModel):
    items: list[ApplicationOut]


class StageCounts(BaseModel):
    new: int = 0
    shortlisted: int = 0
    interview: int = 0
    offer: int = 0
    hired: int = 0
    rejected: int = 0
    withdrawn: int = 0


class ApplicantsSummaryOut(BaseModel):
    counts: StageCounts
    total: int


class _Applicant(BaseModel):
    id: int
    version: int
    stage: LiveStage
    full_name: str
    university: str
    degree: Degree
    major: str
    study_year: int | None
    graduated: bool
    city: City | None
    applied_at: UtcDatetime
    stage_changed_at: UtcDatetime
    match: MatchOut | None


class ApplicantItem(_Applicant):
    interview_at: UtcDatetime | None = None

    @field_validator("interview_at", mode="before")
    @classmethod
    def hide_old_interview(cls, value, info: ValidationInfo):
        return value if info.data.get("stage") == ApplicationStage.interview else None


class WithdrawnApplicant(BaseModel):
    id: int
    stage: Literal[ApplicationStage.withdrawn]
    full_name: str
    applied_at: UtcDatetime
    withdrawn_at: UtcDatetime


class ApplicantsOut(BaseModel):
    items: list[ApplicantItem | WithdrawnApplicant]
    next_cursor: str | None


class ApplicantOut(_Applicant):
    profile_id: int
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
    note: str | None
    interview: InterviewOut | None
    cv: SentCvOut
