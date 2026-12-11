import hashlib
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal

import pytest
from pydantic import SecretStr
from sqlalchemy import text

from src.catalog.enums import City, Degree, LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.profile_analysis.openrouter import _REQUEST_LIMIT, prepare_request
from src.profile_analysis.inputs import analysis_request, build_inputs, compact_json, mask_contacts, masker, read_inputs, row_private_values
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
    ('Python 3.13, 2025, 3.67, C#, Node.js, Vue.js, ASP.NET, socket.io', 'Python 3.13, 2025, 3.67, C#, Node.js, Vue.js, ASP.NET, socket.io'),
    ('Chart.js, Three.js, Express.js, D3.js and p5.js. See mysite.example.com.', 'Chart.js, Three.js, Express.js, D3.js and p5.js. See [link].'),
    ('Portfolio at portfolio.example.com. Try site.example.invalid?x=1 or portfolio.example.org:8443.',
     'Portfolio at [link]. Try [link] or [link].'),
    ('socket.io/docs and example.com.cn/path', '[link] and [link]'),
    ('first.last@example.invalid', '[email]'),
    ('a.b@x.kz; +7 (701) 123-45-67.', '[email]; [phone].'),
    ('(https://example.invalid/x), www.example.invalid and github.com/user.', '([link]), [link] and [link].'),
    ('Ask @handle, or call (701) 123-4567!', 'Ask [link], or call [phone]!'),
    ('https://example.invalid/@handle/a.b@x.kz', '[link]'),
    ('github.com/ @first.last or +7 [701] 123-45-67', '[link] [link] or [phone]'),
])
def test_mask_contacts(value, expected):
    assert mask_contacts(value) == expected


class _Row:
    city = None
    email = phone = whatsapp = telegram = linkedin_url = github_url = website_url = None

    def __init__(self, cv_name):
        self.cv_name = cv_name


@pytest.mark.parametrize(('cv_name', 'text'), [
    ('private-cv-file.pdf', 'See private-cv-file, private_cv_file and Private CV File.'),
    ('resume-nari.pdf', 'Attached resume-nari here.'),
])
def test_cv_file_stem_is_masked_in_text(cv_name, text):
    masked = masker(None, row_private_values(_Row(cv_name)))(text)
    assert 'private' not in masked.casefold() and 'nari' not in masked
    assert '[redacted]' in masked


@pytest.mark.parametrize(('cv_name', 'text'), [
    ('CV.pdf', 'My CV and cv list'), ('resume.pdf', 'Updated resume for 2025'),
])
def test_generic_cv_file_stem_does_not_mask_the_word(cv_name, text):
    assert masker(None, row_private_values(_Row(cv_name)))(text) == text


