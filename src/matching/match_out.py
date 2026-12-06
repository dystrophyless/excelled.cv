"""The match object shared by the catalogue, details and Matches."""

from typing import Annotated, Literal

from pydantic import BaseModel, Field

from src.matching.score import Score, SkillSplit


class MatchOut(BaseModel):
    status: Literal["scored", "not_enough_data", "no_skills"]
    percent: Annotated[int, Field(ge=0, le=100)] | None = None
    field_match: bool | None = None
    required: SkillSplit | None = None
    nice: SkillSplit | None = None
    reason: Annotated[str, Field(max_length=200)] | None = None

    @classmethod
    def from_score(cls, score: Score | None, *, has_skills: bool, field_match: bool) -> "MatchOut":
        if not has_skills:
            return cls(status="no_skills")
        if score is None:
            return cls(status="not_enough_data", field_match=field_match)
        return cls(
            status="scored", percent=score.percent, field_match=score.field_match,
            required=score.required, nice=score.nice,
        )
