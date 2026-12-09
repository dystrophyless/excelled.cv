import json
from datetime import timedelta
from types import SimpleNamespace

import httpx
import pytest
from sqlalchemy import delete, select, update

from src.career import repository
from src.career.models import CareerRun, CareerRunOutcome
from src.catalog.enums import City, Degree, LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
from src.student_skills.models import StudentSkill
from tests.career.test_runs import (  # noqa: F401
    api, check, hold_transport, make_api, reply, run_row, runner, settle, wait,
)

TITLE = 'Campus ledger'
QUOTE = 'Built a Python ledger with tag bank+12025550111.'
DESCRIPTION = f'I can confirm this: {QUOTE}'
PICKED = 'You picked building software.'
DID = 'You built the campus ledger in Python.'


@pytest.fixture
async def completed_project(api, runner, db):
    project = StudentProject(profile_id=api.profile_id, position=1, title=TITLE, description=DESCRIPTION)
    db.add_all([project, StudentProject(profile_id=api.profile_id, position=0, title='Unrelated notebook')])
    await db.commit()

    def completion(_):
        records = runner.calls[-1]['student']['records']
        source_id = next(record['source_id'] for record in records if record.get('title') == TITLE)
        directions = [dict(id='backend-python', evidence=[
            dict(id='pick', kind='picked', kind_id='build-software', source_id='', field='', quote=''),
            dict(id='work', kind='done', kind_id='', source_id=source_id, field='description', quote=QUOTE),
        ], why_clauses=[dict(text=PICKED, claim='picked', support=['pick']),
                        dict(text=DID, claim='did', support=['work'])])]
        return httpx.Response(200, json={'provider': 'DeepInfra', 'choices': [
            {'message': {'content': json.dumps({'directions': directions})}},
        ]})

    runner.handler = completion
    check(await api.put(), 200)
    check(await api.start(), 202)
    await settle(runner)
    result = (await api.get())['result']
    assert result is not None and result['stale'] == []
    direction, = result['directions']
    assert direction['why'] == f'{PICKED} {DID}' and direction['evidence'][1]['quote'] == QUOTE
    return SimpleNamespace(result=result, direction=direction, project_id=project.id)


async def patch_profile(db, api, **values):
    await db.execute(update(StudentProfile).where(StudentProfile.id == api.profile_id).values(**values))
    await db.commit()


@pytest.mark.parametrize('change', [
    dict(university='Example Academy'), dict(degree=Degree.master), dict(major='Library Science'),
    dict(study_year=2), dict(graduated=True, study_year=None), dict(looking_for_fields=[VacancyField.frontend]),
    dict(position_types=[VacancyType.part_time]), dict(about='I make music.'),
], ids=['university', 'degree', 'major', 'study-year', 'graduated', 'wanted-field', 'wanted-type', 'about'])
async def test_saved_state_marks_profile_input_changed(api, completed_project, db, change):
    await patch_profile(db, api, **change)
    assert (await api.get())['result']['stale'] == ['profile']


@pytest.mark.parametrize('model,fields', [
    (StudentSkill, dict(key='python', name='Python')),
    (StudentLanguage, dict(language='Spanish', level=LanguageLevel.fluent)),
], ids=['reviewed-skill', 'language'])
async def test_saved_state_marks_child_input_changed(api, completed_project, db, model, fields):
    db.add(model(profile_id=api.profile_id, position=0, **fields))
    await db.commit()
    assert (await api.get())['result']['stale'] == ['profile']


async def test_contacts_links_city_visibility_and_cv_are_not_profile_inputs(api, completed_project, db):
    await patch_profile(db, api, phone='+12025550115', city=City.astana,
                        website_url='https://invented.example.test', visible_to_employers=False)
    db.add(StudentCv(profile_id=api.profile_id, file_name='invented-file.pdf', format=CvFormat.pdf,
                     size_bytes=4, content=b'demo'))
    await db.commit()
    assert (await api.get())['result'] == completed_project.result


async def test_catalogue_version_stales_and_removed_direction_disappears(api, completed_project, monkeypatch):
    previous = repository.CATALOGUE
    bumped = previous.model_copy(update={'version': previous.version + 1})
    monkeypatch.setattr(repository, 'CATALOGUE', bumped)
    result = (await api.get())['result']
    assert result['stale'] == ['profile'] and result['directions'] == completed_project.result['directions']
    monkeypatch.setattr(repository, 'CATALOGUE', bumped.model_copy(update={
        'directions_by_id': {key: item for key, item in bumped.directions_by_id.items() if key != 'backend-python'},
    }))
    result = (await api.get())['result']
    assert result['stale'] == ['profile'] and result['empty'] and result['directions'] == []


