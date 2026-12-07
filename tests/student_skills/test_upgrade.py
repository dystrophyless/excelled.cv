"""007 FR-016: existing databases must allow all 100 skill positions."""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from src.database import async_engine
from src.scripts.create_tables import widen_student_skills_position

POSITION_CHECK_OID = text(
    "SELECT oid FROM pg_constraint WHERE conrelid = 'student_skills'::regclass "
    "AND conname = 'ck_student_skills_position' AND contype = 'c'"
)
INSERT_SKILL = text(
    "INSERT INTO student_skills (profile_id, key, name, position) VALUES (:profile_id, :key, :name, :position)"
)


@pytest.fixture
async def legacy_skill(make_user, make_student_profile):
    profile = await make_student_profile(await make_user())
    async with async_engine.begin() as conn:
        await conn.execute(text(
            "ALTER TABLE student_skills DROP CONSTRAINT ck_student_skills_position, "
            "ADD CONSTRAINT ck_student_skills_position CHECK (position BETWEEN 0 AND 29)"
        ))
        await conn.execute(INSERT_SKILL, dict(profile_id=profile.id, key="python", name="Python", position=29))
    try:
        yield profile.id
    finally:
        async with async_engine.begin() as conn:
            await conn.execute(text("DELETE FROM student_skills WHERE profile_id = :id"), {"id": profile.id})
            await conn.execute(text(
                "ALTER TABLE student_skills DROP CONSTRAINT ck_student_skills_position, "
                "ADD CONSTRAINT ck_student_skills_position CHECK (position BETWEEN 0 AND 99)"
            ))


async def test_upgrade_widens_skill_positions_and_is_repeatable(legacy_skill):
    await widen_student_skills_position()
    async with async_engine.begin() as conn:
        after = await conn.scalar(POSITION_CHECK_OID)
        assert after is not None
        await conn.execute(INSERT_SKILL, dict(profile_id=legacy_skill, key="sql", name="SQL", position=99))

    with pytest.raises(IntegrityError) as error:
        async with async_engine.begin() as conn:
            await conn.execute(INSERT_SKILL, dict(profile_id=legacy_skill, key="git", name="Git", position=100))
    assert error.value.orig.diag.constraint_name == "ck_student_skills_position"

    await widen_student_skills_position()
    async with async_engine.connect() as conn:
        assert await conn.scalar(POSITION_CHECK_OID) == after
        rows = await conn.execute(text("SELECT key, name, position FROM student_skills ORDER BY position"))
        assert rows.all() == [("python", "Python", 29), ("sql", "SQL", 99)]


async def test_upgrade_leaves_fresh_skill_position_check_in_place():
    async with async_engine.connect() as conn:
        before = await conn.scalar(POSITION_CHECK_OID)
        assert before is not None

    await widen_student_skills_position()
    async with async_engine.connect() as conn:
        assert await conn.scalar(POSITION_CHECK_OID) == before
