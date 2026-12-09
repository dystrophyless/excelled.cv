import asyncio
import json
import logging
from datetime import datetime, timedelta
from types import SimpleNamespace
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.career import answers
from src.career.models import CareerResult, CareerRun, CareerRunOutcome as Outcome
from src.config import settings
from src.database import SessionMaker
from src.main import app
from src.profiles.models import StudentProfile
from tests.conftest import cookie

BASE = '/api/student/career'
RAW_ONLY = 'fabricated-private-provider-response-example'
ABOUT = 'I built an inventory API in Python.'


def reply(*, empty=False):
    directions = [] if empty else [dict(id='backend-python', evidence=[
        dict(id='e1', kind='picked', kind_id='build-software', source_id='', field='', quote=''),
        dict(id='e2', kind='done', kind_id='', source_id='s1', field='about', quote=ABOUT),
        dict(id='e3', kind='related', kind_id='', source_id='s1', field='about', quote=RAW_ONLY),
    ], why_clauses=[dict(text='You built an inventory API.', claim='did', support=['e2'])])]
    return httpx.Response(200, json={
        'provider': 'DeepInfra', 'choices': [{'message': {'content': json.dumps({'directions': directions}),
                                                           'reasoning': RAW_ONLY}}],
    })


@pytest.fixture
async def runner(monkeypatch):
    async with SessionMaker() as db:
        now = await db.scalar(select(func.clock_timestamp()))
    r = SimpleNamespace(now=now, calls=[], handler=lambda _: reply())

    async def mock(request):
        payload = json.loads(json.loads(request.content)['messages'][1]['content'])
        r.calls.append(payload)
        response = r.handler(request)
        return await response if asyncio.iscoroutine(response) else response

    monkeypatch.setattr(settings, 'openrouter_api_key', SecretStr('invented-test-key'))
    r.transport = httpx.MockTransport(mock)
    previous = app.state.career
    r.service = type(previous)(clock=lambda: r.now, transport=r.transport)
    app.state.career = r.service
    try:
        yield r
    finally:
        await r.service.shutdown()
        app.state.career = previous


class API:
    def __init__(self, client, account_id, profile_id, headers):
        self.client, self.id, self.profile_id, self.headers = client, account_id, profile_id, headers

    async def get(self):
        response = await self.client.get(BASE, headers=self.headers)
        assert response.status_code == 200, response.text
        assert response.headers['cache-control'] == 'no-store'
        return response.json()

    async def put(self, kinds=('build-software',), **overrides):
        return await self.client.put(BASE + '/answers', headers=self.headers,
                                     json=dict(account_id=self.id, expected_revision=None,
                                               kinds=list(kinds), not_sure=False) | overrides)

    async def start(self, revision=1, expected=None, **overrides):
        return await self.client.post(BASE + '/runs', headers=self.headers,
                                      json=dict(account_id=self.id, expected_made_at=expected,
                                                answers_revision=revision) | overrides)


@pytest.fixture
def make_api(client, make_user, make_student_profile, make_session):
    async def make(index=1):
        user = await make_user(email=f'career-{index}@example.test')
        profile = await make_student_profile(user, full_name=f'Invented Person {index}', about=ABOUT)
        _, raw = await make_session(user)
        return API(client, user.id, profile.id, cookie(raw))
    return make


@pytest.fixture
async def api(make_api):
    return await make_api()


def check(response, status, code=None, *, state=False):
    assert response.status_code == status, response.text
    assert response.headers['cache-control'] == 'no-store'
    data = response.json()
    if code:
        data = data['detail']
        assert data['code'] == code and data['message']
        assert ('state' in data) == state
    return data


async def settle(runner):
    await asyncio.wait_for(asyncio.gather(*runner.service.tasks), 5)


def hold_transport(runner):
    started, release = asyncio.Event(), asyncio.Event()

    async def handler(_):
        started.set()
        await release.wait()
        return reply()

    runner.handler = handler
    return started, release


async def wait(event):
    await asyncio.wait_for(event.wait(), 5)


def run_row(api, started, outcome=None):
    return CareerRun(id=uuid4(), profile_id=api.profile_id, started_at=started,
                     deadline_at=started + timedelta(seconds=120),
                     finished_at=started + timedelta(seconds=1) if outcome else None, outcome=outcome)


