"""Student application reads and transactions (012 research R3, R5, R7)."""

from datetime import datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError
from sqlalchemy import func, insert, literal, select, text, tuple_, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications import outbox
from src.applications.cursor import ApplicantKey, InvalidCursor, decode as decode_cursor, encode as encode_cursor
from src.applications.models import Application, ApplicationCv, ApplicationStage
from src.applications.schemas import (
    ApplicantItem, ApplicantOut, ApplicantsOut, ApplicantsSummaryOut, ApplicationBrief, ApplicationOpportunity,
    ApplicationOut, CvOut, InterviewOut, SentCvOut, StageCounts, StageIn, WithdrawnApplicant,
)
from src.auth.exceptions import api_error
from src.candidates.profile_fields import PROFILE_ITEM_FIELDS, profile_detail_fields, profile_item_fields
from src.candidates.schemas import CandidateVacancy
from src.cv import repository as cvs
from src.cv.models import StudentCv
from src.cv.schemas import CvOut as ProfileCvOut
from src.database import SessionMaker
from src.matching.match_out import MatchOut
from src.matching.score import score
from src.opportunities.read_model import opportunity_state, with_company
from src.profiles.models import CompanyProfile, StudentProfile
from src.student_skills.models import StudentSkill
from src.users.models import User
from src.vacancies import deadlines
from src.vacancies.models import Vacancy, VacancyStatus
from src.vacancies.repository import load_skill_rows
from src.vacancies.router import vacancy_not_found

MAX_ID = 2**31 - 1  # PostgreSQL int4
LIVE_APPLICATION_INDEX = "uq_applications_live"
UNDO_WINDOW = timedelta(seconds=10)
WITHDRAWABLE = frozenset({ApplicationStage.new, ApplicationStage.shortlisted,
                          ApplicationStage.interview, ApplicationStage.offer})


def _opportunity_not_found() -> HTTPException:
    return api_error(404, "opportunity_not_found", "This opportunity is no longer available.")


def _cv_error(current: StudentCv | None) -> HTTPException:
    if current is None:
        return api_error(409, "cv_required", "Upload a CV before applying.")
    cv = ProfileCvOut.model_validate(current).model_dump(mode="json", exclude={"format"})
    return api_error(409, "cv_changed", "Your CV changed. Review the current file before applying.", cv=cv)


async def _already_applied(db: AsyncSession, profile_id: int, vacancy_id: int) -> HTTPException:
    async with db.begin():
        row = (await db.execute(
            select(Application.id, Application.stage, Application.applied_at).where(
                Application.profile_id == profile_id,
                Application.vacancy_id == vacancy_id,
                Application.stage != ApplicationStage.withdrawn,
            )
        )).one_or_none()
    brief = ApplicationBrief(id=row.id, stage=row.stage, applied_at=row.applied_at) if row is not None else None
    return api_error(
        409, "already_applied", "You already applied to this opportunity.",
        application=brief.model_dump(mode="json") if brief is not None else None,
    )


