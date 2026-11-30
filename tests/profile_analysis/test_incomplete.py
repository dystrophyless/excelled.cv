"""T018: incomplete profiles and no-fields analyses (R5–R6, R9)."""

import pytest
from sqlalchemy import func, select

from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from tests.profile_analysis.conftest import BASE, SKILLS, error, reply, run_once, save_profile, save_skills
from tests.profile_analysis.test_client import ARGUMENTS


@pytest.mark.parametrize('has_saved', [False, True])
async def test_four_skills_withhold_analysis_and_refuse_runs(make_analyst, runner, db, has_saved):
    analyst = await make_analyst(names=SKILLS if has_saved else SKILLS[:4])
    if has_saved:
        _, initial = await run_once(analyst, runner)
        saved = initial['analysis']
        assert saved['out_of_date'] is False
        await save_skills(analyst, SKILLS[:4])

    incomplete = await analyst.get()
    assert incomplete['complete'] is False and incomplete['skills_count'] == 4
    assert incomplete['analysis'] is None and incomplete['has_saved'] is has_saved
    assert incomplete['run']['remaining'] == 5 - has_saved
    detail = error(await analyst.start(), 409, 'profile_incomplete', state=True)
    assert detail['state'] == incomplete == await analyst.get()
    assert await db.scalar(select(func.count()).select_from(ProfileAnalysisRun)) == len(runner.calls) == has_saved
    assert await db.scalar(select(func.count()).select_from(ProfileAnalysis)) == has_saved

    if has_saved:
        await save_skills(analyst, SKILLS)
        restored = await analyst.get()
        assert restored['complete'] is True and restored['skills_count'] == 5
        assert restored['has_saved'] is True and restored['analysis'] == saved
        await save_skills(analyst, SKILLS[:4])
        await save_skills(analyst, SKILLS[:4] + ['Rust'])
        changed = await analyst.get()
        assert changed['complete'] is True and changed['has_saved'] is True
        assert changed['analysis'] == saved | {'out_of_date': True}


async def test_no_fields_drops_notes_and_looking_for_step_but_keeps_usable_answer(analyst, runner):
    await save_profile(analyst, looking_for_fields=[])
    profile_step = {'kind': 'profile', 'title': 'Choose fields', 'reason': 'No fields are listed.',
                    'section': 'looking_for', 'skill': None}
    arguments = ARGUMENTS | {'improvements': [profile_step, *ARGUMENTS['improvements']]}
    runner.handler = lambda _: reply(arguments)

    _, state = await run_once(analyst, runner)
    assert state['complete'] is True and state['has_saved'] is True
    assert state['fields'] == [] and state['analysis']['notes'] == []
    assert state['run']['last']['outcome'] == 'done'
    assert state['analysis']['strengths'] == ARGUMENTS['strengths']
    assert state['analysis']['improvements'] == [ARGUMENTS['improvements'][0] | {'id': 's1', 'section': None}]


async def test_student_without_profile_cannot_read_or_start_analysis(client, student, runner):
    error(await client.get(BASE, headers=student.headers), 403, 'student_profile_required')
    response = await client.post(BASE + '/runs', headers=student.headers,
                                 json={'account_id': student.id, 'expected_made_at': None})
    error(response, 403, 'student_profile_required')
    assert not runner.calls
