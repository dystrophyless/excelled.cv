import argparse
import asyncio
import re
import selectors
import sys

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncEngine

from src.applications import models as application_models  # noqa: F401
from src.auth import models as auth_models  # noqa: F401
from src.auth.models import (
    PasswordResetRequest,
    PendingUser,
    Session,
    SignInThrottle,
)
from src.career import models as career_models  # noqa: F401
from src.catalog.enums import FIELD_GROUPS
from src.cv import models as cv_models  # noqa: F401
from src.database import Base, async_engine
from src.matching.models import EVIDENCE_CHECK, EVIDENCE_CHECK_NAME
from src.profile_analysis import models as profile_analysis_models  # noqa: F401
from src.profiles import models as profile_models  # noqa: F401
from src.skills import models as skill_models  # noqa: F401
from src.student_skills import models as student_skill_models  # noqa: F401
from src.users import models as user_models  # noqa: F401
from src.vacancies import models as vacancy_models  # noqa: F401
from src.vacancies.models import SALARY_CHECKS, SALARY_MAX
from src.users.models import User

AUTH_TABLES = [
    User.__table__,
    PendingUser.__table__,
    PasswordResetRequest.__table__,
    Session.__table__,
    SignInThrottle.__table__,
]


async def create_tables(*, reset_auth: bool = False) -> None:
    async with async_engine.begin() as connection:
        if reset_auth:
            # No migration tool yet (research R8): auth tables hold development data only.
            await connection.run_sync(
                lambda sync_connection: Base.metadata.drop_all(
                    sync_connection,
                    tables=AUTH_TABLES,
                )
            )
            await connection.execute(text("DROP TYPE IF EXISTS user_role"))

        await connection.run_sync(Base.metadata.create_all)
        await upgrade_match_reason_evidence(connection)
        await upgrade_student_visibility(connection)

    deleted_docx = await upgrade_cv_pdf_only()
    print(f"CV PDF upgrade: deleted {deleted_docx} DOCX rows")
    await refine_vacancy_fields()
    await add_non_it_fields()
    await add_research_type()
    for vacancy_id, old_text in await upgrade_salary():
        print(f"vacancy {vacancy_id}: salary text {old_text!a} was not converted and stays in the old column")
    await widen_student_project_description()
    await widen_student_skills_position()
    await upgrade_profile_analysis_v2()
    await widen_profile_analysis_card_checks()
    await async_engine.dispose()


async def upgrade_student_visibility(connection: AsyncConnection) -> None:
    """011: Existing students stay untold and unavailable to employers until they answer the notice."""
    await connection.execute(text(
        "ALTER TABLE student_profiles "
        "ADD COLUMN IF NOT EXISTS visible_to_employers boolean NOT NULL DEFAULT true, "
        "ADD COLUMN IF NOT EXISTS visibility_changed_at timestamptz, "
        "ADD COLUMN IF NOT EXISTS visibility_told_at timestamptz"
    ))


async def upgrade_match_reason_evidence(connection: AsyncConnection) -> None:
    """010: Upgrade the enum and invalidate cached sentences from older evidence contracts."""
    existing_check = text(
        "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'match_reasons'::regclass "
        "AND conname = :name AND contype = 'c')"
    )
    if await connection.scalar(existing_check, {"name": EVIDENCE_CHECK_NAME}):
        return
    await connection.execute(text("LOCK TABLE match_reasons IN ACCESS EXCLUSIVE MODE"))
    if await connection.scalar(existing_check, {"name": EVIDENCE_CHECK_NAME}):
        return
    await connection.execute(text("ALTER TYPE match_reason_status ADD VALUE IF NOT EXISTS 'none'"))
    await connection.execute(text(f"DELETE FROM match_reasons WHERE NOT ({EVIDENCE_CHECK})"))
    await connection.execute(text("ALTER TABLE match_reasons DROP CONSTRAINT IF EXISTS ck_match_reasons_evidence"))
    await connection.execute(text("ALTER TABLE match_reasons DROP CONSTRAINT IF EXISTS ck_match_reasons_evidence_sources"))
    await connection.execute(text("ALTER TABLE match_reasons DROP CONSTRAINT IF EXISTS ck_match_reasons_evidence_fields"))
    await connection.execute(text(f"ALTER TABLE match_reasons ADD CONSTRAINT {EVIDENCE_CHECK_NAME} CHECK ({EVIDENCE_CHECK})"))


