"""One opportunity (spec FR-005, FR-007)."""

from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import func, select

from src.catalog.enums import City, Currency, Industry, VacancyField, VacancyType
from src.main import app
from src.matching.models import MatchReason, MatchReasonStatus, MatchRun
from src.matching.reasons import ReasonService
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkillState
from src.users.models import UserRole
from src.vacancies.models import VacancyStatus
from tests.matching.test_reasons_basic import bridge_supports
from tests.opportunities.test_list import fetch
from tests.opportunities.test_match import save_skills
from tests.vacancies.helpers import day

LIST = "/api/student/opportunities"
S = VacancyStatus


async def test_everything_the_employer_published(
    client, student_with_profile, make_user, make_company_profile, make_vacancy
):
    owner = await make_user(email="lab@nu.edu.kz", role=UserRole.employer)
    await make_company_profile(
        owner, name="NU Lab", industry=Industry.education, city=City.astana, website="https://nu.edu.kz",
        description="A lab.",
    )  # fmt: skip
    vacancy = await make_vacancy(
        owner, status=S.open, type=VacancyType.research, required=["SQL", "Python"], nice=["R"], duration="1 semester",
        salary_min=150000, salary_currency=Currency.KZT,
    )  # fmt: skip

    response = await client.get(f"{LIST}/{vacancy.id}", headers=student_with_profile.headers)
    assert response.status_code == 200
    body = response.json()
    assert body["title"] == vacancy.title
    assert body["type"] == "research"
    assert body["description"] == "Join the Payments team."
    assert (body["field"], body["city"], body["format"]) == ("backend", "almaty", "hybrid")
    assert (body["duration"], body["salary"]) == (
        "1 semester",
        {"min": 150000, "max": None, "currency": "KZT"},
    )
    assert body["apply_by"] == vacancy.apply_by.isoformat()
    assert (body["required_skills"], body["nice_skills"]) == (["SQL", "Python"], ["R"])
    assert body["company"] == {
        "name": "NU Lab",
        "industry": "education",
        "size": "11_50",
        "city": "astana",
        "website": "https://nu.edu.kz",
        "description": "A lab.",
    }


async def test_optional_fields_are_null(client, student_with_profile, employer, make_vacancy):
    vacancy = await make_vacancy(employer, status=S.open)
    body = (await client.get(f"{LIST}/{vacancy.id}", headers=student_with_profile.headers)).json()
    assert (body["duration"], body["salary"], body["nice_skills"]) == (None, None, [])
    assert {body["company"][k] for k in ("city", "website", "description")} == {None}


async def test_every_unavailable_opportunity_answers_the_same(
    client, student_with_profile, employer, employer_without_profile, make_vacancy
):
    vacancies = [await make_vacancy(employer, status=status) for status in (S.draft, S.paused, S.closed)]
    vacancies.append(await make_vacancy(employer, status=S.open, apply_by=day(-3)))
    vacancies.append(await make_vacancy(employer_without_profile, status=S.open))

    responses = [
        await client.get(f"{LIST}/{id_}", headers=student_with_profile.headers)
        for id_ in [v.id for v in vacancies] + [999999, 10**30]
    ]
    assert {r.status_code for r in responses} == {404}
    assert len({r.text for r in responses}) == 1
    assert responses[0].json()["detail"]["code"] == "opportunity_unavailable"


async def test_company_details_follow_the_profile(client, student_with_profile, employer, make_vacancy):
    vacancy = await make_vacancy(employer, status=S.open)
    await client.put(
        "/api/company/profile",
        json={"name": "Acme 2", "industry": "it", "size": "11_50", "version": 1},
        headers=employer.headers,
    )
    body = (await client.get(f"{LIST}/{vacancy.id}", headers=student_with_profile.headers)).json()
    assert body["company"]["name"] == "Acme 2"


@pytest.fixture
async def reason_service(monkeypatch):
    requests = []

    def unexpected_call(request):
        requests.append(request)
        return httpx.Response(503)

    service = ReasonService(api_key="invented", transport=httpx.MockTransport(unexpected_call))
    monkeypatch.setitem(app.state._state, "match_reasons", service)
    yield service
    await service.shutdown()
    assert not requests


