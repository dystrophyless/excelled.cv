"""007 R10: the PDF constraint and DOCX deletion are one transactional upgrade."""

import uuid

import pytest
from sqlalchemy import event, text
from sqlalchemy.exc import ProgrammingError

from src.database import async_engine
from src.scripts.create_tables import upgrade_cv_pdf_only
from tests.cv.helpers import docx_bytes, pdf_bytes

HAS_CHECK = text(
    "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'student_cvs'::regclass "
    "AND conname = 'ck_student_cvs_pdf' AND contype = 'c')"
)


@pytest.fixture
async def legacy_cv_rows(make_user, make_student_profile):
    pdf_profile = await make_student_profile(await make_user(email="pdf@example.test"))
    docx_profile = await make_student_profile(await make_user(email="docx@example.test"))
    async with async_engine.begin() as conn:
        await conn.execute(text("ALTER TABLE student_cvs DROP CONSTRAINT ck_student_cvs_pdf"))
        for profile, fmt, data in [(pdf_profile, "pdf", pdf_bytes()), (docx_profile, "docx", docx_bytes())]:
            await conn.execute(
                text(
                    "INSERT INTO student_cvs (id, profile_id, file_name, format, size_bytes, content, uploaded_at) "
                    "VALUES (:id, :profile, :name, CAST(:fmt AS cv_format), :size, :data, now())"
                ),
                dict(id=uuid.uuid4(), profile=profile.id, name=f"invented.{fmt}", fmt=fmt, size=len(data), data=data),
            )
    try:
        yield
    finally:
        async with async_engine.begin() as conn:
            if not await conn.scalar(HAS_CHECK):
                await conn.execute(text("DELETE FROM student_cvs WHERE format = 'docx'"))
                await conn.execute(text("ALTER TABLE student_cvs ADD CONSTRAINT ck_student_cvs_pdf CHECK (format = 'pdf')"))


async def _kept_bytes(conn):
    pdf = await conn.scalar(text("SELECT record_send(c) FROM student_cvs c WHERE format = 'pdf'"))
    profiles = (await conn.scalars(text("SELECT record_send(p) FROM student_profiles p ORDER BY p.id"))).all()
    return pdf, profiles


async def test_upgrade_preserves_pdf_and_both_profiles_and_is_repeatable(legacy_cv_rows):
    async with async_engine.connect() as conn:
        before = await _kept_bytes(conn)
        assert before[0] is not None and len(before[1]) == 2
        assert not await conn.scalar(HAS_CHECK)
    assert await upgrade_cv_pdf_only() == 1
    assert await upgrade_cv_pdf_only() == 0
    async with async_engine.connect() as conn:
        assert await conn.scalar(HAS_CHECK)
        assert await conn.scalar(text("SELECT count(*) FROM student_cvs WHERE format = 'docx'")) == 0
        assert await _kept_bytes(conn) == before


async def test_a_fresh_schema_already_has_the_check():
    async with async_engine.connect() as conn:
        assert await conn.scalar(HAS_CHECK)
    assert await upgrade_cv_pdf_only() == 0


async def test_failing_ddl_rolls_back_the_docx_deletion(legacy_cv_rows):
    def fail_ddl(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith("ALTER TABLE student_cvs ADD CONSTRAINT"):
            return statement.replace("CHECK (format = 'pdf')", "CHECK (missing_column IS NULL)"), parameters
        return statement, parameters

    engine = async_engine.sync_engine
    event.listen(engine, "before_cursor_execute", fail_ddl, retval=True)
    try:
        with pytest.raises(ProgrammingError, match="missing_column"):
            await upgrade_cv_pdf_only()
    finally:
        event.remove(engine, "before_cursor_execute", fail_ddl)
    async with async_engine.connect() as conn:
        assert not await conn.scalar(HAS_CHECK)
        assert await conn.scalar(text("SELECT content FROM student_cvs WHERE format = 'docx'")) == docx_bytes()
