"""The list of active opportunities (spec FR-001 … FR-004, research R1, R6)."""

from datetime import UTC, datetime, timedelta

from sqlalchemy import event

from src.catalog.enums import VacancyType
from src.database import async_engine
from src.opportunities import repository
from src.vacancies.deadlines import closes_at_for
from src.vacancies.models import VacancyStatus

from tests.opportunities.test_match import save_skills
from tests.vacancies.helpers import day

LIST = "/api/student/opportunities"
S = VacancyStatus
NOW = datetime.now(UTC)


async def fetch(client, account, **params):
    response = await client.get(LIST, params=params, headers=account.headers)
    assert response.status_code == 200, response.text
    body = response.json()
    for item in body["items"]:
        assert item["match"]["status"] in {"scored", "not_enough_data", "no_skills"}
        assert item["match"]["reason"] is None
    return body


def titles(body):
    return [item["title"] for item in body["items"]]


async def test_only_active_opportunities_are_listed(client, student_with_profile, employer, make_vacancy):
    await make_vacancy(employer, title="Open one", status=S.open)
    for status in (S.draft, S.paused, S.closed):
        await make_vacancy(employer, title=f"Not {status}", status=status)
    # past its deadline but not swept yet
    await make_vacancy(employer, title="Expired", status=S.open, apply_by=day(-3))

    body = await fetch(client, student_with_profile)
    assert titles(body) == ["Open one"]
    assert body["total"] == 1


async def test_it_disappears_at_the_deadline_instant(
    client, student_with_profile, employer, make_vacancy, freeze_now
):
    apply_by = day(5)
    await make_vacancy(employer, status=S.open, apply_by=apply_by)
    closes_at = closes_at_for(apply_by)

    freeze_now(closes_at - timedelta(seconds=1))
    assert (await fetch(client, student_with_profile))["total"] == 1
    freeze_now(closes_at)
    assert (await fetch(client, student_with_profile))["total"] == 0


async def test_nothing_is_listed_without_a_company_profile(
    client, student_with_profile, employer_without_profile, make_vacancy
):
    await make_vacancy(employer_without_profile, status=S.open)
    assert (await fetch(client, student_with_profile))["total"] == 0


async def test_an_item_carries_what_the_card_shows(client, student_with_profile, employer, make_vacancy):
    vacancy = await make_vacancy(
        employer, status=S.open, required=["SQL", "Python"], nice=["Docker"], duration="3 months"
    )
    item = (await fetch(client, student_with_profile))["items"][0]
    assert item["id"] == vacancy.id
    assert item["type"] == "internship"
    assert item["apply_by"] == vacancy.apply_by.isoformat()
    assert item["required_skills"] == ["SQL", "Python"]
    assert item["nice_skills"] == ["Docker"]
    assert (item["duration"], item["salary"]) == ("3 months", None)
    assert item["company"] == {"name": "Acme"}
    assert item["published_at"].endswith("Z")


async def test_changes_by_the_employer_show_on_the_next_read(
    client, student_with_profile, employer, make_vacancy
):
    vacancy = await make_vacancy(employer, status=S.open)
    path = f"/api/company/vacancies/{vacancy.id}"
    current = (await client.get(path, headers=employer.headers)).json()

    edited = await client.put(path, json=current | {"title": "Renamed"}, headers=employer.headers)
    assert titles(await fetch(client, student_with_profile)) == ["Renamed"]

    version = edited.json()["version"]
    await client.post(f"{path}/status", json={"action": "pause", "version": version}, headers=employer.headers)
    assert (await fetch(client, student_with_profile))["total"] == 0


async def test_newest_first_with_a_stable_order(client, student_with_profile, employer, make_vacancy):
    await save_skills(client, student_with_profile, ["Python"])
    same = NOW - timedelta(days=2)
    await make_vacancy(employer, title="First", status=S.open, published_at=same, required=["Python"])
    await make_vacancy(employer, title="Second", status=S.open, published_at=same)
    await make_vacancy(employer, title="Fresh", status=S.open, published_at=NOW, required=["Docker"])
    body = await fetch(client, student_with_profile)
    assert titles(body) == ["Fresh", "Second", "First"]
    assert [item["match"]["percent"] for item in body["items"]] == [10, 55, 100]


