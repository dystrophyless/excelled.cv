"""Generate wording for the current saved analysis."""

import asyncio
from collections.abc import Callable
from datetime import datetime, timedelta
from uuid import uuid4

from typing import Annotated, Literal

import httpx
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StringConstraints, ValidationError

from sqlalchemy import delete, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.config import settings
from src.database import SessionMaker
from src.profile_analysis import advisor, openrouter, repository
from src.profile_analysis.inputs import AnalysisInputs, profile_snapshot, read_inputs
from src.profile_analysis.matching import match_text
from src.profile_analysis.models import ProfileAnalysis, ProfileRefinementCall
from src.profile_analysis.schemas import MutationIn, RefinementAllowanceOut, WireDatetime
from src.profile_analysis.service import Refused


class _StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class _AnswerAtIndex(_StrictModel):
    index: int = Field(ge=0)


class FactAnswer(_AnswerAtIndex):
    action: Literal["answer"]
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class NotMeasured(_AnswerAtIndex):
    action: Literal["not_measured"]


BatchedAnswer = Annotated[FactAnswer | NotMeasured, Field(discriminator="action")]


class WordingIn(MutationIn):
    made_at: WireDatetime
    recommendation_id: str = Field(min_length=1, max_length=32)
    answers: list[BatchedAnswer] = Field(max_length=5)


class RewriteOut(BaseModel):
    action: Literal['generate_rewrite']
    before: str
    after: str
    explanation: str
    placement: advisor.Placement | None
    refinements: RefinementAllowanceOut


class PreserveOut(BaseModel):
    action: Literal['preserve_original']
    original_text: str
    guidance: str
    refinements: RefinementAllowanceOut


WordingOut = Annotated[RewriteOut | PreserveOut, Field(discriminator='action')]
# Admission and release run synchronously on the event loop, separately from analysis capacity.
_CAPACITY = 8
_active = 0


def _original_text(step: dict, snapshot: dict) -> str:
    edit = advisor.EditTarget.model_validate(step['edit_target'])
    if edit.kind in {'create', 'append', 'prepend'}:
        return ''
    path = edit.path or step['source_field']
    original = advisor.resolve_pointer(snapshot, path)
    if not isinstance(original, str):
        return ''
    if edit.kind == 'replace_span' and edit.original_text is not None:
        if (span := match_text(original, edit.original_text, unique=True)) is not None:
            return span
    return original


def _wording_inputs(step: dict, inputs: AnalysisInputs, answers: list[BatchedAnswer]) -> dict:
    questions = step['refinement']['questions']
    rows = []
    seen = set()
    redact = inputs.redact
    for answer in sorted(answers, key=lambda item: item.index):
        index = answer.index
        if index >= len(questions) or index in seen:
            raise Refused('malformed')
        seen.add(index)
        question = questions[index]
        row = {'question': redact(question['question']), 'dimension': question['dimension'],
               'options': [redact(option) for option in question['options']], 'action': answer.action}
        if isinstance(answer, FactAnswer):
            row['answer'] = redact(answer.answer)
        elif question['dimension'] not in ('scale', 'quantification'):
            raise Refused('malformed')
        rows.append(row)
    if not any('answer' in row for row in rows):
        raise Refused('malformed')

    snapshot = profile_snapshot(inputs.payload)
    profile = {'original_text': _original_text(step, snapshot)}
    edit = advisor.EditTarget.model_validate(step['edit_target'])
    if edit.kind in {'append', 'prepend'}:
        surrounding = advisor.resolve_pointer(snapshot, edit.path or step['source_field'])
        profile['surrounding_text'] = surrounding if isinstance(surrounding, str) else ''
    return {
        'operation': 'refinement',
        'student_data': {'profile': profile},
        'recommendation': {'title': redact(step['title']), 'action': redact(step['action'])},
        'answers': rows,
    }


async def _bound_analysis(
    db: AsyncSession, profile_id: int, made_at: datetime, fingerprint: str,
) -> ProfileAnalysis:
    saved = await db.get(ProfileAnalysis, profile_id)
    if saved is None or saved.made_at != made_at:
        raise Refused('analysis_changed')
    if saved.fingerprint != fingerprint:
        raise Refused('refinement_unavailable')
    return saved


