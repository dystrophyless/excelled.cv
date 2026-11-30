import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import text

from src.catalog.enums import City, LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.profile_analysis.inputs import mask_contacts, read_inputs
from src.profiles.models import StudentLanguage, StudentProject
from src.student_skills.models import StudentSkill
from src.student_skills.names import skill_key
from src.vacancies.models import VacancyStatus

NOW = datetime(2032, 1, 1, tzinfo=UTC)
PRIVATE = (
    'Nari Sampleton', 'Astana', 'a.b@x.kz', '+7 (701) 123-45-67', 'https://example.invalid/nari',
    'www.example.invalid/nari', 'github.com/sampleton', '@samplestudent', 'resume-nari.pdf',
)


@pytest.mark.parametrize(('value', 'expected'), [
    ('Python 3.13, 2025, 3.67, C#, Node.js, ASP.NET', 'Python 3.13, 2025, 3.67, C#, Node.js, ASP.NET'),
    ('a.b@x.kz; +7 (701) 123-45-67.', '[email]; [phone].'),
    ('(https://example.invalid/x), www.example.invalid and github.com/user.', '([link]), [link] and [link].'),
    ('Ask @handle, or call (701) 123-4567!', 'Ask [link], or call [phone]!'),
    ('https://example.invalid/@handle/a.b@x.kz', '[link]'),
    ('github.com/ @first.last or +7 [701] 123-45-67', '[link] [link] or [phone]'),
])
def test_mask_contacts(value, expected):
    assert mask_contacts(value) == expected


@pytest.fixture
async def seeded_profile(db, make_user, make_student_profile):
    name, _, email, phone, url, _, _, handle, filename = PRIVATE
    profile = await make_student_profile(
        await make_user(email=email), full_name=name, city=City.astana, phone=phone, website_url=url,
        telegram=handle[1:], gpa=Decimal('3.67'), about=' '.join(PRIVATE),
        looking_for_fields=[VacancyField.design, VacancyField.backend],
        position_types=[VacancyType.research, VacancyType.internship],
    )
    db.add_all([
        StudentCv(profile_id=profile.id, file_name=filename, format=CvFormat.pdf, size_bytes=4, content=b'%PDF'),
        StudentProject(profile_id=profile.id, position=1, title='Second project', description=None),
        StudentProject(profile_id=profile.id, position=0, title=f'Project by {name}: {email}',
                       description=' '.join(PRIVATE), url=url),
        StudentLanguage(profile_id=profile.id, position=1, language='Arabic', level=LanguageLevel.basic),
        StudentLanguage(profile_id=profile.id, position=0, language='English', level=LanguageLevel.fluent),
        StudentSkill(profile_id=profile.id, position=1, key=skill_key('Python'), name='Python'),
        StudentSkill(profile_id=profile.id, position=0, key=skill_key('SQL'), name='SQL'),
    ])
    await db.commit()
    return profile.id


async def test_serialized_input_has_no_private_data(db, seeded_profile):
    result = await read_inputs(db, seeded_profile, NOW)
    body = result.payload
    assert body == {
        'university': 'Suleyman Demirel University', 'degree': "Bachelor's", 'major': 'Computer Science',
        'study_year': 3, 'graduated': False, 'gpa': '3.67', 'fields': ['Backend', 'UI/UX Design'],
        'position_types': ['Internship', 'Research'], 'skills': ['SQL', 'Python'],
        'projects': [{'title': 'Project by [redacted]: [email]',
                      'description': '[redacted] [redacted] [email] [phone] [link] [link] [link] [link] [redacted]'},
                     {'title': 'Second project', 'description': None}],
        'languages': ['English Fluent', 'Arabic Basic'],
        'about': '[redacted] [redacted] [email] [phone] [link] [link] [link] [link] [redacted]',
        'demand': {'Backend': [], 'UI/UX Design': []},
    }
    assert all(value.casefold() not in json.dumps(body).casefold() for value in PRIVATE)
    assert await read_inputs(db, -1, NOW) is None


@pytest.mark.parametrize(('change', 'stale'), [
    ("UPDATE student_profiles SET phone = '+77010000000', city = 'almaty'", False),
    ("UPDATE student_profiles SET major = 'Physics'", True),
    ("UPDATE student_profiles SET looking_for_fields = ARRAY['backend']::vacancy_field[]", True),
    ("UPDATE student_profiles SET position_types = ARRAY['research']::vacancy_type[]", True),
    ("UPDATE student_skills SET name = 'Rust' WHERE position = 1", True),
    ("UPDATE student_skills SET position = 1 - position", False),
    ("UPDATE student_languages SET level = 'basic' WHERE position = 0", True),
    ("UPDATE student_languages SET position = 1 - position", False),
    ("UPDATE student_projects SET title = 'New title' WHERE position = 0", True),
    ("UPDATE student_projects SET position = 1 - position", True),
    ("UPDATE student_profiles SET about = about || ' New text'", True),
    ("UPDATE student_profiles SET about = replace(about, 'a.b@x.kz', 'c.d@y.kz')", True),
])
async def test_fingerprint(db, seeded_profile, change, stale):
    before = await read_inputs(db, seeded_profile, NOW)
    assert len(before.fingerprint) == 64
    await db.execute(text(change))
    after = await read_inputs(db, seeded_profile, NOW)
    assert (before.fingerprint != after.fingerprint) is stale
    if 'replace' in change:
        assert after.payload == before.payload


async def test_demand(db, seeded_profile, employer, employer_without_profile, make_vacancy):
    before = await read_inputs(db, seeded_profile, NOW)
    active = {'status': VacancyStatus.open, 'closes_at': NOW + timedelta(days=1)}
    base = await make_vacancy(employer, required=['SQL', 'Docker'], nice=['Python'], **active)
    await make_vacancy(employer, required=['SQL'], nice=[f'Tool {n:02}' for n in range(10)],
                       type=VacancyType.research, **active)
    await make_vacancy(employer, required=['Frontend only'], field=VacancyField.frontend, **active)
    await make_vacancy(employer_without_profile, required=['Missing company'], **active)
    await make_vacancy(employer, required=['Closed'], status=VacancyStatus.closed, closes_at=active['closes_at'])
    await make_vacancy(employer, required=['Expired'], **(active | {'closes_at': NOW}))
    # Temporarily relax the schema's deduplication to exercise the query's DISTINCT count.
    async with db.begin_nested():
        await db.execute(text('ALTER TABLE vacancy_skills DROP CONSTRAINT vacancy_skills_pkey'))
        await db.execute(text("""
            INSERT INTO vacancy_skills (vacancy_id, skill_id, kind, position)
            SELECT :vacancy, id, 'nice', 1 FROM skills WHERE key = 'docker'
        """), {'vacancy': base.id})
        after = await read_inputs(db, seeded_profile, NOW)
    assert before.fingerprint == after.fingerprint
    assert after.payload == before.payload | {
        'demand': {'Backend': [['SQL', 2], ['Docker', 1], ['Python', 1]] +
                              [[f'Tool {n:02}', 1] for n in range(7)], 'UI/UX Design': []},
    }
    await db.rollback()  # restore the primary key
