"""Apply-first vacancy pipeline, behind the employer vacancy guard."""

from typing import Annotated

from fastapi import APIRouter, Query, Response

from src.applications import repository
from src.applications.models import ApplicationStage
from src.applications.schemas import ApplicantOut, ApplicantsOut, ApplicantsSummaryOut, StageIn, WithdrawnApplicant
from src.cv import formats
from src.vacancies.router import Db, Employer

router = APIRouter(prefix="/company/vacancies/{vacancy_id}/applicants")


@router.get("/summary", response_model=ApplicantsSummaryOut)
async def applicant_summary(vacancy_id: int, account: Employer, _access: Db):
    return await repository.read_applicant_summary(account.user.id, vacancy_id)


@router.get("", response_model=ApplicantsOut)
async def list_applicants(
    vacancy_id: int, account: Employer, _access: Db, stage: ApplicationStage = ApplicationStage.new,
    cursor: str | None = None, limit: Annotated[int, Query(ge=1, le=20)] = 20,
):
    return await repository.read_applicant_page(account.user.id, vacancy_id, stage, cursor, limit)


@router.get("/{application_id}", response_model=ApplicantOut | WithdrawnApplicant)
async def get_applicant(vacancy_id: int, application_id: int, account: Employer, _access: Db):
    return await repository.read_applicant(account.user.id, vacancy_id, application_id)


@router.get("/{application_id}/cv", response_class=Response)
async def download_applicant_cv(vacancy_id: int, application_id: int, account: Employer, _access: Db):
    name, content = await repository.read_applicant_cv(account.user.id, vacancy_id, application_id)
    return Response(content=content, media_type=formats.PDF_MEDIA_TYPE, headers={
        "Content-Disposition": formats.content_disposition(name),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox; default-src 'none'",
    })


@router.put("/{application_id}/stage", response_model=ApplicantOut)
async def change_stage(vacancy_id: int, application_id: int, data: StageIn, account: Employer, db: Db):
    return await repository.change_applicant_stage(db, account.user.id, vacancy_id, application_id, data)