async def widen_student_project_description() -> None:
    """008: widen the legacy student project column without changing any values."""
    async with async_engine.begin() as connection:
        length = await connection.scalar(
            text(
                "SELECT character_maximum_length FROM information_schema.columns "
                "WHERE table_schema = current_schema() AND table_name = 'student_projects' AND column_name = 'description'"
            )
        )
        if length is not None and length < 1500:
            await connection.execute(text("ALTER TABLE student_projects ALTER COLUMN description TYPE varchar(1500)"))


async def widen_student_skills_position() -> None:
    """007: allow positions 0 through 99 without changing existing skills."""
    async with async_engine.begin() as connection:
        # Take the ALTER TABLE lock up front to serialize the check and replacement.
        await connection.execute(text("LOCK TABLE student_skills IN ACCESS EXCLUSIVE MODE"))
        definition = await connection.scalar(text(
            "SELECT pg_get_constraintdef(oid, true) FROM pg_constraint "
            "WHERE conrelid = 'student_skills'::regclass AND conname = 'ck_student_skills_position' AND contype = 'c'"
        ))
        # PostgreSQL deparses BETWEEN as two comparisons and may quote the column name.
        if definition is None or definition.replace('"', '') != "CHECK (position >= 0 AND position <= 99)":
            await connection.execute(text(
                "ALTER TABLE student_skills DROP CONSTRAINT IF EXISTS ck_student_skills_position, "
                "ADD CONSTRAINT ck_student_skills_position CHECK (position BETWEEN 0 AND 99)"
            ))


async def widen_profile_analysis_card_checks() -> None:
    """008: allow the advisor's full card budget without changing existing analyses."""
    async with async_engine.begin() as connection:
        await connection.execute(text("LOCK TABLE profile_analyses IN ACCESS EXCLUSIVE MODE"))
        for name, condition in profile_analysis_models.CARD_COUNT_CHECKS.items():
            definition = await connection.scalar(text(
                "SELECT pg_get_constraintdef(oid, true) FROM pg_constraint "
                "WHERE conrelid = 'profile_analyses'::regclass AND conname = :name AND contype = 'c'"
            ), {"name": name})
            if definition != f"CHECK ({condition})":
                await connection.execute(text(
                    f"ALTER TABLE profile_analyses DROP CONSTRAINT IF EXISTS {name}, "
                    f"ADD CONSTRAINT {name} CHECK ({condition})"
                ))


async def upgrade_profile_analysis_v2() -> None:
    """008: discard pre-release v1 analyses, preserving the run history and quota."""
    async with async_engine.begin() as connection:
        # Serialize the check and upgrade, and prevent v1 writes between DELETE and ALTER.
        await connection.execute(text("LOCK TABLE profile_analyses IN ACCESS EXCLUSIVE MODE"))
        has_format = await connection.scalar(text(
            "SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = 'profile_analyses'::regclass "
            "AND attname = 'format' AND NOT attisdropped)"
        ))
        if not has_format:
            await connection.execute(text("DELETE FROM profile_analyses"))
            await connection.execute(text(
                "ALTER TABLE profile_analyses ADD COLUMN format smallint NOT NULL, "
                "ADD CONSTRAINT ck_profile_analyses_format CHECK (format = 2)"
            ))


async def upgrade_cv_pdf_only() -> int:
    """007 (research R10): replace legacy DOCX support with a PDF-only check, atomically."""
    async with async_engine.begin() as connection:
        await connection.execute(text("LOCK TABLE student_cvs IN EXCLUSIVE MODE"))
        deleted = await connection.execute(text("DELETE FROM student_cvs WHERE format = 'docx'"))
        has_check = await connection.scalar(
            text(
                "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'student_cvs'::regclass "
                "AND conname = 'ck_student_cvs_pdf' AND contype = 'c')"
            )
        )
        if not has_check:
            await connection.execute(
                text("ALTER TABLE student_cvs ADD CONSTRAINT ck_student_cvs_pdf CHECK (format = 'pdf')")
            )
    return deleted.rowcount


NEW_FIELD_LABELS = ("data_analytics", "data_science", "data_engineering", "security")


async def refine_vacancy_fields() -> None:
    """003: `data` was split. Adds the new enum labels to an existing database and moves old rows to data_analytics.

    Idempotent. `ALTER TYPE … ADD VALUE` cannot run inside a transaction block, hence AUTOCOMMIT.
    """
    async with async_engine.connect() as connection:
        connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
        for label in NEW_FIELD_LABELS:
            await connection.execute(text(f"ALTER TYPE vacancy_field ADD VALUE IF NOT EXISTS '{label}'"))
        await connection.execute(text("UPDATE vacancies SET field = 'data_analytics' WHERE field = 'data'"))


