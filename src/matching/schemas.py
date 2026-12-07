"""Student Matches response and the match object shared with opportunities."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from src.matching.match_out import MatchOut as MatchOut
from src.opportunities.schemas import OpportunityItem


class MatchItemOut(OpportunityItem):
    reason_text: str
    reason_source: Literal["ai", "skills"]
    rev: str


class MatchesOut(BaseModel):
    state: Literal["matched", "no_matches", "no_skills"]
    items: Annotated[list[MatchItemOut], Field(max_length=10)]
    sentences_pending: bool
