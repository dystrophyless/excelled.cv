import asyncio
import json
from datetime import timedelta

import httpx
from sqlalchemy import func, select

from src.main import app
from src.matching.models import MatchReason, MatchReasonStatus, MatchRun
from src.matching.reasons import ReasonService
from src.profiles.dependencies import student_profile_id
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.matching.test_reasons_basic import DESCRIPTION, NOW, REASON, bridge_item, bridge_supports

PATH = "/api/student/matches"


async def _setup(db, student, employer, make_vacancy):
    profile_id = await student_profile_id(db, student.id)
    db.add(StudentSkill(profile_id=profile_id, name="Python", key="python", position=0))
    await db.commit()
    vacancy = await make_vacancy(
        employer, description=DESCRIPTION, required=["Python"], status=VacancyStatus.open, closes_at=NOW + timedelta(days=1),
    )
    return profile_id, vacancy


async def test_matches_off_hides_current_stored_sentence(
    client, db, student_with_profile, employer, make_vacancy, monkeypatch,
):
    calls = []

    async def unexpected_provider(request):
        calls.append(request)
        return httpx.Response(503)

    monkeypatch.setitem(app.state._state, "match_reasons", ReasonService(
        clock=lambda: NOW, api_key="", transport=httpx.MockTransport(unexpected_provider),
    ))
    profile_id, vacancy = await _setup(db, student_with_profile, employer, make_vacancy)
    db.add(MatchReason(
        profile_id=profile_id, vacancy_id=vacancy.id, status=MatchReasonStatus.ready,
        reason=REASON, evidence=bridge_supports(vacancy.id), profile_version=1, skills_version=1,
        vacancy_version=vacancy.version, attempts=0, written_at=NOW,
    ))
    await db.commit()

    response = await client.get(PATH, headers=student_with_profile.headers)
    assert response.status_code == 200
    body = response.json()
    assert body["state"] == "matched" and body["sentences_pending"] is False
    item, = body["items"]
    assert item["id"] == vacancy.id and item["match"]["percent"] == 100 and item["rev"]
    assert item["match"]["reason"] is None and item["reason_source"] == "skills"
    assert item["reason_text"] == "All required skills are on your profile: Python."
    assert not await db.scalar(select(func.count()).select_from(MatchRun))
    assert not calls


async def test_matches_responds_while_provider_is_blocked(
    client, db, student_with_profile, employer, make_vacancy, monkeypatch,
):
    _, vacancy = await _setup(db, student_with_profile, employer, make_vacancy)
    vacancy_id = vacancy.id
    started, unblock = asyncio.Event(), asyncio.Event()

    async def provider(request):
        started.set()
        await unblock.wait()
        answer = {"reasons": [bridge_item(vacancy_id)]}
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    service = ReasonService(clock=lambda: NOW, api_key="invented", transport=httpx.MockTransport(provider))
    monkeypatch.setitem(app.state._state, "match_reasons", service)
    try:
        first, parallel = await asyncio.wait_for(asyncio.gather(
            client.get(PATH, headers=student_with_profile.headers),
            client.get(PATH, headers=student_with_profile.headers),
        ), timeout=5)
        assert first.status_code == parallel.status_code == 200
        assert first.json() == parallel.json()
        assert first.json()["sentences_pending"] is True
        assert first.json()["items"][0]["reason_source"] == "skills"
        await asyncio.wait_for(started.wait(), timeout=5)
        assert await db.scalar(select(func.count()).select_from(MatchRun)) == 1
        task, = service.tasks
        unblock.set()
        await asyncio.wait_for(task, timeout=5)

        second = await client.get(PATH, headers=student_with_profile.headers)
        assert second.status_code == 200 and second.json()["sentences_pending"] is False
        item, = second.json()["items"]
        assert item["match"]["reason"] == item["reason_text"] == REASON
        assert item["reason_source"] == "ai" and item["rev"] == first.json()["items"][0]["rev"]
    finally:
        await service.shutdown()
