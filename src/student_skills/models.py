"""Student-owned skills and CV analysis history (007 data-model.md)."""

import enum
import uuid
from datetime import datetime

from sqlalchemy import CheckConstraint, DateTime, Enum, ForeignKey, Index, SmallInteger, String, text
from sqlalchemy.orm import Mapped, mapped_column

from src.database import Base


class StudentSkill(Base):
    __tablename__ = "student_skills"
    __table_args__ = (CheckConstraint("position BETWEEN 0 AND 99", name="ck_student_skills_position"),)

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(80), primary_key=True)  # skill_key(name)
    name: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(SmallInteger)


class StudentSkillSuggestion(Base):
    __tablename__ = "student_skill_suggestions"
    __table_args__ = (CheckConstraint("position BETWEEN 0 AND 49", name="ck_student_skill_suggestions_position"),)

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    key: Mapped[str] = mapped_column(String(80), primary_key=True)  # skill_key(name)
    name: Mapped[str] = mapped_column(String(40))
    position: Mapped[int] = mapped_column(SmallInteger)
    cv_id: Mapped[uuid.UUID]


class StudentSkillState(Base):
    __tablename__ = "student_skill_states"

    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), primary_key=True)
    skills_version: Mapped[int] = mapped_column(server_default="1")
    suggestions_version: Mapped[int] = mapped_column(server_default="1")


class CvAnalysisOutcome(enum.StrEnum):
    found = "found"
    nothing_found = "nothing_found"
    protected = "protected"
    unreadable = "unreadable"
    too_long = "too_long"
    cv_changed = "cv_changed"
    unavailable = "unavailable"
    failed = "failed"


class CvAnalysis(Base):
    __tablename__ = "cv_analyses"
    __table_args__ = (
        CheckConstraint("(finished_at IS NULL) = (outcome IS NULL)", name="ck_cv_analyses_finished_outcome"),
        Index("ux_cv_analyses_running", "profile_id", unique=True, postgresql_where=text("finished_at IS NULL")),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"), index=True)
    cv_id: Mapped[uuid.UUID]
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    outcome: Mapped[CvAnalysisOutcome | None] = mapped_column(Enum(CvAnalysisOutcome, name="cv_analysis_outcome"))
