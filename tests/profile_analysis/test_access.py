import httpx
import pytest
from sqlalchemy import delete, select

from src.main import app
from src.profile_analysis.models import ProfileAnalysis, ProfileAnalysisRun
from src.profiles.models import StudentProfile
from src.users.models import User
from tests.profile_analysis.conftest import BASE, error, run_once


@pytest.mark.parametrize('method,path', [('GET', ''), ('POST', '/runs'), ('PUT', '/hidden')])
async def test_access_guards_precede_body_read(client, student, employer, method, path):
    async def unreadable():
        pytest.fail('body read before authorization')
        yield b''

    for headers, status, code in (
        ({}, 401, 'not_signed_in'), (employer.headers, 403, 'wrong_role'),
        (student.headers, 403, 'student_profile_required'),
    ):
        response = await client.request(method, BASE + path, headers=headers, content=unreadable())
        error(response, status, code)


@pytest.mark.parametrize('method,path', [('POST', '/runs'), ('PUT', '/hidden')])
async def test_foreign_origin_is_refused_with_no_store(analyst, runner, method, path):
    response = await analyst.client.request(method, BASE + path, headers=analyst.headers | {
        'Origin': 'https://foreign.example.test',
    })
    error(response, 403, 'origin_not_allowed')
    assert not runner.calls


async def test_account_change_and_other_student_isolation(analyst, make_analyst, runner):
    other = await make_analyst(1)
    _, own = await run_once(analyst, runner)
    made = own['analysis']['made_at']
    error(await other.start(account_id=analyst.id), 409, 'account_changed')
    error(await other.hide(made, ['s1'], account_id=analyst.id), 409, 'account_changed')
    blank = await other.get()
    assert blank['account_id'] == other.id and blank['analysis'] is None and not blank['has_saved']
    assert blank['run']['last'] is None and blank['run']['remaining'] == 5
    assert error(await other.hide(made, ['s1']), 409, 'analysis_changed', state=True)['state'] == blank
    assert await analyst.get() == own and len(runner.calls) == 1


@pytest.mark.parametrize('delete_account', [False, True])
async def test_profile_and_account_deletion_cascade(analyst, runner, db, delete_account):
    await run_once(analyst, runner)
    assert await db.scalar(select(ProfileAnalysis.profile_id)) == analyst.profile_id
    assert await db.scalar(select(ProfileAnalysisRun.id)) is not None
    if delete_account:
        await db.execute(delete(User).where(User.id == analyst.id))
    else:
        await db.execute(delete(StudentProfile).where(StudentProfile.id == analyst.profile_id))
    await db.commit()
    assert await db.scalar(select(ProfileAnalysis.profile_id)) is None
    assert await db.scalar(select(ProfileAnalysisRun.id)) is None


async def test_unexpected_500_has_no_store(analyst, runner, monkeypatch):
    async def fail(*args, **kwargs):
        raise RuntimeError('invented server error')

    monkeypatch.setattr('src.profile_analysis.repository.read_state', fail)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
                                 base_url='http://test') as client:
        response = await client.get(BASE, headers=analyst.headers)
    assert response.status_code == 500 and response.headers['cache-control'] == 'no-store'
    assert response.text == 'Internal Server Error'
