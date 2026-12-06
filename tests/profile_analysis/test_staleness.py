"""T016: staleness after real saves and the rolling limit (R3, R7–R8)."""

import json
from datetime import UTC, datetime, timedelta

import httpx
import pytest

from src.vacancies.models import VacancyStatus
from tests.cv.helpers import CV_URL, name_header, pdf_bytes, upload
from tests.profile_analysis.conftest import ARGUMENTS, PROFILE_STEP, SKILLS, error, reply, run_once, save_profile, save_skills
from tests.vacancies.helpers import set_status

PROJECT = {'title': 'Toy API', 'description': 'Serves 10 fixtures.', 'url': 'https://example.test/old'}
OTHER_PROJECT = {'title': 'Toy UI', 'description': 'Shows the fixtures.'}
ENGLISH = {'language': 'English', 'level': 'fluent'}
FRENCH = {'language': 'French', 'level': 'basic'}


@pytest.fixture
async def populated_analysis(analyst, runner):
    await save_profile(analyst, about='I build toy APIs. Write to first@example.test.',
                       projects=[PROJECT, OTHER_PROJECT], languages=[ENGLISH, FRENCH])
    runner.handler = lambda _: reply(ARGUMENTS | {
        'strengths': [ARGUMENTS['strengths'][0] | {'evidence': [
            {'source_field': '/student_data/profile/projects/0/title', 'excerpt': PROJECT['title']},
        ]}],
        'recommendations': [PROFILE_STEP | {'evidence': [
            {'source_field': '/student_data/profile/projects/0/description', 'excerpt': PROJECT['description']},
        ]}],
    })
    _, state = await run_once(analyst, runner)
    assert state['run']['last']['outcome'] == 'done'
    assert state['analysis']['out_of_date'] is False
    return state['analysis']


@pytest.mark.parametrize(('change', 'stale'), [
    ({'university': 'Example Technical University'}, True),
    ({'degree': 'college'}, True),
    ({'major': 'Applied Mathematics'}, True),
    ({'study_year': 4}, True),
    ({'graduated': True, 'study_year': None}, True),
    ({'gpa': '3.67'}, True),
    ({'looking_for_fields': ['frontend']}, True),
    ({'position_types': ['part_time']}, False),
    ({'projects': [PROJECT | {'title': 'Fixture API'}, OTHER_PROJECT]}, True),
    ({'projects': [PROJECT | {'description': 'Serves 20 fixtures.'}, OTHER_PROJECT]}, True),
    ({'projects': [OTHER_PROJECT, PROJECT]}, True),
    ({'languages': [ENGLISH | {'language': 'Spanish'}, FRENCH]}, True),
    ({'languages': [ENGLISH | {'level': 'intermediate'}, FRENCH]}, True),
    ({'about': 'I build toy UIs. Write to first@example.test.'}, True),
    ({'about': 'I build toy APIs. Write to second@example.test.'}, False),
    ({'full_name': 'Invented Name'}, False),
    ({'contacts': {'phone': '+1 202 555 0101', 'whatsapp': '+1 202 555 0102', 'telegram': 'sample_student'}}, False),
    ({'contacts': {'linkedin_url': 'https://example.test/invented', 'github_url': 'https://example.test/code',
                   'website_url': 'https://example.test/me'}}, False),
    ({'projects': [PROJECT | {'url': 'https://example.test/new'}, OTHER_PROJECT]}, False),
    ({'projects': [PROJECT | {'url': None}, OTHER_PROJECT]}, True),
    ({'projects': [PROJECT, OTHER_PROJECT | {'url': 'https://example.test/new'}]}, True),
    ({'city': 'astana'}, False),
    ({'languages': [FRENCH, ENGLISH]}, False),
])
async def test_profile_save_recomputes_staleness(analyst, populated_analysis, change, stale):
    await save_profile(analyst, **change)
    assert (await analyst.get())['analysis'] == populated_analysis | {'out_of_date': stale}


@pytest.mark.parametrize(('names', 'stale'), [
    (SKILLS[:-1] + ['Rust'], True),
    (list(reversed(SKILLS)), False),
])
async def test_skills_save_recomputes_staleness(analyst, populated_analysis, names, stale):
    await save_skills(analyst, names)
    assert (await analyst.get())['analysis'] == populated_analysis | {'out_of_date': stale}


