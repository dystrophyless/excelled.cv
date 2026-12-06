"""Production wording requests on the saved analysis."""

import asyncio
import json
from copy import deepcopy
from datetime import datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import delete, select

from src.config import settings
from src.main import app
from src.profile_analysis.assets import OPENROUTER_ROUTE, REFINEMENT_SYSTEM
from src.profile_analysis.inputs import compact_json
from src.profile_analysis.models import ProfileAnalysis, ProfileRefinementCall
from src.profile_analysis.openrouter import ENDPOINT
from src.profiles.models import StudentProfile
from tests.profile_analysis.conftest import ARGUMENTS, BASE, PROFILE_STEP, PROJECT, error, reply, run_once, save_profile
from tests.profile_analysis.conftest import save_skills

@pytest.mark.parametrize(('kind', 'placement'), [('prepend', 'start'), ('append', 'end')])
async def test_add_wording_uses_surrounding_text(analyst, runner, kind, placement):
    step = deepcopy(PROFILE_STEP)
    step['edit_target'] = {'kind': kind, 'path': '/student_data/profile/projects/0/description'}
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [step]})
    _, state = await run_once(analyst, runner)
    refinement = state['analysis']['improvements'][0]['refinement']
    assert refinement['placement'] == placement and refinement['original_text'] is None
    runner.calls.clear()
    runner.handler = lambda _: reply({'action': 'generate_rewrite', 'before': '', 'after': 'For classmates.',
                                     'explanation': 'Added context.', 'evidence': [
        {'source_field': '/student_data/profile/surrounding_text', 'excerpt': PROJECT['description']}]})
    response = await submit(analyst, state['analysis']['made_at'])
    assert response.status_code == 200, response.text
    assert response.json()['before'] == ''
    request = json.loads(json.loads(runner.calls[-1].content)['messages'][1]['content'])
    assert request['student_data']['profile'] == {'original_text': '', 'surrounding_text': PROJECT['description']}


FACT = {'index': 0, 'action': 'answer', 'answer': 'My classmates'}
PRESERVE = {'action': 'preserve_original', 'original_text': PROJECT['description'], 'guidance': 'Keep the original.'}


async def submit(analyst, made_at, **overrides):
    return await analyst.client.post(BASE + '/refinements', headers=analyst.headers, json={
        'account_id': analyst.id, 'made_at': made_at, 'recommendation_id': 'r1', 'answers': [FACT],
    } | overrides)


async def test_saved_recommendation_can_be_refined(analyst, runner):
    _, state = await run_once(analyst, runner)
    original = PROJECT['description']
    runner.handler = lambda _: reply({'action': 'preserve_original', 'original_text': original,
                                      'guidance': 'Keep the original.'})
    response = await submit(analyst, state['analysis']['made_at'])
    assert response.status_code == 200, response.text
    assert response.json() == {'action': 'preserve_original', 'original_text': original,
                               'guidance': 'Keep the original.', 'refinements': (await analyst.get())['refinements']}
    assert response.json()['refinements']['remaining'] == 19


@pytest.fixture
async def saved(analyst, runner):
    step = deepcopy(PROFILE_STEP)
    step['refinement_questions'] += [
        {'question': 'How many used it?', 'dimension': 'scale', 'options': ['10–30', 'None']},
    ]
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [step]})
    _, state = await run_once(analyst, runner)
    runner.calls.clear()
    runner.handler = lambda _: reply(PRESERVE)
    return state['analysis']['made_at']


async def rows(db):
    return (await db.scalars(select(ProfileRefinementCall).order_by(ProfileRefinementCall.started_at))).all()


async def seed_calls(db, profile_id, at, count, *, pending=False):
    db.add_all(ProfileRefinementCall(id=uuid4(), profile_id=profile_id, started_at=at,
                                    finished_at=None if pending else at) for _ in range(count))
    await db.commit()


async def test_access_guards_precede_body_read(client, student, employer):
    async def unreadable():
        pytest.fail('body read before authorization')
        yield b''

    for headers, status, code in (
        ({}, 401, 'not_signed_in'), (employer.headers, 403, 'wrong_role'),
        (student.headers, 403, 'student_profile_required'),
    ):
        error(await client.post(BASE + '/refinements', headers=headers, content=unreadable()), status, code)


async def test_foreign_account_and_missing_key(analyst, make_analyst, runner, saved, db, monkeypatch):
    other = await make_analyst(1)
    error(await submit(other, saved, account_id=analyst.id), 409, 'account_changed')
    error(await submit(other, saved), 409, 'analysis_changed', state=True)
    monkeypatch.setattr(settings, 'openrouter_api_key', None)
    error(await submit(other, saved, account_id=analyst.id), 409, 'account_changed')
    error(await submit(analyst, saved), 503, 'analysis_unavailable')
    assert not runner.calls and not await rows(db)


