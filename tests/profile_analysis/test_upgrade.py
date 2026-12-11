"""Profile analysis v2 storage on fresh 0.8.0 and development v1 schemas."""

import json
import uuid

import pytest
from sqlalchemy import MetaData, inspect, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from src.database import Base, async_engine
from src.profile_analysis.assets import ANALYSIS_SCHEMA
from src.profile_analysis.models import ProfileAnalysis
from src.scripts import create_tables
from tests.cv.helpers import pdf_bytes

_CARD_LIMIT = ANALYSIS_SCHEMA["properties"]["recommendations"]["maxItems"]
NEW_TABLES = {"profile_analyses", "profile_analysis_runs", "profile_refinement_calls"}
LEGACY_ROWS = {
    "users": 1,
    "student_profiles": 1,
    "student_projects": 2,
    "student_skills": 2,
    "student_skill_states": 1,
    "student_skill_suggestions": 1,
    "student_cvs": 1,
    "cv_analyses": 1,
}


@pytest.fixture
async def legacy_080(monkeypatch, _database):
    """An isolated schema on the guarded TEST_DATABASE_URL, without any 008 DDL."""
    schema = f"legacy_080_{uuid.uuid4().hex}"
    async with async_engine.begin() as conn:
        await conn.execute(text(f"CREATE SCHEMA {schema}"))
    engine = create_async_engine(async_engine.url, connect_args={"options": f"-c search_path={schema}"})
    try:
        async with engine.begin() as conn:
            # A table subset on Base.metadata would still run its new enum creation event.
            legacy_metadata = MetaData()
            for table in Base.metadata.sorted_tables:
                if table.name not in NEW_TABLES:
                    table.to_metadata(legacy_metadata)
            await conn.run_sync(legacy_metadata.create_all)
            await conn.execute(text("ALTER TABLE student_projects ALTER COLUMN description TYPE varchar(300)"))
            await conn.execute(
                text(
                    "INSERT INTO users (id, email, hashed_password, role) "
                    "VALUES (1, 'invented@example.test', 'unused', 'student')"
                )
            )
            await conn.execute(
                text(
                    "INSERT INTO student_profiles (id, user_id, full_name, university, degree, major, study_year, "
                    "looking_for_fields, position_types) VALUES (1, 1, 'Test Student', 'Example University', 'bachelor', "
                    "'Computing', 2, '{backend}', '{internship}')"
                )
            )
            await conn.execute(
                text(
                    "INSERT INTO student_projects (profile_id, position, title, description) "
                    "VALUES (1, 0, 'Legacy project', :description), (1, 1, 'Title only', NULL)"
                ),
                {"description": "é" * 295 + "\r\nb\nc"},
            )
            await conn.execute(
                text(
                    "INSERT INTO student_skills (profile_id, key, name, position) "
                    "VALUES (1, 'python', 'Python', 0), (1, 'sql', 'SQL', 1)"
                )
            )
            await conn.execute(
                text("INSERT INTO student_skill_states (profile_id, skills_version, suggestions_version) VALUES (1, 2, 3)")
            )
            cv_id, content = uuid.uuid4(), pdf_bytes()
            await conn.execute(
                text(
                    "INSERT INTO student_cvs (id, profile_id, file_name, format, size_bytes, content, uploaded_at) "
                    "VALUES (:cv_id, 1, 'invented.pdf', 'pdf', :size, :content, now())"
                ),
                dict(cv_id=cv_id, size=len(content), content=content),
            )
            await conn.execute(
                text(
                    "INSERT INTO student_skill_suggestions (profile_id, key, name, position, cv_id) "
                    "VALUES (1, 'git', 'Git', 0, :cv_id)"
                ),
                dict(cv_id=cv_id),
            )
            await conn.execute(
                text(
                    "INSERT INTO cv_analyses (id, profile_id, cv_id, started_at, deadline_at, sent_at, finished_at, outcome) "
                    "VALUES (:id, 1, :cv_id, now(), now() + interval '60 seconds', now(), now(), 'found')"
                ),
                dict(id=uuid.uuid4(), cv_id=cv_id),
            )
        monkeypatch.setattr(create_tables, "async_engine", engine)
        yield engine
    finally:
        await engine.dispose()
        async with async_engine.begin() as conn:
            await conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))