async def test_cv_upload_and_replacement_do_not_make_analysis_stale(analyst, populated_analysis):
    first = await upload(analyst.client, analyst, pdf_bytes(), 'invented.pdf')
    assert first.status_code == 201, first.text
    assert (await analyst.get())['analysis'] == populated_analysis
    second = await analyst.client.put(f"{CV_URL}/{first.json()['id']}", content=pdf_bytes(1000),
                                      headers=analyst.headers | name_header('invented-new.pdf'))
    assert second.status_code == 200, second.text
    assert (await analyst.get())['analysis'] == populated_analysis


def sent_profile(request):
    return json.loads(json.loads(request.content)['messages'][1]['content'])


async def test_active_vacancy_demand_changes_do_not_make_analysis_stale(analyst, runner, employer, make_vacancy):
    _, initial = await run_once(analyst, runner)
    saved = initial['analysis']
    before = sent_profile(runner.calls[-1])
    assert {'demand', 'position_types'}.isdisjoint(before['student_data']['profile'])
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, required=['Docker'],
                                 closes_at=max(runner.clock(), datetime.now(UTC)) + timedelta(days=1))
    assert (await analyst.get())['analysis'] == saved
    runner.clock.advance(seconds=1)
    _, updated = await run_once(analyst, runner, saved['made_at'])
    assert sent_profile(runner.calls[-1]) == before
    saved = updated['analysis']
    assert saved['out_of_date'] is False
    closed = await set_status(analyst.client, employer, vacancy.id, 'close', vacancy.version)
    assert closed.status_code == 200, closed.text
    assert (await analyst.get())['analysis'] == saved


async def test_edit_after_claim_keeps_result_already_stale(analyst, runner):
    async def handle(request):
        assert sent_profile(request)['student_data']['profile']['major'] == 'Computer Science'
        saved = await save_profile(analyst, major='Applied Mathematics')
        assert saved['major'] == 'Applied Mathematics'
        return reply()

    runner.handler = handle
    _, state = await run_once(analyst, runner)
    assert state['has_saved'] is True and state['analysis']['out_of_date'] is True
    assert state['run']['last']['outcome'] == 'done'


async def test_failed_update_preserves_stale_analysis_with_hidden_steps(analyst, runner, populated_analysis):
    made = populated_analysis['made_at']
    hidden = await analyst.hide(made, ['r1'])
    assert hidden.status_code == 200, hidden.text
    assert hidden.json()['analysis']['hidden'] == ['r1']
    await save_profile(analyst, major='Applied Mathematics')
    runner.clock.advance(seconds=1)
    runner.handler = lambda _: httpx.Response(500)
    _, failed = await run_once(analyst, runner, made)
    assert failed['analysis'] == populated_analysis | {'out_of_date': True, 'hidden': ['r1']}
    assert failed['run']['last']['outcome'] == 'failed'
    assert failed['run']['remaining'] == 3


async def test_limit_exact_rolling_window_edges(analyst, runner):
    first_sent = runner.clock()
    window = timedelta(hours=24)
    made = None
    for index in range(5):
        if index:
            runner.clock.advance(minutes=1)
        _, state = await run_once(analyst, runner, made)
        made = state['analysis']['made_at']
        assert state['run']['remaining'] == 4 - index
        assert datetime.fromisoformat(state['run']['resets_at']) == first_sent + window

    runner.clock.now = first_sent + window - timedelta(microseconds=1)
    blocked = await analyst.get()
    assert blocked['run']['remaining'] == 0
    detail = error(await analyst.start(made), 429, 'analysis_limit', state=True)
    assert detail['state'] == blocked and detail['resets_at'] == blocked['run']['resets_at']
    assert len(runner.calls) == 5

    runner.clock.advance(microseconds=1)
    edge = (await analyst.get())['run']
    assert edge['remaining'] == 1
    assert datetime.fromisoformat(edge['resets_at']) == first_sent + window + timedelta(minutes=1)
    _, accepted = await run_once(analyst, runner, made)
    assert accepted['run']['remaining'] == 0 and accepted['run']['resets_at'] == edge['resets_at']
    assert len(runner.calls) == 6

    runner.clock.advance(hours=24)
    reset = (await analyst.get())['run']
    assert (reset['remaining'], reset['resets_at']) == (5, None)
