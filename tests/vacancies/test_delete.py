import asyncio

import pytest
from sqlalchemy import delete as sql_delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications.models import Application, ApplicationCv
from src.users.models import User
from tests.applications.conftest import apply_scenario, change_application, send_for_tracking  # noqa: F401
from tests.applications.test_races import TIMEOUT, _pause_at, _running, _sql_has, _wait_for_blocked
from tests.opportunities.test_match import save_skills

from src.skills.models import Skill
from src.vacancies.models import Vacancy, VacancySkill, VacancyStatus

from .helpers import URL

S = VacancyStatus


async def delete(client, account, vacancy, version=None):
    return await client.delete(
        f"{URL}/{vacancy.id}",
        params={"version": vacancy.version if version is None else version},
        headers=account.headers,
    )


async def count(db, model) -> int:
    return (await db.execute(select(func.count()).select_from(model))).scalar_one()


async def test_a_draft_can_be_deleted_with_its_skills(client, employer, db, make_vacancy):
    vacancy = await make_vacancy(employer, required=["Python", "SQL"], nice=["Docker"])
    assert await count(db, VacancySkill) == 3

    response = await delete(client, employer, vacancy)

    assert response.status_code == 204
    assert response.content == b""
    assert await count(db, Vacancy) == 0
    assert await count(db, VacancySkill) == 0
    assert await count(db, Skill) == 3  # the shared skill names stay for other vacancies
    assert (await client.get(f"{URL}/{vacancy.id}", headers=employer.headers)).status_code == 404


@pytest.mark.parametrize("status", [S.open, S.paused, S.closed])
async def test_a_published_vacancy_without_applications_can_be_deleted(client, employer, db, make_vacancy, status):
    vacancy = await make_vacancy(employer, status=status)
    response = await delete(client, employer, vacancy)
    assert response.status_code == 204 and response.headers["Cache-Control"] == "no-store"
    assert await count(db, Vacancy) == 0


async def test_deleting_with_a_stale_version_is_a_conflict(client, employer, db, make_vacancy):
    vacancy = await make_vacancy(employer)
    renamed = await client.put(
        f"{URL}/{vacancy.id}",
        json={"title": "Renamed draft", "version": vacancy.version},
        headers=employer.headers,
    )
    assert renamed.status_code == 200

    response = await delete(client, employer, vacancy)  # still carries the old version

    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "version_conflict"
    assert detail["vacancy"]["title"] == "Renamed draft"
    assert await count(db, Vacancy) == 1


async def test_someone_elses_draft_cannot_be_deleted(client, employer, other_employer, db, make_vacancy):
    vacancy = await make_vacancy(employer)

    response = await delete(client, other_employer, vacancy)

    assert response.status_code == 404
    assert await count(db, Vacancy) == 1


async def test_a_missing_vacancy_is_not_found(client, employer):
    response = await client.delete(f"{URL}/999999", params={"version": 1}, headers=employer.headers)

    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "vacancy_not_found"


async def test_a_student_cannot_delete(client, student, employer, make_vacancy):
    vacancy = await make_vacancy(employer)

    response = await client.delete(f"{URL}/{vacancy.id}", params={"version": 1}, headers=student.headers)

    assert response.status_code == 403


async def delete_applied_vacancy(client, employer, scenario, version=1):
    return await client.delete(f"{URL}/{scenario.vacancy_id}", params={"version": version}, headers=employer.headers)


@pytest.mark.parametrize("withdraw", [False, True])
async def test_any_application_blocks_delete_until_student_is_purged(
    client, db, employer, apply_scenario, student_with_profile, withdraw,
):
    entry = await send_for_tracking(apply_scenario)
    if withdraw:
        assert (await change_application(apply_scenario, entry, "withdraw")).status_code == 200
    refused = await delete_applied_vacancy(client, employer, apply_scenario)
    assert refused.status_code == 409
    assert refused.json()["detail"] == {"code": "has_applications", "message": "Students have applied to this vacancy. Close it instead."}
    assert await count(db, Vacancy) == await count(db, Application) == await count(db, ApplicationCv) == 1
    await db.execute(sql_delete(User).where(User.id == student_with_profile.id))
    await db.commit()
    assert await count(db, Application) == await count(db, ApplicationCv) == 0
    assert (await delete_applied_vacancy(client, employer, apply_scenario)).status_code == 204


