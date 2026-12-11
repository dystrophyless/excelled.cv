"""Student-owned profile analysis API."""

from asyncio import FIRST_COMPLETED, create_task, gather, wait
from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.dependencies import CurrentAccount, require_role
from src.auth.exceptions import api_error
from src.config import settings
from src.cv import receive
from src.database import get_session
from src.profile_analysis import refinement, repository
from src.profile_analysis.schemas import HiddenIn, MutationIn, StartIn, StateOut
from src.profile_analysis.service import ProfileAnalysisService, Refused
from src.profiles.dependencies import profile_required, require_student_profile

router = APIRouter(prefix='/student/profile-analysis')
PROFILE_MESSAGE = 'Create your profile to analyze it.'
ProfileId = Annotated[int, Depends(require_student_profile(PROFILE_MESSAGE))]
Student = Annotated[CurrentAccount, Depends(require_role('student'))]
Db = Annotated[AsyncSession, Depends(get_session)]
_ERRORS = {
    'account_changed': (409, 'You are signed in as a different account. Reload the page.'),
    'profile_incomplete': (409, 'Save at least five skills and one project or work experience before analyzing your profile.'),
    'analysis_running': (409, 'Your profile analysis is already running.'),
    'analysis_changed': (409, 'Your profile analysis has changed. Check the current one, then try again.'),
    'malformed': (422, 'Check the request and try again.'),
    'analysis_limit': (429, 'You have reached the profile analysis limit. Try again after it resets.'),
    'analysis_unavailable': (503, 'Profile analysis is not available.'),
    'analysis_busy': (503, 'Profile analysis is busy. Try again shortly.'),
    'refinement_unavailable': (404, 'This recommendation is unavailable for wording.'),
    'refinement_limit': (429, 'You have reached the wording limit. Try again after it resets.'),
    'refinement_failed': (502, 'Suggested wording could not be generated. Try again.'),
}


def _service(request: Request) -> ProfileAnalysisService:
    return request.app.state.profile_analysis


async def _state(request: Request, profile_id: int, account_id: int) -> StateOut:
    snapshot = await repository.read_state(profile_id, account_id=account_id,
                                           available=settings.openrouter_api_key is not None, clock=_service(request).clock)
    if snapshot is None:
        raise profile_required(PROFILE_MESSAGE)
    return StateOut.model_validate(snapshot)


async def _error(request: Request, profile_id: int, account_id: int, refused: Refused):
    code = refused.code
    if code == 'student_profile_required':
        return profile_required(PROFILE_MESSAGE)
    status, message = _ERRORS[code]
    extra = {}
    if status in (409, 429) and code != 'account_changed':
        extra['state'] = (await _state(request, profile_id, account_id)).model_dump(mode='json')
    if refused.resets_at is not None:
        extra['resets_at'] = refused.resets_at.isoformat().replace('+00:00', 'Z')
    return api_error(status, code, message, **extra)


async def _body[T: MutationIn](request: Request, db: AsyncSession, schema: type[T], limit: int) -> T | None:
    # The access guards have run. Don't hold a pooled connection while receiving the body.
    await db.rollback()
    try:
        return schema.model_validate_json(await receive.read_body(request, limit))
    except receive.Disconnected:
        return None
    except (receive.TooLarge, receive.ReceiveTimeout, ValueError):
        raise api_error(422, 'malformed', _ERRORS['malformed'][1]) from None


def _body_schema(schema: type[MutationIn]) -> dict:
    return {'requestBody': {'required': True, 'content': {'application/json': {'schema': schema.model_json_schema()}}}}


@router.get('', response_model=StateOut)
async def get_analysis(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    await db.rollback()
    return await _state(request, profile_id, account_id)


@router.post('/runs', status_code=202, response_model=StateOut, openapi_extra=_body_schema(StartIn))
async def start_analysis(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    body = await _body(request, db, StartIn, 1024)
    if body is None:
        return Response(status_code=400)
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        key = settings.openrouter_api_key
        if key is None:
            raise Refused('analysis_unavailable')
        snapshot = await _service(request).start(
            db, profile_id, account_id, body.expected_made_at, key, auto=body.auto,
        )
        if snapshot is None:
            raise Refused('student_profile_required')
        return snapshot
    except Refused as refused:
        raise await _error(request, profile_id, account_id, refused) from None


@router.put('/hidden', response_model=StateOut, openapi_extra=_body_schema(HiddenIn))
async def put_hidden(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    body = await _body(request, db, HiddenIn, 4096)
    if body is None:
        return Response(status_code=400)
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        await _service(request).replace_hidden(db, profile_id, body.made_at, body.ids)
    except Refused as refused:
        raise await _error(request, profile_id, account_id, refused) from None
    return await _state(request, profile_id, account_id)


async def _disconnect(request: Request) -> None:
    while (await request.receive())['type'] != 'http.disconnect':
        pass


@router.post('/refinements', response_model=refinement.WordingOut, openapi_extra=_body_schema(refinement.WordingIn))
async def post_refinement(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    body = await _body(request, db, refinement.WordingIn, 128 * 1024)
    if body is None:
        return Response(status_code=400)
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        key = settings.openrouter_api_key
        if key is None:
            raise Refused('analysis_unavailable')
        service = _service(request)
        work = create_task(refinement.wording(profile_id, body, key, clock=service.clock, transport=service.transport))
        disconnect = create_task(_disconnect(request))
        try:
            await wait((work, disconnect), return_when=FIRST_COMPLETED)
            if work.done():
                return work.result()
            return Response(status_code=400)  # No response reaches the disconnected client.
        finally:
            for task in (disconnect, work):
                if not task.done():
                    task.cancel()
            await gather(disconnect, work, return_exceptions=True)
    except Refused as refused:
        raise await _error(request, profile_id, account_id, refused) from None
