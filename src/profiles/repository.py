"""Database access for profiles. Student writes lock the profile row before changing its content."""

from collections.abc import Awaitable, Callable
from datetime import date

from sqlalchemy import case, delete, exists, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.profiles.models import (
    CompanyProfile,
    StudentExperience,
    StudentLanguage,
    StudentProfile,
    StudentProject,
    experience_sort_key,
)
from src.profiles.schemas import (
    CompanyProfileIn,
    CompanyProfileOut,
    ContactsOut,
    ExperienceIn,
    ExperienceOut,
    ExperienceWrite,
    LanguageOut,
    LanguagesSection,
    OwnExperienceOut,
    OwnProjectOut,
    ProjectWrite,
    StudentProfileIn,
    StudentProfileOut,
    StudentProfileUpdate,
    StudentSectionWrite,
    VisibilityOut,
)
from src.users.models import User, UserRole


class ProfileExists(Exception):
    """The account already has a profile (unique user_id)."""


# ---- has_profile (research R2) -----------------------------------------------------------------


async def has_profile(db: AsyncSession, user: User) -> bool:
    model = StudentProfile if user.role == UserRole.student else CompanyProfile
    return bool(await db.scalar(select(exists().where(model.user_id == user.id))))


# ---- student ----------------------------------------------------------------------------------


def _student_columns(data: StudentProfileIn | StudentProfileUpdate) -> dict:
    contacts = data.contacts
    return {
        "full_name": data.full_name,
        "university": data.university,
        "degree": data.degree,
        "major": data.major,
        "study_year": data.study_year,
        "graduated": data.graduated,
        "gpa": data.gpa,
        "looking_for_fields": list(data.looking_for_fields),
        "position_types": list(data.position_types),
        "city": data.city,
        "about": data.about,
        "phone": contacts.phone,
        "whatsapp": contacts.whatsapp,
        "telegram": contacts.telegram,
        "linkedin_url": contacts.linkedin_url,
        "github_url": contacts.github_url,
        "website_url": contacts.website_url,
    }


def _children(data: StudentProfileIn | StudentProfileUpdate) -> tuple[list[StudentProject], list[StudentLanguage]]:
    projects = [
        StudentProject(position=i, title=p.title, description=p.description, url=p.url)
        for i, p in enumerate(data.projects)
    ]
    languages = [
        StudentLanguage(position=i, language=lang.language, level=lang.level) for i, lang in enumerate(data.languages)
    ]
    return projects, languages


def _month_start(value: str) -> date:
    """"YYYY-MM" (already validated) to the first day of that month."""
    return date(int(value[:4]), int(value[5:7]), 1)


def _month_text(value: date) -> str:
    return f"{value:%Y-%m}"


def _experience_out_fields(entry: StudentExperience) -> dict:
    return {
        "role": entry.role,
        "organisation": entry.organisation,
        "kind": entry.kind,
        "start": _month_text(entry.start_month),
        "end": None if entry.end_month is None else _month_text(entry.end_month),
        "description": entry.description,
    }


def experiences_out(entries) -> list[ExperienceOut]:
    """Stored entries as the shared wire shape, in the canonical order (015 research R2)."""
    return [ExperienceOut(**_experience_out_fields(entry)) for entry in sorted(entries, key=experience_sort_key)]


def _experience_columns(entry: ExperienceIn) -> dict:
    return {
        "role": entry.role,
        "organisation": entry.organisation,
        "kind": entry.kind,
        "start_month": _month_start(entry.start),
        "end_month": None if entry.end is None else _month_start(entry.end),
        "description": entry.description,
    }


def _experience_rows(entries: list[ExperienceIn]) -> list[StudentExperience]:
    return [StudentExperience(position=i, **_experience_columns(entry)) for i, entry in enumerate(entries)]


async def get_student(db: AsyncSession, user_id: int) -> StudentProfile | None:
    return await db.scalar(
        select(StudentProfile).where(StudentProfile.user_id == user_id).execution_options(populate_existing=True)
    )