@pytest.mark.parametrize('fill', ['a', '界', '🚀', '\x01'])
def test_maximum_profile_texts_fit_the_wire_request(fill):
    fields = [VacancyField.backend, VacancyField.frontend, VacancyField.data_engineering]
    projects = [{'title': f'{fill * 78}{i:02}', 'description': fill * 1495 + '\r\nb\nc', 'has_link': False}
                for i in range(10)]
    about = fill * 1994 + 'b\r\nc\nd'
    # Saved skills are normalized; reserve the control-character stress for profile prose.
    skill_fill = 'a' if fill == '' else fill
    options = dict(
        university=fill * 120, degree=Degree.bachelor, major=fill * 120, study_year=3, graduated=False,
        gpa=Decimal('3.67'), fields=fields,
        skills=[f'{skill_fill * 38}{i:02}' for i in range(30)],
        languages=[(f'{fill * 38}{i:02}', LanguageLevel.intermediate) for i in range(10)],
        about=about,
    )
    inputs = build_inputs(projects=projects, **options)
    prepared = prepare_request(inputs.payload, SecretStr('test-key'))
    assert len(prepared.request.content) <= _REQUEST_LIMIT
    body = json.loads(prepared.request.content)
    assert body['reasoning'] == {'effort': 'high'}
    wire = json.loads(body['messages'][1]['content'])
    assert wire == analysis_request(inputs.payload) == prepared.snapshot
    assert wire['student_data']['profile']['projects'] == projects
    assert wire['student_data']['profile']['about'] == about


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
    result = await read_inputs(db, seeded_profile)
    body = result.payload
    assert body == {
        'university': 'Suleyman Demirel University', 'degree': "Bachelor's", 'major': 'Computer Science',
        'study_year': 3, 'graduated': False, 'gpa': '3.67', 'fields': ['Backend', 'UI/UX Design'],
        'skills': ['Python', 'SQL'],
        'projects': [{'title': 'Project by [redacted]: [email]',
                      'description': '[redacted] [redacted] [email] [phone] [link] [link] [link] [link] [link]', 'has_link': True},
                     {'title': 'Second project', 'description': None, 'has_link': False}],
        'languages': ['Arabic Basic', 'English Fluent'],
        'about': '[redacted] [redacted] [email] [phone] [link] [link] [link] [link] [link]',
    }
    sent = analysis_request(body)
    assert sent == {'operation': 'analysis', 'target_fields': body['fields'],
                    'student_data': {'profile': {k: v for k, v in body.items() if k != 'fields'}}}
    assert all(value.casefold() not in compact_json(sent).casefold() for value in PRIVATE)
    assert result.fingerprint == hashlib.sha256(compact_json(sent, sort_keys=True).encode('utf-8')).hexdigest()
    assert await read_inputs(db, -1) is None


@pytest.mark.parametrize(('change', 'stale'), [
    ("UPDATE student_profiles SET phone = '+77010000000'", False),
    ("UPDATE student_profiles SET major = 'Physics'", True),
    ("UPDATE student_profiles SET looking_for_fields = ARRAY['backend']::vacancy_field[]", True),
    ("UPDATE student_profiles SET position_types = ARRAY['research']::vacancy_type[]", False),
    ("UPDATE student_skills SET name = 'Rust' WHERE position = 1", True),
    ("UPDATE student_skills SET position = 1 - position", False),
    ("UPDATE student_languages SET level = 'basic' WHERE position = 0", True),
    ("UPDATE student_languages SET position = 1 - position", False),
    ("UPDATE student_projects SET title = 'New title' WHERE position = 0", True),
    ("UPDATE student_projects SET position = 1 - position", True),
    ("UPDATE student_profiles SET about = about || ' New text'", True),
    ("UPDATE student_profiles SET about = replace(about, 'a.b@x.kz', 'c.d@y.kz')", False),
])
async def test_fingerprint(db, seeded_profile, change, stale):
    before = await read_inputs(db, seeded_profile)
    assert len(before.fingerprint) == 64
    await db.execute(text(change))
    after = await read_inputs(db, seeded_profile)
    assert (before.fingerprint != after.fingerprint) is stale
    if 'replace' in change:
        assert after.payload == before.payload


async def test_vacancies_do_not_change_input(db, seeded_profile, employer, make_vacancy):
    before = await read_inputs(db, seeded_profile)
    await make_vacancy(employer, required=['SQL', 'Docker'], status=VacancyStatus.open,
                       closes_at=NOW + timedelta(days=1))
    after = await read_inputs(db, seeded_profile)
    assert before.fingerprint == after.fingerprint
    assert after.payload == before.payload


