"""Work experience as career evidence (015 US4): a grounded quote reaches the API; a stale entry disappears."""

import json
from datetime import date

import httpx
from sqlalchemy import update

from src.catalog.enums import ExperienceKind
from src.profiles.models import StudentExperience
from tests.career.test_runs import api, check, make_api, runner, settle  # noqa: F401

DONE = 'Wrote and ran test cases for the booking app.'
ROLE = 'Junior software quality tester'


async def test_experience_evidence_survives_to_the_api_and_hides_when_the_entry_changes(api, runner, db):
    entry = StudentExperience(
        profile_id=api.profile_id, position=0, role=ROLE, organisation='Brightline Soft', kind=ExperienceKind.internship,
        start_month=date(2025, 6, 1), end_month=date(2025, 8, 1), description=f'{DONE} Reported bugs weekly.')
    db.add(entry)
    await db.commit()

    def completion(_):
        records = runner.calls[-1]['student']['records']
        source = next(record for record in records if record['kind'] == 'experience')
        directions = [dict(id='backend-python', evidence=[
            dict(id='work', kind='done', kind_id='', source_id=source['source_id'], field='description', quote=DONE),
            dict(id='role', kind='related', kind_id='', source_id=source['source_id'], field='role', quote=ROLE),
            dict(id='org', kind='related', kind_id='', source_id=source['source_id'], field='organisation',
                 quote='Brightline Soft'),
        ], why_clauses=[dict(text='You tested a booking app.', claim='did', support=['work'])])]
        return httpx.Response(200, json={'provider': 'DeepInfra', 'choices': [
            {'message': {'content': json.dumps({'directions': directions})}}]})

    runner.handler = completion
    check(await api.put(), 200)
    check(await api.start(), 202)
    await settle(runner)
    result = (await api.get())['result']
    direction, = result['directions']
    label = f'{ROLE}, Brightline Soft'
    assert [(e['source'], e['label'], e['kind'], e['quote']) for e in direction['evidence']
            if e['source'] == 'experience'] == [
        ('experience', label, 'done', DONE), ('experience', label, 'related', ROLE),
    ]  # the organisation quote is not citable and was dropped
    assert not any(e['quote'] == 'Brightline Soft' for e in direction['evidence'])
    assert direction['why'] == 'You tested a booking app.'

    await db.execute(update(StudentExperience).where(StudentExperience.id == entry.id)
                     .values(description='Only filed the paperwork for the booking app.'))
    await db.commit()
    stale = (await api.get())['result']
    assert stale['stale'] == ['profile']
    assert [e['quote'] for e in stale['directions'][0]['evidence'] if e['kind'] == 'done'] == []
    assert stale['directions'][0]['why'] is None
