import pytest
from sqlalchemy import delete

from src.profile_analysis.assets import ANALYSIS_SCHEMA
from src.student_skills.models import StudentSkill
from tests.profile_analysis.conftest import BASE, error, reply, run_once
from tests.profile_analysis.conftest import ARGUMENTS, PROFILE_STEP


_CARD_LIMIT = ANALYSIS_SCHEMA['properties']['recommendations']['maxItems']


async def test_hide_unhide_last_write_wins_and_update_resets(analyst, runner):
    runner.handler = lambda _: reply(ARGUMENTS | {'recommendations': [
        *ARGUMENTS['recommendations'],
        PROFILE_STEP | {'id': 'r2', 'title': 'Describe your work'},
    ]})
    _, state = await run_once(analyst, runner)
    first = state['analysis']['made_at']
    for ids in (['r1'], ['r2'], [], ['r1', 'r2']):
        response = await analyst.hide(first, ids)
        assert response.status_code == 200 and response.headers['cache-control'] == 'no-store'
        assert response.json()['analysis']['hidden'] == ids
        assert (await analyst.get())['analysis']['hidden'] == ids
        assert response.json()['run']['remaining'] == 4
    assert len(runner.calls) == 1
    runner.clock.advance(seconds=1)
    _, current = await run_once(analyst, runner, first)
    assert current['analysis']['hidden'] == []
    assert error(await analyst.hide(first, ['r1']), 409, 'analysis_changed', state=True)['state'] == current
    assert len(runner.calls) == 2


async def test_no_analysis_and_unknown_id(analyst, runner):
    detail = error(await analyst.hide(runner.clock().isoformat(), []), 409, 'analysis_changed', state=True)
    assert detail['state']['analysis'] is None
    _, state = await run_once(analyst, runner)
    error(await analyst.hide(state['analysis']['made_at'], ['r2']), 422, 'malformed')
    assert await analyst.get() == state and len(runner.calls) == 1


async def test_incomplete_withholds_and_preserves_saved_analysis(analyst, runner, db):
    _, state = await run_once(analyst, runner)
    made_at = state['analysis']['made_at']
    skill = (await db.scalars(delete(StudentSkill).where(
        StudentSkill.profile_id == analyst.profile_id, StudentSkill.position == 4,
    ).returning(StudentSkill.key))).one()
    await db.commit()
    state = await analyst.get()
    assert not state['complete'] and state['skills_count'] == 4 and state['has_saved'] and state['analysis'] is None
    for response in (await analyst.start(), await analyst.hide(made_at, ['r2'])):
        assert error(response, 409, 'profile_incomplete', state=True)['state'] == state
    db.add(StudentSkill(profile_id=analyst.profile_id, key=skill + '-new', name='Redis', position=4))
    await db.commit()
    current = await analyst.get()
    assert current['complete'] and current['analysis']['made_at'] == made_at and current['analysis']['out_of_date']
    assert len(runner.calls) == 1


@pytest.mark.parametrize('changes', [
    {'account_id': '1'}, {'account_id': True}, {'made_at': None}, {'made_at': 123}, {'made_at': '2026-11-30'},
    {'ids': 'r1'}, {'ids': [1]}, {'ids': [True]}, {'ids': ['r1'] * (_CARD_LIMIT + 1)}, {'other': 'discarded'},
])
async def test_put_malformed_is_sanitized(analyst, runner, changes):
    body = {'account_id': analyst.id, 'made_at': runner.clock().isoformat(), 'ids': []} | changes
    response = await analyst.client.put(BASE + '/hidden', headers=analyst.headers, json=body)
    error(response, 422, 'malformed')
    assert not runner.calls


@pytest.mark.parametrize('method,path,limit', [('POST', '/runs', 1024), ('PUT', '/hidden', 4096)])
async def test_mutation_body_size_cap_for_stream_without_length(analyst, runner, method, path, limit):
    import json
    body = {'account_id': analyst.id} | ({'expected_made_at': None} if method == 'POST'
                                       else {'made_at': runner.clock().isoformat(), 'ids': []})
    valid_json = json.dumps(body).encode()
    content = valid_json.ljust(limit + 1, b' ')

    async def chunks():
        yield content[:limit]
        yield content[limit:]
        pytest.fail('read past the cap')

    for data in (content, chunks()):
        response = await analyst.client.request(method, BASE + path, headers=analyst.headers, content=data)
        error(response, 422, 'malformed')
    assert not runner.calls


async def test_hide_accepts_every_card_from_a_full_model_response(analyst, runner):
    ids = [f'r{i}' for i in range(1, _CARD_LIMIT + 1)]
    runner.handler = lambda _: reply(ARGUMENTS | {
        'recommendations': [PROFILE_STEP | {'id': id_} for id_ in ids],
    })
    _, state = await run_once(analyst, runner)
    assert [step['id'] for step in state['analysis']['improvements']] == ids
    made_at = state['analysis']['made_at']
    response = await analyst.hide(made_at, ids)
    assert response.status_code == 200 and response.json()['analysis']['hidden'] == ids
    error(await analyst.hide(made_at, ids + ['extra']), 422, 'malformed')
