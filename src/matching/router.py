"""The signed-in student's ranked matches (contracts/matching-api.md)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import get_session
from src.matching.reasons import ReasonService
from src.matching.schemas import MatchItemOut, MatchesOut
from src.matching.skill_sentence import skill_sentence
from src.profiles.dependencies import require_student_profile

router = APIRouter(prefix="/student/matches")


@router.get("", response_model=MatchesOut)
async def get_matches(
    request: Request,
    response: Response,
    profile_id: Annotated[int, Depends(require_student_profile("Create your profile to see matches."))],
    db: Annotated[AsyncSession, Depends(get_session)],
) -> MatchesOut:
    # The guard resolved the profile. Return its connection before the independent snapshot/admission transactions.
    await db.rollback()
    service: ReasonService = request.app.state.match_reasons
    snapshot, pending = await service.read_and_admit(profile_id)
    enabled = service.enabled
    items = []
    for pair in snapshot.pairs:
        item = pair.opportunity
        reason = item.match.reason if enabled else None
        fields = item.model_dump(exclude={"match"})
        items.append(MatchItemOut(
            **fields, match=item.match.model_copy(update={"reason": reason}),
            reason_text=reason if reason is not None else skill_sentence(pair.score),
            reason_source="ai" if reason is not None else "skills", rev=pair.rev,
        ))
    response.headers["Cache-Control"] = "no-store"
    return MatchesOut(state=snapshot.state, items=items, sentences_pending=pending)