async def test_completeness_precedes_analysis_version(analyst, runner, saved, db):
    await save_skills(analyst, ['Python'])
    stale = (runner.clock() - timedelta(days=1)).isoformat()
    detail = error(await submit(analyst, stale), 409, 'profile_incomplete', state=True)
    assert detail['state'] == await analyst.get()
    assert not detail['state']['complete']
    assert not runner.calls and not await rows(db)


async def test_replaced_analysis_precedes_step_and_answers(analyst, runner, saved, db):
    stale = (runner.clock() - timedelta(days=1)).isoformat()
    response = await submit(analyst, stale, recommendation_id='unknown', answers=[])
    assert error(response, 409, 'analysis_changed', state=True)['state'] == await analyst.get()
    assert not runner.calls and not await rows(db)


@pytest.mark.parametrize('reason', ['out_of_date', 'unknown', 'no_questions'])
async def test_step_unavailable_precedes_binding(analyst, runner, saved, db, reason):
    recommendation = 'r1'
    if reason == 'out_of_date':
        await save_profile(analyst, about='A changed biography.')
    elif reason == 'unknown':
        recommendation = 'unknown'
    else:
        analysis = await db.get(ProfileAnalysis, analyst.profile_id)
        analysis.improvements = [analysis.improvements[0] | {'refinement': None}]
        await db.commit()
    error(await submit(analyst, saved, recommendation_id=recommendation, answers=[]), 404, 'refinement_unavailable')
    assert not runner.calls and not await rows(db)


@pytest.mark.parametrize('answers', [
    [FACT | {'index': 1}, {'index': 0, 'action': 'not_measured'}],
    [{'index': 1, 'action': 'not_measured'}],
    [FACT, FACT], [FACT | {'index': 3}], [],
    [FACT | {'index': '0'}], [FACT | {'index': True}], [FACT | {'answer': '   '}],
    [FACT | {'extra': 'not allowed'}], [{'index': 1, 'action': 'not_measured', 'answer': 'not allowed'}],
])
async def test_invalid_answers(analyst, runner, saved, db, answers):
    error(await submit(analyst, saved, answers=answers), 422, 'malformed')
    assert not runner.calls and not await rows(db)


async def test_extra_field_and_body_cap_including_streams(analyst, runner, saved, db):
    error(await submit(analyst, saved, extra=True), 422, 'malformed')
    body = json.dumps({'account_id': analyst.id, 'made_at': saved, 'recommendation_id': 'r1', 'answers': [FACT]}).encode()
    padding = b' ' * (128 * 1024 - len(body))

    async def oversized_stream():
        yield body
        yield padding
        yield b' '

    for content in (body + padding + b' ', oversized_stream()):
        response = await analyst.client.post(BASE + '/refinements', headers=analyst.headers, content=content)
        error(response, 422, 'malformed')
    assert not runner.calls and not await rows(db)
    response = await analyst.client.post(BASE + '/refinements', headers=analyst.headers, content=body + padding)
    assert response.status_code == 200, response.text


