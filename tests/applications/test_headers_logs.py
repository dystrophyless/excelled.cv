import asyncio
import logging
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, HTTPException
from uvicorn import Config
from uvicorn.protocols.http.h11_impl import H11Protocol
from uvicorn.server import ServerState

from src.applications.schemas import StageIn
from src.auth.dependencies import CurrentAccount, require_role
from src.config import settings
from src.main import app

APPLICATIONS = "/api/student/applications"
APPLY = "/api/student/opportunities/42/application"
VACANCIES = "/api/company/vacancies"
APPLICANTS = f"{VACANCIES}/42/applicants"
ROUTES = [
    ("POST", APPLY, "student"),
    ("GET", APPLICATIONS, "student"),
    ("POST", APPLICATIONS + "/7/withdraw", "student"),
    ("POST", APPLICATIONS + "/7/undo-withdraw", "student"),
    ("GET", APPLICANTS + "/summary", "employer"),
    ("GET", APPLICANTS, "employer"),
    ("GET", APPLICANTS + "/7", "employer"),
    ("GET", APPLICANTS + "/7/cv", "employer"),
    ("PUT", APPLICANTS + "/7/stage", "employer"),
]
PRIVATE_TEXT = (
    "invented-application-note", "applicant@example.test", "invented-contact",
    "invented-interview-location", "invented-interview-note",
)


def _handler(role):
    def handler(
        account: Annotated[CurrentAccount, Depends(require_role(role))], probe: int = 200, body: StageIn | None = None,
    ):
        if probe in (404, 409):
            raise HTTPException(probe)
        if probe == 500:
            raise RuntimeError(" ".join(PRIVATE_TEXT))
        return {"ok": True}

    return handler


@pytest.fixture
def probe_routes():
    # Business endpoints land in later tasks. Exercise real guards and middleware in the meantime.
    existing = app.router.routes[:]
    for method, path, role in ROUTES:
        app.add_api_route(path, _handler(role), methods=[method])
    app.router.routes[:] = app.router.routes[len(existing):] + existing
    try:
        yield
    finally:
        app.router.routes[:] = existing


@pytest.mark.parametrize("method,path,role", ROUTES)
async def test_application_route_headers_and_error_privacy(probe_routes, employer, student, caplog, method, path, role):
    correct, wrong = (employer, student) if role == "employer" else (student, employer)
    # Uncaught exceptions would propagate to Uvicorn, where the traceback displays the original text.
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        for status, cookie, probe in [
            (200, correct.headers, "200"), (401, {}, "200"), (403, wrong.headers, "200"),
            (404, correct.headers, "404"), (409, correct.headers, "409"), (422, correct.headers, PRIVATE_TEXT[0]),
            (500, correct.headers, "500"),
        ]:
            response = await client.request(method, path, params={"probe": probe},
                                            headers=cookie | {"Origin": settings.frontend_origin})
            assert response.status_code == status
            assert response.headers["Cache-Control"] == "no-store"
            if status == 422:
                [error] = response.json()["detail"]
                assert set(error) == {"loc", "msg", "type"}
                assert error["loc"] == ["query", "probe"]
                assert PRIVATE_TEXT[0] not in response.text
            if status == 500:
                assert response.text == "Internal Server Error"
        response = await client.post(path, headers=correct.headers | {"Origin": "https://example.test"})
        assert response.status_code == 403
        assert response.headers["Cache-Control"] == "no-store"
    assert not any(value in caplog.text for value in PRIVATE_TEXT)
    assert all(record.exc_info is None for record in caplog.records)


async def test_nested_body_validation_does_not_echo_input_or_context(probe_routes, employer, client, caplog):
    response = await client.put(APPLICANTS + "/7/stage", headers=employer.headers, json={
        "stage": "interview",
        "version": 2,
        "interview": {"at": "2026-12-10T10:00:00+05:00", "location": "Library", "note": PRIVATE_TEXT[-1] + "\x00"},
    })
    assert response.status_code == 422
    assert response.headers["Cache-Control"] == "no-store"
    [error] = response.json()["detail"]
    assert set(error) == {"loc", "msg", "type"}
    assert error["loc"] == ["body", "interview", "note"]
    assert PRIVATE_TEXT[-1] not in response.text
    assert PRIVATE_TEXT[-1] not in caplog.text


