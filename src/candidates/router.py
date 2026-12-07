"""Vacancy-scoped employer views of recommended candidates."""

from typing import Annotated

from fastapi import APIRouter, Query, Response, status

from src.auth.exceptions import api_error
from src.candidates import cursor as cursors, repository
from src.candidates.schemas import CandidateOut, CandidatesOut
from src.cv import formats
from src.vacancies.router import Db, Employer, Now, vacancy_not_found

router = APIRouter(prefix="/company/vacancies/{vacancy_id}/candidates")


@router.get("", response_model=CandidatesOut)
async def list_candidates(
    vacancy_id: int, account: Employer, _access: Db, now: Now,
    cursor: str | None = None, limit: Annotated[int, Query(ge=1, le=20)] = 20,
):
    try:
        after = cursors.decode(cursor, vacancy_id) if cursor is not None else None
    except cursors.InvalidCursor:
        raise api_error(status.HTTP_422_UNPROCESSABLE_CONTENT, "invalid_cursor", "Invalid cursor.") from None
    try:
        page = await repository.read_candidates(account.user.id, vacancy_id, now, after, limit)
    except repository.VacancyNotFound:
        raise vacancy_not_found() from None
    return CandidatesOut(
        state=page.state, vacancy=page.vacancy, total=page.total, items=page.items,
        next_cursor=cursors.encode(vacancy_id, *page.next_key) if page.next_key else None,
    )


def candidate_not_available():
    return api_error(status.HTTP_404_NOT_FOUND, "candidate_not_available", "This candidate is not available.")


@router.get("/{profile_id}", response_model=CandidateOut)
async def get_candidate(vacancy_id: int, profile_id: int, account: Employer, _access: Db, now: Now):
    snapshot = await repository.read_candidate(account.user.id, vacancy_id, profile_id, now, with_cv_bytes=False)
    if snapshot is None:
        raise candidate_not_available()
    return snapshot.candidate


@router.get("/{profile_id}/cv", response_class=Response)
async def download_candidate_cv(vacancy_id: int, profile_id: int, account: Employer, _access: Db, now: Now):
    snapshot = await repository.read_candidate(account.user.id, vacancy_id, profile_id, now, with_cv_bytes=True)
    if snapshot is None or snapshot.candidate.cv is None or snapshot.cv_bytes is None:
        raise candidate_not_available()
    return Response(
        content=snapshot.cv_bytes,
        media_type=formats.PDF_MEDIA_TYPE,
        headers={
            "Content-Disposition": formats.content_disposition(snapshot.candidate.cv.file_name),
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "sandbox; default-src 'none'",
        },
    )
