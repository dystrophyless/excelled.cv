import math
from time import perf_counter

from sqlalchemy import event

from src.catalog.enums import VacancyField
from src.database import async_engine
from src.main import app
from src.matching.facts import StudentFacts
from src.matching.reasons import ReasonService
from src.opportunities import repository
from src.profiles.dependencies import student_profile_id
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus


async def test_matching_performance(
    client, db, student_with_profile, employer, make_vacancy, monkeypatch, capsys,
):
    monkeypatch.setitem(app.state._state, "match_reasons", ReasonService(api_key=""))
    profile_id = await student_profile_id(db, student_with_profile.id)
    for index in range(200):
        await make_vacancy(
            employer, title=f"Invented role {index}", required=["Python"],
            status=VacancyStatus.open,
        )

    async def catalogue_queries():
        count = 0

        def before_cursor_execute(conn, cursor, statement, parameters, context, executemany):
            nonlocal count
            count += 1

        event.listen(async_engine.sync_engine, "before_cursor_execute", before_cursor_execute)
        try:
            response = await client.get(
                "/api/student/opportunities", headers=student_with_profile.headers,
            )
        finally:
            event.remove(async_engine.sync_engine, "before_cursor_execute", before_cursor_execute)
        assert response.status_code == 200
        return count, response.json()

    names = ["Python"] + [f"InventedSkill{i}" for i in range(19)]
    db.add_all([
        StudentSkill(profile_id=profile_id, name=name, key=name.lower(), position=index)
        for index, name in enumerate(names)
    ])
    await db.commit()
    with_skills_count, with_skills = await catalogue_queries()

    # Facts loading is the catalogue's added database work; scoring is pure Python.
    # Stub only that load to measure the pre-match query baseline in-process.
    facts = StudentFacts(
        skills=tuple((name.lower(), name) for name in names),
        looking_for_fields=(VacancyField.backend,), profile_version=1, skills_version=1,
    )

    async def in_memory_facts(session, requested_profile_id):
        assert requested_profile_id == profile_id
        return facts

    with monkeypatch.context() as patch:
        patch.setattr(repository, "load_student_facts", in_memory_facts)
        baseline, stubbed = await catalogue_queries()
    assert stubbed["items"] and with_skills["items"]
    assert all(item["match"]["status"] == "scored" for item in stubbed["items"])
    assert all(item["match"]["status"] == "scored" for item in with_skills["items"])
    assert stubbed == with_skills

    durations = []
    for _ in range(30):
        start = perf_counter()
        response = await client.get("/api/student/matches", headers=student_with_profile.headers)
        durations.append((perf_counter() - start) * 1000)
        assert response.status_code == 200
        body = response.json()
        assert body["state"] == "matched" and len(body["items"]) == 10
        assert body["sentences_pending"] is False
        assert all(item["reason_source"] == "skills" for item in body["items"])

    p95 = sorted(durations)[math.ceil(0.95 * len(durations)) - 1]
    with capsys.disabled():
        print(f"\nMatches p95: {p95:.2f} ms; catalogue queries: stubbed baseline={baseline}, normal={with_skills_count}")
    assert with_skills_count <= baseline + 1
    assert p95 < 300, f"Matches p95 {p95:.2f} ms exceeds 300 ms; max {max(durations):.2f} ms"