async def apply(db: AsyncSession, profile_id: int, vacancy_id: int, cv_id: UUID, note: str | None) -> ApplicationOut:
    if not 0 < vacancy_id <= MAX_ID:
        await db.rollback()
        raise _opportunity_not_found()
    locked = (await db.execute(
        with_company(Vacancy, CompanyProfile.name)
        .where(Vacancy.id == vacancy_id)
        .with_for_update(read=True, of=Vacancy)
        .execution_options(populate_existing=True)
    )).one_or_none()
    if locked is None or locked[0].status == VacancyStatus.draft:
        await db.rollback()
        raise _opportunity_not_found()
    vacancy, company = locked
    # The row may have been locked by a status/deadline change for an arbitrarily long time.
    now = deadlines.now_utc()
    state = opportunity_state(vacancy, now)
    if state != "accepting":
        await db.rollback()
        message = "Not accepting applications right now." if state == "paused" else "This vacancy is closed."
        raise api_error(409, "vacancy_not_accepting", message, status=state)

    current = await cvs.get_current(db, profile_id)
    if current is None or current.id != cv_id:
        error = _cv_error(current)
        await db.rollback()
        raise error
    application = Application(profile_id=profile_id, vacancy_id=vacancy_id, note=note,
                              applied_at=now, stage_changed_at=now)
    db.add(application)
    try:
        await db.flush()
        # Do not load private bytes into the app process or copy a CV other than the one reviewed.
        copied = (await db.execute(
            insert(ApplicationCv).from_select(
                ["application_id", "file_name", "format", "size_bytes", "content", "copied_at"],
                select(literal(application.id), StudentCv.file_name, StudentCv.format, StudentCv.size_bytes,
                       StudentCv.content, literal(now))
                .where(StudentCv.profile_id == profile_id, StudentCv.id == cv_id),
            ).returning(ApplicationCv.file_name, ApplicationCv.size_bytes)
        )).one_or_none()
        if copied is None:
            await db.rollback()
            async with db.begin():
                error = _cv_error(await cvs.get_current(db, profile_id))
            raise error
        result = ApplicationOut(
            id=application.id, version=application.version, stage=application.stage, note=note,
            applied_at=now, stage_changed_at=now, withdrawn_at=None,
            cv=CvOut(file_name=copied.file_name, size_bytes=copied.size_bytes),
            opportunity=ApplicationOpportunity(id=vacancy_id, title=vacancy.title, company=company, state="accepting"),
        )
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        if not _is_live_conflict(error):
            raise
        # This read has its own transaction. The winner may already have withdrawn.
        raise await _already_applied(db, profile_id, vacancy_id) from None
    return result


def _is_live_conflict(error: IntegrityError) -> bool:
    return getattr(getattr(error.orig, "diag", None), "constraint_name", None) == LIVE_APPLICATION_INDEX


def _tracking_query(profile_id: int, *extra):
    # Fetch the sent CV metadata, never its bytes or data from a different profile.
    return (
        with_company(Application, Vacancy, CompanyProfile.name, ApplicationCv.file_name,
                     ApplicationCv.size_bytes, *extra)
        .join(Application, Application.vacancy_id == Vacancy.id)
        .join(ApplicationCv, ApplicationCv.application_id == Application.id)
        .where(Application.profile_id == profile_id)
        .execution_options(populate_existing=True)
    )


def _tracking_out(row, now: datetime) -> ApplicationOut:
    application, vacancy, company, file_name, size_bytes = row[:5]
    return ApplicationOut(
        id=application.id, version=application.version, stage=application.stage, note=application.note,
        applied_at=application.applied_at, stage_changed_at=application.stage_changed_at,
        withdrawn_at=application.withdrawn_at,
        cv=CvOut(file_name=file_name, size_bytes=size_bytes),
        interview=InterviewOut(at=application.interview_at, location=application.interview_location,
                               note=application.interview_note)
        if application.stage == ApplicationStage.interview else None,
        opportunity=ApplicationOpportunity(id=vacancy.id, title=vacancy.title, company=company,
                                           state=opportunity_state(vacancy, now)),
    )


async def list_for_student(db: AsyncSession, profile_id: int) -> list[ApplicationOut]:
    rows = (await db.execute(
        _tracking_query(profile_id, func.statement_timestamp().label("read_at"))
        .order_by(Application.applied_at.desc(), Application.id.desc())
    )).all()
    return [_tracking_out(row, row.read_at) for row in rows]


def _application_not_found() -> HTTPException:
    return api_error(404, "application_not_found", "This application is no longer available.")


def _application_changed() -> HTTPException:
    return api_error(409, "application_changed", "This application changed. Reload it and try again.")