async def test_first_run_and_storage_use_grounded_data_only(api, runner, db, caplog):
    caplog.set_level(logging.INFO)
    saved_answers = check(await api.put(), 200)['answers']
    assert saved_answers['revision'] == 1
    assert (await api.get())['prefill'] == ['build-software']
    accepted = check(await api.start(), 202)
    assert accepted['result'] is None and accepted['run']['remaining'] == 4
    run_id = accepted['run']['running']['id']
    await settle(runner)
    state = await api.get()
    assert state['run']['last']['id'] == run_id and state['run']['last']['outcome'] == 'done'
    assert state['run']['running'] is None and state['run']['remaining'] == 4
    assert state['result']['stale'] == [] and not state['result']['not_sure']
    direction, = state['result']['directions']
    assert direction['id'] == 'backend-python' and direction['group'] == 'backend'
    assert not direction['worth_exploring'] and direction['why'] == 'You built an inventory API.'
    assert direction['openings']['items'] == []
    assert [item['kind'] for item in direction['evidence']] == ['picked', 'done']
    row = await db.get(CareerResult, api.profile_id)
    assert row is not None and len(row.answers_fp) == len(row.profile_fp) == 64
    assert len(row.directions[0]['evidence']) == 2 and row.directions[0]['evidence'][1]['record_hash']
    assert RAW_ONLY not in json.dumps(row.directions) + json.dumps(state) + caplog.text
    assert ABOUT not in caplog.text
    assert runner.calls[0]['student']['records'][0]['about'] == ABOUT
    assert runner.calls[0]['answers']['kinds'][0]['id'] == 'build-software'
    check(await api.start(expected=None), 409, 'career_changed', state=True)


async def test_answers_required_mismatch_and_no_key_or_capacity(api, runner, monkeypatch, db):
    check(await api.start(), 409, 'answers_required', state=True)
    check(await api.put(account_id=api.id + 1), 409, 'account_changed')
    check(await api.start(account_id=api.id + 1), 409, 'account_changed')
    a = check(await api.put(), 200)['answers']['revision']
    b = check(await api.put(('design',), expected_revision=1), 200)['answers']['revision']
    assert b == a + 1
    assert check(await api.start(a), 409, 'answers_changed', state=True)['state']['answers']['revision'] == b
    monkeypatch.setattr(settings, 'openrouter_api_key', None)
    check(await api.start(b), 503, 'career_unavailable')
    assert not (await api.get())['run']['available']
    monkeypatch.setattr(settings, 'openrouter_api_key', SecretStr('invented-test-key'))
    runner.service.capacity = 0
    check(await api.start(b), 503, 'career_busy')
    assert not runner.calls and await db.scalar(select(func.count()).select_from(CareerRun)) == 0


def gate_first_profile_lock(monkeypatch):
    """Pause request A with the row locked; observe request B actually waiting on A in PostgreSQL."""
    locked, second, release = asyncio.Event(), asyncio.Event(), asyncio.Event()
    pids = []
    original = answers.lock_profile

    async def wrap(db, profile_id):
        pid = await db.scalar(select(func.pg_backend_pid()))
        pids.append(pid)
        if len(pids) == 1:
            found = await original(db, profile_id)
            locked.set()
            await release.wait()
            return found
        if len(pids) == 2:
            second.set()
        return await original(db, profile_id)

    monkeypatch.setattr(answers, 'lock_profile', wrap)

    async def wait_for_contention():
        await wait(second)
        assert pids[0] != pids[1]
        async with SessionMaker() as db, asyncio.timeout(5):
            while pids[0] not in await db.scalar(select(func.pg_blocking_pids(pids[1]))):
                pass  # Every iteration awaits a real database round trip.
        release.set()

    return locked, wait_for_contention, release


@pytest.mark.parametrize('second_action', ['start', 'put'])
async def test_post_lock_wins_against_second_post_or_answer_write(api, runner, monkeypatch, db, second_action):
    check(await api.put(), 200)
    locked, contention, release_lock = gate_first_profile_lock(monkeypatch)
    sent, release_transport = hold_transport(runner)
    first = asyncio.create_task(api.start())
    second = None
    try:
        await wait(locked)
        second = asyncio.create_task(api.start() if second_action == 'start' else api.put(('design',), expected_revision=1))
        await contention()
        check(await first, 202)
        check(await second, 409, 'career_running', state=second_action == 'start')
        await wait(sent)
        assert runner.calls[0]['answers']['kinds'][0]['id'] == 'build-software'
    finally:
        release_lock.set()
        release_transport.set()
        await asyncio.gather(*(t for t in (first, second) if t is not None), return_exceptions=True)
    await settle(runner)
    assert len(runner.calls) == await db.scalar(select(func.count()).select_from(CareerRun)) == 1


