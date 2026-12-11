"""Work experience in the 010 match-reason request (015 US4): masked, ordered, citable, and no change without it."""

import json
from datetime import date
from types import SimpleNamespace

from sqlalchemy import select

from src.catalog.enums import Degree, ExperienceKind
from src.matching.facts import AiOpportunity, build_ai_input, build_ai_payload, load_student_facts
from src.matching.grounding import judge_reasons
from src.profiles.models import StudentExperience, StudentProfile, StudentProject

# Computed once with the code of commit 514a265 (git archive of src; build_ai_payload on exactly this invented
# profile, projects and opportunity), as compact JSON with sorted keys. A profile without experience must not change.
PINNED_0141_PAYLOAD = (
    '{"opportunities":[{"id":12,"records":[{"description":"Build a weekly dashboard. Call [phone].","kind":"description",'
    '"source_id":"o12.d"}]}],"student":{"records":[{"about":"I like data. Mail [email]","kind":"about","source_id":"s1"},'
    '{"description":"Tracked demand for [redacted].","kind":"project","source_id":"s2","title":"Bike-share dashboard"},'
    '{"description":null,"kind":"project","source_id":"s3","title":"Second"},{"degree":"Bachelor\'s","graduated":false,'
    '"kind":"education","major":"Information Systems","source_id":"s4","study_year":3,"university":'
    '"Example Technical University"}]}}'
)


def test_profile_without_experience_builds_the_0141_payload():
    profile = SimpleNamespace(full_name='Nari Sampleton', about='I like data. Mail nari@example.test',
                              degree=Degree.bachelor, university='Example Technical University',
                              major='Information Systems', study_year=3, graduated=False)
    opportunity = [AiOpportunity(12, 'Build a weekly dashboard. Call +7 701 123 45 67.')]
    projects = [('Bike-share dashboard', 'Tracked demand for Nari Sampleton.'), ('Second', None)]
    for kwargs in ({}, {'experiences': ()}):
        body = build_ai_payload(profile, projects, opportunity, **kwargs)
        assert json.dumps(body, ensure_ascii=False, sort_keys=True, separators=(',', ':')) == PINNED_0141_PAYLOAD


async def test_experience_records_follow_projects_in_canonical_order_and_are_masked(db, make_user, make_student_profile):
    profile = await make_student_profile(
        await make_user(email='account-only@fictional.example'), full_name='Elina Voss', phone='+17005550123',
        about='Built simulators.',
    )
    db.add_all([
        StudentProject(profile_id=profile.id, position=0, title='Orbit API', description='Uses Python.'),
        StudentExperience(profile_id=profile.id, position=0, role='Helper for Elina Voss', kind=ExperienceKind.volunteering,
                          organisation='Studio elina@fictional.example', start_month=date(2024, 3, 1),
                          end_month=date(2024, 3, 1), description='Called +1 700 555 0123 about the shifts.'),
        StudentExperience(profile_id=profile.id, position=1, role='QA intern', kind=ExperienceKind.internship,
                          organisation='Brightline Soft', start_month=date(2026, 1, 1), end_month=None,
                          description='Wrote test cases.'),
    ])
    await db.commit()
    body = await build_ai_input(db, profile.id, [AiOpportunity(5, 'Test the booking app.')])
    records = body['student']['records']
    assert [(r['source_id'], r['kind']) for r in records] == [
        ('s1', 'about'), ('s2', 'project'), ('s3', 'experience'), ('s4', 'experience'), ('s5', 'education')]
    assert records[2] == {'source_id': 's3', 'kind': 'experience', 'role': 'QA intern', 'organisation': 'Brightline Soft',
                          'period': 'Jan 2026 – present', 'description': 'Wrote test cases.'}
    assert records[3] == {'source_id': 's4', 'kind': 'experience', 'role': 'Helper for [redacted]',
                          'organisation': 'Studio [email]', 'period': 'Mar 2024',
                          'description': 'Called [phone] about the shifts.'}
    wire = json.dumps(body)
    assert not any(private in wire for private in ('Elina', 'Voss', 'elina@', '555 0123'))


STUDENT = {'records': [
    {'source_id': 's1', 'kind': 'experience', 'role': 'Junior software quality tester',
     'organisation': 'Brightline Soft', 'period': 'Jun 2025 – Aug 2025',
     'description': 'Wrote and ran test cases for a booking app.'},
]}
OPPORTUNITIES = [{'id': 1, 'records': [{'source_id': 'o1.d', 'kind': 'description',
                                        'description': 'Test the booking app before every release.'}]}]
OPPORTUNITY_SIDE = {'source_id': 'o1.d', 'field': 'description', 'quote': 'Test the booking app'}


def _judge(student_side):
    answer = {'reasons': [{'id': 1, 'bridge': {
        'reason': 'Your test cases for a booking app match this testing role.',
        'evidence': {'student': student_side, 'opportunity': OPPORTUNITY_SIDE}}}]}
    return judge_reasons(STUDENT, OPPORTUNITIES, answer)[1].status


def test_grounding_accepts_an_experience_description_or_role_and_refuses_the_other_fields():
    assert _judge({'source_id': 's1', 'field': 'description', 'quote': 'ran test cases for a booking app'}) == 'ready'
    assert _judge({'source_id': 's1', 'field': 'role', 'quote': 'Junior software quality tester'}) == 'ready'
    for field, quote in (('organisation', 'Brightline Soft'), ('period', 'Jun 2025 – Aug 2025')):
        assert _judge({'source_id': 's1', 'field': field, 'quote': quote}) == 'unavailable'


async def test_saving_only_the_experience_bumps_the_profile_version_the_reasons_are_checked_against(
    client, db, student_with_profile,
):
    from tests.profiles.helpers import STUDENT_URL

    profile_id = await db.scalar(select(StudentProfile.id))
    before = (await load_student_facts(db, profile_id)).profile_version
    current = (await client.get(STUDENT_URL, headers=student_with_profile.headers)).json()
    body = {k: v for k, v in current.items() if k not in {'created_at', 'updated_at'}} | {'experiences': [
        {'role': 'QA intern', 'organisation': 'Brightline Soft', 'kind': 'internship', 'start': '2025-06',
         'end': None, 'description': None}]}
    assert (await client.put(STUDENT_URL, json=body, headers=student_with_profile.headers)).status_code == 200
    await db.rollback()
    assert (await load_student_facts(db, profile_id)).profile_version == before + 1
