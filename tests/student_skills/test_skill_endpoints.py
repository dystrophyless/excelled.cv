"""Focused T009/T010/T014 API and concurrency tests."""

import asyncio
import uuid
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from src.main import app
from src.profiles.dependencies import student_profile_id
from src.skills.models import Skill
from src.student_skills.analysis import _DEADLINE
from src.student_skills.models import CvAnalysis, CvAnalysisOutcome, StudentSkillState, StudentSkillSuggestion
from tests.cv.helpers import CV_URL, upload
from tests.student_skills.test_pdf_check import _pdf
from tests.student_skills.test_repository import NOW, analysis

BASE = "/api/student/skills"


async def _unredacted(pdf, _name, _private):
    # The fixtures' CVs are not parseable PDFs; redaction has its own tests (test_pdf_redact.py).
    return pdf


@pytest.fixture
async def runner(monkeypatch):
    from src.student_skills.analysis import AnalysisService

    clock = SimpleNamespace(now=NOW)
    service = AnalysisService(clock=lambda: clock.now, redactor=_unredacted)
    monkeypatch.setattr("src.student_skills.router.settings", SimpleNamespace(scaledown_api_key=SecretStr("test-key")))
    # Not monkeypatch: Starlette's State keeps values outside __dict__, so monkeypatch would delete the original.
    original = app.state.skill_analysis
    app.state.skill_analysis = service
    service.transport = httpx.MockTransport(lambda _: httpx.Response(500))
    try:
        yield service, clock
    finally:
        await service.shutdown()
        app.state.skill_analysis = original


@pytest.fixture
async def cv_id(client, student_with_profile):
    response = await upload(client, student_with_profile, _pdf())
    assert response.status_code == 201
    return response.json()["id"]


async def start(client, account, cv_id):
    return await client.post(f"{BASE}/analysis", json={"account_id": account.id, "cv_id": cv_id},
                             headers=account.headers)


async def state(client, account):
    response = await client.get(BASE, headers=account.headers)
    assert response.status_code == 200 and response.headers["Cache-Control"] == "no-store"
    return response.json()


def error(response, status, code):
    assert response.status_code == status
    assert response.headers["Cache-Control"] == "no-store"
    detail = response.json()["detail"]
    assert detail["code"] == code
    if status in (409, 429) and code != "account_changed":  # that one carries no state (contract)
        assert "state" in detail
    return detail


class _Stream(httpx.AsyncByteStream):
    def __init__(self, data: bytes):
        self.data = data

    async def __aiter__(self):
        yield self.data


def found_response():
    # The service client reads the answer as a stream, so a one-shot stream is the faithful stand-in.
    data = (Path(__file__).with_name("fixtures") / "found.json").read_bytes()
    return httpx.Response(200, stream=_Stream(data))


async def test_start_returns_running_then_finishes(client, student_with_profile, cv_id, runner):
    service, _ = runner
    service.transport = httpx.MockTransport(lambda _: found_response())
    response = await start(client, student_with_profile, cv_id)
    assert response.status_code == 202 and response.headers["Cache-Control"] == "no-store"
    job_id = response.json()["analysis"]["running"]["id"]
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)
    current = await state(client, student_with_profile)
    assert current["analysis"]["last"]["id"] == job_id
    assert current["analysis"]["last"]["outcome"] == "found"
    assert current["analysis"]["remaining"] == 4
    assert current["suggestions"] and current["skills"] == []


async def test_pre_dispatch_removal_and_running_conflict(client, student_with_profile, cv_id, runner):
    service, _ = runner
    checked, release = asyncio.Event(), asyncio.Event()
    calls = []

    async def paused_check(_):
        checked.set()
        await release.wait()

    def transport(request):
        calls.append(request)
        return found_response()

    service.checker = paused_check
    service.transport = httpx.MockTransport(transport)
    account = student_with_profile
    assert (await start(client, account, cv_id)).status_code == 202
    await asyncio.wait_for(checked.wait(), timeout=5)
    error(await start(client, account, cv_id), 409, "analysis_running")
    assert (await client.delete(f"{CV_URL}/{cv_id}", headers=account.headers)).status_code == 204
    error(await start(client, account, cv_id), 409, "cv_changed")
    release.set()
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)
    current = await state(client, account)
    assert current["analysis"]["last"]["outcome"] == "cv_changed"
    assert current["analysis"]["remaining"] == 5 and not calls


async def test_analysis_deadline_boundary(client, student_with_profile, cv_id, runner):
    service, clock = runner
    gate = asyncio.Event()

    async def hold(_):
        await gate.wait()

    service.checker = hold
    response = await start(client, student_with_profile, cv_id)
    job_id = response.json()["analysis"]["running"]["id"]
    clock.now += timedelta(seconds=179)
    assert (await state(client, student_with_profile))["analysis"]["running"]["id"] == job_id
    clock.now += timedelta(seconds=1)
    analysis_state = (await state(client, student_with_profile))["analysis"]
    assert analysis_state["running"] is None
    assert analysis_state["last"]["id"] == job_id and analysis_state["last"]["outcome"] == "failed"
    gate.set()
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)