async def _legacy_bytes(conn):
    snapshot = {}
    for table, count in LEGACY_ROWS.items():
        rows = (await conn.scalars(text(f"SELECT record_send(r) FROM {table} r ORDER BY 1"))).all()
        assert len(rows) == count
        snapshot[table] = rows
    return snapshot


def _inspect_schema(conn):
    inspector = inspect(conn)
    tables = set(inspector.get_table_names())
    enums = {enum["name"]: enum["labels"] for enum in inspector.get_enums()}
    indexes = {table: inspector.get_indexes(table) for table in NEW_TABLES & tables}
    return tables, enums, indexes


PROJECT_DESCRIPTION_LIMIT = text(
    "SELECT character_maximum_length FROM information_schema.columns "
    "WHERE table_schema = current_schema() AND table_name = 'student_projects' AND column_name = 'description'"
)


async def _assert_format_contract(conn):
    for value, sqlstate in ((None, "23502"), (1, "23514"), (3, "23514")):
        with pytest.raises(IntegrityError) as error:
            async with conn.begin_nested():
                await conn.execute(text("UPDATE profile_analyses SET format = :value"), {"value": value})
        assert error.value.orig.sqlstate == sqlstate
    assert await conn.scalar(text("SELECT pg_typeof(format)::text FROM profile_analyses")) == "smallint"


async def test_upgrade_from_populated_080_preserves_rows_and_is_repeatable(legacy_080):
    async with legacy_080.connect() as conn:
        tables, enums, _ = await conn.run_sync(_inspect_schema)
        assert not (NEW_TABLES & tables)
        assert "profile_analysis_outcome" not in enums
        assert await conn.scalar(PROJECT_DESCRIPTION_LIMIT) == 300
        before = await _legacy_bytes(conn)

    for _ in range(2):
        await create_tables.create_tables()
        async with legacy_080.connect() as conn:
            assert await _legacy_bytes(conn) == before
            assert await conn.scalar(PROJECT_DESCRIPTION_LIMIT) == 1500
            tables, enums, indexes = await conn.run_sync(_inspect_schema)
            assert NEW_TABLES <= tables
            assert enums["profile_analysis_outcome"] == ["done", "incomplete", "unavailable", "failed"]
            assert any(index["column_names"] == ["profile_id"] and not index["unique"]
                       for index in indexes["profile_analysis_runs"])
            assert any(index["column_names"] == ["profile_id"] and not index["unique"]
                       for index in indexes["profile_refinement_calls"])
            partial = next(index for index in indexes["profile_analysis_runs"]
                           if index["unique"] and index["column_names"] == ["profile_id"])
            assert partial["dialect_options"]["postgresql_where"].strip("()") == "finished_at IS NULL"

    async with legacy_080.begin() as conn:
        hidden = await conn.scalar(
            text(
                "INSERT INTO profile_analyses (profile_id, format, made_at, fingerprint, notes, strengths, improvements) "
                "VALUES (1, 2, now(), repeat('a', 64), '[]', CAST(:strengths AS jsonb), CAST(:improvements AS jsonb)) "
                "RETURNING hidden"
            ),
            {
                "strengths": json.dumps([{"title": "Practice", "evidence": "You list Python."}]),
                "improvements": json.dumps([{
                    "id": "r1", "kind": "profile", "title": "Add a project", "reason": "No project is listed.",
                    "section": "projects", "skill": None,
                }]),
            },
        )
        assert hidden == []
        await _assert_format_contract(conn)
        invalid_lengths = {
            "notes": [4], "strengths": [6],
            "improvements": [0, _CARD_LIMIT + 1], "hidden": [_CARD_LIMIT + 1],
        }
        for column, lengths in invalid_lengths.items():
            for length in lengths:
                with pytest.raises(IntegrityError) as error:
                    async with conn.begin_nested():
                        await conn.execute(
                            text(f"UPDATE profile_analyses SET {column} = CAST(:value AS jsonb)"),
                            {"value": json.dumps([None] * length)},
                        )
                assert error.value.orig.sqlstate == "23514"  # check_violation

        insert_run = text(
            "INSERT INTO profile_analysis_runs (id, profile_id, started_at, deadline_at) "
            "VALUES (:id, 1, now(), now() + interval '60 seconds')"
        )
        await conn.execute(insert_run, {"id": uuid.uuid4()})
        for invalid_update in ("finished_at = now()", "outcome = 'done'"):
            with pytest.raises(IntegrityError) as error:
                async with conn.begin_nested():
                    await conn.execute(text(f"UPDATE profile_analysis_runs SET {invalid_update}"))
            assert error.value.orig.sqlstate == "23514"
        with pytest.raises(IntegrityError) as error:
            async with conn.begin_nested():
                await conn.execute(insert_run, {"id": uuid.uuid4()})
        assert error.value.orig.sqlstate == "23505"  # unique_violation
        await conn.execute(text("UPDATE profile_analysis_runs SET finished_at = now(), outcome = 'done'"))
        await conn.execute(insert_run, {"id": uuid.uuid4()})

        await conn.execute(
            text("INSERT INTO profile_refinement_calls (id, profile_id, started_at) VALUES (:id, 1, now())"),
            {"id": uuid.uuid4()},
        )
        assert await conn.scalar(text("SELECT count(*) FROM profile_refinement_calls")) == 1
        await conn.execute(text("DELETE FROM student_profiles WHERE id = 1"))
        for table in NEW_TABLES:
            assert await conn.scalar(text(f"SELECT count(*) FROM {table}")) == 0


