from datetime import timedelta

import pytest

from src.vacancies.models import VacancyStatus
from tests.candidates.helpers import NOT_AVAILABLE, NOW, ORIGINAL, REQUIRED, url

pytestmark = pytest.mark.usefixtures('candidate_clock')


async def test_detail_has_only_contract_fields(client, employer, opportunity_factory, candidate_factory):
    vacancy = await opportunity_factory()
    profile_id, _ = await candidate_factory('casey', ('Excel', 'Python', 'Rust'), with_cv=True)
    response = await client.get(f'{url(vacancy.id)}/{profile_id}', headers=employer.headers)
    assert response.status_code == 200
    assert response.headers['Cache-Control'] == 'no-store'
    body = response.json()
    assert body == {
        'profile_id': profile_id, 'full_name': 'Casey Example', 'university': 'Example Technical University',
        'degree': 'bachelor', 'major': 'Information Systems', 'study_year': 3, 'graduated': False, 'gpa': '3.62',
        'city': 'almaty', 'about': 'I built a bike-share dashboard that compares station traffic on class days and weekends.',
        'looking_for_fields': ['data_analytics'], 'position_types': ['internship'],
        'projects': [{'title': 'Bike-share dashboard', 'description': 'Tracked peak demand by station and hour.',
                      'url': 'https://example.test/bikes'}],
        'experiences': [],
        'languages': [{'language': 'English', 'level': 'fluent'}],
        'skills': [{'name': 'Excel'}, {'name': 'Python'}, {'name': 'Rust'}],
        'email': 'casey@example.test',
        'contacts': {'phone': None, 'whatsapp': None, 'telegram': 'bike_share_student',
                     'linkedin_url': None, 'github_url': None, 'website_url': None},
        'cv': {'file_name': 'Bike_share_CV.pdf', 'size_bytes': len(ORIGINAL), 'uploaded_at': '2026-12-07T12:00:00Z'},
        'match': {'status': 'scored', 'percent': 25, 'field_match': True,
                  'required': {'have': ['Python'], 'lack': ['SQL', 'Airflow', 'Git', 'Docker', 'dbt']},
                  'nice': {'have': ['Excel'], 'lack': ['Power BI', 'Linux', 'Spark', 'Terraform', 'Tableau']},
                  'reason': None},
        'vacancy': {'id': vacancy.id, 'title': vacancy.title},
    }


async def test_page_and_cv_refuse_every_ineligible_pair_identically(
    client, employer, other_employer, opportunity_factory, candidate_factory,
):
    opened = await opportunity_factory()
    low = await opportunity_factory(required=REQUIRED[:5], nice=['Excel'])
    not_open = [await opportunity_factory(status=status) for status in (VacancyStatus.draft, VacancyStatus.paused,
                                                                       VacancyStatus.closed)]
    not_open.append(await opportunity_factory(closes_at=NOW - timedelta(days=1)))
    legacy = await opportunity_factory(required=[], nice=[])
    valid, _ = await candidate_factory('river', ('Python', 'Excel'), with_cv=True)
    hidden, _ = await candidate_factory('hidden', ('Python', 'Excel'), visible=False, with_cv=True)
    untold, _ = await candidate_factory('untold', ('Python', 'Excel'), told=False, with_cv=True)
    no_skills, _ = await candidate_factory('no-skills', (), with_cv=True)
    below, _ = await candidate_factory('riley', ('Python',), with_cv=True)  # 24% on low
    cases = [(other_employer, opened.id, valid), (employer, 10000, valid), (employer, opened.id, 10000),
             (employer, opened.id, hidden), (employer, opened.id, untold), (employer, opened.id, no_skills),
             (employer, low.id, below), (employer, legacy.id, valid)]
    cases.extend((employer, vacancy.id, valid) for vacancy in not_open)
    for account, vacancy_id, profile_id in cases:
        for tail in ('', '/cv'):
            response = await client.get(f'{url(vacancy_id)}/{profile_id}{tail}', headers=account.headers)
            assert response.status_code == 404
            assert response.headers['Cache-Control'] == 'no-store'
            assert response.content == NOT_AVAILABLE


@pytest.mark.parametrize('invalid_id', [2147483648, 0, -1])
async def test_candidate_routes_treat_out_of_range_ids_as_unknown(
    client, employer, opportunity_factory, candidate_factory, invalid_id,
):
    vacancy = await opportunity_factory()
    profile_id, _ = await candidate_factory('river', with_cv=True)
    missing = await client.get(url(2147483647), headers=employer.headers)
    listing = await client.get(url(invalid_id), headers=employer.headers)
    assert listing.status_code == missing.status_code == 404
    assert listing.content == missing.content
    assert listing.json()['detail']['code'] == 'vacancy_not_found'

    for tail in ('', '/cv'):
        for target in (f'{url(invalid_id)}/{profile_id}', f'{url(vacancy.id)}/{invalid_id}'):
            response = await client.get(f'{target}{tail}', headers=employer.headers)
            assert response.status_code == 404
            assert response.headers['Cache-Control'] == 'no-store'
            assert response.content == NOT_AVAILABLE


@pytest.mark.parametrize('tail', ['', '/cv'])
async def test_page_and_cv_role_guards(client, student, employer_without_profile, tail):
    for headers, status, code in [
        ({}, 401, 'not_signed_in'), (student.headers, 403, 'wrong_role'),
        (employer_without_profile.headers, 403, 'company_profile_required'),
    ]:
        response = await client.get(f'{url(1)}/1{tail}', headers=headers)
        assert response.status_code == status
        assert response.headers['Cache-Control'] == 'no-store'
        assert response.json()['detail']['code'] == code
