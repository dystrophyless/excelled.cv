"""Wire models for the private skills endpoints."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictInt

from src.student_skills.models import CvAnalysisOutcome


class AnalysisIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    account_id: StrictInt
    cv_id: UUID


class SaveSkillsIn(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    account_id: StrictInt
    skills_version: StrictInt
    suggestions_version: StrictInt
    skills: Annotated[list[Annotated[str, Field(max_length=200)]], Field(max_length=100)]
    keep_suggestions: bool = False


class CvOut(BaseModel):
    id: UUID
    file_name: str
    size_bytes: int
    uploaded_at: datetime


class RunningOut(BaseModel):
    id: UUID
    started_at: datetime
    sent_at: datetime | None


class LastOut(BaseModel):
    id: UUID
    cv_id: UUID
    outcome: CvAnalysisOutcome
    finished_at: datetime


class AnalysisOut(BaseModel):
    available: bool
    running: RunningOut | None
    last: LastOut | None
    remaining: int
    resets_at: datetime | None


class LimitsOut(BaseModel):
    max_skills: int
    max_length: int
    max_pages: int
    daily_analyses: int


class StateOut(BaseModel):
    account_id: int
    skills_version: int
    suggestions_version: int
    skills: list[str]
    suggestions: list[str]
    cv: CvOut | None
    analysis: AnalysisOut
    limits: LimitsOut
    now: datetime
