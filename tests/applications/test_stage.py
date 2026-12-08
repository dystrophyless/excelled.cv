from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import select, update

from src.applications.models import Application, ApplicationStage
from tests.applications.conftest import APPLICATIONS, change_application
from tests.applications.test_withdraw import assert_no_outbox


def stage_write(client, scenario, **data):
    path, entry, headers = scenario
    return client.put(f"{path}/{entry['id']}/stage", headers=headers, json={"version": 1} | data)


@pytest.mark.parametrize("stage", [s for s in ApplicationStage if s != ApplicationStage.withdrawn])
async def test_stage_moves_and_student_sees_change(client, db, applicant_scenario, apply_scenario, stage):
    start = applicant_scenario[1]
    initial = "shortlisted" if stage == "new" else "new"
    if initial != "new":
        await db.execute(update(Application).where(Application.id == start["id"]).values(stage=initial))
        await db.commit()
    at = datetime.now(timezone(timedelta(hours=5))) + timedelta(days=3)
    data = {"interview": {"at": at.isoformat(), "location": "  Library  ", "note": "Second floor"}} if stage == "interview" else {}
    response = await stage_write(client, applicant_scenario, stage=stage, **data)
    assert response.status_code == 200
    result = response.json()
    assert (result["stage"], result["version"]) == (stage, 2)
    assert datetime.fromisoformat(result["stage_changed_at"]) > datetime.fromisoformat(start["stage_changed_at"])
    if data:
        assert result["interview"]["location"] == "Library"
        assert datetime.fromisoformat(result["interview"]["at"]) == at
        updated = await stage_write(client, applicant_scenario, stage=stage, version=2, interview={
            "at": at.isoformat(), "location": "Reading room", "note": None,
        })
        assert updated.status_code == 200 and updated.json()["version"] == 3
        assert updated.json()["interview"]["location"] == "Reading room"
        result = updated.json()
    else:
        assert result["interview"] is None
    [student] = (await client.get(APPLICATIONS, headers=apply_scenario.headers)).json()["items"]
    assert {key: student[key] for key in ("stage", "version", "interview", "stage_changed_at")} == {
        key: result[key] for key in ("stage", "version", "interview", "stage_changed_at")
    }


async def test_stage_validation_follows_access_withdrawn_version_and_noop(client, db, applicant_scenario, apply_scenario):
    path, entry, headers = applicant_scenario
    past = datetime.now(UTC) - timedelta(days=1)
    await db.execute(update(Application).values(stage="interview", version=2, interview_at=past,
                                               interview_location="Library", interview_note="Keep this"))
    await db.commit()
    same = {"at": past.astimezone(timezone(timedelta(hours=5))).isoformat(), "location": "Library", "note": "Keep this"}
    stale = await stage_write(client, applicant_scenario, stage="interview", interview=same)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "application_changed"
    current = await client.get(f"{path}/{entry['id']}", headers=headers)
    noop = await stage_write(client, applicant_scenario, stage="interview", version=2, interview=same)
    assert noop.status_code == current.status_code == 200 and noop.content == current.content
    invalid = await stage_write(client, applicant_scenario, stage="interview", version=2,
                               interview=same | {"note": "A real edit"})
    assert invalid.status_code == 422
    assert (await db.execute(select(Application.stage, Application.version, Application.interview_note))).one() == (
        "interview", 2, "Keep this",
    )
    await assert_no_outbox(db)
    assert (await change_application(apply_scenario, entry, "withdraw", version=2)).status_code == 200
    withdrawn = await stage_write(client, applicant_scenario, stage="interview", version=3)
    assert withdrawn.status_code == 409 and withdrawn.json()["detail"]["code"] == "application_changed"
    assert (await db.execute(select(Application.stage, Application.version))).one() == ("withdrawn", 3)
    await assert_no_outbox(db)


@pytest.mark.parametrize("case", ["missing", "withdrawn", "past", "naive", "blank", "scheme", "nul_location", "nul_note"])
async def test_invalid_stage_requests_do_not_write(client, db, applicant_scenario, case):
    when = datetime.now(UTC) + timedelta(days=3)
    fields = {"at": when.isoformat(), "location": "Library", "note": None}
    if case == "withdrawn":
        payload = {"stage": "withdrawn"}
    elif case == "missing":
        payload = {"stage": "interview"}
    else:
        fields.update({"past": {"at": (when - timedelta(days=4)).isoformat()},
                       "naive": {"at": when.replace(tzinfo=None).isoformat()}, "blank": {"location": "   "},
                       "scheme": {"location": "ftp://example.test/room"},
                       "nul_location": {"location": "Library\0 Annex"}, "nul_note": {"note": "Note\0End"}}[case])
        payload = {"stage": "interview", "interview": fields}
    result = await stage_write(client, applicant_scenario, **payload)
    assert result.status_code == 422 and result.headers["Cache-Control"] == "no-store"
    assert all(set(error) == {"loc", "msg", "type"} for error in result.json()["detail"])
    assert (await db.execute(select(Application.stage, Application.version))).one() == ("new", 1)
    await assert_no_outbox(db)


async def test_stage_calls_the_email_hook_before_commit_and_preserves_input_offset(client, db, applicant_scenario, monkeypatch):
    from src.applications import outbox

    events = []

    async def observe(transaction, **data):
        assert transaction.in_transaction()
        assert await transaction.scalar(select(Application.version)) == data["version"]
        assert await db.scalar(select(Application.version)) == data["version"] - 1
        events.append(data)

    monkeypatch.setattr(outbox, "enqueue", observe)
    at = datetime.now(timezone(timedelta(hours=5, minutes=30))) + timedelta(days=3)
    invite = {"at": at.isoformat(), "location": "Library", "note": "Second floor"}
    for version, stage, fields in ((1, "shortlisted", None), (2, "interview", invite), (3, "interview", invite),
                                    (3, "interview", invite | {"location": "Annex"}), (4, "offer", None)):
        response = await stage_write(client, applicant_scenario, version=version, stage=stage, interview=fields)
        assert response.status_code == 200
    assert [(event["kind"], event["version"]) for event in events] == [("interview", 3), ("interview_updated", 4), ("offer", 5)]
    assert events[0]["interview"].at.utcoffset() == timedelta(hours=5, minutes=30)
    assert events[0]["company_name"] == "Acme"
    assert events[0]["application_id"] == applicant_scenario[1]["id"]
