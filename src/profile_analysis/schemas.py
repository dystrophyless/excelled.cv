"""Wire schemas for the student profile analysis API."""

from datetime import UTC, datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, field_serializer, model_validator

from src.catalog.enums import VacancyField
from src.profile_analysis.advisor import Dimension, Placement, Template, edit_placement
from src.profile_analysis.assets import ANALYSIS_SCHEMA, RECOMMENDATION_LIMIT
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
    ids: list[str] = Field(max_length=RECOMMENDATION_LIMIT)


class NoteOut(BaseModel):
    field: VacancyField
    assessment: str | None = Field(
        default=None, max_length=ANALYSIS_SCHEMA['$defs']['field_note']['properties']['assessment']['maxLength'],
    )
    shown: str | None = Field(default=None, max_length=120)
    missing: str | None = Field(default=None, max_length=120)


class StrengthOut(BaseModel):
    title: str = Field(max_length=80)
    evidence: str = Field(max_length=220)


class RefinementQuestionOut(BaseModel):
    question: str
    dimension: Dimension
    options: list[str]


class RefinementOut(BaseModel):
    topic: str | None
    original_text: str | None
    placement: Placement | None = None
    questions: list[RefinementQuestionOut]


class ImprovementOut(BaseModel):
    @model_validator(mode='before')
    @classmethod
    def _refinement_placement(cls, value):
        if isinstance(value, dict) and isinstance(value.get('refinement'), dict):
            kind = (value.get('edit_target') or {}).get('kind')
            placement = edit_placement(kind)
            refinement = value['refinement'] | {'placement': placement}
            if placement:
                refinement['original_text'] = None
            return value | {'refinement': refinement}
        return value

    id: str
    kind: Literal['skill', 'profile']
    section: Literal['about', 'projects', 'experience', 'languages', 'studies', 'looking_for'] | None
    skill: str | None = Field(max_length=40)
    priority: Literal['high', 'medium', 'low']
    category: str | None
    title: str = Field(max_length=80)
    evidence: str | None = Field(max_length=220)
    issue: None = None
    reason: str = Field(max_length=220)
    action: str | None = Field(max_length=260)
    example: str | None = Field(max_length=360)

    template: Template | None
    refinement: RefinementOut | None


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


class RefinementAllowanceOut(BaseModel):
    remaining: int
    resets_at: datetime | None


class LimitsOut(BaseModel):
    min_skills: int
    min_projects: int
    daily_analyses: int
    daily_refinements: int


class StateOut(BaseModel):
    account_id: int
    complete: bool
    skills_count: int
    projects_count: int
    experiences_count: int
    has_saved: bool
    fields: list[VacancyField]
    analysis: AnalysisOut | None
    run: RunOut
    refinements: RefinementAllowanceOut
    limits: LimitsOut
    now: datetime

    @field_serializer('now', when_used='json')
    def serialize_now(self, value: datetime) -> str:
        return value.astimezone(UTC).isoformat(timespec='microseconds').replace('+00:00', 'Z')
