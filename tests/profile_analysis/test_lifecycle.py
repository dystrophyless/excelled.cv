import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from types import SimpleNamespace
from uuid import UUID

import httpx
import pytest
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.main import app, lifespan
from src.profile_analysis import openrouter, service
from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from src.profile_analysis.service import ProfileAnalysisService
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkill
from tests.profile_analysis.conftest import error, reply, run_once, run_row, save_profile, settle


@pytest.fixture
def gate_claim(runner, monkeypatch):
    open_gate = asyncio.Event()
    claim = runner.service._claim

    async def wait(*args):
        await open_gate.wait()
        return await claim(*args)

    monkeypatch.setattr(runner.service, '_claim', wait)
    return open_gate.set


@pytest.mark.parametrize(('reason', 'outcome', 'remaining'), [
    ('skills', 'incomplete', 5), ('projects', 'incomplete', 5), ('time', 'failed', 5), ('limit', 'failed', 0),
])
async def test_claim_refusal_is_unsent(analyst, runner, gate_claim, db, reason, outcome, remaining):
    response = await analyst.start()
    assert response.status_code == 202
    run_id = response.json()['run']['running']['id']
    if reason == 'skills':
        await db.execute(delete(StudentSkill).where(StudentSkill.profile_id == analyst.profile_id, StudentSkill.position == 4))
    elif reason == 'projects':
        await save_profile(analyst, projects=[])
    elif reason == 'time':
        runner.clock.advance(seconds=settings.profile_analysis_deadline_s - 9)
    else:
        now = runner.clock() - timedelta(minutes=1)
        db.add_all([run_row(analyst.profile_id, now, sent_at=now, finished_at=now) for _ in range(5)])
    await db.commit()
    gate_claim()
    await settle(runner)
    state = await analyst.get()
    assert state['run']['remaining'] == remaining and state['run']['last']['outcome'] == outcome
    assert state['run']['running'] is None and not runner.calls
    if reason == 'projects':
        assert state['complete'] is False and state['projects_count'] == 0
    pending = (await db.scalars(select(ProfileAnalysisRun).where(ProfileAnalysisRun.sent_at.is_(None)))).one()
    assert str(pending.id) == run_id and pending.finished_at is not None


@pytest.mark.parametrize(('exception', 'remaining', 'headers_written'), [
    (httpx.ConnectError, 5, False), (httpx.ConnectTimeout, 5, False),
    (httpx.ReadTimeout, 4, False), (httpx.ConnectError, 4, True),
])
async def test_confirmed_no_send_vs_unknown_delivery(analyst, runner, db, exception, remaining, headers_written):
    async def fail(request):
        if headers_written:
            await request.extensions['trace']('http11.send_request_headers.started', {})
        raise exception('invented transport failure', request=request)

    runner.handler = fail
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed' and state['run']['remaining'] == remaining
    row = (await db.scalars(select(ProfileAnalysisRun))).one()
    assert (row.sent_at is None) == (remaining == 5)


async def test_late_finish_is_discarded(analyst, runner, db):
    def late(_):
        runner.clock.advance(seconds=settings.profile_analysis_deadline_s)
        return reply()

    runner.handler = late
    _, state = await run_once(analyst, runner)
    assert state['analysis'] is None and state['run']['last']['outcome'] == 'failed'
    assert state['run']['remaining'] == 4 and state['run']['running'] is None
    row = (await db.scalars(select(ProfileAnalysisRun))).one()
    assert row.finished_at is None and row.outcome is None and row.sent_at is not None


@pytest.mark.parametrize('before_claim', [True, False])
async def test_deletion_discards_run_without_resurrection(analyst, runner, gate_claim, db, before_claim):
    async def remove():
        await db.execute(delete(StudentProfile).where(StudentProfile.id == analyst.profile_id))
        await db.commit()

    async def handle(_):
        await remove()
        return reply()

    if not before_claim:
        runner.handler = handle
    assert (await analyst.start()).status_code == 202
    if before_claim:
        await remove()
    gate_claim()
    await settle(runner)
    assert len(runner.calls) == (0 if before_claim else 1)
    assert await db.scalar(select(ProfileAnalysisRun.id)) is None
    assert await db.scalar(select(ProfileAnalysis.profile_id)) is None


async def test_edit_during_call_saves_result_already_stale(analyst, runner, db):
    async def handle(_):
        await db.execute(update(StudentProfile).where(StudentProfile.id == analyst.profile_id).values(about='I build toy APIs.'))
        await db.commit()
        return reply()

    runner.handler = handle
    _, state = await run_once(analyst, runner)
    assert state['analysis']['out_of_date'] and state['run']['last']['outcome'] == 'done'


