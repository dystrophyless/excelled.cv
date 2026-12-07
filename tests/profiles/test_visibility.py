from datetime import UTC, datetime, timedelta

import httpx
import pytest
from sqlalchemy import select

from src.candidates.repository import read_candidates
from src.main import app
from src.matching.models import MatchReason, MatchReasonStatus
from src.matching.reasons import ReasonService
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.matching.test_reasons_basic import DESCRIPTION, REASON, bridge_supports
from tests.profiles.helpers import STUDENT_URL, student_body

VISIBILITY = STUDENT_URL + '/visibility'
NOTICE = VISIBILITY + '/notice'
NOW = datetime(2026, 12, 7, 12, tzinfo=UTC)


def _body(**overrides):
    return student_body(**(dict(
        full_name='Lina Example', university='Example Technical University',
        about='I build APIs that help students check library study-room availability.',
        projects=[{'title': 'Campus booking API', 'description': 'Built a Python API for reserving study rooms.'}],
        languages=[{'language': 'English', 'level': 'fluent'}],
    ) | overrides))


def _fields(body):
    return {key: body[key] for key in ('visible_to_employers', 'visibility_changed_at', 'visibility_notice')}


@pytest.fixture
async def vacancy(employer, make_vacancy):
    return await make_vacancy(employer, title='Library Software Intern', description=DESCRIPTION,
                              status=VacancyStatus.open, required=['Python'], closes_at=NOW + timedelta(days=7))


async def _save_skill(db, student):
    profile_id = await db.scalar(select(StudentProfile.id).where(StudentProfile.user_id == student.id))
    db.add(StudentSkill(profile_id=profile_id, key='python', name='Python', position=0))
    await db.commit()
    return profile_id


async def _ids(employer, vacancy):
    result = await read_candidates(employer.id, vacancy.id, NOW, None, 20)
    return [item.profile_id for item in result.items]


async def _told_at(db, profile_id):
    result = await db.scalar(select(StudentProfile.visibility_told_at).where(StudentProfile.id == profile_id))
    await db.commit()
    return result


@pytest.mark.parametrize('flag', [None, False, True], ids=['omitted', 'false', 'true'])
async def test_onboarding_flag_controls_notice_and_candidate_eligibility(client, db, student, employer, vacancy, flag):
    body = _body(**({} if flag is None else {'visibility_line_shown': flag}))
    created = await client.post(STUDENT_URL, json=body, headers=student.headers)
    assert created.status_code == 201
    expected = {'visible_to_employers': True, 'visibility_changed_at': None, 'visibility_notice': flag is not True}
    assert _fields(created.json()) == expected
    profile_id = await _save_skill(db, student)
    assert (await _told_at(db, profile_id) is not None) == bool(flag)
    assert await _ids(employer, vacancy) == ([profile_id] if flag else [])
    read = await client.get(STUDENT_URL, headers=student.headers)
    assert read.status_code == 200 and _fields(read.json()) == expected


async def test_notice_acknowledges_legacy_profile_without_editing_it(client, db, student, employer, vacancy,
                                                              make_student_profile):
    profile = await make_student_profile(student.user, full_name='Lina Example', about=_body()['about'])
    profile_id = await _save_skill(db, student)
    assert profile_id == profile.id and await _told_at(db, profile_id) is None
    assert await _ids(employer, vacancy) == []
    before = (await client.get(STUDENT_URL, headers=student.headers)).json()
    expected = {'visible_to_employers': True, 'visibility_changed_at': None, 'visibility_notice': False}
    response = await client.post(NOTICE, headers=student.headers)
    assert response.status_code == 200 and response.json() == expected
    told_at = await _told_at(db, profile_id)
    assert told_at is not None
    repeated = await client.post(NOTICE, headers=student.headers)
    assert repeated.status_code == 200 and repeated.json() == expected
    assert await _told_at(db, profile_id) == told_at
    assert await _ids(employer, vacancy) == [profile_id]
    after = (await client.get(STUDENT_URL, headers=student.headers)).json()
    assert after == before | expected  # no edit timestamp or version change


