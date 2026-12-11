"""Work experience in Profile Analysis (015): readiness everywhere, and guided steps on an experience description."""

import json
from copy import deepcopy

import pytest

from src.profile_analysis.models import ProfileAnalysis
from tests.profile_analysis.conftest import ARGUMENTS, PROFILE_STEP, error, reply, run_once, save_profile
from tests.profile_analysis.test_refinement import PRESERVE, rows, submit

ABOUT = 'Built a toy API for classrooms.'
EXPERIENCE = {'role': 'QA intern', 'organisation': 'Brightline Soft', 'kind': 'internship', 'start': '2025-06',
              'end': '2025-08', 'description': 'Wrote test cases. Call 202.555.0104 or mail qa@example.invalid.'}
MASKED = 'Wrote test cases. Call [phone] or mail [email].'
ABOUT_POINTER = '/student_data/profile/about'
ABOUT_STEP = deepcopy(PROFILE_STEP) | {
    'evidence': [{'source_field': ABOUT_POINTER, 'excerpt': ABOUT}],
    'edit_target': {'kind': 'replace_field', 'path': ABOUT_POINTER},
}
ABOUT_ARGUMENTS = ARGUMENTS | {
    'strengths': [{'title': 'Inventory API', 'observation': 'Built an API for inventory.',
                   'evidence': [{'source_field': ABOUT_POINTER, 'excerpt': ABOUT}]}],
    'recommendations': [ABOUT_STEP],
}


async def test_an_experience_entry_alone_meets_the_project_requirement_at_all_three_gates(make_analyst, runner, db):
    analyst = await make_analyst(projects=())
    state = await analyst.get()
    assert (state['complete'], state['projects_count'], state['experiences_count']) == (False, 0, 0)
    error(await analyst.start(), 409, 'profile_incomplete', state=True)

    await save_profile(analyst, about=ABOUT, experiences=[EXPERIENCE])
    state = await analyst.get()
    assert (state['complete'], state['projects_count'], state['experiences_count']) == (True, 0, 1)
    assert state['limits']['min_projects'] == 1
    runner.handler = lambda _: reply(ABOUT_ARGUMENTS)
    _, state = await run_once(analyst, runner)  # start accepted
    saved = state['analysis']
    assert saved is not None and saved['out_of_date'] is False

    runner.calls.clear()
    runner.handler = lambda _: reply(PRESERVE | {'original_text': ABOUT})
    assert (await submit(analyst, saved['made_at'])).status_code == 200  # refinement admitted

    await save_profile(analyst, experiences=[])  # the only evidence is gone
    state = await analyst.get()
    assert (state['complete'], state['experiences_count'], state['analysis'], state['has_saved']) == (False, 0, None, True)
    assert error(await analyst.start(saved['made_at']), 409, 'profile_incomplete', state=True)['state'] == state
    assert error(await analyst.hide(saved['made_at'], ['r1']), 409, 'profile_incomplete', state=True)['state'] == state
    calls = len(runner.calls)
    error(await submit(analyst, saved['made_at']), 409, 'profile_incomplete', state=True)
    assert len(runner.calls) == calls and len(await rows(db)) == 1


async def test_changing_an_entry_of_a_ready_profile_makes_the_analysis_out_of_date(analyst, runner):
    await save_profile(analyst, experiences=[EXPERIENCE])
    _, state = await run_once(analyst, runner)
    assert state['analysis']['out_of_date'] is False and state['experiences_count'] == 1
    await save_profile(analyst, experiences=[EXPERIENCE | {'description': 'Wrote and ran test cases.'}])
    state = await analyst.get()
    assert state['complete'] is True and state['analysis']['out_of_date'] is True


async def _saved_with_card_on_experience(analyst, runner, db):
    """A saved analysis whose first card points at the entry description (the schema asset opens that path in T014)."""
    await save_profile(analyst, about=ABOUT, experiences=[EXPERIENCE])
    runner.handler = lambda _: reply(ABOUT_ARGUMENTS)
    _, state = await run_once(analyst, runner)
    path = '/student_data/profile/experience/0/description'
    analysis = await db.get(ProfileAnalysis, analyst.profile_id)
    step = deepcopy(analysis.improvements[0])
    step['source_field'] = path
    step['edit_target'] = {'kind': 'replace_field', 'path': path, 'original_text': None}
    analysis.improvements = [step]
    await db.commit()
    runner.calls.clear()
    return state['analysis']['made_at']


async def test_refinement_on_an_experience_description_sends_the_masked_description(analyst, runner, db):
    made_at = await _saved_with_card_on_experience(analyst, runner, db)
    runner.handler = lambda _: reply(PRESERVE | {'original_text': MASKED})
    response = await submit(analyst, made_at)
    assert response.status_code == 200, response.text
    request = json.loads(json.loads(runner.calls[-1].content)['messages'][1]['content'])
    assert request['student_data']['profile'] == {'original_text': MASKED}
    assert '202.555.0104' not in json.dumps(request) and 'qa@example.invalid' not in json.dumps(request)


@pytest.mark.parametrize('change', [[], [EXPERIENCE | {'description': 'Rewrote the test plan.'}]],
                         ids=['removed', 'rewritten'])
async def test_refinement_is_refused_once_the_entry_is_removed_or_rewritten(analyst, runner, db, change):
    made_at = await _saved_with_card_on_experience(analyst, runner, db)
    await save_profile(analyst, experiences=change)
    state = await analyst.get()
    assert state['analysis']['out_of_date'] is True
    error(await submit(analyst, made_at), 404, 'refinement_unavailable')
    assert not runner.calls and not await rows(db)
