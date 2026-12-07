import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import delete, inspect, select
from sqlalchemy.exc import IntegrityError

from src.matching.models import EVIDENCE_CHECK_NAME, MatchReason, MatchReasonStatus, MatchRun, MatchRunOutcome
from src.profiles.models import StudentProfile
from src.vacancies.models import Vacancy
from tests.matching.test_reasons_basic import bridge_supports

NOW = datetime(2026, 12, 5, tzinfo=UTC)


@pytest.fixture
async def pair(make_user, make_student_profile, employer, make_vacancy):
    profile = await make_student_profile(await make_user(email="model@fictional.example"))
    vacancy = await make_vacancy(employer)
    return dict(vacancy_id=vacancy.id, profile_version=1, skills_version=1, vacancy_version=1), profile.id


def run_for(profile_id, markers, **overrides):
    return MatchRun(**({
        "id": uuid.uuid4(), "profile_id": profile_id, "pairs": [markers],
        "started_at": NOW, "deadline_at": NOW + timedelta(seconds=150),
    } | overrides))


async def test_delete_profile_cascades_through_unfinished_run(db, pair):
    markers, profile_id = pair
    run = run_for(profile_id, markers)
    db.add(run)
    await db.flush()
    reason = MatchReason(
        **markers, profile_id=profile_id, run_id=run.id, status=MatchReasonStatus.running, written_at=NOW,
    )
    db.add(reason)
    await db.commit()
    assert reason.attempts == 0
    await db.execute(delete(StudentProfile).where(StudentProfile.id == profile_id))
    await db.commit()
    assert (await db.scalars(select(MatchRun.id))).all() == []
    assert (await db.scalars(select(MatchReason.profile_id))).all() == []
    assert await db.scalar(select(Vacancy.id)) == markers["vacancy_id"]


async def test_vacancy_cascade_and_history_allow_another_run(db, pair):
    markers, profile_id = pair
    finished = run_for(profile_id, markers, finished_at=NOW, outcome=MatchRunOutcome.written)
    current = run_for(profile_id, markers)
    db.add_all([finished, current, MatchReason(
        **markers, profile_id=profile_id, status=MatchReasonStatus.ready, written_at=NOW,
        reason="Your Orbit project uses Python.", evidence=bridge_supports(markers["vacancy_id"]),
    )])
    await db.commit()
    with pytest.raises(IntegrityError, match="ux_match_runs_running"):
        async with db.begin_nested():
            db.add(run_for(profile_id, markers))
            await db.flush()
    await db.execute(delete(Vacancy).where(Vacancy.id == markers["vacancy_id"]))
    await db.commit()
    assert (await db.scalars(select(MatchReason.vacancy_id))).all() == []
    assert set(await db.scalars(select(MatchRun.id))) == {finished.id, current.id}


@pytest.mark.parametrize(("overrides", "constraint"), [
    ({"status": MatchReasonStatus.ready}, "ck_match_reasons_ready"),
    ({"reason": "Not ready."}, "ck_match_reasons_ready"),
    ({"attempts": 4}, "ck_match_reasons_attempts"),
    ({"attempts": -1}, "ck_match_reasons_attempts"),
    ({"status": MatchReasonStatus.running}, "ck_match_reasons_running"),
    ({"evidence": []}, EVIDENCE_CHECK_NAME),
    ({"evidence": ["Python", 42]}, EVIDENCE_CHECK_NAME),
    ({"evidence": {}}, EVIDENCE_CHECK_NAME),
    ({"evidence": bridge_supports(1) | {"basis": "invented"}}, EVIDENCE_CHECK_NAME),
    ({"evidence": bridge_supports(1) | {"student": {"source_id": "s1", "quote": "Python"}}}, EVIDENCE_CHECK_NAME),
    ({"evidence": {"student": {"source_id": "s1"}}}, EVIDENCE_CHECK_NAME),
    ({"evidence": bridge_supports(1) | {"student": {"source_id": "s1", "field": "name", "quote": None}}}, EVIDENCE_CHECK_NAME),
    ({"evidence": bridge_supports(1) | {"student": {"source_id": "s1", "field": "name", "extra": 1}}},
     EVIDENCE_CHECK_NAME),
    ({"evidence": bridge_supports(1) | {"extra": 1}}, EVIDENCE_CHECK_NAME),
])
async def test_reason_checks(db, pair, overrides, constraint):
    markers, profile_id = pair
    with pytest.raises(IntegrityError, match=constraint):
        async with db.begin_nested():
            db.add(MatchReason(**(dict(
                **markers, profile_id=profile_id, status=MatchReasonStatus.failed, written_at=NOW, retry_at=NOW,
            ) | overrides)))
            await db.flush()


@pytest.mark.parametrize(("overrides", "constraint"), [
    ({"finished_at": NOW}, "ck_match_runs_finished_outcome"),
    ({"outcome": MatchRunOutcome.written}, "ck_match_runs_finished_outcome"),
    ({"deadline_at": NOW}, "ck_match_runs_deadline"),
    ({"pairs": []}, "ck_match_runs_pairs"),
    ({"pairs": [{}]}, "ck_match_runs_pairs"),
    ({"pairs": [{"vacancy_id": 1, "profile_version": 1, "skills_version": 1, "vacancy_version": 1.5}]},
     "ck_match_runs_pairs"),
])
async def test_run_checks(db, pair, overrides, constraint):
    markers, profile_id = pair
    with pytest.raises(IntegrityError, match=constraint):
        async with db.begin_nested():
            db.add(run_for(profile_id, markers, **overrides))
            await db.flush()


async def test_matching_indexes(db):
    connection = await db.connection()
    runs = await connection.run_sync(lambda conn: inspect(conn).get_indexes("match_runs"))
    reasons = await connection.run_sync(lambda conn: inspect(conn).get_indexes("match_reasons"))
    assert ["profile_id", "started_at"] in [index["column_names"] for index in runs]
    assert ["profile_id"] in [index["column_names"] for index in runs]
    assert ["vacancy_id"] in [index["column_names"] for index in reasons]
