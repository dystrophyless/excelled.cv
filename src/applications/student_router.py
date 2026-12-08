"""Student application reads and actions (012 Applications)."""

from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications import repository
from src.applications.schemas import ApplicationOut, ApplicationsOut, ApplyIn, VersionIn
from src.database import get_session
from src.profiles.dependencies import require_student_profile

router = APIRouter(prefix="/student")

Db = Annotated[AsyncSession, Depends(get_session)]
ApplyProfile = Annotated[int, Depends(require_student_profile("Create your profile before applying."))]
TrackingProfile = Annotated[int, Depends(require_student_profile("Create your profile to see applications."))]


@router.post("/opportunities/{opportunity_id}/application", status_code=status.HTTP_201_CREATED,
             response_model=ApplicationOut)
async def apply(opportunity_id: int, data: ApplyIn, db: Db, profile_id: ApplyProfile):
    return await repository.apply(db, profile_id, opportunity_id, data.cv_id, data.note)


@router.get("/applications", response_model=ApplicationsOut)
async def list_applications(db: Db, profile_id: TrackingProfile):
    return ApplicationsOut(items=await repository.list_for_student(db, profile_id))


@router.post("/applications/{application_id}/withdraw", response_model=ApplicationOut)
async def withdraw(application_id: int, data: VersionIn, db: Db, profile_id: TrackingProfile):
    return await repository.set_withdrawn(db, profile_id, application_id, data.version, undo=False)


@router.post("/applications/{application_id}/undo-withdraw", response_model=ApplicationOut)
async def undo_withdraw(application_id: int, data: VersionIn, db: Db, profile_id: TrackingProfile):
    return await repository.set_withdrawn(db, profile_id, application_id, data.version, undo=True)