async def test_upgrade_from_dev_v1_discards_analyses_but_preserves_runs(legacy_080):
    # Reconstruct v1: the analysis tables predate the format column and refinements.
    async with legacy_080.begin() as conn:
        await conn.run_sync(lambda sync: Base.metadata.create_all(
            sync, tables=[Base.metadata.tables[name] for name in ("profile_analyses", "profile_analysis_runs")],
        ))
        await conn.execute(text("ALTER TABLE profile_analyses DROP COLUMN format"))
        await conn.execute(text(
            "INSERT INTO profile_analyses (profile_id, made_at, fingerprint, notes, strengths, improvements) "
            "VALUES (1, now(), repeat('a', 64), '[]', '[{}]', '[{}]')"
        ))
        await conn.execute(text(
            "INSERT INTO profile_analysis_runs (id, profile_id, started_at, deadline_at, sent_at, finished_at, outcome) "
            "VALUES (:id, 1, now(), now() + interval '60 seconds', now(), now(), 'done')"
        ), {"id": uuid.uuid4()})
        run_bytes = await conn.scalar(text("SELECT record_send(r) FROM profile_analysis_runs r"))

    await create_tables.create_tables()
    async with legacy_080.begin() as conn:
        assert await conn.scalar(text("SELECT count(*) FROM profile_analyses")) == 0
        assert await conn.scalar(text("SELECT record_send(r) FROM profile_analysis_runs r")) == run_bytes
        assert await conn.scalar(text("SELECT count(*) FROM profile_refinement_calls")) == 0
        await conn.execute(text(
            "INSERT INTO profile_analyses (profile_id, format, made_at, fingerprint, notes, strengths, improvements) "
            "VALUES (1, 2, now(), repeat('b', 64), '[]', '[{}]', '[{}]')"
        ))
        await _assert_format_contract(conn)
        analysis_bytes = await conn.scalar(text("SELECT record_send(a) FROM profile_analyses a"))

    await create_tables.create_tables()
    async with legacy_080.connect() as conn:
        assert await conn.scalar(text("SELECT record_send(a) FROM profile_analyses a")) == analysis_bytes
        assert await conn.scalar(text("SELECT record_send(r) FROM profile_analysis_runs r")) == run_bytes


