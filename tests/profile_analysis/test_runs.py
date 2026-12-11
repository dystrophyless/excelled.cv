import json
from datetime import datetime, timedelta

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import func, select

from src.config import settings
from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from tests.profile_analysis.conftest import (
    ARGUMENTS, BASE, PROFILE_STEP, PROJECT, Stream, error, reply, run_once, run_row, save_profile, settle,
)


async def test_first_run_persists_a_result_and_counts_one_dispatch(analyst, runner):
    started, current = await run_once(analyst, runner)
    assert started['analysis'] is None and started['run']['remaining'] == 5
    assert current['analysis']['hidden'] == [] and not current['analysis']['out_of_date']
    assert current['has_saved'] and current['complete'] and current['skills_count'] == 5
    assert current['fields'] == ['backend'] and current['account_id'] == analyst.id
    assert current['projects_count'] == 1
    assert current['limits'] == {'min_skills': 5, 'min_projects': 1, 'daily_analyses': 5, 'daily_refinements': 20}
    assert current['refinements'] == {'remaining': 20, 'resets_at': None}
    assert current['run']['last']['id'] == started['run']['running']['id']
    assert current['run']['last']['outcome'] == 'done' and current['run']['running'] is None
    assert current['run']['remaining'] == 4 and len(runner.calls) == 1


async def test_assessment_at_schema_limit_serializes_through_api(analyst, runner):
    from src.profile_analysis.assets import ANALYSIS_SCHEMA

    limit = ANALYSIS_SCHEMA['$defs']['field_note']['properties']['assessment']['maxLength']
    assessment = 'x' * limit
    runner.handler = lambda _: reply(ARGUMENTS | {
        'field_notes': [{'field': 'Backend', 'assessment': assessment}],
    })
    _, state = await run_once(analyst, runner)
    assert state['analysis']['notes'][0]['assessment'] == assessment


@pytest.mark.parametrize('copy', [
    {'suggested_rewrite': 'x' * 301},
    {'suggested_template': {'parts': [{'text': 'x' * 301},
                                     {'hint': 'users', 'example': 'classmates', 'from_profile': False}]}},
])
async def test_overlong_ready_copy_discards_its_card_and_fails_when_it_was_the_only_one(analyst, runner, copy):
    core = {key: value for key, value in PROFILE_STEP.items()
            if key not in {'refinement_questions', 'suggested_template'}}
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [core | copy]})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed'


@pytest.mark.parametrize('optional_part', [
    {'refinement_questions': [{'question': 'x' * 200 + '?', 'dimension': 'context'}]},
])
async def test_overlong_optional_question_does_not_discard_only_recommendation(analyst, runner, optional_part):
    core = {key: value for key, value in PROFILE_STEP.items()
            if key not in {'refinement_questions', 'suggested_template'}}
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [core | optional_part]})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'done'
    step, = state['analysis']['improvements']
    assert step['id'] == core['id'] and step['action'] == core['actionable_recommendation']
    assert step['example'] is step['template'] is step['refinement'] is None


@pytest.mark.parametrize('strengths', [
    [],
    [{'title': 'Inventory API', 'observation': 'x' * 201, 'evidence': ARGUMENTS['strengths'][0]['evidence']}],
])
async def test_analysis_without_strengths_is_saved_and_served(analyst, runner, db, strengths):
    runner.handler = lambda _: reply(ARGUMENTS | {'strengths': strengths})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'done'
    saved = await db.get(ProfileAnalysis, analyst.profile_id)
    assert saved.strengths == [] and len(saved.improvements) == 1
    assert state['analysis']['strengths'] == []
    assert (await analyst.get())['analysis']['strengths'] == []