async def test_closing_soonest_first(client, student_with_profile, employer, make_vacancy):
    await save_skills(client, student_with_profile, ["Python"])
    await make_vacancy(employer, title="Later", status=S.open, apply_by=day(20), required=["Python"])
    await make_vacancy(employer, title="Soon A", status=S.open, apply_by=day(2))
    await make_vacancy(employer, title="Soon B", status=S.open, apply_by=day(2), required=["Docker"])
    body = await fetch(client, student_with_profile, sort="closing")
    assert titles(body) == ["Soon B", "Soon A", "Later"]
    assert [item["match"]["percent"] for item in body["items"]] == [10, 55, 100]


async def test_pages_of_ten_never_repeat_or_skip(client, student_with_profile, employer, make_vacancy):
    await save_skills(client, student_with_profile, ["Python"])
    same = NOW - timedelta(days=1)
    for n in range(23):
        await make_vacancy(
            employer, title=f"Job {n}", status=S.open, published_at=same, required=["Python"] if n % 2 else [],
        )
    await make_vacancy(employer, title="Research assistant", status=S.open)
    await make_vacancy(employer, title="Research Job", status=S.open, type=VacancyType.research)

    pages = [await fetch(client, student_with_profile, q="Job", type="internship", page=n) for n in (1, 2, 3)]
    assert [len(p["items"]) for p in pages] == [10, 10, 3]
    assert {p["total"] for p in pages} == {23}
    assert {p["page_size"] for p in pages} == {10}
    items = [item for page in pages for item in page["items"]]
    assert [item["title"] for item in items] == [f"Job {n}" for n in reversed(range(23))]
    assert [item["match"]["status"] for item in items] == ["not_enough_data", "scored"] * 11 + ["not_enough_data"]


async def test_a_page_beyond_the_last_is_the_last(client, student_with_profile, employer, make_vacancy):
    for n in range(11):
        await make_vacancy(employer, title=f"Job {n}", status=S.open)
    for page in (99, 10**30):
        body = await fetch(client, student_with_profile, page=page)
        assert (body["page"], len(body["items"])) == (2, 1)


async def test_page_zero_is_refused(client, student_with_profile):
    response = await client.get(LIST, params={"page": 0}, headers=student_with_profile.headers)
    assert response.status_code == 422


async def test_the_empty_list(client, student_with_profile):
    body = await fetch(client, student_with_profile)
    assert body == {"items": [], "total": 0, "page": 1, "page_size": 10}


async def test_the_number_of_queries_does_not_grow_with_the_items(
    client, student_with_profile, employer, make_vacancy, monkeypatch,
):
    account = student_with_profile
    saved = await client.put(
        "/api/student/skills", headers=account.headers,
        json={"account_id": account.id, "skills": ["Python"], "skills_version": 1, "suggestions_version": 1},
    )
    assert saved.status_code == 200
    statements: list[str] = []
    scored = []
    original_score = repository.score

    def record_score(*args):
        scored.append(1)
        return original_score(*args)

    monkeypatch.setattr(repository, "score", record_score)

    def record(conn, cursor, statement, *args):
        statements.append(statement)

    async def count(expected_items: int) -> int:
        statements.clear()
        scored.clear()
        assert len((await fetch(client, account))["items"]) == expected_items
        assert len(scored) == expected_items
        assert sum("JOIN student_skills " in sql for sql in statements) == 1
        return len(statements)

    await make_vacancy(employer, status=S.open)
    event.listen(async_engine.sync_engine, "before_cursor_execute", record)
    try:
        one = await count(1)
        for _ in range(10):
            await make_vacancy(employer, status=S.open)
        assert await count(10) == one
    finally:
        event.remove(async_engine.sync_engine, "before_cursor_execute", record)


async def test_non_it_fields_combined_with_city(client, student_with_profile, employer, make_vacancy):
    from src.catalog.enums import City, VacancyField

    for title, field, city in [
        ("Marketing Almaty", VacancyField.marketing, City.almaty),
        ("Sales Almaty", VacancyField.sales, City.almaty),
        ("Marketing Astana", VacancyField.marketing, City.astana),
        ("Finance Almaty", VacancyField.finance, City.almaty),
    ]:
        await make_vacancy(employer, title=title, field=field, city=city, status=S.open)
    response = await client.get(
        LIST, headers=student_with_profile.headers,
        params=[("field", "marketing"), ("field", "sales"), ("city", "almaty")],
    )
    assert response.status_code == 200
    assert response.json()["total"] == 2
    assert set(titles(response.json())) == {"Marketing Almaty", "Sales Almaty"}