async def test_exact_outbound_and_no_answer_persistence(analyst, runner, saved, db, caplog):
    known = 'Invented Student 0'
    email = 'questions@example.test'
    handle = '@option'
    marker = 'invented-answer-unique'
    analysis = await db.get(ProfileAnalysis, analyst.profile_id)
    step = deepcopy(analysis.improvements[0])
    step.update(title=f'Ask {known}', action=f'Ask {handle}', reason='not sent')
    question = step['refinement']['questions'][1]
    question.update(question=f'How many contacted {email}?', options=[known, handle, '10–30'])
    # Poison the cached display text: the provider must receive the current snapshot's text instead.
    step['refinement']['original_text'] = 'do not send this cache'
    analysis.improvements = [step]
    await db.commit()
    runner.handler = lambda _: reply({
        'action': 'generate_rewrite', 'before': PROJECT['description'], 'after': 'Tracked supplies for classmates.',
        'explanation': 'The answer names the audience.',
        'evidence': [{'source_field': '/answers/0/answer', 'excerpt': 'Classmates'}],
    })
    with caplog.at_level('INFO'):
        response = await submit(analyst, saved, answers=[{'index': 1, 'action': 'not_measured'},
                                                        FACT | {'answer': f'Classmates {known} {email} {marker}'}])
    assert response.status_code == 200, response.text
    assert response.json()['action'] == 'generate_rewrite' and 'evidence' not in response.json()
    request, = runner.calls
    route = OPENROUTER_ROUTE
    assert str(request.url) == ENDPOINT and request.method == 'POST'
    assert request.headers['Authorization'] == 'Bearer invented-test-key'
    assert json.loads(request.content) == {
        'model': route['model'], 'response_format': {'type': 'json_object'}, 'stream': False,
        'reasoning': {'effort': 'high'},
        'provider': {'order': route['order'], 'only': route['order'], 'require_parameters': True, 'allow_fallbacks': False,
                     'zdr': True, 'data_collection': 'deny', 'max_price': route['max_price']},
        'messages': [{'role': 'system', 'content': REFINEMENT_SYSTEM}, {'role': 'user', 'content': compact_json({
            'operation': 'refinement', 'student_data': {'profile': {'original_text': PROJECT['description']}},
            'recommendation': {'title': 'Ask [redacted]', 'action': 'Ask [link]'},
            'answers': [
                {'question': 'Who used it?', 'dimension': 'context', 'options': ['Classmates', 'No users'],
                 'action': 'answer', 'answer': f'Classmates [redacted] [email] {marker}'},
                {'question': 'How many contacted [email]?', 'dimension': 'scale',
                 'options': ['[redacted]', '[link]', '10–30'], 'action': 'not_measured'},
            ],
        })}],
    }
    assert 'Profile refinement' in caplog.text
    assert not any(value in caplog.text for value in (marker, known, email, 'invented-test-key', 'Tracked supplies'))
    call, = await rows(db)
    assert call.finished_at is not None
    assert set(ProfileRefinementCall.__table__.c.keys()) == {'id', 'profile_id', 'started_at', 'finished_at'}
    await db.refresh(analysis)
    assert analysis.improvements == [step]
    assert (await analyst.get())['run']['remaining'] == 4


async def test_twenty_successes_then_twenty_first_and_24h_reset(analyst, runner, saved, db):
    for count in range(20):
        response = await submit(analyst, saved)
        assert response.status_code == 200, response.text
        assert response.json()['refinements']['remaining'] == 19 - count
    detail = error(await submit(analyst, saved), 429, 'refinement_limit', state=True)
    assert detail['state'] == await analyst.get()
    assert datetime.fromisoformat(detail['resets_at']) == runner.clock() + timedelta(hours=24)
    assert detail['resets_at'] == detail['state']['refinements']['resets_at']
    assert len(runner.calls) == len(await rows(db)) == 20
    await db.rollback()
    runner.clock.advance(hours=24)
    assert (await analyst.get())['refinements'] == {'remaining': 20, 'resets_at': None}
    assert (await submit(analyst, saved)).status_code == 200
    assert len(await rows(db)) == 1  # The insert pruned expired rows.


@pytest.mark.parametrize('mode', ['provider', 'shape', 'original', 'evidence', 'timeout'])
async def test_failed_calls_refund(analyst, runner, saved, db, monkeypatch, mode):
    async def stall(_):
        await asyncio.Event().wait()

    if mode == 'timeout':
        assert settings.refinement_deadline_s == 120
        monkeypatch.setattr(settings, 'refinement_deadline_s', 1)
    rewrite = {'action': 'generate_rewrite', 'before': PROJECT['description'], 'after': 'Updated.',
               'explanation': 'Clearer.', 'evidence': [{'source_field': '/answers/1/answer', 'excerpt': 'classmates'}]}
    runner.handler = {
        'provider': lambda _: httpx.Response(403), 'shape': lambda _: reply(PRESERVE | {'extra': 1}),
        'original': lambda _: reply(PRESERVE | {'original_text': 'wrong'}), 'evidence': lambda _: reply(rewrite),
        'timeout': stall,
    }[mode]
    response = await asyncio.wait_for(submit(analyst, saved), timeout=4)
    error(response, 502, 'refinement_failed')
    assert len(runner.calls) == 1 and not await rows(db)
    assert (await analyst.get())['refinements'] == {'remaining': 20, 'resets_at': None}