@pytest.fixture
def store_reason(db):
    async def store(account, vacancy, sentence, status=MatchReasonStatus.ready):
        profile = await db.scalar(select(StudentProfile).where(StudentProfile.user_id == account.id))
        skills = await db.get(StudentSkillState, profile.id)
        now = datetime.now(UTC)
        markers = {
            "profile_version": profile.version,
            "skills_version": skills.skills_version,
            "vacancy_version": vacancy.version,
        }
        run_id = None
        if status == MatchReasonStatus.running:
            run_id = uuid4()
            db.add(MatchRun(
                id=run_id, profile_id=profile.id, started_at=now, deadline_at=now + timedelta(seconds=150),
                pairs=[{"vacancy_id": vacancy.id, **markers}],
            ))
            await db.flush()
        db.add(MatchReason(
            profile_id=profile.id, vacancy_id=vacancy.id, status=status, reason=sentence, run_id=run_id,
            written_at=now, evidence=bridge_supports(vacancy.id) if sentence else None, **markers,
        ))
        await db.commit()
        return profile, skills

    return store


async def get_match(client, account, vacancy):
    response = await client.get(f"{LIST}/{vacancy.id}", headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()["match"]


async def test_scores_agree_across_routes_and_sentences_are_personal(
    client, db, student_with_profile, student, make_student_profile, employer, make_vacancy,
    reason_service, store_reason,
):
    await make_student_profile(student.user, looking_for_fields=[VacancyField.frontend])
    await save_skills(client, student_with_profile, ["Python", "SQL"])
    await save_skills(client, student, ["Docker", "Redis"])
    vacancy = await make_vacancy(employer, status=S.open, required=["Python", "SQL", "Docker"], nice=["Redis"])
    first_reason = "Your Python and SQL skills fit the role's requirements."
    second_reason = "Your Docker and Redis skills fit this role."
    await store_reason(student_with_profile, vacancy, first_reason)
    await store_reason(student, vacancy, second_reason)

    for account, percent, sentence, other_sentence in (
        (student_with_profile, 57, first_reason, second_reason),
        (student, 43, second_reason, first_reason),
    ):
        detail = await get_match(client, account, vacancy)
        card, = (await fetch(client, account))["items"]
        response = await client.get("/api/student/matches", headers=account.headers)
        assert response.status_code == 200, response.text
        ranked, = response.json()["items"]
        assert card["id"] == ranked["id"] == vacancy.id
        assert detail["percent"] == card["match"]["percent"] == ranked["match"]["percent"] == percent
        assert detail["reason"] == ranked["match"]["reason"] == sentence
        assert other_sentence not in str(detail)
        assert card["match"]["reason"] is None
    assert await db.scalar(select(func.count()).select_from(MatchRun)) == 0


@pytest.mark.parametrize("marker", ["profile_version", "skills_version", "vacancy_version"])
async def test_details_drop_a_ready_sentence_when_any_marker_changes(
    client, db, student_with_profile, employer, make_vacancy, reason_service, store_reason, marker,
):
    account = student_with_profile
    await save_skills(client, account, ["Python"])
    vacancy = await make_vacancy(employer, status=S.open, required=["Python"])
    sentence = "Your Python skill fits this role."
    profile, skills = await store_reason(account, vacancy, sentence)
    assert (await get_match(client, account, vacancy))["reason"] == sentence

    if marker == "profile_version":
        profile.version += 1
    elif marker == "skills_version":
        skills.skills_version += 1
    else:
        vacancy.version += 1
    await db.commit()

    match = await get_match(client, account, vacancy)
    assert match["percent"] == 100
    assert match["reason"] is None
    assert await db.scalar(select(func.count()).select_from(MatchRun)) == 0


@pytest.mark.parametrize("status", [None, MatchReasonStatus.failed, MatchReasonStatus.unavailable, MatchReasonStatus.running])
async def test_catalogue_and_details_never_start_a_run_or_show_a_missing_or_nonready_sentence(
    client, db, student_with_profile, employer, make_vacancy, reason_service, store_reason, status,
):
    account = student_with_profile
    await save_skills(client, account, ["Python"])
    vacancy = await make_vacancy(employer, status=S.open, required=["Python"])
    if status is not None:
        await store_reason(account, vacancy, None, status)

    card, = (await fetch(client, account))["items"]
    assert card["match"] == await get_match(client, account, vacancy)
    assert card["match"]["reason"] is None
    assert await db.scalar(select(func.count()).select_from(MatchRun)) == int(status == MatchReasonStatus.running)


async def test_details_hide_current_sentence_when_ai_is_off(
    client, db, monkeypatch, student_with_profile, employer, make_vacancy, reason_service, store_reason,
):
    monkeypatch.setitem(app.state._state, "match_reasons", ReasonService(api_key="", transport=reason_service.transport))
    account = student_with_profile
    await save_skills(client, account, ["Python"])
    vacancy = await make_vacancy(employer, status=S.open, required=["Python"])
    await store_reason(account, vacancy, "Your Python skill fits this role.")
    match = await get_match(client, account, vacancy)
    assert match["percent"] == 100
    assert match["reason"] is None
    assert await db.scalar(select(func.count()).select_from(MatchRun)) == 0
