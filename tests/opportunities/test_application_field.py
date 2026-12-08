from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import update

from src.applications.models import Application, ApplicationStage
from src.profiles.dependencies import student_profile_id
from src.vacancies.models import Vacancy, VacancyStatus
from tests.opportunities.test_match import save_skills

OPPORTUNITIES = "/api/student/opportunities"
MATCHES = "/api/student/matches"


async def _store(db, profile, vacancy, stage):
    now = datetime.now(UTC)
    application = Application(profile_id=profile, vacancy_id=vacancy, stage=stage,
                              applied_at=now, stage_changed_at=now, interview_at=now, interview_location="Library")
    db.add(application)
    await db.commit()
    return application


async def _projections(client, account, vacancy):
    catalogue = await client.get(OPPORTUNITIES, headers=account.headers)
    detail = await client.get(f"{OPPORTUNITIES}/{vacancy}", headers=account.headers)
    matches = await client.get(MATCHES, headers=account.headers)
    assert catalogue.status_code == detail.status_code == matches.status_code == 200
    assert [response.headers.get("Cache-Control") for response in (catalogue, detail, matches)] == ["no-store"] * 3
    card, = catalogue.json()["items"]
    match, = matches.json()["items"]
    assert card["id"] == detail.json()["id"] == match["id"] == vacancy
    assert detail.json()["state"] == "accepting"
    return [item["application"] for item in (card, detail.json(), match)]


async def test_all_projections_return_only_the_callers_live_brief(
    client, db, employer, student_with_profile, student, make_student_profile, make_vacancy,
):
    await make_student_profile(student.user)
    for account in (student_with_profile, student):
        await save_skills(client, account, ["Python"])
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, required=["Python"])
    assert await _projections(client, student_with_profile, vacancy.id) == [None] * 3
    profile_id = await student_profile_id(db, student_with_profile.id)
    application = await _store(db, profile_id, vacancy.id, ApplicationStage.new)
    assert await _projections(client, student, vacancy.id) == [None] * 3
    for stage in ApplicationStage:
        await db.execute(update(Application).where(Application.id == application.id).values(stage=stage))
        await db.commit()
        briefs = await _projections(client, student_with_profile, vacancy.id)
        if stage == ApplicationStage.withdrawn:
            assert briefs == [None] * 3
        else:
            assert briefs == [briefs[0]] * 3
            assert set(briefs[0]) == {"id", "stage", "applied_at"}
            assert (briefs[0]["id"], briefs[0]["stage"]) == (application.id, stage)
            assert datetime.fromisoformat(briefs[0]["applied_at"]) == application.applied_at


@pytest.mark.parametrize("status,expired,expected", [
    (VacancyStatus.paused, False, "paused"), (VacancyStatus.closed, False, "closed"),
    (VacancyStatus.open, True, "closed"), (VacancyStatus.draft, False, None),
])
async def test_inactive_detail_requires_own_history_but_never_shows_drafts(
    client, db, employer, student_with_profile, student, make_student_profile, make_vacancy, status, expired, expected,
):
    await make_student_profile(student.user)
    await save_skills(client, student_with_profile, ["Python"])
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, required=["Python"])
    assert await _projections(client, student_with_profile, vacancy.id) == [None] * 3
    profile_id = await student_profile_id(db, student_with_profile.id)
    application = await _store(db, profile_id, vacancy.id, ApplicationStage.new)
    conditions = {"status": status}
    if expired:
        conditions["closes_at"] = datetime.now(UTC) - timedelta(seconds=1)
    await db.execute(update(Vacancy).where(Vacancy.id == vacancy.id).values(**conditions))
    await db.commit()
    path = f"{OPPORTUNITIES}/{vacancy.id}"
    first = await client.get(path, headers=student_with_profile.headers)
    other = await client.get(path, headers=student.headers)
    assert other.status_code == 404 and other.json()["detail"]["code"] == "opportunity_unavailable"
    assert first.headers.get("Cache-Control") == other.headers.get("Cache-Control") == "no-store"
    for url in (OPPORTUNITIES, MATCHES):
        response = await client.get(url, headers=student_with_profile.headers)
        assert response.status_code == 200 and response.json()["items"] == []
    if expected is None:
        assert first.status_code == 404 and first.content == other.content
        return
    assert first.status_code == 200 and first.json()["state"] == expected
    assert first.json()["application"]["id"] == application.id
    await db.execute(update(Application).where(Application.id == application.id).values(stage=ApplicationStage.withdrawn))
    await db.commit()
    withdrawn = await client.get(path, headers=student_with_profile.headers)
    assert withdrawn.status_code == 200
    assert (withdrawn.json()["state"], withdrawn.json()["application"]) == (expected, None)


@pytest.mark.parametrize("path", [OPPORTUNITIES, f"{OPPORTUNITIES}/1", MATCHES])
async def test_application_projections_are_not_cached_when_signed_out(client, path):
    response = await client.get(path)
    assert response.status_code == 401
    assert response.headers.get("Cache-Control") == "no-store"