# 015: a profile without work experience must keep its 0.14.1 student_data and fingerprint, so no saved analysis
# goes out of date on release. Both values were computed once with the code of commit 514a265 (git archive of src,
# build_inputs on this exact invented profile) and are pinned here.
PINNED_0141_PROFILE = dict(
    university='Example Technical University', degree=Degree.bachelor, major='Information Systems', study_year=3,
    graduated=False, gpa=Decimal('3.62'), fields=[VacancyField.backend, VacancyField.data_analytics],
    skills=['Python', 'SQL', 'Git'],
    projects=[{'title': 'Bike-share dashboard', 'description': 'Tracked demand. Mail nari@example.test', 'has_link': True},
              {'title': 'Second', 'description': None, 'has_link': False}],
    languages=[('English', LanguageLevel.fluent)], about='I like data.', private={}, full_name='Nari Sampleton',
)
PINNED_0141_REQUEST = (
    '{"operation":"analysis","student_data":{"profile":{"about":"I like data.","degree":"Bachelor\'s","gpa":"3.62",'
    '"graduated":false,"languages":["English Fluent"],"major":"Information Systems","projects":[{"description":'
    '"Tracked demand. Mail [email]","has_link":true,"title":"Bike-share dashboard"},{"description":null,'
    '"has_link":false,"title":"Second"}],"skills":["Git","Python","SQL"],"study_year":3,"university":'
    '"Example Technical University"}},"target_fields":["Backend","Data Analytics"]}'
)
PINNED_0141_FINGERPRINT = '2d6effb72c918b7cb67e39ff03c5d3743e9d41ec8f4dee472bf0673ecab3db06'


def test_profile_without_experience_keeps_its_0141_request_and_fingerprint():
    for experiences in ((), []):
        inputs = build_inputs(**PINNED_0141_PROFILE, experiences=experiences)
        assert 'experience' not in inputs.payload
        assert compact_json(analysis_request(inputs.payload), sort_keys=True) == PINNED_0141_REQUEST
        assert inputs.fingerprint == PINNED_0141_FINGERPRINT


async def _add_experience(db, profile_id, name, email, phone):
    from datetime import date

    from src.catalog.enums import ExperienceKind
    from src.profiles.models import StudentExperience

    db.add_all([
        StudentExperience(profile_id=profile_id, position=0, role=f'Intern for {name}', kind=ExperienceKind.internship,
                          organisation=f'Studio {email}', start_month=date(2025, 6, 1), end_month=date(2025, 8, 1),
                          description=f'Called {phone}, mailed {email}, asked {name}.'),
        StudentExperience(profile_id=profile_id, position=1, role='Helper', kind=ExperienceKind.volunteering,
                          organisation='Riverside Library', start_month=date(2024, 3, 1), end_month=date(2024, 3, 1),
                          description=None),
        StudentExperience(profile_id=profile_id, position=2, role='QA intern', kind=ExperienceKind.part_time,
                          organisation='Brightline Soft', start_month=date(2026, 1, 1), end_month=None,
                          description='Wrote test cases.'),
    ])
    await db.commit()


async def test_experience_enters_the_payload_masked_in_canonical_order_and_changes_the_fingerprint(db, seeded_profile):
    before = await read_inputs(db, seeded_profile)
    await _add_experience(db, seeded_profile, 'Nari Sampleton', 'a.b@x.kz', '+7 (701) 123-45-67')
    after = await read_inputs(db, seeded_profile)
    assert after.payload['experience'] == [
        {'role': 'QA intern', 'organisation': 'Brightline Soft', 'kind': 'Part-time job',
         'period': 'Jan 2026 – present', 'description': 'Wrote test cases.'},
        {'role': 'Intern for [redacted]', 'organisation': 'Studio [email]', 'kind': 'Internship',
         'period': 'Jun 2025 – Aug 2025', 'description': 'Called [phone], mailed [email], asked [redacted].'},
        {'role': 'Helper', 'organisation': 'Riverside Library', 'kind': 'Volunteering', 'period': 'Mar 2024',
         'description': None},
    ]
    sent = analysis_request(after.payload)
    assert sent['student_data']['profile']['experience'] == after.payload['experience']
    assert after.fingerprint != before.fingerprint
    assert {k: v for k, v in after.payload.items() if k != 'experience'} == before.payload
    assert all(value.casefold() not in compact_json(sent).casefold() for value in PRIVATE)
