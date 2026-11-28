"""Database access for the CV. Content is read only by `get_with_content` (the download)."""

import uuid
from datetime import UTC, datetime

from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import undefer

from src.cv.models import CvFormat, StudentCv
from src.cv.schemas import CvOut
from src.student_skills.repository import invalidate_cv_suggestions, lock_profile_state


class CvExists(Exception):
    """The current CV as observed under the profile/state locks."""

    def __init__(self, current: CvOut):
        self.current = current


class ProfileGone(Exception):
    """The profile was deleted before the write was locked."""


async def get_current(db: AsyncSession, profile_id: int) -> StudentCv | None:
    """The profile's CV without its content."""
    return await db.scalar(
        select(StudentCv).where(StudentCv.profile_id == profile_id).execution_options(populate_existing=True)
    )


async def get_with_content(db: AsyncSession, profile_id: int, cv_id: uuid.UUID) -> StudentCv | None:
    return await db.scalar(
        select(StudentCv)
        .where(StudentCv.id == cv_id, StudentCv.profile_id == profile_id)
        .options(undefer(StudentCv.content))
        .execution_options(populate_existing=True)
    )


async def create(db: AsyncSession, profile_id: int, name: str, fmt: CvFormat, content: bytes) -> StudentCv:
    """Check and insert under the profile/state locks; do not read back any content."""
    if await lock_profile_state(db, profile_id) is None:
        await db.rollback()
        raise ProfileGone
    if (current := await get_current(db, profile_id)) is not None:
        snapshot = CvOut.model_validate(current)
        await db.rollback()
        raise CvExists(snapshot)
    cv = StudentCv(profile_id=profile_id, file_name=name, format=fmt, size_bytes=len(content), content=content)
    db.add(cv)
    await db.commit()
    return cv


async def replace(
    db: AsyncSession, profile_id: int, cv_id: uuid.UUID, name: str, fmt: CvFormat, content: bytes
) -> CvOut | None:
    """Replace the CV and invalidate suggestions in the same transaction."""
    state = await lock_profile_state(db, profile_id)
    if state is None:
        await db.rollback()
        raise ProfileGone
    values = {
        "id": uuid.uuid4(),
        "file_name": name,
        "format": fmt,
        "size_bytes": len(content),
        "uploaded_at": datetime.now(UTC),
    }
    result = await db.execute(
        update(StudentCv)
        .where(StudentCv.id == cv_id, StudentCv.profile_id == profile_id)
        .values(content=content, **values)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount == 0:
        await db.rollback()
        return None
    await invalidate_cv_suggestions(db, state, cv_id)
    await db.commit()
    return CvOut(**values)


async def remove(db: AsyncSession, profile_id: int, cv_id: uuid.UUID) -> bool:
    state = await lock_profile_state(db, profile_id)
    if state is None:
        await db.rollback()
        return False
    result = await db.execute(
        delete(StudentCv)
        .where(StudentCv.id == cv_id, StudentCv.profile_id == profile_id)
        .execution_options(synchronize_session=False)
    )
    if result.rowcount == 0:
        await db.rollback()
        return False
    await invalidate_cv_suggestions(db, state, cv_id)
    await db.commit()
    return True