async def test_restart_reads_expiry_and_next_start_retires(analyst, runner, db):
    entered = asyncio.Event()

    async def wait(_):
        entered.set()
        await asyncio.Future()

    runner.handler = wait
    assert (await analyst.start()).status_code == 202
    await asyncio.wait_for(entered.wait(), 5)
    await runner.service.shutdown()
    runner.service = ProfileAnalysisService(clock=runner.clock, transport=httpx.MockTransport(lambda _: reply()))
    app.state.profile_analysis = runner.service
    unexpired = await analyst.get()
    active = unexpired['run']['running']
    assert active['sent_at'] is not None and unexpired['run']['remaining'] == 4
    runner.clock.advance(seconds=settings.profile_analysis_deadline_s)
    expired = (await analyst.get())['run']
    assert expired['running'] is None and expired['remaining'] == 4
    assert expired['last']['id'] == active['id'] and expired['last']['outcome'] == 'failed'
    _, state = await run_once(analyst, runner)
    old, new = (await db.scalars(select(ProfileAnalysisRun).order_by(ProfileAnalysisRun.started_at))).all()
    assert old.finished_at == old.deadline_at and old.outcome == 'failed'
    assert str(new.id) == state['run']['last']['id'] and new.outcome == 'done'


async def test_lifespan_awaits_worker_cancellation_before_dispose(analyst, runner, monkeypatch, db, tmp_path):
    entered, events = asyncio.Event(), []

    async def provider(_):
        try:
            entered.set()
            await asyncio.Future()
        finally:
            await asyncio.sleep(0)  # cancellation cleanup itself takes an await
            events.append('cancelled')

    async def dispose():
        events.append('disposed')

    monkeypatch.setattr('src.main.async_engine', SimpleNamespace(dispose=dispose))
    monkeypatch.setattr(settings, 'email_capture_dir', tmp_path)
    runner.handler = provider
    async with lifespan(app):
        assert (await analyst.start()).status_code == 202
        await asyncio.wait_for(entered.wait(), 5)
    assert events == ['cancelled', 'disposed'] and not runner.service.tasks
    row = (await db.scalars(select(ProfileAnalysisRun))).one()
    assert row.sent_at is not None and row.finished_at is None


async def test_simultaneous_starts_for_same_profile(analyst, runner, gate_claim, db):
    responses = await asyncio.gather(analyst.start(), analyst.start())
    accepted, refused = sorted(responses, key=lambda r: r.status_code)
    assert accepted.status_code == 202
    detail = error(refused, 409, 'analysis_running', state=True)
    assert detail['state']['run']['running']['id'] == accepted.json()['run']['running']['id']
    gate_claim()
    await settle(runner)
    assert (await db.scalar(select(func.count()).select_from(ProfileAnalysisRun))) == len(runner.calls) == 1


async def test_capacity_is_reserved_across_concurrent_inserts(make_analyst, runner, gate_claim, db):
    capacity = 8
    analysts = [await make_analyst(i) for i in range(capacity + 1)]
    responses = await asyncio.gather(*(a.start() for a in analysts))
    assert sorted(r.status_code for r in responses) == [202] * capacity + [503]
    refused = next(a for a, r in zip(analysts, responses) if r.status_code == 503)
    error(next(r for r in responses if r.status_code == 503), 503, 'analysis_busy')
    assert not runner.calls
    assert await db.scalar(select(func.count()).select_from(ProfileAnalysisRun)) == capacity
    assert await db.scalar(select(ProfileAnalysisRun.id).where(ProfileAnalysisRun.profile_id == refused.profile_id)) is None
    await db.rollback()
    gate_claim()
    await settle(runner)
    assert len(runner.calls) == capacity
    await run_once(refused, runner)


async def test_scheduler_failure_finishes_unsent_and_releases_slot(analyst, runner, db, monkeypatch):
    from src.profile_analysis import service

    def fail(_):
        raise RuntimeError('invented scheduler failure')

    with monkeypatch.context() as patch:
        patch.setattr(service, 'asyncio', SimpleNamespace(create_task=fail))
        with pytest.raises(RuntimeError, match='invented scheduler failure'):
            await analyst.start()
    row = (await db.scalars(select(ProfileAnalysisRun))).one()
    assert row.outcome == 'failed' and row.finished_at is not None and row.sent_at is None
    assert not runner.calls and not runner.service.tasks and not runner.service._reserved
    await run_once(analyst, runner)



