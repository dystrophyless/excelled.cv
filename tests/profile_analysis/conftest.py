import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest
from pydantic import SecretStr

from src.config import settings
from src.main import app
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome
from src.profile_analysis.models import ProfileAnalysisRun
from src.profile_analysis.service import ProfileAnalysisService
from src.profiles.models import StudentProject
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill
from tests.conftest import cookie as cookie_header

BASE = '/api/student/profile-analysis'
SKILLS = ['Python', 'SQL', 'Git', 'FastAPI', 'PostgreSQL']
PROJECT = {'title': 'Toy inventory API', 'description': 'Tracks supplies for a classroom.'}
NOW = datetime(2026, 11, 30, 12, tzinfo=UTC)


class Clock:
    now = NOW

    def __call__(self):
        return self.now

    def advance(self, **delta):
        self.now += timedelta(**delta)


PROJECT_POINTER = '/student_data/profile/projects/0'
PROFILE_STEP = {
    'id': 'r1', 'title': 'Name the users',
    'evidence': [{'source_field': PROJECT_POINTER + '/description', 'excerpt': PROJECT['description']}],
    'observation': 'The audience is unclear.',
    'actionable_recommendation': 'Name the audience.',
    'refinement_questions': [
        {'question': 'Who used it?', 'dimension': 'context', 'options': ['Classmates', 'No users']},
    ],
    'suggested_template': {'parts': [{'hint': 'users', 'example': 'classmates', 'from_profile': False}]},
    'edit_target': {'kind': 'replace_field', 'path': PROJECT_POINTER + '/description'},
}
ARGUMENTS = {
    'field_notes': [{'field': 'Backend', 'assessment': 'Inventory API'}],
    'strengths': [{'title': 'Inventory API', 'observation': 'Built an API for inventory.',
                   'evidence': [{'source_field': PROJECT_POINTER + '/title', 'excerpt': PROJECT['title']}]}],
    'recommendations': [PROFILE_STEP],
}


class Stream(httpx.AsyncByteStream):
    def __init__(self, body: bytes):
        self.body = body

    async def __aiter__(self):
        yield self.body


def reply(arguments=ARGUMENTS):
    envelope = {'choices': [{'finish_reason': 'stop', 'message': {'content': json.dumps(arguments)}}]}
    return httpx.Response(200, stream=Stream(json.dumps(envelope).encode()))


def run_row(profile_id, started_at, *, sent_at=None, finished_at=None):
    return ProfileAnalysisRun(id=uuid.uuid4(), profile_id=profile_id, started_at=started_at,
                              deadline_at=started_at + timedelta(seconds=settings.profile_analysis_deadline_s), sent_at=sent_at,
                              finished_at=finished_at, outcome=Outcome.failed if finished_at else None)


@pytest.fixture
async def runner(monkeypatch):
    clock, calls = Clock(), []
    runner = SimpleNamespace(clock=clock, calls=calls, handler=lambda _: reply())

    async def mock(request):
        calls.append(request)
        response = runner.handler(request)
        return await response if asyncio.iscoroutine(response) else response

    runner.service = ProfileAnalysisService(clock=clock, transport=httpx.MockTransport(mock))
    previous_service = app.state.profile_analysis
    app.state.profile_analysis = runner.service
    monkeypatch.setattr(settings, 'openrouter_api_key', SecretStr('invented-test-key'))
    monkeypatch.setattr(settings, 'profile_analysis_prompt_override', None)
    try:
        yield runner
    finally:
        await runner.service.shutdown()
        app.state.profile_analysis = previous_service


class StudentAPI:
    def __init__(self, client, account_id, headers, profile_id):
        self.client, self.id, self.headers, self.profile_id = client, account_id, headers, profile_id

    async def get(self):
        response = await self.client.get(BASE, headers=self.headers)
        assert response.status_code == 200
        assert response.headers['cache-control'] == 'no-store'
        return response.json()

    async def start(self, expected=None, **overrides):
        return await self.client.post(BASE + '/runs', headers=self.headers,
                                      json={'account_id': self.id, 'expected_made_at': expected} | overrides)

    async def hide(self, made, ids, **overrides):
        return await self.client.put(BASE + '/hidden', headers=self.headers,
                                     json={'account_id': self.id, 'made_at': made, 'ids': ids} | overrides)


@pytest.fixture
def make_analyst(client, db, make_user, make_session, make_student_profile):
    async def make(index=0, names=SKILLS, projects=(PROJECT,)):
        user = await make_user(email=f'analyst-{index}@example.test')
        profile = await make_student_profile(user, full_name=f'Invented Student {index}')
        _, cookie = await make_session(user)
        db.add_all(StudentSkill(profile_id=profile.id, key=skill_key(name), name=name, position=i)
                   for i, name in enumerate(names))
        db.add_all(StudentProject(profile_id=profile.id, position=i, **project)
                   for i, project in enumerate(projects))
        await db.commit()
        return StudentAPI(client, user.id, cookie_header(cookie), profile.id)
    return make


@pytest.fixture
async def analyst(make_analyst):
    return await make_analyst()


async def settle(runner):
    await asyncio.wait_for(asyncio.gather(*runner.service.tasks), timeout=5)


async def run_once(analyst, runner, expected=None):
    response = await analyst.start(expected)
    assert response.status_code == 202, response.text
    assert response.headers['cache-control'] == 'no-store'
    state = response.json()
    assert state['run']['running']['sent_at'] is None
    await settle(runner)
    return state, await analyst.get()


def error(response, status, code, *, state=False):
    assert response.status_code == status, response.text
    assert response.headers['cache-control'] == 'no-store'
    detail = response.json()['detail']
    keys = {'code', 'message'} | ({'state'} if state else set()) | ({'resets_at'} if status == 429 else set())
    assert detail.keys() == keys
    assert detail['code'] == code and isinstance(detail['message'], str)
    return detail


async def save_profile(analyst, **changes):
    from tests.profiles.helpers import STUDENT_URL

    response = await analyst.client.get(STUDENT_URL, headers=analyst.headers)
    assert response.status_code == 200, response.text
    profile = response.json()
    payload = {key: value for key, value in profile.items() if key not in {'created_at', 'updated_at'}}
    response = await analyst.client.put(STUDENT_URL, headers=analyst.headers, json=payload | changes)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved['version'] > profile['version']
    return saved


async def save_skills(analyst, names):
    url = '/api/student/skills'
    response = await analyst.client.get(url, headers=analyst.headers)
    assert response.status_code == 200, response.text
    current = response.json()
    payload = {key: current[key] for key in ('account_id', 'skills_version', 'suggestions_version')}
    response = await analyst.client.put(url, headers=analyst.headers, json=payload | {'skills': names})
    assert response.status_code == 200, response.text
    assert response.json()['skills'] == names
