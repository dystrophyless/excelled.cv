from datetime import datetime, timedelta

from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import func, select

from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun

from tests.profile_analysis.conftest import BASE, error, reply, run_once, run_row


async def test_first_run_persists_a_result_and_counts_one_dispatch(analyst, runner):
    started, current = await run_once(analyst, runner)
    assert started['analysis'] is None and started['run']['remaining'] == 5
    assert current['analysis']['hidden'] == [] and not current['analysis']['out_of_date']
    assert current['has_saved'] and current['complete'] and current['skills_count'] == 5
    assert current['fields'] == ['backend'] and current['account_id'] == analyst.id
    assert current['limits'] == {'min_skills': 5, 'daily_analyses': 5}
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
    info = {'title': '  Lists SQL  ', 'reason': 'SQL is listed.'}
    step = {'kind': 'skill', 'title': 'Try Docker', 'reason': 'Not listed.', 'skill': 'Docker'}
    runner.handler = lambda _: reply({
        'notes': [{'field': 'Backend', 'shown': ' Lists SQL '}, {'field': 'Design', 'shown': 'Ignore this'}],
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
    '{"account_id":1,"expected_made_at":null,"extra":"discarded"}',
])
async def test_post_malformed_is_sanitized(analyst, runner, body):
    response = await analyst.client.post(BASE + '/runs', headers=analyst.headers, content=body)
    error(response, 422, 'malformed')
    assert not runner.calls


async def test_no_key_before_completeness(make_analyst, runner, db, monkeypatch):
    analyst = await make_analyst(names=[])
    monkeypatch.setattr('src.profile_analysis.router.settings', SimpleNamespace(scaledown_api_key=None))
    error(await analyst.start(), 503, 'analysis_unavailable')
    state = await analyst.get()
    assert not state['run']['available'] and not state['complete'] and state['run']['remaining'] == 5
    assert await db.scalar(select(ProfileAnalysisRun.id)) is None and not runner.calls
