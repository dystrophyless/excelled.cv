import json
from datetime import datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from src.config import settings
from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from tests.profile_analysis.conftest import BASE, error, reply, run_once, run_row, save_profile, settle
from tests.profile_analysis.test_client import SKILL_STEP, Stream, content_envelope, tool_arguments


async def test_first_run_persists_a_result_and_counts_one_dispatch(analyst, runner):
    started, current = await run_once(analyst, runner)
    assert started['analysis'] is None and started['run']['remaining'] == 5
    assert current['analysis']['hidden'] == [] and not current['analysis']['out_of_date']
    assert current['has_saved'] and current['complete'] and current['skills_count'] == 5
    assert current['fields'] == ['backend'] and current['account_id'] == analyst.id
    assert current['projects_count'] == 1
    assert current['limits'] == {'min_skills': 5, 'min_projects': 1, 'daily_analyses': 5}
    assert current['run']['last']['id'] == started['run']['running']['id']
    assert current['run']['last']['outcome'] == 'done' and current['run']['running'] is None
    assert current['run']['remaining'] == 4 and len(runner.calls) == 1


@pytest.mark.parametrize(('status', 'outcome'), [
    (401, 'unavailable'), (402, 'unavailable'), (403, 'unavailable'), (404, 'unavailable'),
    (400, 'failed'), (422, 'failed'), (429, 'failed'), (500, 'failed'),
])
async def test_provider_status_mapping(analyst, runner, status, outcome):
    runner.handler = lambda _: httpx.Response(status)
    _, current = await run_once(analyst, runner)
    assert current['run']['last']['outcome'] == outcome
    assert current['analysis'] is None and current['run']['remaining'] == 4


async def test_filters_before_storage_and_keeps_previous_on_failure(analyst, runner, db):
    info = {'title': '  Lists SQL  ', 'evidence': 'SQL is listed.'}
    step = SKILL_STEP
    runner.handler = lambda _: reply({
        'notes': [{'area': 'Backend', 'shown': ' Lists SQL '}, {'area': 'Design', 'shown': 'Ignore this'}],
        'strengths': [info, info, None],
        'improvements': [step | {'skill': 'python'}, step, step | {'title': 'Same target'}],
    })
    _, state = await run_once(analyst, runner)
    saved = await db.get(ProfileAnalysis, analyst.profile_id)
    assert saved.notes == [{'field': 'backend', 'shown': 'Lists SQL', 'missing': None}]
    assert saved.strengths == [info | {'title': 'Lists SQL'}]
    assert saved.improvements == [step | {'id': 's1', 'section': None}]
    runner.clock.advance(seconds=1)
    runner.handler = lambda _: reply({'notes': [], 'strengths': [info], 'improvements': []})
    _, current = await run_once(analyst, runner, state['analysis']['made_at'])
    assert current['analysis'] == state['analysis']
    assert current['run']['remaining'] == 3 and current['run']['last']['outcome'] == 'failed'


async def test_stale_first_tab_and_replaced_update_are_refused(analyst, runner, db):
    _, state = await run_once(analyst, runner)
    first = state['analysis']['made_at']
    assert error(await analyst.start(), 409, 'analysis_changed', state=True)['state'] == state
    runner.clock.advance(seconds=1)
    _, state = await run_once(analyst, runner, first)
    assert error(await analyst.start(first), 409, 'analysis_changed', state=True)['state'] == state
    assert state['analysis']['made_at'] != first and state['run']['remaining'] == 3
    assert (await db.scalar(select(func.count()).select_from(ProfileAnalysisRun))) == len(runner.calls) == 2


