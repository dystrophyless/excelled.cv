"""Versioned per-pair match sentences and their run history (010 data-model.md)."""

import enum
import uuid
from datetime import datetime
from typing import TypedDict

from sqlalchemy import CheckConstraint, DateTime, Enum, ForeignKey, Index, SmallInteger, String, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.matching.grounding import Evidence


class MatchRunOutcome(enum.StrEnum):
    written = "written"
    failed = "failed"
    timed_out = "timed_out"


class MatchReasonStatus(enum.StrEnum):
    running = "running"
    ready = "ready"
    failed = "failed"
    unavailable = "unavailable"
    none = "none"


class ClaimedPair(TypedDict):
    vacancy_id: int
    profile_version: int
    skills_version: int
    vacancy_version: int


# In strict mode arrays aren't unwrapped: each entry must itself be an object with integer markers.
_VALID_PAIR = " && ".join(
    f'@.{key}.type() == "number" && @.{key} == @.{key}.floor()' for key in ClaimedPair.__annotations__
)


class MatchRun(Base):
    __tablename__ = "match_runs"
    __table_args__ = (
        CheckConstraint("(finished_at IS NULL) = (outcome IS NULL)", name="ck_match_runs_finished_outcome"),
        CheckConstraint("deadline_at = started_at + interval '150 seconds'", name="ck_match_runs_deadline"),
        CheckConstraint(
            "CASE WHEN jsonb_typeof(pairs) = 'array' THEN jsonb_array_length(pairs) BETWEEN 1 AND 10 "
            "AND jsonb_array_length(pairs) = jsonb_array_length(jsonb_path_query_array(pairs, "
            f"'strict $[*] ? (@.type() == \"object\" && {_VALID_PAIR})', '{{}}', true)) ELSE false END",
            name="ck_match_runs_pairs",
        ),
        Index("ux_match_runs_running", "profile_id", unique=True, postgresql_where=text("finished_at IS NULL")),
        Index("ix_match_runs_profile_started", "profile_id", "started_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[MatchRunOutcome | None] = mapped_column(Enum(MatchRunOutcome, name="match_run_outcome"))
    pairs: Mapped[list[ClaimedPair]] = mapped_column(JSONB)


EVIDENCE_CHECK_NAME = "ck_match_reasons_bridge_evidence"


def _support_check(side: str) -> str:
    support = f"(evidence -> '{side}')"
    return (
        f"CASE WHEN jsonb_typeof({support}) = 'object' THEN "
        f"jsonb_typeof({support} -> 'source_id') = 'string' AND "
        f"jsonb_typeof({support} -> 'field') = 'string' AND "
        f"({support} -> 'quote' IS NULL OR jsonb_typeof({support} -> 'quote') = 'string') AND "
        f"{support} - ARRAY['source_id', 'field', 'quote'] = '{{}}'::jsonb ELSE false END"
    )


EVIDENCE_CHECK = (
    "CASE WHEN evidence IS NULL THEN true WHEN jsonb_typeof(evidence) = 'object' THEN "
    "COALESCE(evidence - ARRAY['student', 'opportunity'] = '{}'::jsonb AND "
    f"({_support_check('student')}) AND ({_support_check('opportunity')}), false) ELSE false END"
)


class MatchReason(Base):
    __tablename__ = "match_reasons"
    __table_args__ = (
        CheckConstraint("(status = 'ready') = (reason IS NOT NULL)", name="ck_match_reasons_ready"),
        CheckConstraint("attempts BETWEEN 0 AND 3", name="ck_match_reasons_attempts"),
        CheckConstraint("(status = 'running') = (run_id IS NOT NULL)", name="ck_match_reasons_running"),
        CheckConstraint(EVIDENCE_CHECK, name=EVIDENCE_CHECK_NAME),
    )

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    vacancy_id: Mapped[int] = mapped_column(
        ForeignKey("vacancies.id", ondelete="CASCADE"), primary_key=True, index=True,
    )
    status: Mapped[MatchReasonStatus] = mapped_column(Enum(MatchReasonStatus, name="match_reason_status"))
    run_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("match_runs.id"))
    reason: Mapped[str | None] = mapped_column(String(200))
    evidence: Mapped[Evidence | None] = mapped_column(JSONB(none_as_null=True))
    profile_version: Mapped[int]
    skills_version: Mapped[int]
    vacancy_version: Mapped[int]
    attempts: Mapped[int] = mapped_column(SmallInteger, server_default="0")
    retry_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    written_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
