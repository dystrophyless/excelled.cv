"""Saved answers, recommendations and run history (013 data-model.md)."""

import enum
import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CHAR, CheckConstraint, DateTime, Enum, ForeignKey, Index, SmallInteger, Text, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base


class CareerAnswers(Base):
    __tablename__ = "career_answers"
    __table_args__ = (
        CheckConstraint(
            "(not_sure AND cardinality(kinds) = 0) OR (NOT not_sure AND cardinality(kinds) BETWEEN 1 AND 3)",
            name="ck_career_answers_kinds",
        ),
    )

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    kinds: Mapped[list[str]] = mapped_column(ARRAY(Text))
    not_sure: Mapped[bool]
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revision: Mapped[int] = mapped_column(server_default=text("1"))


class CareerResult(Base):
    __tablename__ = "career_results"
    __table_args__ = (
        CheckConstraint("jsonb_array_length(directions) <= 3", name="ck_career_results_directions_length"),
    )

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    made_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    catalogue_version: Mapped[int] = mapped_column(SmallInteger)
    profile_fp: Mapped[str] = mapped_column(CHAR(64))
    answers_fp: Mapped[str] = mapped_column(CHAR(64))
    not_sure: Mapped[bool]
    directions: Mapped[list[dict[str, Any]]] = mapped_column(JSONB(none_as_null=True))


class CareerRunOutcome(enum.StrEnum):
    done = "done"
    unavailable = "unavailable"
    failed = "failed"


class CareerRun(Base):
    __tablename__ = "career_runs"
    __table_args__ = (
        CheckConstraint("(finished_at IS NULL) = (outcome IS NULL)", name="ck_career_runs_finished_outcome"),
        Index("ux_career_runs_running", "profile_id", unique=True, postgresql_where=text("finished_at IS NULL")),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[CareerRunOutcome | None] = mapped_column(Enum(CareerRunOutcome, name="career_run_outcome"))