async def test_analysis_without_steps_still_fails(analyst, runner):
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': []})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed' and state['analysis'] is None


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
    listed_skill = {key: value for key, value in PROFILE_STEP.items()
                    if key not in {'refinement_questions', 'suggested_template'}} | {
        'id': 'r2', 'edit_target': {'kind': 'skill', 'name': 'PYTHON'},
    }
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [listed_skill, PROFILE_STEP]})
    _, state = await run_once(analyst, runner)
    saved = await db.get(ProfileAnalysis, analyst.profile_id)
    assert saved.format == 2
    assert saved.notes == [{'field': 'backend', 'assessment': 'Inventory API'}]
    assert state['analysis']['notes'][0]['assessment'] == 'Inventory API'
    assert saved.strengths == [{'title': 'Inventory API', 'evidence': 'Built an API for inventory.'}]
    step, = saved.improvements
    public, = state['analysis']['improvements']
    assert step['id'] == public['id'] == 'r1'
    assert public['template'] == PROFILE_STEP['suggested_template']
    assert public['refinement']['original_text'] == PROJECT['description']
    assert public['refinement']['questions'] == PROFILE_STEP['refinement_questions']
    server_only = {'source_field', 'edit_target', 'evidence_items', 'evidence_status'}
    assert server_only <= step.keys() and server_only.isdisjoint(public)
    saved_payload = json.dumps({name: getattr(saved, name) for name in ('notes', 'strengths', 'improvements', 'hidden')})
    assert all(key not in saved_payload for key in ('profile_summary', 'rationale', 'recommendations', 'choices', 'reasoning_content'))
    runner.clock.advance(seconds=1)
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': []})
    _, current = await run_once(analyst, runner, state['analysis']['made_at'])
    assert current['analysis'] == state['analysis']
    assert current['run']['remaining'] == 3 and current['run']['last']['outcome'] == 'failed'


async def test_legacy_stored_note_serializes_through_api(analyst, runner, db):
    await run_once(analyst, runner)
    saved = await db.get(ProfileAnalysis, analyst.profile_id)
    saved.notes = [{'field': 'backend', 'shown': 'Old evidence', 'missing': 'Old gap'}]
    await db.commit()
    note, = (await analyst.get())['analysis']['notes']
    assert note == {'field': 'backend', 'shown': 'Old evidence', 'missing': 'Old gap', 'assessment': None}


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
    monkeypatch.setattr(settings, 'openrouter_api_key', None)
    monkeypatch.setattr(settings, 'scaledown_api_key', SecretStr('invented-scaledown-key'))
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


async def test_transport_masks_every_student_typed_string(make_analyst, runner):
    skill = 'Mail skill@example.test'
    analyst = await make_analyst(names=[skill, 'Python 3.13', 'C#', 'Node.js', 'SQL'])
    await save_profile(
        analyst, university='College @college', major='Course +1\u00a0(202)\u202f555\u20090123',
        projects=[{'title': 'See https://[2001:db8::1]:8443/demo', 'description': 'See www.example.test/path'}],
        languages=[{'language': 'English @tutor', 'level': 'fluent'}],
        about='Since 2025, GPA 3.67. See sample.test/path or mail about@example.test.',
    )
    runner.handler = lambda _: reply(ARGUMENTS | {'strengths': [
        {'title': 'Lists SQL', 'observation': 'SQL is listed.',
         'evidence': [{'source_field': '/student_data/profile/skills/4', 'excerpt': 'SQL'}]},
    ]})
    _, state = await run_once(analyst, runner)
    snapshot = json.loads(json.loads(runner.calls[0].content)['messages'][1]['content'])
    assert snapshot['operation'] == 'analysis'
    payload = snapshot['student_data']['profile']
    assert payload['university'] == 'College [link]'
    assert payload['major'] == 'Course [phone]'
    assert payload['skills'] == ['C#', 'Mail [email]', 'Node.js', 'Python 3.13', 'SQL']
    assert payload['projects'] == [{'title': 'See [link]', 'description': 'See [link]', 'has_link': False}]
    assert payload['languages'] == ['English [link] Fluent']
    assert payload['about'] == 'Since 2025, GPA 3.67. See [link] or mail [email].'
    assert state['run']['last']['outcome'] == 'done'


