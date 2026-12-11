"""Saved profile analysis, run history and wording requests (008 data-model.md)."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import CHAR, CheckConstraint, DateTime, Enum, ForeignKey, Index, SmallInteger, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base
from src.profile_analysis.assets import RECOMMENDATION_LIMIT

CARD_COUNT_CHECKS = {
    "ck_profile_analyses_improvements_length": (
        f"jsonb_array_length(improvements) >= 1 AND jsonb_array_length(improvements) <= {RECOMMENDATION_LIMIT}"
    ),
    "ck_profile_analyses_hidden_length": f"jsonb_array_length(hidden) <= {RECOMMENDATION_LIMIT}",
    # An analysis with no strengths is valid (015 owner decision); the upgrade replaces the old 1..5 check.
    "ck_profile_analyses_strengths_length": "jsonb_array_length(strengths) <= 5",
}


class ProfileAnalysis(Base):
    __tablename__ = "profile_analyses"
    __table_args__ = (
        CheckConstraint("format = 2", name="ck_profile_analyses_format"),
        CheckConstraint("jsonb_array_length(notes) <= 3", name="ck_profile_analyses_notes_length"),
        *(CheckConstraint(condition, name=name) for name, condition in CARD_COUNT_CHECKS.items()),
    )

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    format: Mapped[int] = mapped_column(SmallInteger)
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    fingerprint: Mapped[str] = mapped_column(CHAR(64))
    # The application validates individual items (research R6).
    notes: Mapped[list[dict[str, str | None]]] = mapped_column(JSONB)
    strengths: Mapped[list[dict[str, str]]] = mapped_column(JSONB)
    improvements: Mapped[list[dict[str, str | None]]] = mapped_column(JSONB)
    hidden: Mapped[list[str]] = mapped_column(JSONB, server_default=text("'[]'::jsonb"))


class ProfileAnalysisOutcome(enum.StrEnum):
    done = "done"
    incomplete = "incomplete"
    unavailable = "unavailable"
    failed = "failed"


class ProfileAnalysisRun(Base):
    __tablename__ = "profile_analysis_runs"
    __table_args__ = (
        CheckConstraint("(finished_at IS NULL) = (outcome IS NULL)", name="ck_profile_analysis_runs_finished_outcome"),
        Index("ux_profile_analysis_runs_running", "profile_id", unique=True, postgresql_where=text("finished_at IS NULL")),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[ProfileAnalysisOutcome | None] = mapped_column(Enum(ProfileAnalysisOutcome, name="profile_analysis_outcome"))


class ProfileRefinementCall(Base):
    __tablename__ = "profile_refinement_calls"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
