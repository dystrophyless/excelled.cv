from datetime import timedelta

import pytest
from sqlalchemy import delete

from src.catalog.enums import VacancyField
from src.main import app
from src.matching.reasons import ReasonService
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.candidates.helpers import NOW, REQUIRED, url

pytestmark = pytest.mark.usefixtures('candidate_clock')


@pytest.mark.parametrize('status, offset, skills, expected, total, actual_status, closed_by', [
    ('open', 1, [], 'not_enough_data', None, 'open', None),
    ('open', 1, REQUIRED, 'no_candidates', 0, 'open', None),
    ('draft', 1, REQUIRED, 'not_open', None, 'draft', None),
    ('paused', 1, REQUIRED, 'not_open', None, 'paused', None),
    ('closed', 1, REQUIRED, 'not_open', None, 'closed', 'employer'),
    ('open', -1, REQUIRED, 'not_open', None, 'closed', 'deadline'),
])
async def test_list_states(client, employer, opportunity_factory, status, offset, skills, expected, total,
                           actual_status, closed_by):
    vacancy = await opportunity_factory(status=VacancyStatus(status), closes_at=NOW + timedelta(days=offset),
                                         required=skills, nice=[])
    response = await client.get(url(vacancy.id), headers=employer.headers)
    assert response.status_code == 200
    assert response.json() == {
        'state': expected, 'vacancy': {'id': vacancy.id, 'title': vacancy.title, 'status': actual_status,
                                       'closed_by': closed_by},
        'total': total, 'items': [], 'next_cursor': None,
    }


async def test_list_orders_ties_and_excludes_hidden_untold_and_below_threshold(
    client, employer, opportunity_factory, candidate_factory, db,
):
    vacancy = await opportunity_factory()
    old, _ = await candidate_factory('tal', ('Python', 'Excel'), at=NOW - timedelta(days=1))
    tie1, _ = await candidate_factory('river', ('Python', 'Excel'))
    tie2, _ = await candidate_factory('dani', ('Python', 'Excel'))
    await candidate_factory('sky', ('Python', 'Excel'), visible=False)
    await candidate_factory('alex', ('Python', 'Excel'), told=False)
    await candidate_factory('lee', ())
    response = await client.get(url(vacancy.id), headers=employer.headers, params={'limit': 3})
    assert response.status_code == 200
    body = response.json()
    assert body['state'] == 'candidates' and body['total'] == 3 and body['next_cursor'] is None
    assert [(item['profile_id'], item['match']['percent']) for item in body['items']] == [
        (tie2, 25), (tie1, 25), (old, 25),
    ]
    assert set(body['items'][0]) == {'profile_id', 'full_name', 'degree', 'major', 'university', 'study_year',
                                    'graduated', 'city', 'match'}

    boundary = await opportunity_factory(required=REQUIRED[:5], nice=['Excel'])
    await db.execute(delete(StudentSkill).where(StudentSkill.profile_id == tie2, StudentSkill.key == 'excel'))
    await db.commit()  # 1/5 Required, no Nice, field match = 24%.
    response = await client.get(url(boundary.id), headers=employer.headers)
    assert response.status_code == 200
    assert [item['profile_id'] for item in response.json()['items']] == [tie1, old]


async def test_optional_only_vacancy_uses_010_match_shape(client, employer, opportunity_factory, candidate_factory):
    vacancy = await opportunity_factory(required=[], nice=['Excel', 'Power BI'])
    await candidate_factory('aru', ('Excel',))
    response = await client.get(url(vacancy.id), headers=employer.headers)
    assert response.status_code == 200
    assert response.json()['items'][0]['match'] == {
        'status': 'scored', 'percent': 55, 'field_match': True,
        'required': {'have': [], 'lack': []}, 'nice': {'have': ['Excel'], 'lack': ['Power BI']}, 'reason': None,
    }


@pytest.mark.parametrize('limit,status', [(3, 200), (20, 200), (0, 422), (21, 422)])
async def test_limit_validation(client, employer, opportunity_factory, limit, status):
    vacancy = await opportunity_factory()
    response = await client.get(url(vacancy.id), headers=employer.headers, params={'limit': limit})
    assert response.status_code == status