async def test_put_returns_own_revision_even_if_another_put_commits_before_response(api, runner, monkeypatch):
    a_committed, b_committed = asyncio.Event(), asyncio.Event()
    original = AsyncSession.commit
    paused = False

    async def commit(db):
        nonlocal paused
        await original(db)
        if not paused:
            paused = True
            a_committed.set()
            await b_committed.wait()

    monkeypatch.setattr(AsyncSession, 'commit', commit)
    first = asyncio.create_task(api.put())
    try:
        await wait(a_committed)
        second = check(await api.put(('design',), expected_revision=1), 200)['answers']
    finally:
        b_committed.set()
        a_response, = await asyncio.gather(first, return_exceptions=True)
    a = check(a_response, 200)['answers']
    assert [a['revision'], second['revision']] == [1, 2]
    assert a['kinds'] == ['build-software'] and second['kinds'] == ['design']
    check(await api.start(a['revision']), 409, 'answers_changed', state=True)
    assert not runner.calls


async def test_limit_uses_start_time_exact_boundary_and_inflight_reservation(api, runner, db):
    check(await api.put(), 200)
    now = runner.now
    soon = now - timedelta(days=1) + timedelta(seconds=1)
    expired = run_row(api, now - timedelta(minutes=5))
    old = run_row(api, now - timedelta(days=1, seconds=10), Outcome.done)
    db.add_all([expired, old, run_row(api, soon, Outcome.done),
                *(run_row(api, now - timedelta(hours=i), Outcome.done) for i in (1, 2, 3)),
                run_row(api, now - timedelta(minutes=2), Outcome.failed),
                run_row(api, now - timedelta(minutes=1), Outcome.unavailable)])
    await db.commit()
    assert (await api.get())['run']['remaining'] == 1
    assert check(await api.start(), 202)['run']['remaining'] == 0
    await settle(runner)
    detail = check(await api.start(expected=(await api.get())['result']['made_at']), 429, 'career_limit', state=True)
    assert datetime.fromisoformat(detail['resets_at']) == now + timedelta(seconds=1)
    assert detail['state']['run']['resets_at'] == detail['resets_at']
    made_at = detail['state']['result']['made_at']
    revision = check(await api.put(('design',), expected_revision=1), 200)['answers']['revision']
    runner.now += timedelta(seconds=1)
    assert (await api.get())['run']['remaining'] == 1
    check(await api.start(revision, made_at), 202)
    await settle(runner)
    assert await db.scalar(select(CareerRun.id).where(CareerRun.id == old.id)) is None


@pytest.mark.parametrize('status,outcome', [(401, 'unavailable'), (402, 'unavailable'), (403, 'unavailable'),
                                           (404, 'unavailable'), (502, 'failed'), (200, 'failed')])
async def test_provider_http_or_invalid_envelope_does_not_count_and_preserves_answers(api, runner, caplog, status, outcome):
    runner.handler = lambda _: httpx.Response(status, text=RAW_ONLY)
    before = check(await api.put(), 200)['answers']
    check(await api.start(), 202)
    await settle(runner)
    state = await api.get()
    assert state['run']['last']['outcome'] == outcome and state['run']['remaining'] == 5
    assert state['result'] is None and state['answers'] == before
    assert RAW_ONLY not in caplog.text


@pytest.mark.parametrize('retire_first', [False, True])
async def test_expired_read_is_write_free_and_late_completion_never_stores(api, runner, retire_first):
    runner.now -= timedelta(seconds=120)
    check(await api.put(), 200)
    sent, release = hold_transport(runner)
    check(await api.start(), 202)
    try:
        await wait(sent)
        runner.now += timedelta(seconds=120)
        read = await api.get()
        assert read['run']['running'] is None and read['run']['remaining'] == 5
        last = read['run']['last']
        assert last['outcome'] == 'failed' and datetime.fromisoformat(last['finished_at']) == runner.now
        async with SessionMaker() as db:
            row = (await db.scalars(select(CareerRun))).one()
            assert row.sent_at is not None and row.finished_at is None
        if retire_first:
            check(await api.put(('design',), expected_revision=1), 200)
    finally:
        release.set()
    await settle(runner)
    async with SessionMaker() as db:
        row = (await db.scalars(select(CareerRun))).one()
        assert row.finished_at == runner.now and row.outcome == Outcome.failed
        assert await db.get(CareerResult, api.profile_id) is None


