"""Student opportunities API (contracts/opportunities-api.md). Read-only; browse lists active vacancies."""

from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.exceptions import api_error
from src.catalog.enums import City, VacancyField, WorkFormat
from src.database import get_session
from src.opportunities import repository
from src.opportunities.schemas import OpportunityKind, OpportunityListOut, OpportunityOut, OpportunitySort
from src.profiles.dependencies import require_student_profile
from src.vacancies import rules
from src.vacancies.deadlines import now_utc

router = APIRouter(prefix="/student/opportunities")

Now = Annotated[datetime, Depends(now_utc)]


async def opportunity_context(
    profile_id: Annotated[int, Depends(require_student_profile("Create your profile to see opportunities."))],
    db: Annotated[AsyncSession, Depends(get_session)],
    now: Now,
) -> tuple[AsyncSession, int]:
    """The session and caller's profile id, after the role check and deadline sweep."""
    await rules.sweep_expired(db, now)
    return db, profile_id


Context = Annotated[tuple[AsyncSession, int], Depends(opportunity_context)]


@router.get("", response_model=OpportunityListOut)
async def list_opportunities(
    context: Context,
    now: Now,
    q: Annotated[str, Query(max_length=120)] = "",
    kind: Annotated[OpportunityKind | None, Query(alias="type")] = None,
    formats: Annotated[list[WorkFormat], Query(alias="format")] = [],
    cities: Annotated[list[City], Query(alias="city")] = [],
    fields: Annotated[list[VacancyField], Query(alias="field")] = [],
    sort: OpportunitySort = OpportunitySort.newest,
    page: Annotated[int, Query(ge=1)] = 1,
):
    db, profile_id = context
    filters = repository.Filters(q=q, kind=kind, formats=formats, cities=cities, fields=fields)
    return await repository.list_active(db, profile_id, now, filters, sort, page)


@router.get("/{opportunity_id}", response_model=OpportunityOut)
async def get_opportunity(opportunity_id: int, context: Context, now: Now, request: Request):
    db, profile_id = context
    opportunity = await repository.get_visible(
        db, profile_id, now, opportunity_id, reasons_enabled=request.app.state.match_reasons.enabled,
    )
    if opportunity is None:
        # the same answer whatever the reason (FR-007)
        raise api_error(
            status.HTTP_404_NOT_FOUND, "opportunity_unavailable", "This opportunity is no longer available."
        )
    return opportunity
