from datetime import UTC, datetime

import pytest
from sqlalchemy import delete, func, inspect, select, text
from sqlalchemy.exc import IntegrityError

from src.applications.models import Application, ApplicationCv, ApplicationEmail, ApplicationStage
from src.cv.models import CvFormat
from src.database import async_engine
from src.profiles.models import StudentProfile
from src.scripts.create_tables import create_tables
from src.users.models import UserRole
from src.vacancies.models import Vacancy

NEW_TABLES = {"applications", "application_cvs", "application_emails"}


async def _tables():
    async with async_engine.connect() as connection:
        return dict((await connection.execute(text(
            "SELECT relname, pg_class.oid FROM pg_class JOIN pg_namespace ON relnamespace = pg_namespace.oid "
            "WHERE nspname = current_schema() AND relkind = 'r'"
        ))).all())


async def _legacy_rows():
    async with async_engine.connect() as connection:
        return (await connection.execute(text(
            "SELECT to_jsonb(p), p.xmin::text, to_jsonb(v), v.xmin::text FROM student_profiles p CROSS JOIN vacancies v"
        ))).all()


async def test_upgrade_creates_only_application_tables_and_is_idempotent(
    db, make_user, make_student_profile, make_vacancy,
):
    await make_student_profile(await make_user(email="student@example.test"))
    await make_vacancy(await make_user(email="employer@example.test", role=UserRole.employer))
    # make_vacancy refreshes the row in a new transaction, which would block the DDL.
    await db.commit()
    async with async_engine.begin() as connection:
        await connection.execute(text("SET LOCAL lock_timeout = '5s'"))
        # Reproduce the 011 schema with its existing rows.
        await connection.execute(text("DROP TABLE application_emails, application_cvs, applications"))
        await connection.execute(text("DROP TYPE application_stage"))
    legacy_tables = await _tables()
    legacy_rows = await _legacy_rows()
    assert len(legacy_rows) == 1

    await create_tables()
    upgraded_tables = await _tables()
    assert upgraded_tables.keys() - legacy_tables.keys() == NEW_TABLES
    assert {name: upgraded_tables[name] for name in legacy_tables} == legacy_tables
    assert await _legacy_rows() == legacy_rows

    async with async_engine.connect() as connection:
        indexes = await connection.run_sync(lambda conn: inspect(conn).get_indexes("application_emails"))
    assert sum("postgresql_where" in index["dialect_options"] for index in indexes) == 2
    await create_tables()
    assert await _tables() == upgraded_tables
    assert await _legacy_rows() == legacy_rows


async def test_application_restricts_vacancy_delete_and_cascades_from_profile(
    db, make_user, make_student_profile, make_vacancy,
):
    profile = await make_student_profile(await make_user(email="student@example.test"))
    vacancy = await make_vacancy(await make_user(email="employer@example.test", role=UserRole.employer))
    profile_id, vacancy_id = profile.id, vacancy.id
    now = datetime.now(UTC)
    entry = Application(profile_id=profile_id, vacancy_id=vacancy_id, applied_at=now, stage_changed_at=now)
    db.add(entry)
    await db.flush()
    assert (entry.stage, entry.version) == (ApplicationStage.new, 1)
    db.add_all([
        ApplicationCv(application_id=entry.id, file_name="test.pdf", format=CvFormat.pdf, content=b"%PDF",
                      size_bytes=4, copied_at=now),
        ApplicationEmail(application_id=entry.id, version=2, kind="offer", recipient="student@example.test",
                         content={"title": "Library Intern"}, created_at=now, next_attempt_at=now),
    ])
    await db.commit()
    with pytest.raises(IntegrityError) as error:
        await db.execute(delete(Vacancy).where(Vacancy.id == vacancy_id))
    assert error.value.orig.diag.constraint_name == "fk_applications_vacancy"
    await db.rollback()

    await db.execute(delete(StudentProfile).where(StudentProfile.id == profile_id))
    for model in (Application, ApplicationCv, ApplicationEmail):
        assert await db.scalar(select(func.count()).select_from(model)) == 0
    assert await db.scalar(select(Vacancy.id).where(Vacancy.id == vacancy_id)) == vacancy_id
    await db.execute(delete(Vacancy).where(Vacancy.id == vacancy_id))
    await db.commit()


async def test_live_uniqueness_and_interview_check(db, make_user, make_vacancy, make_student_profile):
    profile = await make_student_profile(await make_user(email="student@example.test"))
    vacancy = await make_vacancy(await make_user(email="employer@example.test", role=UserRole.employer))
    now = datetime.now(UTC)
    row = dict(profile_id=profile.id, vacancy_id=vacancy.id, applied_at=now, stage_changed_at=now)
    db.add_all([Application(**row), Application(**row, stage=ApplicationStage.withdrawn)])
    await db.commit()

    for stage, constraint in ((ApplicationStage.rejected, "uq_applications_live"),
                              (ApplicationStage.interview, "ck_applications_interview")):
        with pytest.raises(IntegrityError) as error:
            async with db.begin_nested():
                db.add(Application(**row, stage=stage))
                await db.flush()
        assert error.value.orig.diag.constraint_name == constraint