async def set_withdrawn(
    db: AsyncSession, profile_id: int, application_id: int, version: int, *, undo: bool,
) -> ApplicationOut:
    """Lock before classifying an action; the guarded transaction starts on the caller's session."""
    try:
        if not 0 < application_id <= MAX_ID:
            raise _application_not_found()
        application = await db.scalar(
            select(Application).where(Application.id == application_id, Application.profile_id == profile_id)
            .with_for_update(of=Application).execution_options(populate_existing=True)
        )
        if application is None:
            raise _application_not_found()
        # A transaction timestamp would still report the time before we waited for the row lock.
        now = (await db.execute(select(func.clock_timestamp()))).scalar_one()
        if undo:
            if application.stage != ApplicationStage.withdrawn:
                raise _application_changed()
        elif application.stage not in WITHDRAWABLE:
            raise api_error(409, "not_withdrawable", "This application can no longer be withdrawn.")
        if version != application.version:
            raise _application_changed()
        if undo:
            assert application.withdrawn_at is not None and application.withdrawn_from is not None
            if now - application.withdrawn_at > UNDO_WINDOW:
                raise api_error(409, "undo_expired", "The time to undo this withdrawal has expired.")
            application.stage = application.withdrawn_from
            application.withdrawn_from = application.withdrawn_at = None
        else:
            application.withdrawn_from = application.stage
            application.stage = ApplicationStage.withdrawn
            application.withdrawn_at = now
        application.version += 1
        application.stage_changed_at = now
        await db.flush()
        row = (await db.execute(_tracking_query(profile_id).where(Application.id == application_id))).one()
        result = _tracking_out(row, now)
        await db.commit()
    except HTTPException:
        await db.rollback()
        raise
    except IntegrityError as error:
        await db.rollback()
        if not undo or not _is_live_conflict(error):
            raise
        raise api_error(409, "already_applied", "You already applied to this opportunity again.") from None
    return result


# Employer projections start from Applications. Candidate visibility and rank never participate here.
_READ_ONLY = text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY")
_EMAIL_STAGES: dict[ApplicationStage, outbox.EmailKind] = {
    ApplicationStage.interview: "interview", ApplicationStage.offer: "offer",
    ApplicationStage.hired: "hired", ApplicationStage.rejected: "rejected",
}


def _applicant_not_available() -> HTTPException:
    return api_error(404, "applicant_not_available", "This applicant is not available.")


def _applicant_changed() -> HTTPException:
    return api_error(409, "application_changed", "This applicant was updated. Reload to see the current stage.")


def _owned_vacancy(employer_id: int, vacancy_id: int):
    return (Vacancy.id == vacancy_id, Vacancy.employer_id == employer_id)


def _applicant_query(employer_id: int, vacancy_id: int, *columns):
    return (select(*columns).select_from(Application).join(Vacancy, Vacancy.id == Application.vacancy_id)
            .where(*_owned_vacancy(employer_id, vacancy_id)))


async def read_applicant_summary(employer_id: int, vacancy_id: int) -> ApplicantsSummaryOut:
    if not 1 <= vacancy_id <= MAX_ID:
        raise vacancy_not_found()
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        rows = (await db.execute(
            select(Application.stage, func.count(Application.id)).select_from(Vacancy)
            .outerjoin(Application, Application.vacancy_id == Vacancy.id)
            .where(*_owned_vacancy(employer_id, vacancy_id)).group_by(Application.stage)
        )).all()
        if not rows:
            raise vacancy_not_found()
        counts = {stage.value: count for stage, count in rows if stage is not None}
        return ApplicantsSummaryOut(counts=StageCounts(**counts), total=sum(counts.values()))


def _applicant_match(keys, fields, vacancy_skills, vacancy_field) -> MatchOut | None:
    result = score(keys, fields, vacancy_skills, vacancy_field)
    return None if result is None else MatchOut.from_score(result, has_skills=True, field_match=result.field_match)


