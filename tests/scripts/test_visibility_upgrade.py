from datetime import UTC, datetime

from sqlalchemy import text

from src.database import async_engine
from src.scripts.create_tables import create_tables


async def _rows():
    async with async_engine.connect() as connection:
        return (await connection.execute(text(
            'SELECT to_jsonb(p), xmin::text FROM student_profiles p ORDER BY id'
        ))).all()


async def test_create_tables_preserves_legacy_profiles_and_existing_visibility(make_user, make_student_profile):
    edited_at = datetime(2026, 11, 24, 9, 30, tzinfo=UTC)
    first = await make_student_profile(
        await make_user(email='lina@example.test'), full_name='Lina Example', version=4, updated_at=edited_at,
        about='I built a dashboard that tracks library loans by branch and week.',
    )
    await make_student_profile(
        await make_user(email='dani@example.test'), full_name='Dani Example', version=7,
        about='I maintain a small booking app for my campus robotics club.',
    )
    async with async_engine.begin() as connection:
        await connection.execute(text(
            'ALTER TABLE student_profiles DROP COLUMN IF EXISTS visible_to_employers, '
            'DROP COLUMN IF EXISTS visibility_changed_at, DROP COLUMN IF EXISTS visibility_told_at'
        ))
    before = await _rows()
    assert len(before) == 2
    await create_tables()
    defaults = dict(visible_to_employers=True, visibility_changed_at=None, visibility_told_at=None)
    assert await _rows() == [(row | defaults, xmin) for row, xmin in before]

    async with async_engine.begin() as connection:
        await connection.execute(text(
            'UPDATE student_profiles SET visible_to_employers = false, visibility_changed_at = :at, '
            'visibility_told_at = :at WHERE id = :id'
        ), {'at': edited_at, 'id': first.id})
    before_rerun = await _rows()
    assert before_rerun[0][0]['visible_to_employers'] is False
    await create_tables()
    assert await _rows() == before_rerun
