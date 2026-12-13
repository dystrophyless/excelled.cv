"""Profiles API (contracts/profiles-api.md). Each role reads and writes only its own profile (FR-013)."""

from typing import Annotated

from fastapi import APIRouter, Depends, Path, status
from sqlalchemy.ext.asyncio import AsyncSession

from src.auth.dependencies import CurrentAccount, require_role
from src.auth.exceptions import api_error
from src.database import get_session
from src.profiles import repository
from src.profiles.dependencies import profile_required
from src.profiles.models import StudentExperience, StudentProfile, StudentProject
from src.profiles.schemas import (
    AboutYouSection,
    CompanyProfileIn,
    CompanyProfileOut,
    CompanyProfileUpdate,
    ContactsSection,
    ExperienceWrite,
    LanguagesSection,
    LookingForSection,
    ProjectWrite,
    StudentProfileIn,
    StudentProfileOut,
    StudentProfileUpdate,
    StudentSectionWrite,
    StudiesSection,
    VisibilityOut,
    VisibilityUpdate,
)

router = APIRouter()

Student = Annotated[CurrentAccount, Depends(require_role("student"))]
Employer = Annotated[CurrentAccount, Depends(require_role("employer"))]
Db = Annotated[AsyncSession, Depends(get_session)]
EntryId = Annotated[int, Path(ge=-(2**31), lt=2**31)]


def profile_not_found():
    return api_error(status.HTTP_404_NOT_FOUND, "profile_not_found", "You haven't created your profile yet.")


def profile_exists():
    return api_error(status.HTTP_409_CONFLICT, "profile_exists", "You already have a profile.")


def version_conflict(current: dict):
    return api_error(
        status.HTTP_409_CONFLICT,
        "version_conflict",
        "Your profile was changed somewhere else. Load the latest version, then save again.",
        profile=current,
    )


# ---- student ----------------------------------------------------------------------------------


@router.get("/student/profile", response_model=StudentProfileOut)
async def get_student_profile(account: Student, db: Db):
    profile = await repository.get_student(db, account.user.id)
    if profile is None:
        raise profile_not_found()
    return repository.student_out(profile)


@router.post("/student/profile", response_model=StudentProfileOut, status_code=status.HTTP_201_CREATED)
async def create_student_profile(body: StudentProfileIn, account: Student, db: Db):
    try:
        profile = await repository.create_student(db, account.user.id, body)
    except repository.ProfileExists:
        raise profile_exists() from None
    return repository.student_out(profile)


@router.put("/student/profile", response_model=StudentProfileOut)
async def update_student_profile(body: StudentProfileUpdate, account: Student, db: Db):
    user_id = account.user.id
    profile = await repository.update_student(db, user_id, body.version, body)
    return await _student_write_result(db, user_id, profile)


async def _student_write_result(db: Db, user_id: int, profile: StudentProfile | None) -> StudentProfileOut:
    if profile is not None:
        return repository.student_out(profile)
    current = await repository.get_student(db, user_id)
    if current is None:
        raise profile_not_found()
    raise version_conflict(repository.student_out(current).model_dump(mode="json"))


def _student_write_account(account: CurrentAccount, account_id: int) -> int:
    user_id = account.user.id  # A refused write rolls back, expiring the loaded account.
    if user_id != account_id:
        raise api_error(
            status.HTTP_409_CONFLICT, "account_changed", "You are signed in as a different account. Reload the page.",
        )
    return user_id


async def _save_section(body: StudentSectionWrite, account: Student, db: Db) -> StudentProfileOut:
    user_id = _student_write_account(account, body.account_id)
    profile = await repository.update_student_section(db, user_id, body)
    return await _student_write_result(db, user_id, profile)


@router.put("/student/profile/sections/about-you", response_model=StudentProfileOut)
async def update_about_you(body: AboutYouSection, account: Student, db: Db):
    return await _save_section(body, account, db)


@router.put("/student/profile/sections/studies", response_model=StudentProfileOut)
async def update_studies(body: StudiesSection, account: Student, db: Db):
    return await _save_section(body, account, db)


@router.put("/student/profile/sections/looking-for", response_model=StudentProfileOut)
async def update_looking_for(body: LookingForSection, account: Student, db: Db):
    return await _save_section(body, account, db)


@router.put("/student/profile/sections/languages", response_model=StudentProfileOut)
async def update_languages(body: LanguagesSection, account: Student, db: Db):
    return await _save_section(body, account, db)