async def read_applicant_page(
    employer_id: int, vacancy_id: int, stage: ApplicationStage, cursor: str | None, limit: int,
) -> ApplicantsOut:
    if not 1 <= vacancy_id <= MAX_ID:
        raise vacancy_not_found()
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        vacancy = (await db.execute(select(Vacancy.id, Vacancy.field).where(*_owned_vacancy(employer_id, vacancy_id)))).one_or_none()
        if vacancy is None:
            raise vacancy_not_found()
        try:
            after = decode_cursor(cursor) if cursor is not None else None
        except InvalidCursor:
            raise api_error(422, "invalid_cursor", "Invalid cursor.") from None
        columns = [Application.id, Application.stage, Application.applied_at]
        withdrawn = stage == ApplicationStage.withdrawn
        if withdrawn:
            columns += [StudentProfile.full_name, Application.withdrawn_at]
        else:
            columns += [Application.version, Application.stage_changed_at, Application.interview_at,
                        Application.profile_id, StudentProfile.looking_for_fields,
                        *(getattr(StudentProfile, field) for field in PROFILE_ITEM_FIELDS)]
        statement = (_applicant_query(employer_id, vacancy_id, *columns)
                     .join(StudentProfile, StudentProfile.id == Application.profile_id).where(Application.stage == stage))
        if after is not None:
            statement = statement.where(tuple_(Application.applied_at, Application.id) < tuple_(*after))
        rows = (await db.execute(statement.order_by(Application.applied_at.desc(), Application.id.desc())
                                 .limit(limit + 1))).all()
        page = rows[:limit]
        next_cursor = encode_cursor(ApplicantKey(page[-1].applied_at, page[-1].id)) if len(rows) > limit else None
        if withdrawn:
            items = [WithdrawnApplicant.model_validate(row, from_attributes=True) for row in page]
        else:
            skills = (await load_skill_rows(db, [vacancy_id])).get(vacancy_id, []) if page else []
            keys = {}
            if skills:
                pairs = await db.execute(select(StudentSkill.profile_id, StudentSkill.key)
                                         .where(StudentSkill.profile_id.in_([row.profile_id for row in page])))
                for profile_id, key in pairs:
                    keys.setdefault(profile_id, []).append(key)
            items = [ApplicantItem(
                **profile_item_fields(row), id=row.id, stage=row.stage, version=row.version,
                applied_at=row.applied_at, stage_changed_at=row.stage_changed_at, interview_at=row.interview_at,
                match=_applicant_match(keys.get(row.profile_id, ()), row.looking_for_fields, skills, vacancy.field),
            ) for row in page]
        return ApplicantsOut(items=items, next_cursor=next_cursor)


def _check_applicant_ids(vacancy_id: int, application_id: int) -> None:
    if not (1 <= vacancy_id <= MAX_ID and 1 <= application_id <= MAX_ID):
        raise _applicant_not_available()


async def _applicant_detail(
    db: AsyncSession, employer_id: int, vacancy_id: int, application_id: int, *, expected_version: int | None = None,
) -> ApplicantOut | WithdrawnApplicant:
    head = (await db.execute(
        _applicant_query(employer_id, vacancy_id, Application.id, Application.stage, Application.applied_at,
                         Application.withdrawn_at, StudentProfile.full_name)
        .join(StudentProfile, StudentProfile.id == Application.profile_id).where(Application.id == application_id)
    )).one_or_none()
    if head is None:
        raise _applicant_not_available()
    if head.stage == ApplicationStage.withdrawn:
        if expected_version is not None:
            raise _applicant_changed()
        return WithdrawnApplicant.model_validate(head, from_attributes=True)

    statement = (_applicant_query(employer_id, vacancy_id, Application, Vacancy.title, Vacancy.field,
                                  StudentProfile, User.email, ApplicationCv.file_name, ApplicationCv.size_bytes,
                                  ApplicationCv.copied_at)
                 .join(StudentProfile, StudentProfile.id == Application.profile_id)
                 .join(User, User.id == StudentProfile.user_id)
                 .join(ApplicationCv, ApplicationCv.application_id == Application.id)
                 .where(Application.id == application_id).execution_options(populate_existing=True))
    row = (await db.execute(statement)).one_or_none()
    if row is None:
        raise _applicant_not_available()
    application, title, field, profile, email, file_name, size_bytes, copied_at = row
    if expected_version is not None and (application.version != expected_version or application.stage == ApplicationStage.withdrawn):
        raise _applicant_changed()
    skills = (await db.execute(select(StudentSkill.key, StudentSkill.name).where(StudentSkill.profile_id == profile.id)
                               .order_by(StudentSkill.position, StudentSkill.key))).all()
    vacancy_skills = (await load_skill_rows(db, [vacancy_id])).get(vacancy_id, [])
    return ApplicantOut(
        **profile_item_fields(profile), **profile_detail_fields(profile, email, (skill.name for skill in skills)),
        id=application.id, profile_id=profile.id, vacancy=CandidateVacancy(id=vacancy_id, title=title),
        stage=application.stage, version=application.version, applied_at=application.applied_at,
        stage_changed_at=application.stage_changed_at, note=application.note,
        interview=InterviewOut(at=application.interview_at, location=application.interview_location,
                               note=application.interview_note) if application.stage == ApplicationStage.interview else None,
        cv=SentCvOut(file_name=file_name, size_bytes=size_bytes, copied_at=copied_at),
        match=_applicant_match((skill.key for skill in skills), profile.looking_for_fields, vacancy_skills, field),
    )