@pytest.mark.parametrize('first_visible', [True, False])
async def test_visibility_writes_are_independent_of_profile_edits_and_stale_notices(
    client, db, student, employer, vacancy, first_visible,
):
    created = await client.post(STUDENT_URL, json=_body(), headers=student.headers)
    before = created.json()
    profile_id = await _save_skill(db, student)
    assert await _ids(employer, vacancy) == []

    async def toggle(visible):
        response = await client.put(VISIBILITY, headers=student.headers, json={'visible': visible})
        assert response.status_code == 200 and response.headers['Cache-Control'] == 'no-store'
        result = response.json()
        assert result == {'visible_to_employers': visible, 'visibility_notice': False,
                          'visibility_changed_at': result['visibility_changed_at']}
        return result

    first = await toggle(first_visible)
    told_at = await _told_at(db, profile_id)
    assert told_at is not None
    assert (first['visibility_changed_at'] is None) == first_visible
    assert await toggle(first_visible) == first
    assert await _ids(employer, vacancy) == ([profile_id] if first_visible else [])

    second = await toggle(not first_visible)
    assert second['visibility_changed_at'] and second['visibility_changed_at'] != first['visibility_changed_at']
    hidden = await toggle(False) if not first_visible else second
    assert await _ids(employer, vacancy) == []
    notice = await client.post(NOTICE, headers=student.headers)
    assert notice.status_code == 200 and notice.json() == hidden
    assert await _ids(employer, vacancy) == [] and await _told_at(db, profile_id) == told_at
    read = await client.get(STUDENT_URL, headers=student.headers)
    assert read.json() == before | hidden

    form = _body(version=before['version'], visible_to_employers=True, visibility_changed_at=None,
                 visibility_told_at=None, visibility_notice=True, visibility_line_shown=True)
    saved = await client.put(STUDENT_URL, json=form, headers=student.headers)
    assert saved.status_code == 200 and saved.json()['version'] == before['version'] + 1
    assert _fields(saved.json()) == hidden and await _told_at(db, profile_id) == told_at
    stale = await client.put(STUDENT_URL, json=form, headers=student.headers)
    assert stale.status_code == 409
    assert stale.json()['detail']['profile'] == saved.json()
    reopened = await toggle(True)
    assert reopened['visibility_changed_at'] != hidden['visibility_changed_at']
    assert await _ids(employer, vacancy) == [profile_id]


async def test_profile_form_cannot_acknowledge_notice(client, db, student):
    created = await client.post(STUDENT_URL, json=_body(), headers=student.headers)
    profile_id = await _save_skill(db, student)
    response = await client.put(STUDENT_URL, headers=student.headers,
                                json=_body(version=created.json()['version'], visibility_line_shown=True,
                                           visible_to_employers=False, visibility_told_at=NOW.isoformat()))
    assert response.status_code == 200
    assert _fields(response.json()) == _fields(created.json())
    assert await _told_at(db, profile_id) is None


async def test_visibility_routes_keep_the_students_ready_010_match_unchanged(
    client, db, monkeypatch, student, employer, vacancy,
):
    def unexpected_provider(request):
        pytest.fail('Visibility must not trigger provider calls')

    service = ReasonService(clock=lambda: NOW, api_key='invented', transport=httpx.MockTransport(unexpected_provider))
    service.capacity = 0
    monkeypatch.setitem(app.state._state, 'match_reasons', service)
    created = await client.post(STUDENT_URL, json=_body(visibility_line_shown=True), headers=student.headers)
    assert created.status_code == 201
    profile_id = await _save_skill(db, student)
    db.add(MatchReason(profile_id=profile_id, vacancy_id=vacancy.id, status=MatchReasonStatus.ready,
                       reason=REASON, evidence=bridge_supports(vacancy.id), written_at=NOW,
                       profile_version=created.json()['version'], skills_version=1, vacancy_version=vacancy.version))
    await db.commit()

    async def matches():
        response = await client.get('/api/student/matches', headers=student.headers)
        assert response.status_code == 200
        return response.json()

    before = await matches()
    item, = before['items']
    assert item['rev'] and item['match']['reason'] == item['reason_text'] == REASON and item['reason_source'] == 'ai'
    assert await _ids(employer, vacancy) == [profile_id]
    for visible in (False, True):
        response = await client.put(VISIBILITY, headers=student.headers, json={'visible': visible})
        assert response.status_code == 200
        assert (await client.post(NOTICE, headers=student.headers)).status_code == 200
        assert await matches() == before
        assert await _ids(employer, vacancy) == ([profile_id] if visible else [])


@pytest.mark.parametrize('method,path', [('PUT', VISIBILITY), ('POST', NOTICE)])
async def test_visibility_routes_require_a_student_with_a_profile(client, student, employer, method, path):
    for headers, status, code in [({}, 401, 'not_signed_in'), (student.headers, 403, 'student_profile_required'),
                                  (employer.headers, 403, 'wrong_role')]:
        response = await client.request(method, path, headers=headers, json={'visible': False})
        assert response.status_code == status and response.json()['detail']['code'] == code
        assert response.headers['Cache-Control'] == 'no-store'
