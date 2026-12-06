"""Public ranking, fallback, and caller isolation for GET /student/matches."""

from datetime import timedelta

import httpx
import pytest
from sqlalchemy import func, select

from src.main import app
from src.matching.models import MatchReason, MatchReasonStatus, MatchRun
from src.matching.reasons import ReasonService
from src.profiles.dependencies import student_profile_id
from src.profiles.models import StudentProfile
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill, StudentSkillState
from src.vacancies.models import VacancyStatus
from tests.matching.test_matches_endpoint_smoke import NOW, PATH, _setup
from tests.matching.test_reasons_basic import bridge_supports


@pytest.fixture
def install_service(monkeypatch):
    def install(*, enabled=False):
        calls = []

        def unexpected_call(request):
            calls.append(request)
            return httpx.Response(503)

        service = ReasonService(
            clock=lambda: NOW, api_key="invented" if enabled else "",
            transport=httpx.MockTransport(unexpected_call),
        )
        # Keep eligibility visible without racing a background worker in API contract tests.
        service.capacity = 0 if enabled else service.capacity
        monkeypatch.setitem(app.state._state, "match_reasons", service)
        return calls

    return install


@pytest.fixture
async def ai_off(install_service):
    calls = install_service()
    yield
    assert not calls


async def _matches(client, account):
    response = await client.get(PATH, headers=account.headers)
    assert response.status_code == 200, response.text
    return response.json()


async def _save_skills(db, account, names):
    profile_id = await student_profile_id(db, account.id)
    db.add_all(StudentSkill(profile_id=profile_id, name=name, key=skill_key(name), position=i)
               for i, name in enumerate(names))
    await db.commit()
    return profile_id


def _ready(profile_id, vacancy, reason, **versions):
    return MatchReason(
        profile_id=profile_id, vacancy_id=vacancy.id, status=MatchReasonStatus.ready,
        reason=reason, evidence=bridge_supports(vacancy.id), written_at=NOW,
        **({"profile_version": 1, "skills_version": 1, "vacancy_version": vacancy.version} | versions),
    )


async def test_ranked_by_percent_then_publication_then_id_with_ten_item_limit(
    client, db, student_with_profile, employer, make_vacancy, ai_off,
):
    await _save_skills(db, student_with_profile, ["Python"])

    async def vacancy(days_ago, required):
        return (await make_vacancy(
            employer, status=VacancyStatus.open, published_at=NOW - timedelta(days=days_ago),
            closes_at=NOW + timedelta(days=1), required=required,
        )).id

    newer = await vacancy(1, ["Python"])
    older = await vacancy(3, ["Python"])
    higher_id = await vacancy(1, ["Python"])
    lower_scoring = [await vacancy(0, ["Python", "SQL"]) for _ in range(9)]

    body = await _matches(client, student_with_profile)
    assert body["state"] == "matched"
    assert [(item["id"], item["match"]["percent"]) for item in body["items"]] == [
        (higher_id, 100), (newer, 100), (older, 100),
        *((identifier, 55) for identifier in reversed(lower_scoring[-7:])),
    ]


async def test_threshold_includes_25_and_excludes_inactive_or_unscorable_opportunities(
    client, db, student_with_profile, employer, make_vacancy, ai_off,
):
    await _save_skills(db, student_with_profile, ["Python"])
    required = ["Python", "SQL", "Docker", "Java", "Go", "Redis"]
    boundary = await make_vacancy(
        employer, status=VacancyStatus.open, required=required, closes_at=NOW + timedelta(days=1),
    )
    for status, deadline, skills in (
        (VacancyStatus.open, NOW + timedelta(days=1), required + ["Rust"]),  # rounds to 23%
        (VacancyStatus.closed, NOW + timedelta(days=1), ["Python"]),
        (VacancyStatus.open, NOW - timedelta(seconds=1), ["Python"]),
        (VacancyStatus.paused, NOW + timedelta(days=1), ["Python"]),
        (VacancyStatus.draft, NOW + timedelta(days=1), ["Python"]),
        (VacancyStatus.open, NOW + timedelta(days=1), []),
    ):
        await make_vacancy(employer, status=status, closes_at=deadline, required=skills)

    body = await _matches(client, student_with_profile)
    assert body["state"] == "matched"
    item, = body["items"]
    assert (item["id"], item["match"]["percent"]) == (boundary.id, 25)


