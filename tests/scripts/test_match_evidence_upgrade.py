import json
from datetime import UTC, datetime

import pytest
from sqlalchemy import select, text

from src.database import async_engine
from src.matching.models import EVIDENCE_CHECK_NAME, MatchReason, MatchReasonStatus
from src.scripts.create_tables import create_tables
from tests.matching.test_reasons_basic import bridge_supports


@pytest.mark.parametrize(("old_name", "json_type", "old_evidence"), [
    ("ck_match_reasons_evidence", "array", ["Python"]),
    ("ck_match_reasons_evidence_sources", "object", {
        "student": {"source_id": "s2", "quote": "Python"},
        "opportunity": {"source_id": "o1.r1", "quote": "Python"},
    }),
    ("ck_match_reasons_evidence_fields", "object", {
        "basis": "shared_requirement",
        "student": {"source_id": "s2", "field": "name"},
        "opportunity": {"source_id": "o1.r1", "field": "name"},
    }),
])
async def test_create_tables_discards_legacy_evidence_and_preserves_new_rows_on_rerun(
    db, make_user, make_student_profile, employer, make_vacancy, old_name, json_type, old_evidence,
):
    profile = await make_student_profile(await make_user(email="upgrade@fictional.example"))
    legacy = await make_vacancy(employer)
    untouched = await make_vacancy(employer)
    ready = await make_vacancy(employer)
    profile_id, legacy_id, untouched_id, ready_id = profile.id, legacy.id, untouched.id, ready.id
    # Fixture refreshes leave a read transaction open; upgrade_salary needs an exclusive vacancy lock.
    await db.rollback()
    now = datetime(2026, 12, 5, tzinfo=UTC)

    async with async_engine.begin() as connection:
        if old_name == "ck_match_reasons_evidence_fields":
            # Recreate the Round 2 status type on the empty test table.
            await connection.execute(text("ALTER TABLE match_reasons DROP CONSTRAINT ck_match_reasons_ready, "
                                          "DROP CONSTRAINT ck_match_reasons_running"))
            await connection.execute(text("ALTER TYPE match_reason_status RENAME TO match_reason_status_new"))
            await connection.execute(text("CREATE TYPE match_reason_status AS ENUM ('running', 'ready', 'failed', 'unavailable')"))
            await connection.execute(text("ALTER TABLE match_reasons ALTER COLUMN status TYPE match_reason_status "
                                          "USING status::text::match_reason_status"))
            await connection.execute(text("DROP TYPE match_reason_status_new"))
            await connection.execute(text("ALTER TABLE match_reasons "
                                          "ADD CONSTRAINT ck_match_reasons_ready CHECK ((status = 'ready') = (reason IS NOT NULL)), "
                                          "ADD CONSTRAINT ck_match_reasons_running CHECK ((status = 'running') = (run_id IS NOT NULL))"))
        await connection.execute(text(f"ALTER TABLE match_reasons DROP CONSTRAINT {EVIDENCE_CHECK_NAME}"))
        await connection.execute(text(
            f"ALTER TABLE match_reasons ADD CONSTRAINT {old_name} "
            f"CHECK (evidence IS NULL OR jsonb_typeof(evidence) = '{json_type}')"
        ))
        await connection.execute(text('''
            INSERT INTO match_reasons
                (profile_id, vacancy_id, status, reason, evidence, profile_version, skills_version, vacancy_version, written_at)
            VALUES (:profile, :legacy, 'ready', 'Your Python skills fit.', CAST(:old_evidence AS jsonb), 1, 1, 1, :now),
                   (:profile, :untouched, 'failed', NULL, NULL, 1, 1, 1, :now)
        '''), {"profile": profile_id, "legacy": legacy_id, "untouched": untouched_id, "now": now, "old_evidence": json.dumps(old_evidence)})

    await create_tables()
    assert not await db.scalar(text(
        "SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'match_reasons'::regclass AND conname = :name)"
    ), {"name": old_name})
    rows = (await db.scalars(select(MatchReason))).all()
    assert [(row.vacancy_id, row.status, row.evidence) for row in rows] == [(untouched_id, MatchReasonStatus.failed, None)]
    evidence = bridge_supports(ready_id)
    db.add(MatchReason(profile_id=profile_id, vacancy_id=ready_id, status=MatchReasonStatus.ready,
                       reason="Your Python skills fit.", evidence=evidence, written_at=now,
                       profile_version=1, skills_version=1, vacancy_version=1))
    # The newly added enum value is usable after the upgrade commits.
    db.add(MatchReason(profile_id=profile_id, vacancy_id=legacy_id, status=MatchReasonStatus.none,
                       written_at=now, profile_version=1, skills_version=1, vacancy_version=1))
    await db.commit()

    async def state():
        async with async_engine.connect() as connection:
            check = await connection.scalar(text(
                "SELECT oid FROM pg_constraint WHERE conrelid = 'match_reasons'::regclass AND conname = :name"
            ), {"name": EVIDENCE_CHECK_NAME})
            rows = (await connection.execute(text(
                "SELECT vacancy_id, evidence, xmin::text FROM match_reasons ORDER BY vacancy_id"
            ))).all()
            return check, rows

    before = await state()
    assert before[0] is not None and before[1][-1].evidence == evidence
    await create_tables()
    assert await state() == before  # No constraint recreation or row rewriting on the second run.