async def test_restart_cancels_worker_and_next_post_retires_at_deadline(api, runner, db):
    check(await api.put(), 200)
    sent, _ = hold_transport(runner)
    started = check(await api.start(), 202)['run']['running']
    await wait(sent)
    await runner.service.shutdown()
    assert not runner.service.tasks
    runner.service = type(runner.service)(clock=lambda: runner.now, transport=runner.transport)
    app.state.career = runner.service
    check(await api.start(), 409, 'career_running', state=True)
    previous_deadline = runner.now + timedelta(seconds=120)
    runner.now += timedelta(seconds=121)
    runner.handler = lambda _: reply(empty=True)
    check(await api.start(), 202)
    await settle(runner)
    state = await api.get()
    assert state['result']['empty'] and state['result']['directions'] == [] and state['run']['remaining'] == 4
    rows = (await db.scalars(select(CareerRun).order_by(CareerRun.started_at))).all()
    previous, current = rows
    assert str(previous.id) == started['id'] and previous.outcome == Outcome.failed
    assert previous.finished_at == previous_deadline and current.outcome == Outcome.done


async def test_result_uses_sent_fingerprints_and_old_not_sure(api, runner, db):
    check(await api.put((), not_sure=True), 200)
    sent, release = hold_transport(runner)
    check(await api.start(), 202)
    try:
        await wait(sent)
        await db.execute(update(StudentProfile).where(StudentProfile.id == api.profile_id).values(about='An edited bio.'))
        await db.commit()
    finally:
        release.set()
    await settle(runner)
    result = (await api.get())['result']
    assert result['stale'] == ['profile'] and result['not_sure']
    updated = check(await api.put(('design',), expected_revision=1), 200)['result']
    assert updated['stale'] == ['answers', 'profile'] and updated['not_sure']


async def test_only_owner_can_read_and_all_errors_are_private(api, runner, make_api, employer, student, caplog):
    check(await api.put(), 200)
    check(await api.start(), 202)
    await settle(runner)
    other = await make_api(2)
    state = await other.get()
    assert state['account_id'] == other.id and state['result'] is None and state['answers'] is None
    check(await other.start(account_id=api.id), 409, 'account_changed')
    for path, method, body in [('', 'GET', None), ('/answers', 'PUT', {}), ('/runs', 'POST', {})]:
        for headers, status in [({}, 401), (employer.headers, 403), (student.headers, 403)]:
            denied = await api.client.request(method, BASE + path, headers=headers, json=body)
            assert denied.status_code == status and denied.headers['cache-control'] == 'no-store'
            if status == 403:
                assert denied.json()['detail']['code'] == ('wrong_role' if headers == employer.headers
                                                           else 'student_profile_required')
    malformed = await api.client.put(BASE + '/answers', headers=api.headers, json={RAW_ONLY: RAW_ONLY})
    detail = check(malformed, 422)['detail']
    assert all('input' not in item for item in detail) and RAW_ONLY not in malformed.text + caplog.text
    too_large = await api.client.put(BASE + '/answers', headers=api.headers, content='a' * 1025)
    check(too_large, 422, 'malformed')


async def test_tab_b_put_holding_lock_wins_against_tab_a_post(api, runner, monkeypatch):
    initial = check(await api.put(), 200)['answers']['revision']
    locked, contention, release = gate_first_profile_lock(monkeypatch)
    update_b = asyncio.create_task(api.put(('design',), expected_revision=1))
    start_a = None
    try:
        await wait(locked)
        start_a = asyncio.create_task(api.start(initial))
        await contention()
        answers_b = check(await update_b, 200)['answers']
        detail = check(await start_a, 409, 'answers_changed', state=True)
        assert detail['state']['answers'] == answers_b
    finally:
        release.set()
        await asyncio.gather(*(t for t in (update_b, start_a) if t is not None), return_exceptions=True)
    assert not runner.calls