async def test_ninth_parallel_wording_is_busy_with_no_reservation(analyst, runner, saved, db, monkeypatch):
    monkeypatch.setattr(runner.service, '_reserved', 8)  # Analysis capacity is independent.
    eight_started, release = asyncio.Event(), asyncio.Event()

    async def hold(_):
        if len(runner.calls) == 8:
            eight_started.set()
        await release.wait()
        return reply(PRESERVE)

    runner.handler = hold
    tasks = [asyncio.create_task(submit(analyst, saved)) for _ in range(8)]
    try:
        await asyncio.wait_for(eight_started.wait(), 5)
        error(await submit(analyst, saved), 503, 'analysis_busy')
        assert len(runner.calls) == 8
        pending = await rows(db)
        assert len(pending) == 8 and all(call.finished_at is None for call in pending)
        await db.rollback()
        assert (await analyst.get())['refinements']['remaining'] == 12
    finally:
        release.set()
        results = await asyncio.wait_for(asyncio.gather(*tasks), 5)
    assert all(response.status_code == 200 for response in results)
    assert len(await rows(db)) == 8
    assert (await submit(analyst, saved)).status_code == 200  # Capacity was released.


async def test_concurrent_admission_at_nineteen(analyst, runner, saved, db):
    prior = runner.clock() - timedelta(hours=1)
    await seed_calls(db, analyst.profile_id, prior, 19)
    started, release = asyncio.Event(), asyncio.Event()

    async def hold(_):
        started.set()
        await release.wait()
        return reply(PRESERVE)

    runner.handler = hold
    tasks = [asyncio.create_task(submit(analyst, saved)) for _ in range(2)]
    try:
        await asyncio.wait_for(started.wait(), 5)
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED, timeout=5)
        loser, = done
        detail = error(loser.result(), 429, 'refinement_limit', state=True)
        expected_reset = runner.clock() + timedelta(seconds=150)
        assert datetime.fromisoformat(detail['resets_at']) == expected_reset
        assert detail['state']['refinements']['remaining'] == 0
        assert len(runner.calls) == 1 and len(await rows(db)) == 20
        await db.rollback()
    finally:
        release.set()
        results = await asyncio.wait_for(asyncio.gather(*tasks), 5)
    assert sorted(response.status_code for response in results) == [200, 429]
    assert all(call.finished_at is not None for call in await rows(db))


async def test_deadline_and_expiry_never_resurrect_a_reservation(analyst, runner, saved, db):
    started, release = asyncio.Event(), asyncio.Event()

    async def hold(_):
        started.set()
        await release.wait()
        return reply(PRESERVE)

    runner.handler = hold
    task = asyncio.create_task(submit(analyst, saved))
    try:
        await asyncio.wait_for(started.wait(), 5)
        begun = runner.clock()
        call, = await rows(db)
        assert call.started_at == begun and call.finished_at is None
        await db.rollback()
        runner.clock.advance(seconds=149)
        pending = (await analyst.get())['refinements']
        assert pending['remaining'] == 19 and datetime.fromisoformat(pending['resets_at']) == begun + timedelta(seconds=150)
        runner.clock.advance(seconds=1)
        assert (await analyst.get())['refinements'] == {'remaining': 20, 'resets_at': None}
    finally:
        release.set()
        response = await asyncio.wait_for(task, 5)
    error(response, 502, 'refinement_failed')
    assert not await rows(db)


async def test_clock_starts_at_reservation_not_dispatch(analyst, runner, saved, db, monkeypatch):
    from src.profile_analysis import openrouter

    refine = openrouter.refine

    async def delayed(*args, **kwargs):
        runner.clock.advance(seconds=120)
        return await refine(*args, **kwargs)

    monkeypatch.setattr(openrouter, 'refine', delayed)
    error(await submit(analyst, saved), 502, 'refinement_failed')
    assert not runner.calls and not await rows(db)


async def test_asgi_disconnect_cancels_transport_and_deletes_reservation(analyst, runner, saved, db):
    provider_started, provider_cancelled = asyncio.Event(), asyncio.Event()
    connection_closed = asyncio.Event()

    async def hold(_):
        provider_started.set()
        try:
            await asyncio.Event().wait()
        finally:
            provider_cancelled.set()

    runner.handler = hold

    async def drop_connection(scope, receive, send):
        async def drop_after_body():
            if connection_closed.is_set():
                return {'type': 'http.disconnect'}
            receive_task = asyncio.create_task(receive())
            drop_task = asyncio.create_task(connection_closed.wait())
            try:
                done, _ = await asyncio.wait((receive_task, drop_task), return_when=asyncio.FIRST_COMPLETED)
                if drop_task in done:
                    return {'type': 'http.disconnect'}
                return receive_task.result()
            finally:
                for task in (receive_task, drop_task):
                    if not task.done():
                        task.cancel()
                await asyncio.gather(receive_task, drop_task, return_exceptions=True)

        await app(scope, drop_after_body, send)

    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=drop_connection), base_url='http://test',
                                 headers={'Origin': settings.frontend_origin}) as client:
        task = asyncio.create_task(client.post(BASE + '/refinements', headers=analyst.headers, json={
            'account_id': analyst.id, 'made_at': saved, 'recommendation_id': 'r1', 'answers': [FACT],
        }))
        try:
            await asyncio.wait_for(provider_started.wait(), 5)
            call, = await rows(db)
            assert call.finished_at is None
            await db.rollback()
        finally:
            connection_closed.set()
            await asyncio.wait_for(task, 5)
    assert provider_cancelled.is_set() and not await rows(db)
    assert (await analyst.get())['refinements'] == {'remaining': 20, 'resets_at': None}


