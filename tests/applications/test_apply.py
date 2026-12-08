from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from src.applications import repository
from src.applications.models import Application, ApplicationCv, ApplicationStage
from src.profiles.dependencies import student_profile_id
from src.vacancies.models import Vacancy, VacancyStatus
from tests.applications.conftest import FILENAME, OPPORTUNITIES, ORIGINAL, assert_empty, assert_original_copy


@pytest.mark.parametrize("data,note", [({}, None), ({"note": "  I catalogued donated books.\n"}, "I catalogued donated books.")])
async def test_apply_snapshots_the_cv(apply_scenario, db, data, note):
    response = await apply_scenario.send(**data)
    assert response.status_code == 201, response.text
    assert response.headers["Cache-Control"] == "no-store"
    entry = response.json()
    assert (entry["stage"], entry["version"], entry["note"]) == ("new", 1, note)
    assert entry["applied_at"] == entry["stage_changed_at"]
    assert entry["interview"] is entry["withdrawn_at"] is None
    assert entry["cv"] == {"file_name": FILENAME, "size_bytes": len(ORIGINAL)}
    assert entry["opportunity"] == {"id": apply_scenario.vacancy_id, "title": "Backend Intern (Python)",
                                    "company": "Acme", "state": "accepting"}
    assert await db.scalar(select(Application.note)) == note
    await assert_original_copy(entry["id"])
    replacement = await apply_scenario.edit_cv()
    await assert_original_copy(entry["id"])
    removed = await apply_scenario.client.delete(f"/api/student/cv/{replacement['id']}", headers=apply_scenario.headers)
    assert removed.status_code == 204
    await assert_original_copy(entry["id"])


@pytest.mark.parametrize("note", ["x" * 501, "Applicant\x00note"])
async def test_invalid_note_is_refused_without_echo(apply_scenario, note):
    response = await apply_scenario.send(note=note)
    assert response.status_code == 422
    [error] = response.json()["detail"]
    assert set(error) == {"loc", "msg", "type"}
    assert error["loc"] == ["body", "note"]
    await assert_empty()


async def test_no_cv(apply_scenario):
    await apply_scenario.edit_cv(remove=True)
    response = await apply_scenario.send()
    assert response.status_code == 409 and response.json()["detail"]["code"] == "cv_required"
    await assert_empty()


async def test_changed_cv(apply_scenario):
    replacement = await apply_scenario.edit_cv()
    response = await apply_scenario.send()
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "cv_changed"
    assert response.json()["detail"]["cv"] == replacement
    await assert_empty()


async def test_stale_cv_refusal_releases_transaction(apply_scenario, db, student_with_profile):
    replacement = await apply_scenario.edit_cv()
    profile_id = await student_profile_id(db, student_with_profile.id)
    with pytest.raises(HTTPException) as caught:
        await repository.apply(db, profile_id, apply_scenario.vacancy_id, UUID(apply_scenario.cv_id), None)
    assert caught.value.detail["cv"] == replacement
    assert not db.in_transaction(), "Refusing an application must release the vacancy lock"
    await assert_empty()


async def test_unrelated_integrity_error_is_reraised_after_rollback(apply_scenario, db, student_with_profile):
    profile_id = await student_profile_id(db, student_with_profile.id)
    # Bypass request validation to exercise a real PostgreSQL CHECK violation in the repository.
    with pytest.raises(IntegrityError) as caught:
        await repository.apply(db, profile_id, apply_scenario.vacancy_id, UUID(apply_scenario.cv_id), " untrimmed")
    assert caught.value.orig.diag.constraint_name == "ck_applications_note"
    assert not db.in_transaction()
    await assert_empty()


async def test_unknown_deleted_draft_and_out_of_range_are_identical(
    apply_scenario, client, employer, make_vacancy, db,
):
    draft = await make_vacancy(employer)
    deleted = await make_vacancy(employer)
    deleted_id = deleted.id
    await db.execute(delete(Vacancy).where(Vacancy.id == deleted_id))
    await db.commit()
    ids = (draft.id, deleted_id, 999999, -1, 0, 2147483648, 10**30)
    responses = [await client.post(f"{OPPORTUNITIES}/{identifier}/application", headers=apply_scenario.headers,
                                   json={"cv_id": apply_scenario.cv_id}) for identifier in ids]
    assert {answer.status_code for answer in responses} == {404}
    assert len({answer.content for answer in responses}) == 1
    assert responses[0].json()["detail"]["code"] == "opportunity_not_found"
    await assert_empty()


@pytest.mark.parametrize("status,expired,refusal", [
    (VacancyStatus.paused, False, "paused"), (VacancyStatus.closed, False, "closed"),
    (VacancyStatus.open, True, "closed"), (VacancyStatus.paused, True, "closed"),
])
async def test_not_accepting(apply_scenario, db, status, expired, refusal):
    values = {"status": status} | ({"closes_at": datetime.now(UTC) - timedelta(seconds=1)} if expired else {})
    await db.execute(update(Vacancy).where(Vacancy.id == apply_scenario.vacancy_id).values(**values))
    await db.commit()
    response = await apply_scenario.send()
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "vacancy_not_accepting"
    assert response.json()["detail"]["status"] == refusal
    await assert_empty()


@pytest.mark.parametrize("stage", [stage for stage in ApplicationStage if stage is not ApplicationStage.withdrawn])
async def test_existing_live_application_blocks_new_send(apply_scenario, db, student_with_profile, stage):
    profile_id = await student_profile_id(db, student_with_profile.id)
    now = datetime.now(UTC)
    row = Application(profile_id=profile_id, vacancy_id=apply_scenario.vacancy_id, stage=stage,
                      applied_at=now, stage_changed_at=now, interview_at=now, interview_location="Library")
    db.add(row)
    await db.commit()
    response = await apply_scenario.send()
    assert response.status_code == 409
    assert response.json()["detail"]["code"] == "already_applied"
    brief = response.json()["detail"]["application"]
    assert set(brief) == {"id", "stage", "applied_at"}
    assert brief["id"] == row.id and brief["stage"] == stage and datetime.fromisoformat(brief["applied_at"]) == now
    assert list(await db.scalars(select(Application.id))) == [row.id]
    assert not (await db.scalars(select(ApplicationCv.application_id))).all()


async def test_withdrawn_history_does_not_block_reapply(apply_scenario, db):
    first = await apply_scenario.send()
    assert first.status_code == 201
    first_id = first.json()["id"]
    await db.execute(update(Application).where(Application.id == first_id)
                     .values(stage=ApplicationStage.withdrawn, withdrawn_at=datetime.now(UTC),
                             withdrawn_from=ApplicationStage.new, version=2))
    await db.commit()
    second = await apply_scenario.send()
    assert second.status_code == 201, second.text
    assert second.json()["id"] != first_id
    assert (await db.execute(select(Application.id, Application.stage).order_by(Application.id))).all() == [
        (first_id, ApplicationStage.withdrawn), (second.json()["id"], ApplicationStage.new),
    ]
    for entry_id in (first_id, second.json()["id"]):
        await assert_original_copy(entry_id)


async def test_apply_requires_a_signed_in_student_with_a_profile(client, employer, student):
    for headers, status, code in [({}, 401, "not_signed_in"), (employer.headers, 403, "wrong_role"),
                                  (student.headers, 403, "student_profile_required")]:
        response = await client.post(f"{OPPORTUNITIES}/1/application", headers=headers, json={"cv_id": str(uuid4())})
        assert response.status_code == status, response.text
        assert response.json()["detail"]["code"] == code
