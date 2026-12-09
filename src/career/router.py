"""Student-only career directions, answers and run admission."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.dependencies import CurrentAccount, require_role
from src.auth.exceptions import api_error
from src.career import answers, repository
from src.career.answers import Refused
from src.career.schemas import AnswersIn, MutationIn, RunIn, State, read_mutation
from src.career.service import CareerService
from src.config import settings
from src.database import get_session
from src.profiles.dependencies import profile_required, require_student_profile

router = APIRouter(prefix='/student/career')
_PROFILE_MESSAGE = 'Create your profile to get career directions.'
ProfileId = Annotated[int, Depends(require_student_profile(_PROFILE_MESSAGE))]
Student = Annotated[CurrentAccount, Depends(require_role('student'))]
Db = Annotated[AsyncSession, Depends(get_session)]
_ERRORS = {
    'account_changed': (409, 'You are signed in as a different account. Reload the page.'),
    'answers_required': (409, 'Save your answers before getting career directions.'),
    'answers_changed': (409, 'Your saved answers have changed. Check them and try again.'),
    'career_running': (409, 'Your career directions are already being generated.'),
    'career_changed': (409, 'Your career directions have changed. Check the current result and try again.'),
    'malformed': (422, 'Choose one to three distinct work kinds or select Not sure yet.'),
    'career_limit': (429, 'You have reached the career directions limit. Try again after it resets.'),
    'career_unavailable': (503, 'Career directions are not available.'),
    'career_busy': (503, 'Career directions are busy. Try again shortly.'),
}
_STATE_ERRORS = {'answers_required', 'answers_changed', 'career_running', 'career_changed', 'career_limit'}


def _service(request: Request) -> CareerService:
    return request.app.state.career


async def _state(request: Request, profile_id: int, account_id: int) -> State:
    state = await repository.read_state(profile_id, account_id=account_id,
                                        available=settings.openrouter_api_key is not None, clock=_service(request).clock)
    if state is None:
        raise profile_required(_PROFILE_MESSAGE)
    return state


async def _error(request: Request, profile_id: int, account_id: int, refused: Refused, *, run: bool = False):
    code = refused.code
    if code == 'student_profile_required':
        return profile_required(_PROFILE_MESSAGE)
    status, message = _ERRORS[code]
    extra = {}
    if code == 'answers_changed' or (run and code in _STATE_ERRORS):
        extra['state'] = (await _state(request, profile_id, account_id)).model_dump(mode='json')
    if refused.resets_at is not None:
        extra['resets_at'] = refused.resets_at.isoformat().replace('+00:00', 'Z')
    return api_error(status, code, message, **extra)


def _body_schema(schema: type[MutationIn]) -> dict:
    return {'requestBody': {'required': True, 'content': {'application/json': {'schema': schema.model_json_schema()}}}}


@router.get('', response_model=State)
async def get_career(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    await db.rollback()
    return await _state(request, profile_id, account_id)


@router.put('/answers', response_model=State, openapi_extra=_body_schema(AnswersIn))
async def put_answers(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    await db.rollback()  # Do not hold the access guard's connection while receiving the body.
    body = await read_mutation(request, AnswersIn)
    clock = _service(request).clock
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        written = await answers.save(db, profile_id, body.kinds, body.not_sure,
                                     expected_revision=body.expected_revision, clock=clock)
        state = await repository.build_state(db, profile_id, account_id=account_id,
                                             available=settings.openrouter_api_key is not None, now=clock(),
                                             written_answers=written)
        assert state is not None
        await db.commit()
        return state
    except Refused as refused:
        await db.rollback()
        raise await _error(request, profile_id, account_id, refused) from None


@router.post('/runs', status_code=202, response_model=State, openapi_extra=_body_schema(RunIn))
async def start_run(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    await db.rollback()
    body = await read_mutation(request, RunIn)
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        key = settings.openrouter_api_key
        if key is None:
            raise Refused('career_unavailable')
        return await _service(request).start(db, profile_id, account_id, body.expected_made_at, body.answers_revision, key)
    except Refused as refused:
        await db.rollback()
        raise await _error(request, profile_id, account_id, refused, run=True) from None