async def test_profile_delete_cascades_wording_calls(analyst, saved, db):
    assert (await submit(analyst, saved)).status_code == 200
    assert len(await rows(db)) == 1
    await db.execute(delete(StudentProfile).where(StudentProfile.id == analyst.profile_id))
    await db.commit()
    assert not await rows(db)


@pytest.mark.parametrize('answered', [[0, 2], [1, 2], [0, 1]])
@pytest.mark.parametrize('valid_pointer', [True, False])
async def test_skipped_positions_use_only_outbound_array_addresses(
    analyst, runner, saved, db, answered, valid_pointer,
):
    analysis = await db.get(ProfileAnalysis, analyst.profile_id)
    step = deepcopy(analysis.improvements[0])
    step['refinement']['questions'].append({'question': 'Why was it built?', 'dimension': 'purpose', 'options': []})
    analysis.improvements = [step]
    await db.commit()
    questions = step['refinement']['questions']
    runner.handler = lambda _: reply({
        'action': 'generate_rewrite', 'before': PROJECT['description'], 'after': 'Updated text.',
        'explanation': 'Uses the supplied detail.',
        'evidence': [{'source_field': f'/answers/{1 if valid_pointer else 2}/answer', 'excerpt': 'Second fact'}],
    })
    response = await submit(analyst, saved, answers=[
        FACT | {'index': answered[1], 'answer': 'Second fact'},
        FACT | {'index': answered[0], 'answer': 'First fact'},
    ])
    if valid_pointer:
        assert response.status_code == 200, response.text
    else:
        error(response, 502, 'refinement_failed')
        assert not await rows(db)
    request, = runner.calls
    transmitted = json.loads(json.loads(request.content)['messages'][1]['content'])['answers']
    assert [row['question'] for row in transmitted] == [questions[i]['question'] for i in answered]
    assert [row['answer'] for row in transmitted] == ['First fact', 'Second fact']
    assert all('index' not in row for row in transmitted)


def test_refinement_normalization_restores_whitespace_without_accepting_partial_original():
    from src.profile_analysis.openrouter import _normalize_refinement

    original = '  Built\r\n a dashboard.\t'
    quote = 'Built a dashboard.'
    path = '/student_data/profile/original_text'
    inputs = {'student_data': {'profile': {'original_text': original}},
              'answers': [{'answer': 'Used by\N{NO-BREAK SPACE}classmates.'}]}
    preserve = PRESERVE | {'original_text': quote}
    rewrite = {
        'action': 'generate_rewrite', 'before': quote, 'after': 'Built a dashboard for classmates.',
        'explanation': 'Names the audience.', 'evidence': [
            {'source_field': path, 'excerpt': quote},
            {'source_field': '/answers/0/answer', 'excerpt': 'Used by classmates.'},
        ],
    }
    assert _normalize_refinement(json.dumps(preserve), inputs) == preserve | {'original_text': original}
    assert _normalize_refinement(json.dumps(rewrite), inputs) == {
        'action': rewrite['action'], 'before': original, 'after': rewrite['after'],
        'explanation': rewrite['explanation'],
    }
    for changed in ('a dashboard.', 'Built a dashboard!', 'Built a screen.'):
        assert _normalize_refinement(json.dumps(preserve | {'original_text': changed}), inputs) is None
        assert _normalize_refinement(json.dumps(rewrite | {'before': changed}), inputs) is None


def test_refinement_source_binding_detects_overlapping_normalized_spans():
    from src.profile_analysis.refinement import _original_text

    path = '/student_data/profile/about'
    original = 'a a\na'
    step = {'edit_target': {'kind': 'replace_span', 'path': path, 'original_text': 'a a'}, 'source_field': path}
    snapshot = {'student_data': {'profile': {'about': original}}}
    assert _original_text(step, snapshot) == original  # Keep the existing whole-field fallback for ambiguous spans.
    snapshot['student_data']['profile']['about'] = 'Made a\n\ta tool.'
    assert _original_text(step, snapshot) == 'a\n\ta'
