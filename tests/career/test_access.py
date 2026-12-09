import logging

import pytest
from sqlalchemy import func, select

from src.career.models import CareerAnswers, CareerRun
from src.users.models import UserRole
from tests.career.test_runs import BASE, check, reply, runner, settle  # noqa: F401
from tests.conftest import cookie


async def sign_in(client, email):
    response = await client.post('/api/auth/token', data={'username': email, 'password': 'correct-horse'})
    assert response.status_code == 200, response.text
    return response.json()['account']['id']


def answers_body(account_id):
    return dict(account_id=account_id, expected_revision=None, kinds=['build-software'], not_sure=False)


def run_body(account_id, revision=1):
    return dict(account_id=account_id, expected_made_at=None, answers_revision=revision)


@pytest.mark.parametrize('role,code,status', [
    (None, 'not_signed_in', 401),
    (UserRole.employer, 'wrong_role', 403),
    (UserRole.student, 'student_profile_required', 403),
])
async def test_access_guards_every_endpoint_even_with_valid_body(client, make_user, role, code, status):
    email = 'career-visitor@example.test'
    if role is not None:
        await make_user(email=email, role=role)
    account_id = await sign_in(client, email) if role else 1
    check(await client.get(BASE), status, code)
    check(await client.put(BASE + '/answers', json=answers_body(account_id)), status, code)
    check(await client.post(BASE + '/runs', json=run_body(account_id)), status, code)


async def test_creating_profile_opens_career_and_zero_reviewed_skills_can_run(client, make_user, runner):
    email = 'new-student@example.test'
    await make_user(email=email)
    account_id = await sign_in(client, email)
    check(await client.get(BASE), 403, 'student_profile_required')
    response = await client.post('/api/student/profile', json={
        'full_name': 'Example Student', 'university': 'Example Academy', 'degree': 'bachelor',
        'major': 'Computer Science', 'study_year': 1, 'position_types': ['internship'],
        'looking_for_fields': ['backend'],
    })
    assert response.status_code == 201, response.text
    state = check(await client.get(BASE), 200)
    assert state['prefill'] == ['build-software'] and state['answers'] is None and state['result'] is None
    saved = check(await client.put(BASE + '/answers', json=answers_body(account_id)), 200)
    runner.handler = lambda _: reply(empty=True)
    check(await client.post(BASE + '/runs', json=run_body(account_id, saved['answers']['revision'])), 202)
    await settle(runner)
    state = check(await client.get(BASE), 200)
    assert state['run']['last']['outcome'] == 'done' and state['result']['empty']
    assert not any(record['kind'] == 'skill' for record in runner.calls[0]['student']['records'])


async def test_cookie_account_switch_rejects_old_mutations_and_never_returns_old_state(
    client, make_user, make_student_profile, runner, db,
):
    email_a, email_b = 'demo-student-a@example.test', 'demo-student-b@example.test'
    for email in (email_a, email_b):
        user = await make_user(email=email)
        await make_student_profile(user, full_name='Example Student', university='Example Academy')
    account_a = await sign_in(client, email_a)
    revoked_cookie = client.cookies['novio_session']
    runner.handler = lambda _: reply(empty=True)
    check(await client.put(BASE + '/answers', json=answers_body(account_a)), 200)
    check(await client.post(BASE + '/runs', json=run_body(account_a)), 202)
    await settle(runner)
    assert check(await client.get(BASE), 200)['result']['empty']
    assert (await client.post('/api/auth/sign-out')).status_code == 204
    check(await client.get(BASE, headers=cookie(revoked_cookie)), 401, 'not_signed_in')
    account_b = await sign_in(client, email_b)
    check(await client.put(BASE + '/answers', json=answers_body(account_a)), 409, 'account_changed')
    check(await client.post(BASE + '/runs', json=run_body(account_a)), 409, 'account_changed')
    state = check(await client.get(BASE), 200)
    assert state['account_id'] == account_b and state['answers'] is None and state['result'] is None
    assert state['run']['last'] is None and state['run']['remaining'] == 5
    assert await db.scalar(select(func.count()).select_from(CareerAnswers)) == 1
    assert await db.scalar(select(func.count()).select_from(CareerRun)) == 1


@pytest.mark.parametrize('suffix,method,payload', [
    ('/answers', 'PUT', {'not_sure': 'invented-private-value', 'invented-private-field': 'invented-private-value'}),
    ('/runs', 'POST', {'expected_made_at': 'invented-private-value', 'invented-private-field': 'invented-private-value'}),
])
async def test_invalid_input_values_and_extra_field_names_are_not_returned_or_logged(
    client, make_user, make_student_profile, caplog, suffix, method, payload,
):
    email = 'career-malformed@example.test'
    user = await make_user(email=email)
    await make_student_profile(user, full_name='Example Student', university='Example Academy')
    account_id = await sign_in(client, email)
    caplog.set_level(logging.INFO)
    base = answers_body(account_id) if method == 'PUT' else run_body(account_id)
    response = await client.request(method, BASE + suffix, json=base | payload)
    items = check(response, 422)['detail']
    assert len(items) == 2 and all(set(item) == {'loc', 'type', 'msg'} for item in items)
    assert 'invented-private-' not in response.text + caplog.text


async def test_uvicorn_access_log_strips_queries_for_entire_career_prefix(caplog, monkeypatch):
    import asyncio

    import httpx
    from uvicorn import Config
    from uvicorn.logging import AccessFormatter
    from uvicorn.protocols.http.h11_impl import H11Protocol
    from uvicorn.server import ServerState

    from src.applications import outbox
    from src.main import app

    monkeypatch.setattr(outbox, 'build_sender', lambda: None)
    logger = logging.getLogger('uvicorn.access')
    monkeypatch.setattr(logger, 'propagate', True)
    caplog.set_level(logging.INFO, logger='uvicorn.access')
    config = Config(app, http='h11', log_config=None)
    paths = [BASE, BASE + '/', BASE + '/answers', BASE.replace('career', '%63areer') + '/future', BASE + '-public']
    async with app.router.lifespan_context(app):
        loop = asyncio.get_running_loop()
        async with await loop.create_server(lambda: H11Protocol(config, ServerState(), {}), '127.0.0.1', 0) as server:
            port = server.sockets[0].getsockname()[1]
            async with httpx.AsyncClient(base_url=f'http://127.0.0.1:{port}', trust_env=False) as client:
                for path in paths:
                    await client.get(path + '?private=invented-query')
    formatter = AccessFormatter('%(request_line)s')
    lines = [formatter.format(record) for record in caplog.records if record.name == 'uvicorn.access']
    expected = [path.replace('%63areer', 'career') for path in paths[:-1]] + [paths[-1] + '?private=invented-query']
    assert lines == [f'GET {path} HTTP/1.1' for path in expected]
