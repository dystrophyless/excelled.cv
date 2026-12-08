from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select, update

from src.applications.models import Application, ApplicationEmail
from tests.applications.conftest import (
    APPLICATIONS, assert_original_copy, change_application, send_for_tracking,
)


@pytest.mark.parametrize("stage", ["new", "shortlisted", "interview", "offer"])
async def test_withdraw_and_undo_round_trip(apply_scenario, db, stage):
    entry = await send_for_tracking(apply_scenario, note="I indexed donated books.")
    interview_at = datetime.now(UTC) + timedelta(days=1)
    await db.execute(update(Application).where(Application.id == entry["id"]).values(
        stage=stage, version=2, interview_at=interview_at, interview_location="Reading room", interview_note="Upstairs",
    ))
    await db.commit()
    entry["version"] = 2
    response = await change_application(apply_scenario, entry, "withdraw")
    assert (response.status_code, response.headers.get("Cache-Control")) == (200, "no-store")
    withdrawn = response.json()
    assert withdrawn == entry | {"stage": "withdrawn", "version": 3, "interview": None,
                                 "stage_changed_at": withdrawn["withdrawn_at"], "withdrawn_at": withdrawn["withdrawn_at"]}
    assert datetime.fromisoformat(withdrawn["withdrawn_at"]) >= datetime.fromisoformat(entry["applied_at"])
    assert (await db.execute(select(Application.withdrawn_from, Application.interview_at))).one() == (stage, interview_at)

    response = await change_application(apply_scenario, withdrawn, "undo-withdraw")
    assert (response.status_code, response.headers.get("Cache-Control")) == (200, "no-store")
    restored = response.json()
    assert restored == entry | {"stage": stage, "version": 4, "withdrawn_at": None,
                                 "stage_changed_at": restored["stage_changed_at"], "interview": restored["interview"]}
    assert datetime.fromisoformat(restored["stage_changed_at"]) >= datetime.fromisoformat(withdrawn["stage_changed_at"])
    if stage == "interview":
        assert datetime.fromisoformat(restored["interview"]["at"]) == interview_at
        assert restored["interview"]["location"] == "Reading room" and restored["interview"]["note"] == "Upstairs"
    else:
        assert restored["interview"] is None
    assert (await db.execute(select(Application.withdrawn_from, Application.withdrawn_at))).one() == (None, None)
    await assert_original_copy(entry["id"])
    await assert_no_outbox(db)
    again = await change_application(apply_scenario, withdrawn, "undo-withdraw")
    assert again.status_code == 409 and again.json()["detail"]["code"] == "application_changed"


@pytest.mark.parametrize("stage,expected", [("hired", "not_withdrawable"), ("rejected", "not_withdrawable"),
                                            ("withdrawn", "not_withdrawable"), ("offer", "application_changed")])
async def test_withdraw_checks_stage_before_stale_version(apply_scenario, db, stage, expected):
    entry = await send_for_tracking(apply_scenario)
    await db.execute(update(Application).where(Application.id == entry["id"]).values(stage=stage, version=2))
    await db.commit()
    response = await change_application(apply_scenario, entry, "withdraw")
    assert response.status_code == 409 and response.json()["detail"]["code"] == expected
    assert (await db.execute(select(Application.stage, Application.version))).one() == (stage, 2)
    await assert_no_outbox(db)


@pytest.mark.parametrize("version,code", [(1, "application_changed"), (2, "undo_expired")])
async def test_undo_classifies_version_before_time(apply_scenario, db, version, code):
    entry = await send_for_tracking(apply_scenario)
    await db.execute(update(Application).where(Application.id == entry["id"]).values(
        stage="withdrawn", version=2, withdrawn_from="new", withdrawn_at=datetime.now(UTC) - timedelta(seconds=20),
    ))
    await db.commit()
    response = await change_application(apply_scenario, entry, "undo-withdraw", version=version)
    assert response.status_code == 409 and response.json()["detail"]["code"] == code
    assert (await db.execute(select(Application.stage, Application.version))).one() == ("withdrawn", 2)
    await assert_no_outbox(db)


@pytest.mark.parametrize("action", ["withdraw", "undo-withdraw"])
async def test_actions_do_not_distinguish_unknown_and_foreign_rows(
    apply_scenario, client, student, make_student_profile, db, action,
):
    entry = await send_for_tracking(apply_scenario)
    await make_student_profile(student.user)
    results = [await client.post(f"{APPLICATIONS}/{identifier}/{action}", headers=student.headers,
                                 json={"version": entry["version"]}) for identifier in (entry["id"], 999999, 0, 2**31)]
    assert all(response.status_code == 404 and response.headers.get("Cache-Control") == "no-store" for response in results)
    assert len({response.content for response in results}) == 1
    detail = results[0].json()["detail"]
    assert isinstance(detail, dict) and detail["code"] == "application_not_found"
    assert (await db.execute(select(Application.stage, Application.version))).one() == ("new", 1)
    await assert_no_outbox(db)


@pytest.mark.parametrize("withdraw_new", [False, True])
async def test_undo_after_reapply_depends_on_whether_new_row_is_live(apply_scenario, db, withdraw_new):
    first = await send_for_tracking(apply_scenario)
    withdrawn = await change_application(apply_scenario, first, "withdraw")
    assert withdrawn.status_code == 200
    new = await send_for_tracking(apply_scenario)
    if withdraw_new:
        assert (await change_application(apply_scenario, new, "withdraw")).status_code == 200
    result = await change_application(apply_scenario, withdrawn.json(), "undo-withdraw")
    if withdraw_new:
        assert result.status_code == 200
        assert (result.json()["id"], result.json()["stage"], result.json()["version"]) == (first["id"], "new", 3)
    else:
        assert result.status_code == 409 and result.json()["detail"]["code"] == "already_applied"
    assert (await db.execute(select(Application.stage, Application.version).order_by(Application.id))).all() == (
        [("new", 3), ("withdrawn", 2)] if withdraw_new else [("withdrawn", 2), ("new", 1)]
    )
    await assert_no_outbox(db)


async def assert_no_outbox(db):
    assert await db.scalar(select(func.count()).select_from(ApplicationEmail)) == 0
