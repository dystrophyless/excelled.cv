import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine

from src.database import async_engine
from src.scripts import create_tables
from tests.conftest import _assert_test_schema

LEGACY_LABELS = (
    "backend", "frontend", "mobile", "data", "data_analytics", "data_science", "data_engineering",
    "qa", "design", "devops", "security", "product", "other",
)
NON_IT_LABELS = (
    "finance", "marketing", "sales", "hr", "logistics", "project_management", "engineering",
    "education", "healthcare", "law", "media", "graphic_design", "translation",
)


@pytest.fixture
async def legacy_engine(_database):
    schema = f"legacy_014_{uuid.uuid4().hex}"
    engine = create_async_engine(async_engine.url, connect_args={"options": f"-c search_path={schema}"})
    async with async_engine.begin() as conn:
        await _assert_test_schema(conn)
        await conn.execute(text(f"CREATE SCHEMA {schema}"))
    try:
        async with engine.begin() as conn:
            target = await conn.execute(text("SELECT current_database(), current_schemas(false)"))
            assert target.one() == ("novio_test", [schema])
            labels = ", ".join(f"'{label}'" for label in LEGACY_LABELS)
            await conn.execute(text(f"CREATE TYPE vacancy_field AS ENUM ({labels})"))
            await conn.execute(text("CREATE TABLE vacancies (id integer PRIMARY KEY, field vacancy_field NOT NULL)"))
            await conn.execute(text(
                "CREATE TABLE student_profiles (id integer PRIMARY KEY, looking_for_fields vacancy_field[] NOT NULL)"
            ))
            await conn.execute(text("INSERT INTO vacancies VALUES (1, 'other')"))
            await conn.execute(text("INSERT INTO student_profiles VALUES (1, '{backend}')"))
        yield engine
    finally:
        await engine.dispose()
        async with async_engine.begin() as conn:
            await _assert_test_schema(conn)
            await conn.execute(text(f"DROP SCHEMA {schema} CASCADE"))


async def _snapshot(engine):
    async with engine.connect() as conn:
        labels = (await conn.execute(text(
            "SELECT enumlabel, oid FROM pg_enum "
            "WHERE enumtypid = 'vacancy_field'::regtype ORDER BY enumsortorder"
        ))).all()
        # Check xmin as well as the values to catch updates that write the same values back.
        vacancies = (await conn.execute(text("SELECT id, field::text, xmin::text FROM vacancies ORDER BY id"))).all()
        profiles = (await conn.execute(text(
            "SELECT id, looking_for_fields::text[], xmin::text FROM student_profiles ORDER BY id"
        ))).all()
    return labels, vacancies, profiles


async def test_upgrade_adds_non_it_labels_without_rewriting_legacy_rows(legacy_engine):
    legacy_labels, legacy_vacancies, legacy_profiles = await _snapshot(legacy_engine)
    assert tuple(label for label, _ in legacy_labels) == LEGACY_LABELS

    await create_tables.add_non_it_fields(engine=legacy_engine)
    upgraded = await _snapshot(legacy_engine)
    labels, vacancies, profiles = upgraded
    assert tuple(label for label, _ in labels) == LEGACY_LABELS + NON_IT_LABELS
    assert labels[: len(legacy_labels)] == legacy_labels
    assert vacancies == legacy_vacancies
    assert profiles == legacy_profiles

    await create_tables.add_non_it_fields(engine=legacy_engine)
    assert await _snapshot(legacy_engine) == upgraded

    async with legacy_engine.begin() as conn:
        await conn.execute(text("INSERT INTO vacancies VALUES (2, 'finance')"))
        await conn.execute(text("INSERT INTO student_profiles VALUES (2, '{finance,law}')"))
    async with legacy_engine.connect() as conn:
        assert await conn.scalar(text("SELECT field::text FROM vacancies WHERE id = 2")) == "finance"
        assert await conn.scalar(text(
            "SELECT looking_for_fields::text[] FROM student_profiles WHERE id = 2"
        )) == ["finance", "law"]