@pytest.mark.parametrize('remove', [False, True], ids=['edited-actor', 'deleted'])
async def test_edited_or_deleted_record_is_hidden_with_supported_clause(api, completed_project, db, remove):
    condition = StudentProject.id == completed_project.project_id
    if remove:
        await db.execute(delete(StudentProject).where(condition))
    else:
        # Keep the exact quote but change who did the work. Substring checks alone are not enough.
        await db.execute(update(StudentProject).where(condition).values(description=f'My teammate wrote: {QUOTE}'))
    await db.commit()
    result = (await api.get())['result']
    assert result['stale'] == ['profile'] and not result['empty']
    direction, = result['directions']
    assert direction['id'] == 'backend-python' and direction['worth_exploring']
    assert direction['evidence'] == completed_project.direction['evidence'][:1] and direction['why'] == PICKED
    result = check(await api.put((), not_sure=True, expected_revision=1), 200)['result']
    assert result['stale'] == ['answers', 'profile'] and not result['not_sure']
    direction, = result['directions']
    assert direction['evidence'] == [] and direction['why'] is None


async def test_recreated_project_with_same_content_keeps_evidence(api, completed_project, db):
    await db.execute(delete(StudentProject).where(StudentProject.profile_id == api.profile_id))
    recreated = StudentProject(profile_id=api.profile_id, position=0, title=TITLE, description=DESCRIPTION)
    db.add_all([recreated, StudentProject(profile_id=api.profile_id, position=1, title='Edited unrelated notebook')])
    await db.commit()
    assert recreated.id != completed_project.project_id
    result = (await api.get())['result']
    assert result['stale'] == ['profile'] and result['directions'] == [completed_project.direction]


async def test_new_private_phone_hides_current_evidence_and_supported_clause(api, completed_project, db):
    await patch_profile(db, api, phone='+12025550111')
    result = (await api.get())['result']
    assert result['stale'] == []
    direction, = result['directions']
    assert direction['evidence'] == completed_project.direction['evidence'][:1]
    assert direction['why'] == PICKED and direction['worth_exploring']


async def test_start_keeps_last_result_and_changes_during_run_stale_the_new_one(api, completed_project, runner, db):
    saved = check(await api.put(('design',), expected_revision=1), 200)
    before = saved['result']
    assert before['stale'] == ['answers']
    assert before['directions'][0]['why'] == DID and len(before['directions'][0]['evidence']) == 1
    runner.now += timedelta(seconds=1)
    sent, release = hold_transport(runner)
    try:
        started = check(await api.start(revision=saved['answers']['revision'], expected=before['made_at']), 202)
        await wait(sent)
        assert started['result'] == (await api.get())['result'] == before
        await patch_profile(db, api, major='Library Science')
    finally:
        release.set()
    await settle(runner)
    result = (await api.get())['result']
    assert result['made_at'] != before['made_at'] and result['stale'] == ['profile']


async def test_save_at_limit_keeps_empty_state_answer_context(api, runner, db):
    runner.handler = lambda _: reply(empty=True)
    check(await api.put((), not_sure=True), 200)
    check(await api.start(), 202)
    await settle(runner)
    db.add_all([run_row(api, runner.now - timedelta(hours=i), CareerRunOutcome.done) for i in range(1, 5)])
    await db.commit()
    saved = check(await api.put(('design',), expected_revision=1), 200)
    assert saved['run']['remaining'] == 0 and saved['result']['empty'] and saved['result']['not_sure']
    assert saved['result']['stale'] == ['answers'] and saved['answers']['kinds'] == ['design']
    detail = check(await api.start(saved['answers']['revision'], saved['result']['made_at']),
                   429, 'career_limit', state=True)
    assert detail['state']['result'] == saved['result'] and len(runner.calls) == 1


async def test_next_start_prunes_old_rows_only_for_this_profile(api, make_api, runner, db):
    other = await make_api(2)
    check(await api.put(), 200)
    old = runner.now - timedelta(hours=25)
    mine, theirs = (run_row(owner, old, CareerRunOutcome.done) for owner in (api, other))
    db.add_all([mine, theirs])
    await db.commit()
    check(await api.start(), 202)
    await settle(runner)
    surviving_ids = set(await db.scalars(select(CareerRun.id)))
    assert mine.id not in surviving_ids and theirs.id in surviving_ids
