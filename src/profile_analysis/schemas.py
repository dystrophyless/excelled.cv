"""Wire schemas for the student profile analysis API."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, field_serializer

from src.catalog.enums import VacancyField
from src.profile_analysis.models import ProfileAnalysisOutcome


def _datetime_string(value: object) -> object:
    # JSON datetimes are ISO strings, not epoch numbers (including numbers in strings).
    if not isinstance(value, str) or len(value) < 16 or value[4:5] != '-' or value[7:8] != '-':
        raise ValueError('expected an ISO datetime')
    return value


WireDatetime = Annotated[AwareDatetime, Field(strict=False), BeforeValidator(_datetime_string)]


class MutationIn(BaseModel):
    model_config = ConfigDict(strict=True, extra='forbid')

    account_id: int


class StartIn(MutationIn):
    expected_made_at: WireDatetime | None
    auto: bool = False


class HiddenIn(MutationIn):
    made_at: WireDatetime
    ids: list[str] = Field(max_length=5)


class NoteOut(BaseModel):
    field: VacancyField
    shown: str | None
    missing: str | None


class StrengthOut(BaseModel):
    title: str
    reason: str


class ImprovementOut(StrengthOut):
    id: str
    kind: Literal['skill', 'profile']
    section: Literal['about', 'projects', 'languages', 'studies', 'looking_for'] | None
    skill: str | None


class AnalysisOut(BaseModel):
    made_at: datetime
    out_of_date: bool
    notes: list[NoteOut]
    strengths: list[StrengthOut]
    improvements: list[ImprovementOut]
    hidden: list[str]


class RunningOut(BaseModel):
    id: UUID
    started_at: datetime
    sent_at: datetime | None


class LastOut(BaseModel):
    id: UUID
    outcome: ProfileAnalysisOutcome
    finished_at: datetime


class RunOut(BaseModel):
    available: bool
    running: RunningOut | None
    last: LastOut | None
    remaining: int
    resets_at: datetime | None


class LimitsOut(BaseModel):
    min_skills: int
    min_projects: int
    daily_analyses: int


class StateOut(BaseModel):
    account_id: int
    complete: bool
    skills_count: int
    projects_count: int
    has_saved: bool
    fields: list[VacancyField]
    analysis: AnalysisOut | None
    run: RunOut
    limits: LimitsOut
    now: datetime

    @field_serializer('now', when_used='json')
    def serialize_now(self, value: datetime) -> str:
        return value.astimezone(UTC).isoformat(timespec='microseconds').replace('+00:00', 'Z')