async def read_applicant(employer_id: int, vacancy_id: int, application_id: int) -> ApplicantOut | WithdrawnApplicant:
    _check_applicant_ids(vacancy_id, application_id)
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        return await _applicant_detail(db, employer_id, vacancy_id, application_id)


async def read_applicant_cv(employer_id: int, vacancy_id: int, application_id: int) -> tuple[str, bytes]:
    _check_applicant_ids(vacancy_id, application_id)
    async with SessionMaker.begin() as db:
        await db.execute(_READ_ONLY)
        row = (await db.execute(
            _applicant_query(employer_id, vacancy_id, ApplicationCv.file_name, ApplicationCv.content)
            .join(ApplicationCv, ApplicationCv.application_id == Application.id)
            .where(Application.id == application_id, Application.stage != ApplicationStage.withdrawn)
        )).one_or_none()
        if row is None:
            raise _applicant_not_available()
        return row.file_name, row.content


def _interview_validation(field: tuple[str, ...], message: str) -> RequestValidationError:
    return RequestValidationError([{"loc": ("body", "interview", *field), "msg": message, "type": "value_error"}])


async def change_applicant_stage(
    db: AsyncSession, employer_id: int, vacancy_id: int, application_id: int, data: StageIn,
) -> ApplicantOut:
    _check_applicant_ids(vacancy_id, application_id)
    current = _applicant_query(employer_id, vacancy_id, Application.stage, Application.version,
                               Application.interview_at, Application.interview_location, Application.interview_note
                               ).where(Application.id == application_id)
    async with db.begin():
        row = (await db.execute(current)).one_or_none()
        if row is None:
            raise _applicant_not_available()
        if row.stage == ApplicationStage.withdrawn or row.version != data.version:
            raise _applicant_changed()
        interview = data.interview
        target = data.stage
        editing_interview = target == row.stage == ApplicationStage.interview
        if target == row.stage and (target != ApplicationStage.interview or (
            interview is not None and (interview.at, interview.location, interview.note)
            == (row.interview_at, row.interview_location, row.interview_note)
        )):
            return await _applicant_detail(db, employer_id, vacancy_id, application_id, expected_version=data.version)

        values = {"stage": target, "version": Application.version + 1, "stage_changed_at": func.clock_timestamp()}
        if target == ApplicationStage.interview:
            if interview is None:
                raise _interview_validation((), "Interview details are required.")
            now = (await db.execute(select(func.clock_timestamp()))).scalar_one()
            if interview.at <= now:
                raise _interview_validation(("at",), "Choose an interview time in the future.")
            values.update(interview_at=interview.at, interview_location=interview.location, interview_note=interview.note)
        owned = select(Vacancy.id).where(*_owned_vacancy(employer_id, vacancy_id)).exists()
        changed = (await db.execute(
            update(Application).where(Application.id == application_id, Application.vacancy_id == vacancy_id,
                                      owned, Application.version == data.version,
                                      Application.stage != ApplicationStage.withdrawn)
            .values(**values).returning(Application.version)
        )).scalar_one_or_none()
        if changed is None:
            if (await db.execute(current)).one_or_none() is None:
                raise _applicant_not_available()
            raise _applicant_changed()
        result = await _applicant_detail(db, employer_id, vacancy_id, application_id, expected_version=changed)
        kind = "interview_updated" if editing_interview else _EMAIL_STAGES.get(target)
        if kind is not None:
            company = (await db.execute(select(CompanyProfile.name).where(CompanyProfile.user_id == employer_id))).scalar_one()
            await outbox.enqueue(db, application_id=application_id, version=changed, kind=kind,
                                 recipient=result.email, vacancy_title=result.vacancy.title, company_name=company,
                                 interview=interview)
        return result