async def test_existing_vacancy_projections_are_private(client, employer):
    created = await client.post(VACANCIES, headers=employer.headers, json={"title": "Library Intern"})
    assert (created.status_code, created.headers["Cache-Control"]) == (201, "no-store")
    vacancy = f"{VACANCIES}/{created.json()['id']}"
    for method, path, body, expected in [
        ("GET", VACANCIES, None, 200), ("GET", vacancy, None, 200),
        ("PUT", vacancy, {"title": "Library Intern", "version": 1}, 200),
        ("PUT", vacancy, {"title": "Library Intern", "version": 1}, 409),
        ("POST", vacancy + "/status", {"action": "publish", "version": 2}, 422),
    ]:
        response = await client.request(method, path, headers=employer.headers, json=body)
        assert (response.status_code, response.headers["Cache-Control"]) == (expected, "no-store")


async def test_live_applicant_access_record_omits_the_entire_query(caplog, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "email_capture_dir", tmp_path)
    logger = logging.getLogger("uvicorn.access")
    monkeypatch.setattr(logger, "filters", logger.filters[:])
    monkeypatch.setattr(logger, "propagate", True)
    caplog.set_level(logging.INFO, logger="uvicorn.access")
    config = Config(app, http="h11", log_config=None)
    loop = asyncio.get_running_loop()
    targets = [
        APPLICANTS + "?stage=new&cursor=opaque-token&limit=3",
        APPLICANTS.replace("applicants", "%61pplicants") + "/7/stage?cursor=another-test-token",
        APPLICANTS + "-preview?query=preserved",
    ]
    async with app.router.lifespan_context(app):
        async with await loop.create_server(lambda: H11Protocol(config, ServerState(), {}), "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            async with httpx.AsyncClient(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
                for target in targets:
                    await client.get(target)
    records = [record for record in caplog.records if record.name == "uvicorn.access"]
    assert [record.args[2] for record in records] == [APPLICANTS, APPLICANTS + "/7/stage", targets[2]]


async def test_application_stage_email_withdraw_chain_never_logs_personal_text(
    client, apply_scenario, employer, db, student_with_profile, caplog, monkeypatch,
):
    from datetime import UTC, datetime, timedelta

    from sqlalchemy import update

    from src.applications import outbox
    from src.profiles.models import StudentProfile
    from src.users.models import User
    from tests.applications.conftest import applicants_url, change_application

    note, email, contact, location, interview_note = PRIVATE_TEXT
    await db.execute(update(User).where(User.id == student_with_profile.id).values(email=email))
    await db.execute(update(StudentProfile).where(StudentProfile.user_id == student_with_profile.id).values(telegram=contact))
    await db.commit()
    submitted = await apply_scenario.send(note=note)
    assert submitted.status_code == 201
    entry = submitted.json()
    path = f"{applicants_url(apply_scenario.vacancy_id)}/{entry['id']}/stage"
    interview = {"at": (datetime.now(UTC) + timedelta(days=1)).isoformat(), "location": location, "note": interview_note}
    invalid = await client.put(path, headers=employer.headers, json={
        "version": 1, "stage": "interview", "interview": interview | {"note": interview_note + "\0"},
    })
    assert invalid.status_code == 422 and all(value not in invalid.text for value in PRIVATE_TEXT)
    edited = await client.put(path, headers=employer.headers, json={"version": 1, "stage": "interview", "interview": interview})
    assert edited.status_code == 200

    async def retry(*args, **kwargs):
        raise OSError(" ".join(PRIVATE_TEXT))

    async def recorder(to, subject, html, **kwargs):
        assert to == email and location in html and interview_note in html

    assert await outbox.run_once(retry) == 1
    from sqlalchemy import func
    from src.applications.models import ApplicationEmail
    async with outbox.SessionMaker.begin() as transaction:
        await transaction.execute(update(ApplicationEmail).values(next_attempt_at=func.clock_timestamp()))
    assert await outbox.run_once(recorder) == 1

    async def explode(*args, **kwargs):
        raise RuntimeError(" ".join(PRIVATE_TEXT))

    with monkeypatch.context() as patch:
        patch.setattr(outbox, "enqueue", explode)
        failed = await client.put(path, headers=employer.headers, json={"version": 2, "stage": "offer"})
        assert failed.status_code == 500 and all(value not in failed.text for value in PRIVATE_TEXT)
    withdrawn = await change_application(apply_scenario, entry, "withdraw", version=2)
    assert withdrawn.status_code == 200
    assert not any(value in caplog.text for value in PRIVATE_TEXT)
    assert all(record.exc_info is None for record in caplog.records)
