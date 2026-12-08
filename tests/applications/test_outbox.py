import asyncio
from datetime import UTC, datetime, timedelta, timezone

import pytest
from sqlalchemy import func, select, update

from src.applications import outbox
from src.applications.models import Application, ApplicationEmail
from src.auth import emailer
from src.auth.exceptions import EmailDeliveryError
from src.config import settings
from src.database import SessionMaker
from tests.applications.conftest import APPLICATIONS, change_application
from tests.applications.test_stage import stage_write


async def rows():
    async with SessionMaker() as db:
        return (await db.scalars(select(ApplicationEmail).order_by(ApplicationEmail.id))).all()


async def move(client, scenario, stage, version=1, **data):
    response = await stage_write(client, scenario, stage=stage, version=version, **data)
    assert response.status_code == 200
    return response.json()


async def due():
    async with SessionMaker.begin() as db:
        await db.execute(update(ApplicationEmail).values(next_attempt_at=func.clock_timestamp()))


async def test_queue_snapshots_and_dispatches_each_saved_change_in_order(client, applicant_scenario, apply_scenario):
    at = (datetime.now(timezone(timedelta(hours=5, minutes=30))) + timedelta(days=2)).replace(microsecond=0)
    invite = {"at": at.isoformat(), "location": "Library & Annex", "note": "Look for <blue> sign"}
    for version, stage, interview in (
        (1, "shortlisted", None), (2, "interview", invite), (3, "interview", invite),
        (3, "interview", invite | {"location": "Second floor"}), (4, "offer", None),
        (5, "hired", None), (6, "rejected", None),
    ):
        await move(client, applicant_scenario, stage, version, interview=interview)
    stale = await stage_write(client, applicant_scenario, stage="offer", version=5)
    assert stale.status_code == 409
    student = await client.get(APPLICATIONS, headers=apply_scenario.headers)
    assert [(row["stage"], row["version"]) for row in student.json()["items"]] == [("rejected", 7)]
    queued = await rows()
    assert [(row.kind, row.version) for row in queued] == [
        ("interview", 3), ("interview_updated", 4), ("offer", 5), ("hired", 6), ("rejected", 7),
    ]
    assert len({row.application_id for row in queued}) == 1
    deliveries = []

    async def recorder(to, subject, html, *, idempotency_key, timeout):
        assert timeout == 30
        assert not any(row.locked_until is None for row in await rows() if row.id == queued[len(deliveries)].id)
        deliveries.append((to, subject, html, idempotency_key))

    assert await outbox.run_once(recorder) == 1
    assert len(deliveries) == 1
    delivered = (await rows())[0]
    assert delivered.sent_at - delivered.created_at <= timedelta(seconds=5)
    for _ in range(4):
        assert await outbox.run_once(recorder) == 1
    assert await outbox.run_once(recorder) == 0
    assert {msg[0] for msg in deliveries} == {queued[0].recipient}
    assert [msg[3] for msg in deliveries] == [f"application-email-{row.id}" for row in queued]
    first, second, *_, rejected = deliveries
    assert all(text in first[2] for text in ("Backend Intern (Python)", "Acme", "/app/applications", "UTC+05:30",
                                             "Library &amp; Annex", "Look for &lt;blue&gt; sign", at.strftime("%H:%M")))
    assert "Second floor" in second[2] and "Library &amp; Annex" not in second[2]
    assert "Not selected" in (rejected[1] + rejected[2])
    assert all(row.sent_at and row.recipient is None and row.content is None for row in await rows())


async def test_rollback_removes_the_queue_row_and_withdraw_undo_do_not_enqueue(
    client, applicant_scenario, apply_scenario, monkeypatch,
):
    actual_enqueue = outbox.enqueue

    async def broken(db, **kwargs):
        await actual_enqueue(db, **kwargs)
        await db.flush()
        assert await db.scalar(select(func.count()).select_from(ApplicationEmail)) == 1
        raise RuntimeError("invented test failure")

    with monkeypatch.context() as patch:
        patch.setattr(outbox, "enqueue", broken)
        assert (await stage_write(client, applicant_scenario, stage="offer")).status_code == 500
    assert await rows() == []
    response = await change_application(apply_scenario, applicant_scenario[1], "withdraw")
    assert response.status_code == 200
    assert (await change_application(apply_scenario, response.json(), "undo-withdraw")).status_code == 200
    assert await rows() == []