async def add_non_it_fields(*, engine: AsyncEngine | None = None) -> None:
    """014: add the non-IT vacancy field labels without changing existing rows."""
    if engine is None:
        engine = async_engine
    async with engine.connect() as connection:
        connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
        for field, group in FIELD_GROUPS.items():
            if group == "non_it":
                await connection.execute(text(f"ALTER TYPE vacancy_field ADD VALUE IF NOT EXISTS '{field.value}'"))


async def add_research_type() -> None:
    """004: the `research` vacancy type on an existing database. Idempotent; no row changes."""
    async with async_engine.connect() as connection:
        connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
        await connection.execute(text("ALTER TYPE vacancy_type ADD VALUE IF NOT EXISTS 'research'"))


_SALARY_NOISE = re.compile(r"/\s*month|KZT|тг\.?|₸|\s", re.IGNORECASE)
_SALARY_AMOUNT = re.compile(r"\d{1,9}")


def plain_amount(old_text: str) -> int | None:
    """The amount in an old salary text such as "200 000 ₸ / month", or None when it is anything else."""
    digits = _SALARY_NOISE.sub("", old_text)
    if _SALARY_AMOUNT.fullmatch(digits) and 1 <= int(digits) <= SALARY_MAX:
        return int(digits)
    return None


async def upgrade_salary() -> list[tuple[int, str]]:
    """004 (research R12): the `currency` type, the amount columns and their checks; converts old text salaries.

    A plain amount goes to both amounts (tenge) and the text is cleared, so a second run cannot bring back a salary
    the employer removed. Other texts stay in the old, no longer mapped `salary` column; they are returned as
    (vacancy id, text). A database created after 0.5.0 has no such column. Idempotent; AUTOCOMMIT like the steps above.
    """
    async with async_engine.connect() as connection:
        connection = await connection.execution_options(isolation_level="AUTOCOMMIT")
        await connection.execute(
            text(
                "DO $$ BEGIN CREATE TYPE currency AS ENUM ('KZT', 'USD', 'EUR', 'RUB'); "
                "EXCEPTION WHEN duplicate_object THEN NULL; END $$"
            )
        )
        await connection.execute(text("ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS salary_min integer"))
        await connection.execute(text("ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS salary_max integer"))
        await connection.execute(
            text("ALTER TABLE vacancies ADD COLUMN IF NOT EXISTS salary_currency currency NOT NULL DEFAULT 'KZT'")
        )
        existing = set(
            (await connection.execute(text("SELECT conname FROM pg_constraint WHERE conrelid = 'vacancies'::regclass")))
            .scalars()
            .all()
        )
        for name, condition in SALARY_CHECKS.items():
            if name not in existing:
                await connection.execute(text(f"ALTER TABLE vacancies ADD CONSTRAINT {name} CHECK ({condition})"))

        has_text = await connection.scalar(
            text(
                "SELECT EXISTS (SELECT 1 FROM information_schema.columns "
                "WHERE table_schema = current_schema() AND table_name = 'vacancies' AND column_name = 'salary')"
            )
        )
        if not has_text:
            return []

        rows = (
            await connection.execute(
                text(
                    "SELECT id, salary FROM vacancies "
                    "WHERE salary IS NOT NULL AND salary_min IS NULL AND salary_max IS NULL ORDER BY id"
                )
            )
        ).all()
        unconverted = []
        for vacancy_id, old_text in rows:
            amount = plain_amount(old_text)
            if amount is None:
                unconverted.append((vacancy_id, old_text))
                continue
            await connection.execute(
                text(
                    "UPDATE vacancies SET salary_min = :amount, salary_max = :amount, salary_currency = 'KZT', "
                    "salary = NULL WHERE id = :id"
                ),
                {"amount": amount, "id": vacancy_id},
            )
        return unconverted


def main() -> None:
    parser = argparse.ArgumentParser(description="Create the database tables.")
    parser.add_argument(
        "--reset-auth",
        action="store_true",
        help="drop and recreate users, pending_users, password_reset_requests, sessions, sign_in_throttles",
    )
    args = parser.parse_args()

    if sys.platform == "win32":
        asyncio.run(
            create_tables(reset_auth=args.reset_auth),
            loop_factory=lambda: asyncio.SelectorEventLoop(selectors.SelectSelector()),
        )
    else:
        asyncio.run(create_tables(reset_auth=args.reset_auth))


if __name__ == "__main__":
    main()
