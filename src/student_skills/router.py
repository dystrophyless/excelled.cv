"""Student-owned skill state, analysis and review API."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request
from pydantic import ValidationError
from sqlalchemy import delete, insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.exceptions import api_error
from src.config import settings
from src.database import get_session
from src.profiles.dependencies import profile_required, require_student_profile
from src.skills.normalize import MAX_NAME_LENGTH, skill_key
from src.student_skills import repository
from src.student_skills.analysis import AnalysisService, StartRefused
from src.student_skills.models import StudentSkill, StudentSkillSuggestion
from src.student_skills.names import normalize
from src.student_skills.schemas import AnalysisIn, SaveSkillsIn, StateOut

router = APIRouter(prefix="/student/skills")
PROFILE_MESSAGE = "Create your profile to manage skills."
ProfileId = Annotated[int, Depends(require_student_profile(PROFILE_MESSAGE))]
Db = Annotated[AsyncSession, Depends(get_session)]

_ERRORS = {
    "cv_changed": (409, "Your CV has changed. Check the current one, then try again."),
    "analysis_running": (409, "Your CV analysis is already running."),
    "analysis_limit": (429, "You have reached the CV analysis limit. Try again after it resets."),
    "analysis_busy": (503, "CV analysis is busy. Try again shortly."),
    "analysis_unavailable": (503, "CV analysis is not available."),
    "skills_changed": (409, "Your skills have changed. Check the current list, then try again."),
    "suggestions_changed": (409, "Your suggestions have changed. Check the current list, then try again."),
}


def _service(request: Request) -> AnalysisService:
    return request.app.state.skill_analysis


def _available() -> bool:
    key = settings.scaledown_api_key
    return key is not None and bool(key.get_secret_value())


async def _state(request: Request, profile_id: int) -> StateOut:
    snapshot = await repository.read_state(profile_id, available=_available(), now=_service(request).clock())
    return StateOut.model_validate(snapshot)


async def _error(request: Request, profile_id: int, code: str, **extra):
    status, message = _ERRORS[code]
    if status in (409, 429):
        extra["state"] = (await _state(request, profile_id)).model_dump(mode="json")
    return api_error(status, code, message, **extra)


@router.get("", response_model=StateOut)
async def get_skills(request: Request, profile_id: ProfileId, db: Db):
    await db.rollback()  # Release the auth connection before taking the read-only snapshot.
    return await _state(request, profile_id)


@router.post("/analysis", status_code=202, response_model=StateOut)
async def start_analysis(request: Request, profile_id: ProfileId, db: Db, body: AnalysisIn):
    key = settings.scaledown_api_key
    if key is None or not key.get_secret_value():
        raise await _error(request, profile_id, "analysis_unavailable")
    try:
        return await _service(request).start(db, profile_id, body.cv_id, key)
    except StartRefused as refused:
        if refused.code == "student_profile_required":
            raise profile_required(PROFILE_MESSAGE) from None
        extra = {"resets_at": refused.resets_at.isoformat().replace("+00:00", "Z")} if refused.resets_at else {}
        raise await _error(request, profile_id, refused.code, **extra) from None


def _invalid(reason: str, name: str | None = None):
    extra = {"name": name} if name is not None else {}
    return api_error(422, "skills_invalid", "Check the skill names and try again.", reason=reason, **extra)


async def _save_body(request: Request) -> SaveSkillsIn:
    # Parse after access checks. Both broken JSON and wrong shapes have the same wire error.
    try:
        return SaveSkillsIn.model_validate(await request.json())
    except ValidationError as exc:
        for error in exc.errors(include_url=False, include_context=False):
            if error["type"] == "string_too_long" and error["loc"][:1] == ("skills",):
                # Do not echo arbitrarily large strings or invalid Unicode back to the caller.
                raise _invalid("malformed", normalize(error["input"][:201])) from None
        raise _invalid("malformed") from None
    except (ValueError, RecursionError):
        raise _invalid("malformed") from None


def _checked_names(raw: list[str]) -> dict[str, str]:
    if len(raw) > repository.MAX_SKILLS:
        raise _invalid("too_many")
    names = {}
    for value in raw:
        name = normalize(value)
        key = skill_key(name)
        if not name:
            raise _invalid("empty", name)
        if len(name) > MAX_NAME_LENGTH:
            raise _invalid("too_long", name)
        if key in names:
            raise _invalid("duplicate", name)
        names[key] = name
    return names


@router.put("", response_model=StateOut, openapi_extra={"requestBody": {
    "required": True, "content": {"application/json": {"schema": SaveSkillsIn.model_json_schema()}},
}})
async def save_skills(request: Request, profile_id: ProfileId, db: Db):
    body = await _save_body(request)
    names = _checked_names(body.skills)
    versions = await repository.lock_profile_state(db, profile_id)
    if versions is None:
        raise profile_required(PROFILE_MESSAGE)
    if versions.skills_version != body.skills_version:
        await db.rollback()
        raise await _error(request, profile_id, "skills_changed")

    await db.execute(delete(StudentSkill).where(StudentSkill.profile_id == profile_id))
    if names:
        await db.execute(insert(StudentSkill), [
            dict(profile_id=profile_id, key=key, name=name, position=position)
            for position, (key, name) in enumerate(names.items())
        ])
    versions.skills_version += 1

    suggestions = delete(StudentSkillSuggestion).where(StudentSkillSuggestion.profile_id == profile_id)
    if versions.suggestions_version != body.suggestions_version:
        suggestions = suggestions.where(StudentSkillSuggestion.key.in_(names))
    if (await db.execute(suggestions)).rowcount:
        versions.suggestions_version += 1
    await db.commit()
    return await _state(request, profile_id)


@router.delete("/suggestions", response_model=StateOut)
async def dismiss_suggestions(request: Request, profile_id: ProfileId, db: Db, suggestions_version: Annotated[int, Query()]):
    versions = await repository.lock_profile_state(db, profile_id)
    if versions is None:
        raise profile_required(PROFILE_MESSAGE)
    if versions.suggestions_version != suggestions_version:
        await db.rollback()
        raise await _error(request, profile_id, "suggestions_changed")

    await db.execute(delete(StudentSkillSuggestion).where(StudentSkillSuggestion.profile_id == profile_id))
    versions.suggestions_version += 1
    await db.commit()
    return await _state(request, profile_id)
