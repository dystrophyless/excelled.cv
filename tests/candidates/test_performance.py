import math
from time import perf_counter

import pytest

from src.catalog.enums import City, Degree, LanguageLevel, VacancyField, VacancyType
from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill
from src.users.models import User, UserRole
from tests.candidates.helpers import NOW, REQUIRED, url

pytestmark = pytest.mark.usefixtures('candidate_clock')


async def test_candidates_list_and_detail_performance(client, db, employer, opportunity_factory, capsys):
    vacancy = await opportunity_factory(nice=[])
    assert len(REQUIRED) == 6
    names = ['Ari', 'Dani', 'Jules', 'Lina', 'Niko', 'Remy', 'River', 'Sam', 'Sasha', 'Zia']
    users = [User(email=f'student-{i}@example.test', role=UserRole.student, hashed_password='not-a-login')
             for i in range(500)]
    db.add_all(users)
    await db.flush()
    profiles = [StudentProfile(
        user_id=user.id, full_name=f'{names[i % len(names)]} Example {i + 1}',
        university='Example Technical University', degree=Degree.bachelor, major='Information Systems',
        study_year=2 + i % 3, city=City.almaty, about=(
            'I built a dashboard that tracks bike-share demand by station. My team uses it to compare weekdays '
            'with weekends and identify where bikes need to be moved before morning classes.'
        ), looking_for_fields=[VacancyField.data_analytics], position_types=[VacancyType.internship],
        visible_to_employers=True, visibility_told_at=NOW, updated_at=NOW,
        projects=[StudentProject(position=0, title='Bike-share dashboard', description='Analyzed usage by station.'),
                  StudentProject(position=1, title='Library bookings', description='Cleaned booking records in SQL.')],
        languages=[StudentLanguage(position=0, language='English', level=LanguageLevel.fluent)],
    ) for i, user in enumerate(users)]
    db.add_all(profiles)
    await db.flush()
    db.add_all([StudentSkill(profile_id=profile.id, key=skill_key(name), name=name, position=position)
                for profile in profiles for position, name in enumerate(REQUIRED[:2])])
    await db.commit()

    path = url(vacancy.id)
    headers = employer.headers
    first = await client.get(path, headers=headers)
    assert first.status_code == 200
    body = first.json()
    # The total counts only visible, told profiles that pass the 25% cutoff.
    assert body['state'] == 'candidates' and body['total'] == len(profiles) == 500
    assert len(body['items']) == 20 and body['next_cursor']
    assert {row['match']['percent'] for row in body['items']} == {40}  # Two of six required skills plus field.
    preview = await client.get(path, params={'limit': 3}, headers=headers)
    assert preview.status_code == 200 and preview.json()['total'] == 500
    assert preview.json()['items'] == body['items'][:3] and preview.json()['next_cursor']
    profile_id = body['items'][0]['profile_id']
    detail = await client.get(f'{path}/{profile_id}', headers=headers)
    assert detail.status_code == 200 and detail.json()['profile_id'] == profile_id

    async def measure(target):
        durations = []
        for _ in range(30):
            start = perf_counter()
            response = await client.get(target, headers=headers)
            durations.append((perf_counter() - start) * 1000)
            assert response.status_code == 200
        return sorted(durations)[math.ceil(0.95 * len(durations)) - 1]

    list_p95 = await measure(path)
    detail_p95 = await measure(f'{path}/{profile_id}')
    with capsys.disabled():
        print(f'\nCandidates p95 (500 eligible): list={list_p95:.2f} ms; detail={detail_p95:.2f} ms')
    assert list_p95 < 300, f'Candidates list p95 {list_p95:.2f} ms exceeds 300 ms'
    assert detail_p95 < 300, f'Candidate detail p95 {detail_p95:.2f} ms exceeds 300 ms'