async def test_retries_backoff_logs_and_permanent_failure_unblocks_younger(client, applicant_scenario, caplog):
    await move(client, applicant_scenario, "offer")
    await move(client, applicant_scenario, "hired", 2)
    attempts = []
    failures = [TimeoutError(), OSError(), EmailDeliveryError(status_code=429), EmailDeliveryError(status_code=503)]
    failures += [EmailDeliveryError(status_code=502)] * 6
    failures += [EmailDeliveryError(status_code=422)]

    async def fail(*args, **kwargs):
        attempts.append(kwargs["idempotency_key"])
        if failures:
            raise failures.pop(0)

    for n, delay in enumerate((30, 120, 600, 3600, 21600, 21600, 21600, 21600, 21600, 21600), 1):
        low = datetime.now(UTC) + timedelta(seconds=delay)
        assert await outbox.run_once(fail) == 1
        high = datetime.now(UTC) + timedelta(seconds=delay)
        oldest, younger = await rows()
        assert oldest.attempts == n and oldest.failed_at is None and oldest.sent_at is None
        assert low <= oldest.next_attempt_at <= high
        assert younger.attempts == 0
        assert await outbox.run_once(fail) == 0
        await due()
    assert [r.message.rsplit("=", 1)[-1] for r in caplog.records if "application_email_retrying" in r.message] == ["6", "10"]
    assert await outbox.run_once(fail) == 1
    oldest, younger = await rows()
    assert oldest.failed_at is not None
    assert "application_email_failed" in caplog.text
    assert await outbox.run_once(fail) == 1 and (await rows())[1].sent_at is not None
    assert attempts == [f"application-email-{oldest.id}"] * 11 + [f"application-email-{younger.id}"]


async def test_concurrent_workers_skip_locked_and_send_outside_claim_transaction(client, applicant_scenario):
    await move(client, applicant_scenario, "offer")
    await move(client, applicant_scenario, "hired", 2)
    oldest, _ = await rows()
    started, release = asyncio.Event(), asyncio.Event()
    calls = []

    async def sender(*args, **kwargs):
        # NOWAIT succeeds on the claimed row: the worker did not keep a transaction open while calling us.
        async with SessionMaker.begin() as db:
            assert await db.scalar(select(ApplicationEmail.claim_token).where(ApplicationEmail.id == oldest.id)
                                   .with_for_update(nowait=True)) is not None
        calls.append(kwargs["idempotency_key"])
        started.set()
        await release.wait()

    async with SessionMaker.begin() as db:
        await db.execute(select(ApplicationEmail.id).where(ApplicationEmail.id == oldest.id).with_for_update())
        assert await asyncio.wait_for(outbox.run_once(sender), 5) == 0
    async with asyncio.timeout(10), asyncio.TaskGroup() as group:
        first = group.create_task(outbox.run_once(sender))
        await started.wait()
        assert await outbox.run_once(sender) == 0
        release.set()
    assert first.result() == 1 and calls == [f"application-email-{oldest.id}"]


async def test_expired_worker_cannot_finalize_and_retry_preserves_idempotency(client, applicant_scenario):
    await move(client, applicant_scenario, "offer")
    started, release = asyncio.Event(), asyncio.Event()
    calls = []

    async def accept_then_stall(*args, **kwargs):
        calls.append(kwargs["idempotency_key"])
        started.set()
        await release.wait()
        raise EmailDeliveryError(status_code=422)

    async def retry(*args, **kwargs):
        calls.append(kwargs["idempotency_key"])

    async with asyncio.timeout(10), asyncio.TaskGroup() as group:
        group.create_task(outbox.run_once(accept_then_stall))
        await started.wait()
        async with SessionMaker.begin() as db:
            await db.execute(update(ApplicationEmail).values(locked_until=func.clock_timestamp() - timedelta(seconds=1)))
        assert await outbox.run_once(retry) == 1
        release.set()
    [row] = await rows()
    assert calls == [f"application-email-{row.id}"] * 2
    assert row.sent_at is not None and row.failed_at is None and row.attempts == 1


async def test_retention_removes_only_old_terminal_rows(client, applicant_scenario):
    for version, stage in enumerate(("offer", "hired", "rejected", "offer"), 1):
        await move(client, applicant_scenario, stage, version)
    entries = await rows()
    now = datetime.now(UTC)
    async with SessionMaker.begin() as db:
        for entry, values in zip(entries, (
            {"sent_at": now - timedelta(days=31)}, {"failed_at": now - timedelta(days=31)},
            {"sent_at": now - timedelta(days=29)}, {"next_attempt_at": now + timedelta(days=1)},
        )):
            await db.execute(update(ApplicationEmail).where(ApplicationEmail.id == entry.id)
                             .values(created_at=now - timedelta(days=40), **values))
    async def must_not_send(*args, **kwargs):
        pytest.fail("No emails are due")
    assert await outbox.run_once(must_not_send) == 0
    assert [row.id for row in await rows()] == [entry.id for entry in entries[2:]]