@pytest.mark.parametrize("state", ["no_skills", "no_matches"])
async def test_empty_states(client, db, student_with_profile, employer, make_vacancy, ai_off, state):
    if state == "no_matches":
        await _save_skills(db, student_with_profile, ["SQL"])
    await make_vacancy(employer, status=VacancyStatus.open, required=["Python"], closes_at=NOW + timedelta(days=1))
    assert await _matches(client, student_with_profile) == {
        "state": state, "items": [], "sentences_pending": False,
    }


@pytest.mark.parametrize(("account", "status", "code"), [
    (None, 401, "not_signed_in"),
    ("employer", 403, "wrong_role"),
    ("student", 403, "student_profile_required"),
])
async def test_matches_access(client, student, employer, account, status, code):
    headers = {"student": student.headers, "employer": employer.headers, None: {}}[account]
    response = await client.get(PATH, headers=headers)
    assert response.status_code == status
    assert response.json()["detail"]["code"] == code


async def test_same_opportunity_returns_only_the_callers_score_and_sentence(
    client, db, student, student_with_profile, make_student_profile, employer, make_vacancy, install_service,
):
    calls = install_service(enabled=True)
    await make_student_profile(student.user)
    first = await _save_skills(db, student_with_profile, ["Python", "SQL"])
    second = await _save_skills(db, student, ["SQL"])
    vacancy = await make_vacancy(
        employer, status=VacancyStatus.open, required=["Python", "SQL"], closes_at=NOW + timedelta(days=1),
    )
    first_text = "Your Python and SQL skills cover the requirements."
    second_text = "Your SQL skill is relevant to this role."
    db.add_all([_ready(first, vacancy, first_text), _ready(second, vacancy, second_text)])
    await db.commit()

    for account, percent, have, lack, text, other in (
        (student_with_profile, 100, ["Python", "SQL"], [], first_text, second_text),
        (student, 55, ["SQL"], ["Python"], second_text, first_text),
        (student_with_profile, 100, ["Python", "SQL"], [], first_text, second_text),
    ):
        body = await _matches(client, account)
        assert body["state"] == "matched" and body["sentences_pending"] is False
        item, = body["items"]
        assert item["id"] == vacancy.id
        assert item["match"]["percent"] == percent
        assert item["match"]["required"] == {"have": have, "lack": lack}
        assert item["match"]["reason"] == item["reason_text"] == text
        assert item["reason_source"] == "ai"
        assert other not in str(body)
    assert not calls


async def test_ai_off_shows_only_skill_sentences_and_admits_no_run(
    client, db, student_with_profile, employer, make_vacancy, ai_off,
):
    profile_id, vacancy = await _setup(db, student_with_profile, employer, make_vacancy)
    db.add(_ready(profile_id, vacancy, "Your Python skills fit this role."))
    await db.commit()
    await make_vacancy(
        employer, status=VacancyStatus.open, required=["Python", "SQL"], closes_at=NOW + timedelta(days=1),
    )

    body = await _matches(client, student_with_profile)
    assert body["sentences_pending"] is False
    assert [item["reason_text"] for item in body["items"]] == [
        "All required skills are on your profile: Python.", "Python is on your profile; SQL is not.",
    ]
    assert all(item["reason_source"] == "skills" and item["match"]["reason"] is None for item in body["items"])
    assert await db.scalar(select(func.count()).select_from(MatchRun)) == 0


@pytest.mark.parametrize("marker", ["profile_version", "skills_version", "vacancy_version"])
async def test_ready_sentence_with_any_old_marker_is_not_shown(
    client, db, student_with_profile, employer, make_vacancy, install_service, marker,
):
    calls = install_service(enabled=True)
    profile_id, vacancy = await _setup(db, student_with_profile, employer, make_vacancy)
    old_text = "Your Python skills fit this role."
    db.add(_ready(profile_id, vacancy, old_text))
    await db.commit()
    before = await _matches(client, student_with_profile)
    assert before["items"][0]["reason_source"] == "ai"

    if marker == "skills_version":
        db.add(StudentSkillState(profile_id=profile_id, skills_version=2))
    elif marker == "vacancy_version":
        vacancy.version += 1
    else:
        profile = await db.get(StudentProfile, profile_id)
        profile.version += 1
    await db.commit()

    after = await _matches(client, student_with_profile)
    item, = after["items"]
    assert item["rev"] != before["items"][0]["rev"]
    assert item["match"]["reason"] is None and item["reason_source"] == "skills"
    assert item["reason_text"] == "All required skills are on your profile: Python."
    assert old_text not in str(after)
    assert after["sentences_pending"] is True
    assert not calls