async def test_limit_and_delayed_dispatch_across_pruning_cutoff(analyst, runner, db):
    now = runner.clock()
    cutoff = now - timedelta(hours=24)
    delayed = run_row(analyst.profile_id, cutoff - timedelta(seconds=15),
                      sent_at=cutoff + timedelta(seconds=15), finished_at=cutoff + timedelta(seconds=20))
    old = run_row(analyst.profile_id, cutoff - timedelta(minutes=2), finished_at=cutoff - timedelta(minutes=1))
    db.add_all([delayed, old, *(run_row(analyst.profile_id, now - timedelta(hours=i),
                                      sent_at=now - timedelta(hours=i), finished_at=now - timedelta(hours=i))
                              for i in range(1, 4))])
    await db.commit()
    assert (await analyst.get())['run']['remaining'] == 1
    _, state = await run_once(analyst, runner)
    assert state['run']['remaining'] == 0
    assert await db.scalar(select(ProfileAnalysisRun.id).where(ProfileAnalysisRun.id == delayed.id)) == delayed.id
    assert await db.scalar(select(ProfileAnalysisRun.id).where(ProfileAnalysisRun.id == old.id)) is None
    await db.rollback()
    detail = error(await analyst.start(state['analysis']['made_at']), 429, 'analysis_limit', state=True)
    assert detail['state'] == state
    assert datetime.fromisoformat(detail['resets_at']) == now + timedelta(seconds=15)
    assert detail['resets_at'] == state['run']['resets_at']
    runner.clock.advance(seconds=15)
    assert (await analyst.get())['run']['remaining'] == 1


@pytest.mark.parametrize('body', [
    '{', '[]', 'null', '{}', '{"account_id":true,"expected_made_at":null}',
    '{"account_id":"1","expected_made_at":null}', '{"account_id":1}',
    '{"account_id":1,"expected_made_at":123}', '{"account_id":1,"expected_made_at":"1234567890"}',
    '{"account_id":1,"expected_made_at":"2026-11-30T12:00:00"}',
    '{"account_id":1,"expected_made_at":null,"auto":"true"}',
    '{"account_id":1,"expected_made_at":null,"auto":1}',
    '{"account_id":1,"expected_made_at":null,"auto":null}',
    '{"account_id":1,"expected_made_at":null,"extra":"discarded"}',
])
async def test_post_malformed_is_sanitized(analyst, runner, body):
    response = await analyst.client.post(BASE + '/runs', headers=analyst.headers, content=body)
    error(response, 422, 'malformed')
    assert not runner.calls


async def test_no_key_before_completeness(make_analyst, runner, db, monkeypatch):
    analyst = await make_analyst(names=[])
    monkeypatch.setattr(settings, 'scaledown_api_key', None)
    error(await analyst.start(), 503, 'analysis_unavailable')
    state = await analyst.get()
    assert not state['run']['available'] and not state['complete'] and state['run']['remaining'] == 5
    assert await db.scalar(select(ProfileAnalysisRun.id)) is None and not runner.calls



@pytest.mark.parametrize(('status', 'outcome'), [(500, 'failed'), (403, 'unavailable')])
@pytest.mark.parametrize('has_saved', [False, True])
async def test_delayed_auto_request_cannot_retry_a_failure(analyst, runner, db, status, outcome, has_saved):
    expected = None
    if has_saved:
        _, saved = await run_once(analyst, runner)
        expected = saved['analysis']['made_at']
        runner.clock.advance(seconds=1)
    runner.handler = lambda _: httpx.Response(status)
    assert (await analyst.start(expected, auto=True)).status_code == 202
    await settle(runner)
    current = await analyst.get()
    assert current['run']['last']['outcome'] == outcome
    detail = error(await analyst.start(expected, auto=True), 409, 'analysis_changed', state=True)
    assert detail['state'] == current
    count = len(runner.calls)
    assert count == 1 + has_saved
    assert await db.scalar(select(func.count()).select_from(ProfileAnalysisRun)) == count
    await db.rollback()
    runner.handler = lambda _: reply()
    runner.clock.advance(seconds=1)
    assert (await analyst.start(expected, auto=False)).status_code == 202
    await settle(runner)
    assert (await analyst.get())['run']['last']['outcome'] == 'done'
    assert len(runner.calls) == count + 1


