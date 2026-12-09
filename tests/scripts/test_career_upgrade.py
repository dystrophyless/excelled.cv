import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from src.database import async_engine
from src.scripts.create_tables import create_tables
from tests.conftest import _assert_test_schema

CAREER_TABLES = {"career_answers", "career_results", "career_runs"}
INSERT_RUN = text(
    "INSERT INTO career_runs (id, profile_id, started_at, deadline_at) "
    "VALUES (:id, :profile_id, now(), now() + interval '120 seconds')"
)


async def _snapshot():
    async with async_engine.connect() as conn:
        relations = dict((await conn.execute(text(
            "SELECT relname, oid FROM pg_class WHERE relnamespace = current_schema()::regnamespace "
            "AND relkind IN ('r', 'i', 'S')"
        ))).all())
        constraints = (await conn.execute(text(
            "SELECT oid, conname, pg_get_constraintdef(oid) FROM pg_constraint "
            "WHERE connamespace = current_schema()::regnamespace ORDER BY oid"
        ))).all()
        profiles = (await conn.execute(text(
            "SELECT record_send(p), p.xmin::text FROM student_profiles p ORDER BY id"
        ))).all()
        return relations, constraints, profiles


@pytest.fixture
async def profile(db, make_user, make_student_profile):
    user = await make_user(email="career-student@example.test")
    profile = await make_student_profile(user, full_name="Avery Exampleton", university="Invented Academy")
    await db.commit()  # Release locks before create_tables does DDL.
    return profile


async def _insert_career_rows(db, profile_id):
    revision = await db.scalar(text(
        "INSERT INTO career_answers (profile_id, kinds, not_sure, saved_at) "
        "VALUES (:profile_id, '{}', true, now()) RETURNING revision"
    ), {"profile_id": profile_id})
    await db.execute(text(
        "INSERT INTO career_results (profile_id, made_at, catalogue_version, profile_fp, answers_fp, not_sure, directions) "
        "VALUES (:profile_id, now(), 2, repeat('a', 64), repeat('b', 64), true, '[]')"
    ), {"profile_id": profile_id})
    await db.execute(INSERT_RUN, {"profile_id": profile_id, "id": uuid.uuid4()})
    return revision


async def test_upgrade_from_012_preserves_legacy_schema_and_repeats_without_changes(profile, db):
    async with async_engine.begin() as conn:
        await _assert_test_schema(conn)
        await conn.execute(text("DROP TABLE IF EXISTS career_answers, career_results, career_runs"))
        await conn.execute(text("DROP TYPE IF EXISTS career_run_outcome"))
    legacy_relations, legacy_constraints, legacy_profiles = await _snapshot()

    await create_tables()
    upgraded = await _snapshot()
    relations, constraints, profiles = upgraded
    assert CAREER_TABLES <= relations.keys()
    assert {name: relations[name] for name in legacy_relations} == legacy_relations
    assert [row for row in constraints if row[0] in {old[0] for old in legacy_constraints}] == legacy_constraints
    assert profiles == legacy_profiles
    assert await _insert_career_rows(db, profile.id) == 1
    await db.commit()

    await create_tables()
    assert await _snapshot() == upgraded
    for table in CAREER_TABLES:
        assert await db.scalar(text(f"SELECT count(*) FROM {table}")) == 1


@pytest.mark.parametrize("parent", ["student_profiles", "users"])
async def test_parent_deletion_cascades_to_all_career_rows(parent, db, profile):
    await _insert_career_rows(db, profile.id)
    await db.execute(text(f"DELETE FROM {parent} WHERE id = :id"), {
        "id": profile.id if parent == "student_profiles" else profile.user_id,
    })
    for table in CAREER_TABLES:
        assert await db.scalar(text(f"SELECT count(*) FROM {table}")) == 0


async def _reject(db, statement, sqlstate, params=None):
    with pytest.raises(IntegrityError) as error:
        async with db.begin_nested():
            await db.execute(text(statement) if isinstance(statement, str) else statement, params)
    assert error.value.orig.sqlstate == sqlstate


async def test_storage_constraints(db, profile):
    await _insert_career_rows(db, profile.id)
    for table, columns in {
        "career_answers": ("profile_id", "kinds", "not_sure", "saved_at", "revision"),
        "career_results": ("profile_id", "made_at", "catalogue_version", "profile_fp", "answers_fp", "not_sure", "directions"),
        "career_runs": ("id", "profile_id", "started_at", "deadline_at"),
    }.items():
        for column in columns:
            await _reject(db, f"UPDATE {table} SET {column} = NULL", "23502")

    for statement in (
        "UPDATE career_answers SET kinds = '{design}'",
        "UPDATE career_answers SET not_sure = false",
        "UPDATE career_answers SET not_sure = false, kinds = '{design,backend,frontend,mobile}'",
        "UPDATE career_results SET directions = '[{},{},{},{}]'",
        "UPDATE career_runs SET finished_at = now()",
        "UPDATE career_runs SET outcome = 'done'",
    ):
        await _reject(db, statement, "23514")
    await db.execute(text("UPDATE career_answers SET not_sure = false, kinds = '{design}'"))
    await db.execute(text("UPDATE career_results SET directions = '[{},{},{}]'"))


async def test_only_open_runs_are_unique(db, profile):
    await _insert_career_rows(db, profile.id)
    params = {"profile_id": profile.id, "id": uuid.uuid4()}
    await _reject(db, INSERT_RUN, "23505", params)
    await db.execute(text("UPDATE career_runs SET finished_at = now(), outcome = 'done'"))
    await db.execute(INSERT_RUN, params)
