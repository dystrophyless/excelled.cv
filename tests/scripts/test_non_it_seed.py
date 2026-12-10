from sqlalchemy import func, select

from src.career.models import CareerAnswers, CareerResult
from src.database import SessionMaker
from src.profiles.models import CompanyProfile, StudentProfile, StudentProject
from src.scripts import non_it_seed as seed
from src.student_skills.models import StudentSkill
from src.users.models import User
from src.vacancies.models import Vacancy, VacancySkill
from tests.conftest import cookie


async def test_seed_is_idempotent_and_supports_demo(client, db, make_session):
    async def run():
        async with SessionMaker.begin() as session:
            await seed.seed(session)

    async def counts():
        async with SessionMaker() as session:
            return [await session.scalar(select(func.count()).select_from(model)) for model in
                    (User, CompanyProfile, StudentProfile, StudentProject, StudentSkill, Vacancy, VacancySkill,
                     CareerAnswers, CareerResult)]

    await run()
    first = await counts()
    assert first[:3] == [6, 3, 3]
    assert first[5] == 9 and first[-2:] == [2, 2]
    await run()
    assert await counts() == first

    student = await db.scalar(select(User).where(User.email == 'accounting@non-it.test'))
    employer = await db.scalar(select(User).where(User.email == 'finance@non-it.test'))
    profile = await db.scalar(select(StudentProfile).where(StudentProfile.user_id == student.id))
    vacancy = await db.scalar(select(Vacancy).where(Vacancy.employer_id == employer.id, Vacancy.title == 'Accounting intern'))
    _, student_cookie = await make_session(student)
    _, employer_cookie = await make_session(employer)
    matches = await client.get('/api/student/matches', headers=cookie(student_cookie))
    assert matches.status_code == 200
    assert any(item['id'] == vacancy.id and item['match']['field_match'] for item in matches.json()['items'])
    career = await client.get('/api/student/career', headers=cookie(student_cookie))
    assert career.status_code == 200
    result = career.json()['result']
    assert result['stale'] == []
    direction = next(d for d in result['directions'] if d['id'] == 'accountant-auditor')
    assert direction['openings']['state'] == 'listed' and direction['openings']['shared'] is True
    assert any(item['kind'] == 'done' for item in direction['evidence'])
    analyst = next(d for d in result['directions'] if d['id'] == 'financial-analyst')
    assert analyst['worth_exploring'] is True
    assert not any(item['kind'] == 'done' for item in analyst['evidence'])
    assert any(item['kind'] == 'related' and item['source'] == 'studies' for item in analyst['evidence'])

    mechanical_student = await db.scalar(select(User).where(User.email == 'mechanical@non-it.test'))
    _, mechanical_cookie = await make_session(mechanical_student)
    mechanical_career = await client.get('/api/student/career', headers=cookie(mechanical_cookie))
    assert mechanical_career.status_code == 200
    directions = {d['id']: d for d in mechanical_career.json()['result']['directions']}
    assert any(item['kind'] == 'done' for item in directions['mechanical']['evidence'])
    assert directions['civil']['worth_exploring'] is True
    assert not any(item['kind'] == 'done' for item in directions['civil']['evidence'])
    assert any(item['kind'] == 'related' and item['source'] == 'studies' for item in directions['civil']['evidence'])
    candidates = await client.get(f'/api/company/vacancies/{vacancy.id}/candidates', headers=cookie(employer_cookie))
    assert candidates.status_code == 200
    assert any(item['profile_id'] == profile.id for item in candidates.json()['items'])