@router.put("/student/profile/sections/contacts", response_model=StudentProfileOut)
async def update_contacts(body: ContactsSection, account: Student, db: Db):
    return await _save_section(body, account, db)


async def _save_entry(
    account: Student,
    db: Db,
    model: type[StudentProject] | type[StudentExperience],
    version: int,
    account_id: int,
    *,
    entry_id: int | None = None,
    body: ProjectWrite | ExperienceWrite | None = None,
) -> StudentProfileOut:
    user_id = _student_write_account(account, account_id)
    try:
        profile = await repository.write_student_entry(db, user_id, version, model, entry_id=entry_id, body=body)
    except repository.EntryNotFound:
        raise api_error(status.HTTP_404_NOT_FOUND, "entry_not_found", "This entry wasn't found.") from None
    except repository.EntriesLimit:
        raise api_error(status.HTTP_409_CONFLICT, "entries_limit", "You can save up to 10 entries in this section.") from None
    return await _student_write_result(db, user_id, profile)


@router.post("/student/profile/projects", response_model=StudentProfileOut, status_code=status.HTTP_201_CREATED)
async def add_project(body: ProjectWrite, account: Student, db: Db):
    return await _save_entry(account, db, StudentProject, body.version, body.account_id, body=body)


@router.put("/student/profile/projects/{id}", response_model=StudentProfileOut)
async def update_project(id: EntryId, body: ProjectWrite, account: Student, db: Db):
    return await _save_entry(account, db, StudentProject, body.version, body.account_id, entry_id=id, body=body)


@router.delete("/student/profile/projects/{id}", response_model=StudentProfileOut)
async def delete_project(id: EntryId, account: Student, db: Db, version: int, account_id: int):
    return await _save_entry(account, db, StudentProject, version, account_id, entry_id=id)


@router.post("/student/profile/experiences", response_model=StudentProfileOut, status_code=status.HTTP_201_CREATED)
async def add_experience(body: ExperienceWrite, account: Student, db: Db):
    return await _save_entry(account, db, StudentExperience, body.version, body.account_id, body=body)


@router.put("/student/profile/experiences/{id}", response_model=StudentProfileOut)
async def update_experience(id: EntryId, body: ExperienceWrite, account: Student, db: Db):
    return await _save_entry(account, db, StudentExperience, body.version, body.account_id, entry_id=id, body=body)


@router.delete("/student/profile/experiences/{id}", response_model=StudentProfileOut)
async def delete_experience(id: EntryId, account: Student, db: Db, version: int, account_id: int):
    return await _save_entry(account, db, StudentExperience, version, account_id, entry_id=id)


async def _save_visibility(account: CurrentAccount, db: AsyncSession, *, visible: bool | None = None) -> VisibilityOut:
    result = await repository.write_visibility(db, account.user.id, visible=visible)
    if result is None:
        raise profile_required("Create your profile to manage your visibility to employers.")
    return result


@router.put("/student/profile/visibility", response_model=VisibilityOut)
async def update_student_visibility(body: VisibilityUpdate, account: Student, db: Db):
    return await _save_visibility(account, db, visible=body.visible)


@router.post("/student/profile/visibility/notice", response_model=VisibilityOut)
async def acknowledge_visibility_notice(account: Student, db: Db):
    return await _save_visibility(account, db)


# ---- company ----------------------------------------------------------------------------------


@router.get("/company/profile", response_model=CompanyProfileOut)
async def get_company_profile(account: Employer, db: Db):
    profile = await repository.get_company(db, account.user.id)
    if profile is None:
        raise profile_not_found()
    return repository.company_out(profile)


@router.post("/company/profile", response_model=CompanyProfileOut, status_code=status.HTTP_201_CREATED)
async def create_company_profile(body: CompanyProfileIn, account: Employer, db: Db):
    try:
        profile = await repository.create_company(db, account.user.id, body)
    except repository.ProfileExists:
        raise profile_exists() from None
    return repository.company_out(profile)


@router.put("/company/profile", response_model=CompanyProfileOut)
async def update_company_profile(body: CompanyProfileUpdate, account: Employer, db: Db):
    profile = await repository.update_company(db, account.user.id, body.version, body)
    if profile is None:
        current = await repository.get_company(db, account.user.id)
        if current is None:
            raise profile_not_found()
        raise version_conflict(repository.company_out(current).model_dump(mode="json"))
    return repository.company_out(profile)