async def create_student(db: AsyncSession, user_id: int, data: StudentProfileIn) -> StudentProfile:
    projects, languages = _children(data)
    profile = StudentProfile(
        user_id=user_id,
        **_student_columns(data),
        projects=projects,
        languages=languages,
        experiences=_experience_rows(data.experiences or []),
    )
    if data.visibility_line_shown:
        profile.visibility_told_at = func.now()
    db.add(profile)
    try:
        await db.commit()
    except IntegrityError as error:  # two onboarding submits at once: the other one won
        await db.rollback()
        raise ProfileExists from error
    return await get_student(db, user_id)


class StudentWriteRefused(Exception):
    """A refusal while the student version write is in progress."""


class EntryNotFound(StudentWriteRefused):
    """No entry with that id belongs to the profile being written."""


class EntriesLimit(StudentWriteRefused):
    """The profile already has the maximum number of entries of this kind."""


async def _write_student(
    db: AsyncSession, user_id: int, version: int, change: Callable[[int], Awaitable[None]],
) -> StudentProfile | None:
    """Lock and bump first; return None for a missing profile or stale version."""
    if not -(2**31) <= version < 2**31:  # An out-of-range version cannot match the INTEGER column.
        return None
    result = await db.execute(
        update(StudentProfile)
        .where(StudentProfile.user_id == user_id, StudentProfile.version == version)
        .values(version=StudentProfile.version + 1)
        .returning(StudentProfile.id)
    )
    profile_id = result.scalar_one_or_none()
    if profile_id is None:
        return None
    try:
        await change(profile_id)
    except StudentWriteRefused:
        await db.rollback()
        raise
    await db.flush()
    # Read the changed profile before releasing the lock so the response represents this write.
    profile = await get_student(db, user_id)
    await db.commit()
    return profile


async def update_student(db: AsyncSession, user_id: int, version: int, data: StudentProfileUpdate) -> StudentProfile | None:
    async def change(profile_id: int) -> None:
        profile = await db.get(StudentProfile, profile_id, populate_existing=True)
        for field, value in _student_columns(data).items():
            setattr(profile, field, value)
        projects, languages = _children(data)
        replace_projects = [p.model_dump() for p in data.projects] != [
            {"title": p.title, "description": p.description, "url": p.url} for p in profile.projects
        ]
        # Compare in the read order (canonical dates for experience), and only the normalized content.
        replace_experiences = data.experiences is not None and [e.model_dump() for e in data.experiences] != [
            _experience_out_fields(e) for e in profile.experiences
        ]
        if replace_projects:
            profile.projects.clear()
        if replace_experiences:
            profile.experiences.clear()
        # The unit of work INSERTs before it DELETEs; remove old languages before adding with the same name.
        profile.languages.clear()
        await db.flush()
        if replace_projects:
            profile.projects = projects
        if replace_experiences:
            profile.experiences = _experience_rows(data.experiences)
        profile.languages = languages

    return await _write_student(db, user_id, version, change)


async def update_student_section(db: AsyncSession, user_id: int, body: StudentSectionWrite) -> StudentProfile | None:
    async def change(profile_id: int) -> None:
        if isinstance(body, LanguagesSection):
            await _replace_languages(db, profile_id, body)
        else:
            await db.execute(
                update(StudentProfile).where(StudentProfile.id == profile_id)
                .values(**body.model_dump(exclude={"version", "account_id"}), updated_at=StudentProfile.updated_at)
            )

    return await _write_student(db, user_id, body.version, change)


async def _replace_languages(db: AsyncSession, profile_id: int, body: LanguagesSection) -> None:
    await db.execute(delete(StudentLanguage).where(StudentLanguage.profile_id == profile_id))
    db.add_all([
        StudentLanguage(profile_id=profile_id, position=i, language=lang.language, level=lang.level)
        for i, lang in enumerate(body.languages)
    ])


async def write_student_entry(
    db: AsyncSession,
    user_id: int,
    version: int,
    model: type[StudentProject] | type[StudentExperience],
    *,
    entry_id: int | None = None,
    body: ProjectWrite | ExperienceWrite | None = None,
) -> StudentProfile | None:
    async def change(profile_id: int) -> None:
        if isinstance(body, ExperienceWrite):
            values = _experience_columns(body)
        elif isinstance(body, ProjectWrite):
            values = body.model_dump(exclude={"version", "account_id"})
        else:
            values = None

        if entry_id is None:
            assert values is not None
            count, last_position = (await db.execute(
                select(func.count(), func.max(model.position)).where(model.profile_id == profile_id)
            )).one()
            if count >= 10:
                raise EntriesLimit
            db.add(model(profile_id=profile_id, position=0 if last_position is None else last_position + 1, **values))
            return

        entry = await db.scalar(select(model).where(model.id == entry_id, model.profile_id == profile_id))
        if entry is None:
            raise EntryNotFound
        if values is None:
            await db.delete(entry)
        else:
            for field, value in values.items():
                setattr(entry, field, value)

    return await _write_student(db, user_id, version, change)