async def test_transport_masks_every_student_typed_string_and_matches_raw_saved_skills(make_analyst, runner):
    skill = 'Mail skill@example.test'
    analyst = await make_analyst(names=[skill, 'Python 3.13', 'C#', 'Node.js', 'SQL'])
    await save_profile(
        analyst, university='College @college', major='Course +1\u00a0(202)\u202f555\u20090123',
        projects=[{'title': 'See https://[2001:db8::1]:8443/demo', 'description': 'See www.example.test/path'}],
        languages=[{'language': 'English @tutor', 'level': 'fluent'}],
        about='Since 2025, GPA 3.67. See sample.test/path or mail about@example.test.',
    )
    step = SKILL_STEP
    runner.handler = lambda _: reply({
        'notes': [], 'strengths': [{'title': 'Lists SQL', 'evidence': 'SQL is listed.'}],
        'improvements': [step | {'title': 'Try saved skill', 'skill': skill}, step],
    })
    _, state = await run_once(analyst, runner)
    payload = json.loads(json.loads(runner.calls[0].content)['messages'][1]['content'])
    assert payload['university'] == 'College [link]'
    assert payload['major'] == 'Course [phone]'
    assert payload['skills'] == ['Mail [email]', 'Python 3.13', 'C#', 'Node.js', 'SQL']
    assert payload['projects'] == [{'title': 'See [link]', 'description': 'See [link]'}]
    assert payload['languages'] == ['English [link] Fluent']
    assert payload['about'] == 'Since 2025, GPA 3.67. See [link] or mail [email].'
    assert [item['skill'] for item in state['analysis']['improvements']] == ['Docker']


async def test_legacy_saved_analysis_loads_without_rewriting_row_or_hidden_ids(analyst, runner, db):
    _, initial = await run_once(analyst, runner)
    saved = await db.get(ProfileAnalysis, analyst.profile_id)
    old_strengths = [{'title': 'Used SQL', 'reason': 'You used it in a project.'}]
    old_step = {'id': 's1', 'kind': 'profile', 'section': 'projects', 'skill': None,
                'title': 'Describe the outcome', 'reason': 'Say how the project helped.'}
    saved.strengths, saved.improvements, saved.hidden = old_strengths, [old_step], ['s1']
    await db.commit()

    state = await analyst.get()
    analysis = state['analysis']
    assert analysis['made_at'] == initial['analysis']['made_at']
    assert analysis['strengths'] == [{'title': old_strengths[0]['title'], 'evidence': old_strengths[0]['reason']}]
    assert analysis['improvements'] == [old_step | dict.fromkeys(('priority', 'evidence', 'issue', 'action', 'example'))]
    assert analysis['hidden'] == ['s1']
    response = await analyst.hide(analysis['made_at'], [])
    assert response.status_code == 200 and response.json()['analysis'] == analysis | {'hidden': []}
    await db.refresh(saved)
    assert saved.strengths == old_strengths and saved.improvements == [old_step]
    assert len(runner.calls) == 1


@pytest.mark.parametrize(('neuraldeep_key', 'scaledown_key', 'hostname'), [
    (None, 'invented-scaledown-key', 'api.scaledown.xyz'),
    ('invented-neuraldeep-key', None, 'api.neuraldeep.tech'),
    ('invented-neuraldeep-key', 'invented-scaledown-key', 'api.neuraldeep.tech'),
])
async def test_availability_and_provider_selection(analyst, runner, monkeypatch, neuraldeep_key, scaledown_key, hostname):
    from tests.profile_analysis.test_client import ARGUMENTS

    monkeypatch.setattr(settings, 'neuraldeep_api_key', SecretStr(neuraldeep_key) if neuraldeep_key else None)
    monkeypatch.setattr(settings, 'scaledown_api_key', SecretStr(scaledown_key) if scaledown_key else None)
    monkeypatch.setattr(settings, 'neuraldeep_base_url', 'https://api.neuraldeep.tech/v1/')
    monkeypatch.setattr(settings, 'neuraldeep_model', 'qwen3.6-35b-a3b')
    if neuraldeep_key:
        runner.handler = lambda _: httpx.Response(200, stream=Stream(content_envelope(json.dumps(tool_arguments(ARGUMENTS)))))

    assert (await analyst.get())['run']['available'] is True
    started, state = await run_once(analyst, runner)
    assert started['run']['available'] is state['run']['available'] is True
    assert state['run']['last']['outcome'] == 'done'
    (request,) = runner.calls
    assert request.url.host == hostname and request.url.path == '/v1/chat/completions'
    if neuraldeep_key:
        assert json.loads(request.content)['model'] == 'qwen3.6-35b-a3b'
        assert request.headers['authorization'] == f'Bearer {neuraldeep_key}'