async def test_late_result_discarded_then_row_retired(client, student_with_profile, cv_id, runner, db):
    service, clock = runner

    async def late(_):
        clock.now += _DEADLINE
        return found_response()

    service.transport = httpx.MockTransport(late)
    account = student_with_profile
    response = await start(client, account, cv_id)
    job_id = uuid.UUID(response.json()["analysis"]["running"]["id"])
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)
    current = await state(client, account)
    assert current["analysis"]["last"]["outcome"] == "failed" and current["suggestions"] == []
    job = await db.get(CvAnalysis, job_id)
    assert job.finished_at is None and job.sent_at is not None
    assert (await start(client, account, cv_id)).status_code == 202
    await db.refresh(job)
    assert job.outcome.value == "failed" and job.finished_at == job.deadline_at


async def test_limit_precedes_busy(client, student_with_profile, cv_id, runner, db):
    service, _ = runner
    account = student_with_profile
    profile_id = await student_profile_id(db, account.user.id)
    for hours in range(1, 6):
        sent = NOW - timedelta(hours=hours)
        db.add(analysis(profile_id, uuid.UUID(cv_id), sent, finished_at=sent,
                        sent_at=sent, outcome=CvAnalysisOutcome.found))
    await db.commit()
    service.capacity = 0
    detail = error(await start(client, account, cv_id), 429, "analysis_limit")
    assert detail["state"]["analysis"]["remaining"] == 0
    assert detail["resets_at"] == detail["state"]["analysis"]["resets_at"]
    service.clock = lambda: NOW + timedelta(hours=19)
    error(await start(client, account, cv_id), 503, "analysis_busy")
    assert await db.scalar(select(func.count()).select_from(CvAnalysis)) == 5


async def test_unavailable_access_and_validation_not_cacheable(client, student_with_profile, student, employer):
    bogus = str(uuid.uuid4())
    error(await start(client, student_with_profile, bogus), 503, "analysis_unavailable")
    error(await client.get(BASE), 401, "not_signed_in")
    error(await start(client, employer, bogus), 403, "wrong_role")
    error(await start(client, student, bogus), 403, "student_profile_required")
    error(await client.post(f"{BASE}/analysis", headers={"Origin": "https://foreign.test"}), 403, "origin_not_allowed")
    response = await client.post(f"{BASE}/analysis", headers=student_with_profile.headers,
                                 json={"account_id": student_with_profile.id, "cv_id": "invalid"})
    assert response.status_code == 422 and response.headers["Cache-Control"] == "no-store"


@pytest.mark.parametrize(("names", "reason", "name"), [
    (["   "], "empty", ""),
    (["x" * 41], "too_long", "x" * 41),
    (["Rust", " rust "], "duplicate", "rust"),
    ([str(i) for i in range(101)], "malformed", None),
    (["x"] * 101, "malformed", None),
    (["x" * 201], "malformed", "x" * 201),
    ([123], "malformed", None),
])
async def test_save_refuses_invalid_names(client, student_with_profile, names, reason, name):
    account = student_with_profile
    response = await client.put(BASE, headers=account.headers,
                                json={"account_id": account.id, "skills_version": 1, "suggestions_version": 1,
                                      "skills": names})
    detail = error(response, 422, "skills_invalid")
    assert detail["reason"] == reason
    if name is not None:
        assert detail["name"] == name
    assert (await state(client, account))["skills_version"] == 1


async def test_save_with_stale_suggestions_then_dismiss(client, student_with_profile, cv_id, db):
    account = student_with_profile
    profile_id = await student_profile_id(db, account.user.id)
    versions = await db.get(StudentSkillState, profile_id)
    versions.suggestions_version = 2
    for position, name in enumerate(["Rust", "SQL"]):
        db.add(StudentSkillSuggestion(profile_id=profile_id, cv_id=uuid.UUID(cv_id),
                                      key=name.lower(), name=name, position=position))
    await db.commit()
    body = {"account_id": account.id, "skills_version": 1, "suggestions_version": 1,
            "skills": ["  rust ", "Own  Skill"]}
    response = await client.put(BASE, json=body, headers=account.headers)
    assert response.status_code == 200
    saved = response.json()
    assert saved["skills"] == ["rust", "Own Skill"] and saved["suggestions"] == ["SQL"]
    assert (saved["skills_version"], saved["suggestions_version"]) == (2, 3)
    assert await db.scalar(select(func.count()).select_from(Skill)) == 0
    error(await client.put(BASE, json=body, headers=account.headers), 409, "skills_changed")
    error(await client.delete(f"{BASE}/suggestions?suggestions_version=2&account_id={account.id}", headers=account.headers),
          409, "suggestions_changed")
    response = await client.delete(f"{BASE}/suggestions?suggestions_version=3&account_id={account.id}", headers=account.headers)
    assert response.status_code == 200 and response.json()["suggestions"] == []
    assert response.json()["skills"] == saved["skills"]
