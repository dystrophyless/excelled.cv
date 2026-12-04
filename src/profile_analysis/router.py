"""Student-owned profile analysis API."""

from asyncio import CancelledError, to_thread
from datetime import UTC, datetime
from sqlite3 import Error as SQLiteError
from typing import Annotated, Callable

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import Response
from pydantic import Field, SecretStr
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.dependencies import CurrentAccount, require_role
from src.auth.exceptions import api_error
from src.config import settings
from src.cv import receive
from src.database import get_session
from src.profile_analysis import comparison, comparison_history, refinement, repository
from src.profile_analysis.client import select_provider
from src.profile_analysis.inputs import read_inputs
from src.profile_analysis.schemas import HiddenIn, MutationIn, StartIn, StateOut
from src.profile_analysis.service import ProfileAnalysisService, Refused
from src.profiles.dependencies import profile_required, require_student_profile

router = APIRouter(prefix='/student/profile-analysis')
PROFILE_MESSAGE = 'Create your profile to analyze it.'
ProfileId = Annotated[int, Depends(require_student_profile(PROFILE_MESSAGE))]
Student = Annotated[CurrentAccount, Depends(require_role('student'))]
Db = Annotated[AsyncSession, Depends(get_session)]
_comparison_history = comparison_history.History()


class ComparisonIn(MutationIn):
    model: comparison.Model


class RefinementIn(MutationIn):
    run_id: str = Field(pattern=r'^[a-f0-9]{32}$')
    recommendation_id: str = Field(min_length=1, max_length=32)
    answers: list[refinement.BatchedAnswer]


_ERRORS = {
    'account_changed': (409, 'You are signed in as a different account. Reload the page.'),
    'profile_incomplete': (409, 'Save at least five skills and one project before analyzing your profile.'),
    'analysis_running': (409, 'Your profile analysis is already running.'),
    'analysis_changed': (409, 'Your profile analysis has changed. Check the current one, then try again.'),
    'malformed': (422, 'Check the request and try again.'),
    'analysis_limit': (429, 'You have reached the profile analysis limit. Try again after it resets.'),
    'analysis_unavailable': (503, 'Profile analysis is not available.'),
    'analysis_busy': (503, 'Profile analysis is busy. Try again shortly.'),
}


def _service(request: Request) -> ProfileAnalysisService:
    return request.app.state.profile_analysis


async def _state(request: Request, profile_id: int, account_id: int) -> StateOut:
    snapshot = await repository.read_state(profile_id, account_id=account_id,
                                           available=select_provider(settings) is not None, clock=_service(request).clock)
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


def _require_comparison():
    if not comparison.enabled():
        raise api_error(404, 'comparison_disabled', 'Local model comparison is disabled.')


async def _comparison_body[T: MutationIn](request: Request, db: Db, schema: type[T], limit: int,
                                          account_id: int) -> T | None:
    _require_comparison()
    body = await _body(request, db, schema, limit)
    if body is not None and body.account_id != account_id:
        raise api_error(409, 'account_changed', _ERRORS['account_changed'][1])
    return body


def _comparison_key() -> SecretStr:
    key = settings.openrouter_api_key
    if key is None:
        raise api_error(503, 'comparison_unavailable', 'The local OpenRouter key is unavailable.')
    return key


def _comparison_owner(account: CurrentAccount, profile_id: int) -> comparison_history.Owner:
    user = account.user
    return user.id, profile_id, user.created_at.astimezone(UTC).isoformat()


async def _history_call[**P, T](call: Callable[P, T], *args: P.args, **kwargs: P.kwargs) -> T:
    try:
        return await to_thread(call, *args, **kwargs)
    except (OSError, SQLiteError, ValueError):
        raise api_error(503, 'comparison_history_unavailable', 'Local comparison history is unavailable.') from None


@router.get('/comparison')
async def comparison_status(account: Student, profile_id: ProfileId, db: Db):
    _require_comparison()
    account_id = account.user.id
    await db.rollback()
    try:
        _, routes = comparison.assets()
    except (OSError, ValueError):
        raise api_error(503, 'comparison_unavailable', 'Local advisor files could not be loaded.') from None
    return {
        'account_id': account_id,
        'available': settings.openrouter_api_key is not None,
        'models': [
            {'id': model, 'label': label, 'provider': routes[model]['tag'], 'zdr': routes[model]['zdr']}
            for model, label in comparison.LABELS.items()
        ],
    }