async def test_outbox_requires_capture_outside_production_but_auth_does_not(monkeypatch, tmp_path):
    calls = []

    async def sdk(*args):
        calls.append(args)

    monkeypatch.setattr(emailer.resend.Emails, "send_async", sdk)
    monkeypatch.setattr(settings, "email_capture_dir", None)
    monkeypatch.setattr(settings, "environment", "development")
    assert outbox.build_sender() is None
    assert await outbox.run_once() == 0
    await emailer.send_verification_email("reader@example.test", "123456")
    await emailer.send_password_reset_email("reader@example.test", "654321")
    assert [(len(args), args[0]["subject"]) for args in calls] == [
        (1, "Verify your email"), (1, "Reset your password"),
    ]
    assert "123456" in calls[0][0]["html"] and "654321" in calls[1][0]["html"]

    monkeypatch.setattr(settings, "email_capture_dir", tmp_path)
    sender = outbox.build_sender()
    await sender("reader@example.test", "Status", "<p>Test</p>", idempotency_key="application-email-1", timeout=30)
    await emailer.send_verification_email("reader@example.test", "123456")
    assert "reader@example.test" in (tmp_path / "application-email-1.json").read_text(encoding="utf-8")
    [auth_message] = tmp_path.glob("auth-email-*.json")
    assert "123456" in auth_message.read_text(encoding="utf-8")
    assert len(calls) == 2

    monkeypatch.setattr(settings, "email_capture_dir", None)
    monkeypatch.setattr(settings, "environment", "production")
    assert outbox.build_sender() is None  # Production mode alone must not turn on sending against the test database.
    monkeypatch.setattr(settings, "database_url", "postgresql://db/novio")
    sender = outbox.build_sender()
    await sender("reader@example.test", "Status", "<p>Test</p>", idempotency_key="application-email-1", timeout=30)
    assert calls[2][1] == {"idempotency_key": "application-email-1"}


async def test_accept_then_crash_leaves_the_lease_and_retries_with_the_same_key(client, applicant_scenario):
    await move(client, applicant_scenario, "offer")
    accepted = asyncio.Event()
    keys = []

    async def interrupted(*args, **kwargs):
        keys.append(kwargs["idempotency_key"])
        accepted.set()
        await asyncio.Future()

    async def retry(*args, **kwargs):
        keys.append(kwargs["idempotency_key"])

    task = asyncio.create_task(outbox.run_once(interrupted))
    try:
        await asyncio.wait_for(accepted.wait(), 5)
    finally:
        task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await task
    [pending] = await rows()
    assert pending.sent_at is None and pending.claim_token is not None and pending.attempts == 0
    assert await outbox.run_once(retry) == 0
    async with SessionMaker.begin() as db:
        await db.execute(update(ApplicationEmail).values(locked_until=func.clock_timestamp() - timedelta(seconds=1)))
    assert await outbox.run_once(retry) == 1
    assert keys == [f"application-email-{pending.id}"] * 2
    assert (await rows())[0].sent_at is not None


async def test_lifespan_serves_api_without_starting_outbox_when_capture_is_unset(monkeypatch, caplog):
    import httpx

    from src.main import app

    monkeypatch.setattr(settings, "email_capture_dir", None)
    monkeypatch.setattr(settings, "environment", "development")
    started = asyncio.Event()

    async def loop(sender):
        started.set()

    monkeypatch.setattr(outbox, "run_loop", loop)
    async with app.router.lifespan_context(app):
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test") as client:
            response = await client.get("/")
        assert response.status_code == 200
        assert not started.is_set()
    warnings = [record for record in caplog.records if "EMAIL_CAPTURE_DIR" in record.getMessage()]
    assert len(warnings) == 1 and warnings[0].levelname == "WARNING" and warnings[0].exc_info is None


async def test_lifespan_cancels_the_enabled_worker(monkeypatch, tmp_path):
    from src.main import app

    monkeypatch.setattr(settings, "email_capture_dir", tmp_path)
    started, stopped = asyncio.Event(), asyncio.Event()

    async def loop(sender):
        try:
            started.set()
            await asyncio.Future()
        finally:
            stopped.set()

    monkeypatch.setattr(outbox, "run_loop", loop)
    async with app.router.lifespan_context(app):
        await asyncio.wait_for(started.wait(), 5)
    assert stopped.is_set()