async def test_all_vacancy_projections_report_current_applications(client, employer, apply_scenario):
    path = f"{URL}/{apply_scenario.vacancy_id}"
    created = await client.post(URL, headers=employer.headers, json={"title": "Library intern"})
    assert created.status_code == 201 and created.json()["has_applications"] is False
    assert (await client.get(path, headers=employer.headers)).json()["has_applications"] is False
    entry = await send_for_tracking(apply_scenario)
    assert (await change_application(apply_scenario, entry, "withdraw")).status_code == 200
    listed = (await client.get(URL, headers=employer.headers)).json()["items"]
    assert {row["id"]: row["has_applications"] for row in listed} == {created.json()["id"]: False, apply_scenario.vacancy_id: True}
    assert (await client.get(path, headers=employer.headers)).json()["has_applications"] is True
    edited = await client.put(f"{URL}/{created.json()['id']}", headers=employer.headers,
                              json={"title": "Archive intern", "version": 1})
    assert edited.status_code == 200 and edited.json()["has_applications"] is False
    paused = await client.post(path + "/status", headers=employer.headers, json={"version": 1, "action": "pause"})
    assert paused.status_code == 200 and paused.json()["has_applications"] is True
    stale = await delete_applied_vacancy(client, employer, apply_scenario)
    assert stale.status_code == 409 and stale.json()["detail"]["code"] == "version_conflict"
    assert stale.json()["detail"]["vacancy"]["has_applications"] is True


async def test_deleted_vacancy_disappears_from_catalogue_details_and_fresh_matches(client, employer, student_with_profile, apply_scenario):
    await save_skills(client, student_with_profile, ["Python", "SQL"])
    catalogue = "/api/student/opportunities"
    matches = "/api/student/matches"
    for path in (catalogue, matches):
        assert [row["id"] for row in (await client.get(path, headers=student_with_profile.headers)).json()["items"]] == [apply_scenario.vacancy_id]
    assert (await delete_applied_vacancy(client, employer, apply_scenario)).status_code == 204
    for path in (catalogue, matches):
        response = await client.get(path, headers=student_with_profile.headers)
        assert response.status_code == 200 and response.json()["items"] == []
    detail = await client.get(f"{catalogue}/{apply_scenario.vacancy_id}", headers=student_with_profile.headers)
    assert detail.status_code == 404 and detail.json()["detail"]["code"] == "opportunity_unavailable"


@pytest.mark.parametrize("delete_wins", [True, False])
async def test_apply_and_delete_force_both_database_winners(client, employer, db, apply_scenario, monkeypatch, delete_wins):
    remove = lambda: delete_applied_vacancy(client, employer, apply_scenario)
    delete_sql = _sql_has("DELETE FROM vacancies", "NOT (EXISTS")
    apply_sql = _sql_has("FOR SHARE", "vacancies")
    loser_sql, winner_sql = (apply_sql, delete_sql) if delete_wins else (delete_sql, apply_sql)
    first, second = (remove, apply_scenario.send) if delete_wins else (apply_scenario.send, remove)
    constraint_errors = []
    execute = AsyncSession.execute

    async def observe(session, statement, *args, **kwargs):
        try:
            return await execute(session, statement, *args, **kwargs)
        except IntegrityError as error:
            constraint_errors.append(error.orig.diag.constraint_name)
            raise

    monkeypatch.setattr(AsyncSession, "execute", observe)
    async with _pause_at(monkeypatch, "execute", winner_sql, after=True, name="winner") as (locked, release):
        async with _running(first(), name="winner") as winner:
            blocker = await locked(winner)
            async with _pause_at(monkeypatch, "execute", loser_sql, name="loser") as (at_sql, continue_loser):
                async with _running(second(), name="loser") as loser:
                    pid = await at_sql(loser)
                    continue_loser.set()
                    # When apply holds FOR SHARE, DELETE is already blocked on the row, past NOT EXISTS.
                    await _wait_for_blocked(pid, blocker)
                    release.set()
                    won, lost = await asyncio.wait_for(asyncio.gather(winner, loser), TIMEOUT)
    if delete_wins:
        assert won.status_code == 204
        assert lost.status_code == 404 and lost.json()["detail"]["code"] == "opportunity_not_found"
        assert constraint_errors == []
    else:
        assert won.status_code == 201
        assert lost.status_code == 409 and lost.json()["detail"]["code"] == "has_applications"
        assert constraint_errors == ["fk_applications_vacancy"]
    n = int(not delete_wins)
    assert await count(db, Vacancy) == await count(db, Application) == await count(db, ApplicationCv) == n