async def test_snapshot_clock_after_transaction_setup_and_wire_precision(analyst, runner, gate_claim, monkeypatch):
    execute = AsyncSession.execute

    async def delayed(db, statement, *args, **kwargs):
        result = await execute(db, statement, *args, **kwargs)
        if str(statement) == 'SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY':
            runner.clock.advance(seconds=1)
        return result

    monkeypatch.setattr(AsyncSession, 'execute', delayed)
    now = runner.clock()
    stamp = (await analyst.get())['now']
    assert datetime.fromisoformat(stamp) == now + timedelta(seconds=1)
    assert stamp.endswith('.000000Z')
    started = await analyst.start()
    assert started.status_code == 202 and started.json()['now'].endswith('.000000Z')
    detail = error(await analyst.start(), 409, 'analysis_running', state=True)
    assert detail['state']['now'].endswith('.000000Z')
    gate_claim()
    await settle(runner)


@pytest.mark.parametrize('remaining_before_deadline', [2, -1])
async def test_claim_commit_delay_aborts_without_counting(analyst, runner, db, monkeypatch, remaining_before_deadline):
    begin = service.SessionMaker.begin
    first = True

    @asynccontextmanager
    async def delayed_begin():
        nonlocal first
        async with begin() as session:
            yield session
            if first:
                first = False
                runner.clock.advance(seconds=settings.profile_analysis_deadline_s - remaining_before_deadline)

    monkeypatch.setattr(service, 'SessionMaker', SimpleNamespace(begin=delayed_begin))
    started, state = await run_once(analyst, runner)
    assert not runner.calls and state['run']['remaining'] == 5
    assert state['run']['last']['outcome'] == 'failed'
    row = (await db.scalars(select(ProfileAnalysisRun))).one()
    assert str(row.id) == started['run']['running']['id'] and row.sent_at is None


async def test_expired_claim_cleanup_leaves_retired_status_and_newer_analysis(analyst, runner, db, monkeypatch):
    claim = runner.service._claim
    committed = asyncio.Event()
    release = asyncio.Event()

    async def wait_after_commit(*args):
        result = await claim(*args)
        if not committed.is_set():
            committed.set()
            await release.wait()
        return result

    monkeypatch.setattr(runner.service, '_claim', wait_after_commit)
    started = await analyst.start()
    assert started.status_code == 202
    first = started.json()['run']['running']['id']
    await asyncio.wait_for(committed.wait(), timeout=5)
    older_worker, = runner.service.tasks
    try:
        runner.clock.advance(seconds=settings.profile_analysis_deadline_s + 1)
        started = await analyst.start()
        assert started.status_code == 202
        second = started.json()['run']['running']['id']
        newer_worker, = runner.service.tasks - {older_worker}
        await asyncio.wait_for(newer_worker, timeout=5)
        saved = (await analyst.get())['analysis']
        assert saved is not None
    finally:
        release.set()
    await settle(runner)
    state = await analyst.get()
    assert state['analysis'] == saved and state['run']['last']['id'] == second
    assert state['run']['remaining'] == 4 and len(runner.calls) == 1
    older = await db.get(ProfileAnalysisRun, UUID(first))
    assert older.sent_at is None and older.outcome.value == 'failed' and older.finished_at == older.deadline_at


async def test_oversized_request_is_rejected_before_claim(analyst, runner, monkeypatch, db):
    from sqlalchemy import event

    # Force the byte-cap check without building an invalid or oversized profile.
    monkeypatch.setattr(openrouter, '_REQUEST_LIMIT', 1)
    claim_updates = []

    def record_claim(conn, cursor, statement, parameters, context, executemany):
        if statement.startswith('UPDATE profile_analysis_runs SET sent_at'):
            claim_updates.append(statement)

    engine = service.SessionMaker.kw['bind'].sync_engine
    event.listen(engine, 'before_cursor_execute', record_claim)
    try:
        _, state = await run_once(analyst, runner)
    finally:
        event.remove(engine, 'before_cursor_execute', record_claim)
    assert not claim_updates and not runner.calls
    assert state['run']['last']['outcome'] == 'failed' and state['run']['remaining'] == 5
    assert (await db.scalars(select(ProfileAnalysisRun))).one().sent_at is None


async def test_stalled_transport_cancels_within_deadline(analyst, runner, monkeypatch, caplog):
    cancelled = asyncio.Event()

    async def stall(_):
        try:
            await asyncio.Future()
        finally:
            cancelled.set()

    timeout = asyncio.timeout
    budgets = []

    def short_timeout(budget):
        budgets.append(budget)
        return timeout(0.02)

    monkeypatch.setattr(openrouter, 'asyncio', SimpleNamespace(timeout=short_timeout))
    runner.handler = stall
    with caplog.at_level('INFO'):
        _, state = await run_once(analyst, runner)
    assert cancelled.is_set() and budgets == [327]
    assert state['run']['last']['outcome'] == 'failed' and state['run']['remaining'] == 4
    assert state['analysis'] is None and 'TimeoutError' in caplog.text