@router.get('/comparison/history', response_model=comparison_history.HistoryOut)
async def get_comparison_history(account: Student, profile_id: ProfileId, db: Db):
    _require_comparison()
    owner = _comparison_owner(account, profile_id)
    await db.rollback()
    return comparison_history.HistoryOut(account_id=owner[0], attempts=await _history_call(_comparison_history.list, owner))


@router.post('/comparison', response_model=comparison.Result)
async def run_comparison(request: Request, account: Student, profile_id: ProfileId, db: Db):
    owner = _comparison_owner(account, profile_id)
    account_id = owner[0]
    body = await _comparison_body(request, db, ComparisonIn, 1024, account_id)
    if body is None:
        return Response(status_code=400)
    history = _comparison_history
    run_id = await _history_call(history.start, owner, body.model)
    try:
        key = _comparison_key()
        inputs = await read_inputs(
            db, profile_id, datetime.now(UTC), include_demand=False, include_project_link_status=True,
        )
        await db.rollback()
        if inputs is None:
            raise profile_required(PROFILE_MESSAGE)
        payload = inputs.payload
        if not repository.meets_requirements(len(payload['skills']), len(payload['projects'])):
            raise api_error(409, 'profile_incomplete', _ERRORS['profile_incomplete'][1])
        result = await comparison.analyze(payload, body.model, key, run_id=run_id)
    except CancelledError:
        await _history_call(history.complete, owner, run_id, status='interrupted')
        raise
    except HTTPException as exc:
        await _history_call(history.complete, owner, run_id, status='failed', error=exc.detail['message'])
        raise
    except (OSError, ValueError):
        message = 'Local advisor files could not be loaded.'
        await _history_call(history.complete, owner, run_id, status='failed', error=message)
        raise api_error(503, 'comparison_unavailable', message) from None
    except comparison.ProviderFailure as exc:
        await _history_call(history.complete, owner, run_id, status='failed', error=str(exc))
        raise api_error(502, 'comparison_provider_error', str(exc)) from None
    except Exception:
        await _history_call(history.complete, owner, run_id, status='failed', error='The analysis could not be completed.')
        raise
    if result.analysis is None:
        await _history_call(history.complete, owner, run_id, status='failed', result=result,
                            error='OpenRouter returned an incomplete analysis.')
    else:
        await _history_call(history.complete, owner, run_id, status='done', result=result,
                            snapshot=comparison.profile_snapshot(payload))
    return result


@router.post('/comparison/refinements', response_model=refinement.RefinementOut, response_model_exclude_none=True,
             openapi_extra=_body_schema(RefinementIn))
async def generate_refinement(request: Request, account: Student, profile_id: ProfileId, db: Db):
    owner = _comparison_owner(account, profile_id)
    body = await _comparison_body(request, db, RefinementIn, 262144, owner[0])
    if body is None:
        return Response(status_code=400)
    try:
        saved_run = await _history_call(_comparison_history.load_run, owner, body.run_id)
        return await refinement.generate(saved_run, body.recommendation_id, body.answers, _comparison_key())
    except refinement.RefinementFailure as exc:
        raise api_error(exc.status, exc.code, str(exc)) from None
    except comparison.ProviderFailure as exc:
        raise api_error(502, 'comparison_provider_error', str(exc)) from None
    except (OSError, ValueError):
        raise api_error(503, 'comparison_unavailable', 'Local advisor files could not be loaded.') from None


@router.post('/runs', status_code=202, response_model=StateOut, openapi_extra=_body_schema(StartIn))
async def start_analysis(request: Request, account: Student, profile_id: ProfileId, db: Db):
    account_id = account.user.id
    body = await _body(request, db, StartIn, 1024)
    if body is None:
        return Response(status_code=400)
    try:
        if body.account_id != account_id:
            raise Refused('account_changed')
        provider = select_provider(settings)
        if provider is None:
            raise Refused('analysis_unavailable')
        snapshot = await _service(request).start(
            db, profile_id, account_id, body.expected_made_at, provider, auto=body.auto,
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