async def test_keyset_pages_follow_current_ranks_and_end_when_tail_disappears(
    client, employer, opportunity_factory, candidate_factory, db,
):
    vacancy = await opportunity_factory()
    rose, _ = await candidate_factory('rose', ('Python', 'Excel'))
    fell, _ = await candidate_factory('fell', ('Python', 'SQL', 'Airflow', 'Excel'))
    anchor, _ = await candidate_factory('anchor', ('Python', 'SQL', 'Excel'))

    async def page(cursor=None):
        params = {'limit': 2}
        if cursor is not None:
            params['cursor'] = cursor
        response = await client.get(url(vacancy.id), headers=employer.headers, params=params)
        assert response.status_code == 200
        return response.json()

    first = await page()
    assert [entry['profile_id'] for entry in first['items']] == [fell, anchor]
    assert first['next_cursor']
    await db.execute(delete(StudentSkill).where(StudentSkill.profile_id == fell, StudentSkill.key.in_(['airflow', 'sql'])))
    db.add_all([StudentSkill(profile_id=rose, key=name.lower(), name=name, position=position)
                for position, name in [(2, 'SQL'), (3, 'Airflow')]])
    await db.commit()
    second = await page(first['next_cursor'])
    assert [entry['profile_id'] for entry in second['items']] == [fell]
    assert second['total'] == 3 and second['next_cursor'] is None
    await db.execute(delete(StudentSkill).where(StudentSkill.profile_id == fell))
    await db.commit()
    empty = await page(first['next_cursor'])
    assert empty['state'] == 'candidates' and empty['total'] == 2
    assert empty['items'] == [] and empty['next_cursor'] is None


async def test_list_access_and_invalid_cursors(client, employer, other_employer, student, employer_without_profile,
                                                opportunity_factory, candidate_factory):
    vacancy, another = await opportunity_factory(), await opportunity_factory()
    for headers, status, code in [
        ({}, 401, 'not_signed_in'), (student.headers, 403, 'wrong_role'),
        (employer_without_profile.headers, 403, 'company_profile_required'),
        (other_employer.headers, 404, 'vacancy_not_found'),
    ]:
        response = await client.get(url(vacancy.id), headers=headers)
        assert response.status_code == status and response.json()['detail']['code'] == code

    await candidate_factory('jay')
    await candidate_factory('rowan')
    response = await client.get(url(vacancy.id), headers=employer.headers, params={'limit': 1})
    assert response.status_code == 200
    token = response.json()['next_cursor']
    assert token
    corrupted = ('A' if token[0] != 'A' else 'B') + token[1:]
    for target, cursor in [(another, token), (vacancy, corrupted), (vacancy, 'nonsense')]:
        response = await client.get(url(target.id), headers=employer.headers, params={'cursor': cursor})
        assert response.status_code == 422 and response.json()['detail']['code'] == 'invalid_cursor'
        assert cursor not in response.text


async def test_same_pair_scores_identically_on_all_student_surfaces(
    client, db, monkeypatch, employer, student, make_student_profile, opportunity_factory,
):
    monkeypatch.setitem(app.state._state, 'match_reasons', ReasonService(api_key=''))
    vacancy = await opportunity_factory()
    profile = await make_student_profile(
        student.user, looking_for_fields=[VacancyField.data_analytics], visibility_told_at=NOW,
        about='I analyzed bike-share ride durations and visualized campus station trends.',
    )
    db.add_all([StudentSkill(profile_id=profile.id, key=name.lower(), name=name, position=i)
                for i, name in enumerate(['Python', 'SQL', 'Excel'])])
    await db.commit()
    company = await client.get(url(vacancy.id), headers=employer.headers)
    assert company.status_code == 200
    candidate = company.json()['items'][0]
    assert candidate['profile_id'] == profile.id
    catalogue = await client.get('/api/student/opportunities', headers=student.headers)
    detail = await client.get(f'/api/student/opportunities/{vacancy.id}', headers=student.headers)
    matches = await client.get('/api/student/matches', headers=student.headers)
    assert catalogue.status_code == detail.status_code == matches.status_code == 200
    assert matches.json()['sentences_pending'] is False
    for item in [catalogue.json()['items'][0], detail.json(), matches.json()['items'][0]]:
        assert item['id'] == vacancy.id
        assert item['match']['percent'] == candidate['match']['percent']


async def test_finance_candidate_has_field_match(client, db, employer, student, make_student_profile, opportunity_factory):
    vacancy = await opportunity_factory(field=VacancyField.finance, required=['Excel'], nice=[])
    profile = await make_student_profile(student.user, looking_for_fields=[VacancyField.finance], visibility_told_at=NOW)
    db.add(StudentSkill(profile_id=profile.id, key='excel', name='Excel', position=0))
    await db.commit()
    response = await client.get(url(vacancy.id), headers=employer.headers)
    assert response.status_code == 200
    items = response.json()['items']
    assert len(items) == 1 and items[0]['profile_id'] == profile.id
    assert items[0]['match']['field_match'] is True
