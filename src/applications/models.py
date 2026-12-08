"""Applications, immutable sent CV copies, and the status-email outbox (012 data model)."""

import enum
from datetime import datetime
from uuid import UUID

from sqlalchemy import BigInteger, CheckConstraint, DateTime, Enum, ForeignKey, Index, LargeBinary, String, Text
from sqlalchemy import UniqueConstraint, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, deferred, mapped_column

from src.cv.models import MAX_BYTES, CvFormat
from src.database import Base


class ApplicationStage(enum.StrEnum):
    new = "new"
    shortlisted = "shortlisted"
    interview = "interview"
    offer = "offer"
    hired = "hired"
    rejected = "rejected"
    withdrawn = "withdrawn"


application_stage_enum = Enum(ApplicationStage, name="application_stage")


class Application(Base):
    __tablename__ = "applications"
    __table_args__ = (
        Index("uq_applications_live", "profile_id", "vacancy_id", unique=True,
              postgresql_where=text("stage <> 'withdrawn'")),
        Index("ix_applications_vacancy_stage_applied", "vacancy_id", "stage", text("applied_at DESC"), text("id DESC")),
        Index("ix_applications_profile_applied", "profile_id", text("applied_at DESC"), text("id DESC")),
        CheckConstraint("stage <> 'interview' OR (interview_at IS NOT NULL AND interview_location IS NOT NULL)",
                        name="ck_applications_interview"),
        # PostgreSQL text and varchar already reject NUL.
        CheckConstraint("char_length(note) <= 500 AND note !~ '^[[:space:]]|[[:space:]]$'",
                        name="ck_applications_note"),
        CheckConstraint("interview_location <> '' AND interview_location !~ '^[[:space:]]|[[:space:]]$'",
                        name="ck_applications_interview_location"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    profile_id: Mapped[int] = mapped_column(ForeignKey("student_profiles.id", ondelete="CASCADE"))
    vacancy_id: Mapped[int] = mapped_column(ForeignKey("vacancies.id", name="fk_applications_vacancy", ondelete="RESTRICT"))
    stage: Mapped[ApplicationStage] = mapped_column(application_stage_enum, server_default=ApplicationStage.new.value)
    note: Mapped[str | None] = mapped_column(Text)
    applied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    stage_changed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    withdrawn_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    withdrawn_from: Mapped[ApplicationStage | None] = mapped_column(application_stage_enum)
    interview_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    interview_location: Mapped[str | None] = mapped_column(String(300))
    interview_note: Mapped[str | None] = mapped_column(String(500))
    version: Mapped[int] = mapped_column(server_default="1")


class ApplicationCv(Base):
    __tablename__ = "application_cvs"
    __table_args__ = (
        CheckConstraint("format = 'pdf'", name="ck_application_cvs_pdf"),
        CheckConstraint(f"size_bytes BETWEEN 1 AND {MAX_BYTES}", name="ck_application_cvs_size"),
        CheckConstraint("octet_length(content) = size_bytes", name="ck_application_cvs_content_size"),
    )

    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"), primary_key=True)
    file_name: Mapped[str] = mapped_column(String(150))
    format: Mapped[CvFormat] = mapped_column(Enum(CvFormat, name="cv_format"))
    size_bytes: Mapped[int]
    content: Mapped[bytes] = deferred(mapped_column(LargeBinary), raiseload=True)
    copied_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


_OPEN_EMAIL = text("sent_at IS NULL AND failed_at IS NULL")


class ApplicationEmail(Base):
    __tablename__ = "application_emails"
    __table_args__ = (
        UniqueConstraint("application_id", "version", name="uq_application_emails_version"),
        Index("ix_application_emails_open_order", "application_id", "id", postgresql_where=_OPEN_EMAIL),
        Index("ix_application_emails_open_due", "next_attempt_at", postgresql_where=_OPEN_EMAIL),
        CheckConstraint("kind IN ('interview', 'interview_updated', 'offer', 'hired', 'rejected')",
                        name="ck_application_emails_kind"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    application_id: Mapped[int] = mapped_column(ForeignKey("applications.id", ondelete="CASCADE"))
    version: Mapped[int]
    kind: Mapped[str] = mapped_column(String(20))
    recipient: Mapped[str | None] = mapped_column(String(320))
    content: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(server_default="0")
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claim_token: Mapped[UUID | None]
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
