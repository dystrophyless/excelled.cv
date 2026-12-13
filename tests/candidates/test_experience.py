"""Work experience in the employer's candidate detail (015 US2): same access as projects, nothing leaks around it."""

import pytest

from tests.candidates.helpers import EXPERIENCE_JSON, NOT_AVAILABLE, REQUIRED, invented_experience, url

pytestmark = pytest.mark.usefixtures('candidate_clock')


async def _with_experience(db, profile_id):
    for entry in invented_experience():
        entry.profile_id = profile_id
        db.add(entry)
    await db.commit()


async def test_detail_lists_experience_in_canonical_order_and_the_list_does_not(
    client, db, employer, opportunity_factory, candidate_factory,
):
    vacancy = await opportunity_factory()
    profile_id, _ = await candidate_factory('casey', ('Excel', 'Python'))
    plain_id, _ = await candidate_factory('plain', ('Excel', 'Python'))
    await _with_experience(db, profile_id)
    detail = await client.get(f'{url(vacancy.id)}/{profile_id}', headers=employer.headers)
    assert detail.status_code == 200
    assert detail.json()['experiences'] == EXPERIENCE_JSON
    assert set(detail.json()['projects'][0]) == {'title', 'description', 'url'}
    assert all(
        set(entry) == {'role', 'organisation', 'kind', 'start', 'end', 'description'}
        for entry in detail.json()['experiences']
    )
    assert detail.json()['match']['reason'] is None  # 011: employers get no AI reason
    assert (await client.get(f'{url(vacancy.id)}/{plain_id}', headers=employer.headers)).json()['experiences'] == []
    page = await client.get(url(vacancy.id), headers=employer.headers)
    assert page.status_code == 200 and len(page.json()['items']) == 2
    assert 'experience' not in page.text and 'QA intern' not in page.text
    assert all(item['match']['reason'] is None for item in page.json()['items'])


async def test_experience_never_reaches_an_ineligible_pair(
    client, db, employer, other_employer, opportunity_factory, candidate_factory,
):
    opened = await opportunity_factory()
    low = await opportunity_factory(required=REQUIRED[:5], nice=['Excel'])
    hidden, _ = await candidate_factory('hidden', ('Python', 'Excel'), visible=False)
    below, _ = await candidate_factory('riley', ('Python',))  # 24% on low
    valid, _ = await candidate_factory('river', ('Python', 'Excel'))
    for profile_id in (hidden, below, valid):
        await _with_experience(db, profile_id)
    cases = [(employer, opened.id, hidden), (employer, low.id, below), (other_employer, opened.id, valid)]
    for account, vacancy_id, profile_id in cases:
        response = await client.get(f'{url(vacancy_id)}/{profile_id}', headers=account.headers)
        assert response.status_code == 404 and response.content == NOT_AVAILABLE