@pytest.mark.parametrize('payload', [
    {'error': {'message': 'invented-output-marker'},
     'choices': [{'finish_reason': 'stop', 'message': {'content': json.dumps(ARGUMENTS)}}]},
    {'choices': [{'finish_reason': 'length', 'message': {'content': 'invented-output-marker'}}]},
    {'choices': [{'finish_reason': 'stop', 'message': {'content': '{"extra":"invented-output-marker"}'}}]},
])
async def test_http_200_invalid_body_fails_without_logging_provider_output(analyst, runner, caplog, payload):
    marker = 'InventedPrivacyMarker'
    await save_profile(analyst, about=marker)
    runner.handler = lambda _: httpx.Response(200, stream=Stream(json.dumps(payload).encode()))
    with caplog.at_level('INFO'):
        _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed'
    assert state['analysis'] is None and state['run']['remaining'] == 4
    assert marker not in caplog.text
    assert 'invented-output-marker' not in caplog.text
    assert 'invented-test-key' not in caplog.text


async def test_openrouter_exact_request(analyst, runner):
    from src.profile_analysis.assets import ANALYSIS_SYSTEM

    await run_once(analyst, runner)
    (request,) = runner.calls
    assert str(request.url) == 'https://openrouter.ai/api/v1/chat/completions'
    assert request.headers['authorization'] == 'Bearer invented-test-key'
    body = json.loads(request.content)
    profile = json.loads(body['messages'][1]['content'])
    assert profile == {
        'operation': 'analysis', 'target_fields': ['Backend'], 'student_data': {'profile': {
            'university': 'Suleyman Demirel University', 'degree': "Bachelor's", 'major': 'Computer Science',
            'study_year': 3, 'graduated': False, 'gpa': None,
            'skills': ['FastAPI', 'Git', 'PostgreSQL', 'Python', 'SQL'],
            'projects': [PROJECT | {'has_link': False}], 'languages': [], 'about': None,
        }},
    }
    assert body == {
        'model': 'deepseek/deepseek-v4.1-flash-1017',
        'messages': [{'role': 'system', 'content': ANALYSIS_SYSTEM},
                     {'role': 'user', 'content': body['messages'][1]['content']}],
        'response_format': {'type': 'json_object'},
        'reasoning': {'effort': 'high'},
        'provider': {'order': ['deepinfra/fp8', 'pareto-inference/fp8', 'tenstorrent/fp8'],
                     'only': ['deepinfra/fp8', 'pareto-inference/fp8', 'tenstorrent/fp8'],
                     'require_parameters': True,
                     'allow_fallbacks': False, 'zdr': True, 'data_collection': 'deny',
                     'max_price': {'prompt': 0.10, 'completion': 0.40, 'request': 0}},
        'stream': False,
    }


async def test_invalid_analysis_envelope_is_rejected(analyst, runner):
    runner.handler = lambda _: reply(ARGUMENTS | {'unsupported': []})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed' and state['analysis'] is None


async def test_invalid_card_does_not_discard_the_analysis(analyst, runner):
    malformed = PROFILE_STEP | {'id': 'r2', 'suggested_template': {'parts': [{'text': 'No blank.'}]}}
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [malformed, PROFILE_STEP]})
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'done'
    assert [step['id'] for step in state['analysis']['improvements']] == ['r1']


async def test_bounded_response_read(analyst, runner):
    runner.handler = lambda _: httpx.Response(200, stream=Stream(b' ' * 1_000_001))
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'failed' and state['analysis'] is None


async def test_state_reports_successful_and_live_refinement_calls_only(analyst, runner, db):
    from uuid import uuid4

    from src.profile_analysis.models import ProfileRefinementCall

    now = runner.clock()
    db.add_all(ProfileRefinementCall(id=uuid4(), profile_id=analyst.profile_id, started_at=started, finished_at=finished)
               for started, finished in (
                   (now - timedelta(seconds=149), None),
                   (now - timedelta(seconds=150), None),
                   (now - timedelta(hours=23), now - timedelta(hours=23)),
                   (now - timedelta(hours=24), now - timedelta(hours=24)),
               ))
    await db.commit()
    allowance = (await analyst.get())['refinements']
    assert allowance['remaining'] == 18
    assert datetime.fromisoformat(allowance['resets_at']) == now + timedelta(seconds=1)
    runner.clock.advance(seconds=1)
    assert (await analyst.get())['refinements']['remaining'] == 19