def test_model_card_checks_follow_the_analysis_schema():
    checks = {check.name: str(check.sqltext) for check in ProfileAnalysis.__table__.constraints
              if hasattr(check, "sqltext")}
    assert checks["ck_profile_analyses_hidden_length"] == f"jsonb_array_length(hidden) <= {_CARD_LIMIT}"
    assert checks["ck_profile_analyses_improvements_length"].endswith(f" <= {_CARD_LIMIT}")


async def test_upgrade_allows_zero_strengths_in_an_existing_table(legacy_080):
    await create_tables.create_tables()
    async with legacy_080.begin() as conn:
        await conn.execute(text(
            "ALTER TABLE profile_analyses DROP CONSTRAINT ck_profile_analyses_strengths_length, "
            "ADD CONSTRAINT ck_profile_analyses_strengths_length CHECK (jsonb_array_length(strengths) BETWEEN 1 AND 5)"
        ))
    await create_tables.create_tables()
    async with legacy_080.begin() as conn:
        await conn.execute(text(
            "INSERT INTO profile_analyses (profile_id, format, made_at, fingerprint, notes, strengths, improvements) "
            "VALUES (1, 2, now(), repeat('a', 64), '[]', '[]', '[{\"id\": \"r1\"}]')"
        ))


async def test_upgrade_widens_card_checks_without_replacing_rows_or_fresh_checks(legacy_080):
    check_oids = text(
        "SELECT conname, oid FROM pg_constraint WHERE conrelid = 'profile_analyses'::regclass "
        "AND conname IN ('ck_profile_analyses_hidden_length', 'ck_profile_analyses_improvements_length') "
        "ORDER BY conname"
    )
    row_bytes = text("SELECT record_send(a) FROM profile_analyses a")
    await create_tables.create_tables()
    async with legacy_080.connect() as conn:
        fresh_oids = (await conn.execute(check_oids)).all()
    await create_tables.create_tables()
    async with legacy_080.begin() as conn:
        assert (await conn.execute(check_oids)).all() == fresh_oids
        await conn.execute(text(
            "ALTER TABLE profile_analyses DROP CONSTRAINT ck_profile_analyses_hidden_length, "
            "ADD CONSTRAINT ck_profile_analyses_hidden_length CHECK (jsonb_array_length(hidden) <= 5), "
            "DROP CONSTRAINT ck_profile_analyses_improvements_length, "
            "ADD CONSTRAINT ck_profile_analyses_improvements_length CHECK (jsonb_array_length(improvements) BETWEEN 1 AND 5)"
        ))
        legacy_oids = (await conn.execute(check_oids)).all()
        await conn.execute(text(
            "INSERT INTO profile_analyses (profile_id, format, made_at, fingerprint, notes, strengths, improvements, hidden) "
            "VALUES (1, 2, now(), repeat('a', 64), '[]', '[{}]', '[{\"id\": \"r1\"}]', '[\"r1\"]')"
        ))
        before = await conn.scalar(row_bytes)

    await create_tables.create_tables()
    async with legacy_080.begin() as conn:
        widened_oids = (await conn.execute(check_oids)).all()
        assert len(widened_oids) == len(legacy_oids) == len(fresh_oids) == 2
        assert all(old != new for (_, old), (_, new) in zip(legacy_oids, widened_oids, strict=True))
        assert await conn.scalar(row_bytes) == before
        update = text("UPDATE profile_analyses SET improvements = CAST(:cards AS jsonb), hidden = CAST(:ids AS jsonb)")
        ids = [f"r{i}" for i in range(1, _CARD_LIMIT + 1)]
        await conn.execute(update, {"cards": json.dumps([{"id": id_} for id_ in ids]), "ids": json.dumps(ids)})
        after = await conn.scalar(row_bytes)

    await create_tables.create_tables()
    async with legacy_080.connect() as conn:
        assert (await conn.execute(check_oids)).all() == widened_oids
        assert await conn.scalar(row_bytes) == after