async def write_visibility(db: AsyncSession, user_id: int, *, visible: bool | None = None) -> VisibilityOut | None:
    """Record notice acknowledgement and optionally a visibility choice in one atomic UPDATE."""
    profile = StudentProfile
    values = {
        "visibility_told_at": func.coalesce(profile.visibility_told_at, func.now()),
        # Suppress the ORM onupdate: visibility is not a profile edit or a reason-marker change.
        "updated_at": profile.updated_at,
    }
    if visible is not None:
        values["visible_to_employers"] = visible
        values["visibility_changed_at"] = case(
            (profile.visible_to_employers.is_distinct_from(visible), func.now()),
            else_=profile.visibility_changed_at,
        )
    row = (await db.execute(
        update(profile).where(profile.user_id == user_id).values(**values)
        .returning(profile.visible_to_employers, profile.visibility_changed_at, profile.visibility_told_at)
    )).one_or_none()
    await db.commit()
    if row is None:
        return None
    return VisibilityOut(
        visible_to_employers=row.visible_to_employers,
        visibility_changed_at=row.visibility_changed_at,
        visibility_notice=row.visibility_told_at is None,
    )


def student_out(profile: StudentProfile) -> StudentProfileOut:
    return StudentProfileOut(
        visible_to_employers=profile.visible_to_employers,
        visibility_changed_at=profile.visibility_changed_at,
        visibility_notice=profile.visibility_told_at is None,
        full_name=profile.full_name,
        university=profile.university,
        degree=profile.degree,
        major=profile.major,
        study_year=profile.study_year,
        graduated=profile.graduated,
        gpa=None if profile.gpa is None else f"{profile.gpa:.2f}",
        looking_for_fields=profile.looking_for_fields,
        position_types=profile.position_types,
        city=profile.city,
        about=profile.about,
        contacts=ContactsOut(
            phone=profile.phone,
            whatsapp=profile.whatsapp,
            telegram=profile.telegram,
            linkedin_url=profile.linkedin_url,
            github_url=profile.github_url,
            website_url=profile.website_url,
        ),
        projects=[OwnProjectOut(id=p.id, title=p.title, description=p.description, url=p.url) for p in profile.projects],
        languages=[LanguageOut(language=lang.language, level=lang.level) for lang in profile.languages],
        experiences=[OwnExperienceOut(id=e.id, **_experience_out_fields(e)) for e in profile.experiences],
        version=profile.version,
        created_at=profile.created_at,
        updated_at=profile.updated_at,
    )


# ---- company ----------------------------------------------------------------------------------


def _company_columns(data: CompanyProfileIn) -> dict:
    return data.model_dump(exclude={"version"})


async def get_company(db: AsyncSession, user_id: int) -> CompanyProfile | None:
    return await db.scalar(
        select(CompanyProfile).where(CompanyProfile.user_id == user_id).execution_options(populate_existing=True)
    )


async def create_company(db: AsyncSession, user_id: int, data: CompanyProfileIn) -> CompanyProfile:
    db.add(CompanyProfile(user_id=user_id, **_company_columns(data)))
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        raise ProfileExists from error
    return await get_company(db, user_id)


async def update_company(db: AsyncSession, user_id: int, version: int, data: CompanyProfileIn) -> CompanyProfile | None:
    result = await db.execute(
        update(CompanyProfile)
        .where(CompanyProfile.user_id == user_id, CompanyProfile.version == version)
        .values(**_company_columns(data), version=CompanyProfile.version + 1)
        .returning(CompanyProfile.id)
    )
    if result.scalar_one_or_none() is None:
        return None
    await db.commit()
    return await get_company(db, user_id)


def company_out(profile: CompanyProfile) -> CompanyProfileOut:
    return CompanyProfileOut.model_validate(profile, from_attributes=True)