async def _admit(db: AsyncSession, profile_id: int, body: WordingIn) -> tuple[dict, str, advisor.Placement | None]:
    if not await repository.lock_profile(db, profile_id):
        raise Refused('student_profile_required')
    inputs = await read_inputs(db, profile_id)
    if inputs is None:
        raise Refused('student_profile_required')
    if not repository.meets_requirements(
        len(inputs.raw_skills), len(inputs.payload['projects']) + len(inputs.payload.get('experience', [])),
    ):
        raise Refused('profile_incomplete')
    saved = await _bound_analysis(db, profile_id, body.made_at, inputs.fingerprint)
    step = next((item for item in saved.improvements if item['id'] == body.recommendation_id), None)
    if step is None or not (step.get('refinement') or {}).get('questions'):
        raise Refused('refinement_unavailable')
    placement = advisor.edit_placement(step['edit_target']['kind'])
    return _wording_inputs(step, inputs, body.answers), inputs.fingerprint, placement


async def wording(
    profile_id: int, body: WordingIn, key: SecretStr, *, clock: Callable[[], datetime],
    transport: httpx.AsyncBaseTransport | None = None, metrics: openrouter.ProbeMetrics | None = None,
) -> dict:
    global _active
    call = ProfileRefinementCall
    call_id = None
    succeeded = False
    try:
        # The row lock serializes quota checks and inserts across tabs and processes.
        # The deadline is armed at insertion, not when the provider receives the request.
        async with asyncio.timeout(None) as timer:
            async with SessionMaker.begin() as db:
                inputs, fingerprint, placement = await _admit(db, profile_id, body)
                remaining, resets_at = await repository.refinement_allowance(db, profile_id, clock())
                if remaining == 0:
                    raise Refused('refinement_limit', resets_at=resets_at)
                if _active >= _CAPACITY:
                    raise Refused('analysis_busy')
                _active += 1
                call_id = uuid4()
                await db.execute(delete(call).where(call.profile_id == profile_id,
                                                    call.started_at <= clock() - repository.ANALYSIS_WINDOW))
                started = clock()
                seconds = settings.refinement_deadline_s
                deadline_at = started + timedelta(seconds=seconds)
                timer.reschedule(asyncio.get_running_loop().time() + seconds)
                db.add(call(id=call_id, profile_id=profile_id, started_at=started))

            try:
                result = await openrouter.refine(inputs, key, deadline_at, now=clock, call_id=call_id,
                                                transport=transport, metrics=metrics)
            except ValueError:
                raise Refused('refinement_failed') from None
            if result is None:
                raise Refused('refinement_failed')
            async with SessionMaker.begin() as db:
                if not await repository.lock_profile(db, profile_id):
                    raise Refused('refinement_failed')
                # Rebind the result under the same lock used for analysis/profile writes.
                await _bound_analysis(db, profile_id, body.made_at, fingerprint)
                current = await read_inputs(db, profile_id)
                if current is None or current.fingerprint != fingerprint:
                    raise Refused('refinement_unavailable')
                finished = clock()
                if finished >= deadline_at:
                    raise Refused('refinement_failed')
                updated = await db.execute(update(call).where(
                    call.id == call_id, call.finished_at.is_(None),
                    call.started_at > finished - repository.REFINEMENT_RESERVATION_WINDOW,
                ).values(finished_at=finished).returning(call.id))
                if updated.scalar_one_or_none() is None:
                    raise Refused('refinement_failed')
                remaining, resets_at = await repository.refinement_allowance(db, profile_id, finished)
        succeeded = True
        if result['action'] == 'generate_rewrite':
            result = result | {'placement': placement}
        return result | {'refinements': {'remaining': remaining, 'resets_at': resets_at}}
    except TimeoutError:
        raise Refused('refinement_failed') from None
    finally:
        if call_id is not None:
            try:
                if not succeeded:
                    async with SessionMaker.begin() as db:
                        await db.execute(delete(call).where(call.id == call_id))
            finally:
                _active -= 1
