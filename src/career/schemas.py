"""Wire contracts for /api/student/career."""

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel, ConfigDict, Field, ValidationError

from src.career.models import CareerRunOutcome
from src.catalog.enums import City, VacancyField, VacancyType, WorkFormat
from src.cv import receive
from src.profile_analysis.schemas import WireDatetime
from src.vacancies.schemas import UtcDatetime

_BODY_LIMIT = 1024
EvidenceSource = Literal["answers", "project", "experience", "studies", "skill", "about"]


class MutationIn(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")

    account_id: int


class AnswersIn(MutationIn):
    expected_revision: int | None
    kinds: list[str]
    not_sure: bool


class RunIn(MutationIn):
    expected_made_at: WireDatetime | None
    answers_revision: int


async def read_mutation[T: MutationIn](request: Request, schema: type[T]) -> T:
    """Read the wire byte limit before parsing. The router releases its DB transaction first."""
    try:
        body = await receive.read_body(request, _BODY_LIMIT)
    except (receive.TooLarge, receive.ReceiveTimeout, receive.Disconnected):
        raise HTTPException(422, detail={"code": "malformed", "message": "Invalid career request body."}) from None
    try:
        return schema.model_validate_json(body)
    except ValidationError as exc:
        errors = [
            {"loc": ("body", *error["loc"]), "msg": error["msg"], "type": error["type"]}
            for error in exc.errors(include_url=False, include_context=False, include_input=False)
        ]
        raise RequestValidationError(errors) from None


class Kind(BaseModel):
    id: str
    label: str
    description: str
    icon: str


class Answers(BaseModel):
    kinds: list[str]
    not_sure: bool
    saved_at: UtcDatetime
    revision: int


class Evidence(BaseModel):
    source: EvidenceSource
    label: str
    quote: str
    kind: Literal["picked", "done", "related"]


class OpeningField(BaseModel):
    value: VacancyField
    label: str
    group: Literal["it", "non_it", "other"]


class Opening(BaseModel):
    id: int
    title: str
    company: str
    type: VacancyType
    work_format: WorkFormat
    city: City | None
    percent: int | None


class Openings(BaseModel):
    state: Literal["listed", "none_now"]
    field: OpeningField
    shared: bool
    all_link: bool
    items: Annotated[list[Opening], Field(max_length=3)]


class Direction(BaseModel):
    id: str
    name: str
    summary: str
    is_group: bool
    group: str | None
    worth_exploring: bool
    why: str | None
    evidence: Annotated[list[Evidence], Field(max_length=3)]
    openings: Openings


class Result(BaseModel):
    made_at: UtcDatetime
    stale: list[Literal["answers", "profile"]]
    empty: bool
    not_sure: bool
    directions: Annotated[list[Direction], Field(max_length=3)]


class Running(BaseModel):
    id: UUID
    started_at: UtcDatetime


class Last(BaseModel):
    id: UUID
    outcome: CareerRunOutcome
    finished_at: UtcDatetime


class Run(BaseModel):
    available: bool
    running: Running | None
    last: Last | None
    remaining: int
    resets_at: UtcDatetime | None


class Limits(BaseModel):
    daily_runs: Literal[5] = 5


class State(BaseModel):
    account_id: int
    kinds: list[Kind]
    answers: Answers | None
    prefill: list[str]
    result: Result | None
    run: Run
    limits: Limits
    now: datetime
