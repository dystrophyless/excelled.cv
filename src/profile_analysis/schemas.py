"""Wire schemas for the student profile analysis API."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, field_serializer, model_validator

from src.catalog.enums import VacancyField
from src.profile_analysis.answer import ACTION_LIMIT, DETAIL_LIMIT, EXAMPLE_LIMIT, NOTE_LIMIT, TITLE_LIMIT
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
    shown: str | None = Field(max_length=NOTE_LIMIT)
    missing: str | None = Field(max_length=NOTE_LIMIT)


class StrengthOut(BaseModel):
    title: str = Field(max_length=TITLE_LIMIT)
    evidence: str = Field(max_length=DETAIL_LIMIT)

    @model_validator(mode='before')
    @classmethod
    def read_legacy_strength(cls, value: object) -> object:
        if isinstance(value, dict) and 'evidence' not in value and 'reason' in value:
            return value | {'evidence': value['reason']}
        return value


class ImprovementOut(BaseModel):
    id: str
    kind: Literal['skill', 'profile']
    section: Literal['about', 'projects', 'languages', 'studies', 'looking_for'] | None
    skill: str | None = Field(max_length=40)
    priority: Literal['high', 'medium', 'low'] | None
    title: str = Field(max_length=TITLE_LIMIT)
    evidence: str | None = Field(max_length=DETAIL_LIMIT)
    issue: str | None = Field(max_length=DETAIL_LIMIT)
    reason: str = Field(max_length=DETAIL_LIMIT)
    action: str | None = Field(max_length=ACTION_LIMIT)
    example: str | None = Field(max_length=EXAMPLE_LIMIT)

    @model_validator(mode='before')
    @classmethod
    def read_legacy_step(cls, value: object) -> object:
        new_fields = ('priority', 'evidence', 'issue', 'action', 'example')
        if isinstance(value, dict) and 'reason' in value and all(key not in value for key in new_fields):
            return value | dict.fromkeys(new_fields)
        return value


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