async def test_get_uses_one_repeatable_read_read_only_snapshot(api, runner, monkeypatch):
    from src.career import repository

    read_inputs = repository.read_inputs

    async def read_with_concurrent_write(db, profile_id):
        assert (await db.execute(text('SHOW transaction_isolation'))).scalar_one() == 'repeatable read'
        assert (await db.execute(text('SHOW transaction_read_only'))).scalar_one() == 'on'
        check(await api.put(('design',), expected_revision=1), 200)
        return await read_inputs(db, profile_id)

    check(await api.put(), 200)
    # Only intercept reads; a concurrent PUT must still build its own write snapshot normally.
    async def probe(db, profile_id):
        if (await db.execute(text('SHOW transaction_read_only'))).scalar_one() == 'on':
            return await read_with_concurrent_write(db, profile_id)
        return await read_inputs(db, profile_id)

    with monkeypatch.context() as patch:
        patch.setattr(repository, 'read_inputs', probe)
        assert (await api.get())['answers']['kinds'] == ['build-software']
    assert (await api.get())['answers']['kinds'] == ['design']


async def test_claim_margin_prevents_dispatch_when_worker_starts_too_late(api, runner, monkeypatch):
    claim = runner.service._claim

    async def delayed(job):
        runner.now += timedelta(seconds=111)
        return await claim(job)

    monkeypatch.setattr(runner.service, '_claim', delayed)
    check(await api.put(), 200)
    check(await api.start(), 202)
    await settle(runner)
    state = await api.get()
    assert state['run']['last']['outcome'] == 'failed' and state['run']['remaining'] == 5
    assert not runner.calls


@pytest.mark.parametrize('has_answers', [True, False])
async def test_concurrent_put_rejects_stale_revision_under_profile_lock(api, runner, monkeypatch, has_answers):
    revision = check(await api.put(), 200)['answers']['revision'] if has_answers else None
    locked, contention, release = gate_first_profile_lock(monkeypatch)
    winner = asyncio.create_task(api.put(('design',), expected_revision=revision))
    loser = None
    try:
        await wait(locked)
        loser = asyncio.create_task(api.put(('words',), expected_revision=revision))
        await contention()
        saved = check(await winner, 200)['answers']
        detail = check(await loser, 409, 'answers_changed', state=True)
        assert detail['state']['answers'] == saved == (await api.get())['answers']
    finally:
        release.set()
        await asyncio.gather(*(task for task in (winner, loser) if task is not None), return_exceptions=True)


async def test_blocked_result_save_past_db_deadline_preserves_previous_result(api, runner):
    check(await api.put(), 200)
    check(await api.start(), 202)
    await settle(runner)
    before = (await api.get())['result']
    assert before is not None and not before['empty']
    sent, release = asyncio.Event(), asyncio.Event()

    async def replacement(_):
        sent.set()
        await release.wait()
        return reply(empty=True)

    runner.handler = replacement
    check(await api.start(expected=before['made_at']), 202)
    try:
        await wait(sent)
        async with SessionMaker.begin() as blocker:
            await blocker.execute(select(CareerResult.profile_id).where(
                CareerResult.profile_id == api.profile_id,
            ).with_for_update())
            pid = await blocker.scalar(select(func.pg_backend_pid()))
            async with SessionMaker.begin() as observer:
                deadline = await observer.scalar(update(CareerRun).where(
                    CareerRun.profile_id == api.profile_id, CareerRun.finished_at.is_(None),
                ).values(deadline_at=func.clock_timestamp() + text("interval '2 seconds'")).returning(
                    CareerRun.deadline_at,
                ))
            release.set()
            async with SessionMaker() as observer, asyncio.timeout(5):
                while True:
                    await observer.execute(text('SELECT pg_stat_clear_snapshot()'))
                    if await observer.scalar(text('''
                        SELECT EXISTS (SELECT 1 FROM pg_stat_activity
                            WHERE :pid = ANY(pg_blocking_pids(pid)) AND query ILIKE '%career_results%')
                    '''), {'pid': pid}):
                        break
                assert await observer.scalar(select(func.clock_timestamp())) < deadline
                await observer.execute(text('SELECT pg_sleep_until(:deadline)').bindparams(deadline=deadline))
    finally:
        release.set()
    await settle(runner)
    state = await api.get()
    assert state['result'] == before
    assert state['run']['last']['outcome'] == 'failed'
    assert datetime.fromisoformat(state['run']['last']['finished_at']) == deadline
