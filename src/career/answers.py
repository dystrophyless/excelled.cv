"""Validate and save the one question; serialize writes with run admission (R13)."""

from collections.abc import Callable, Sequence
from datetime import datetime

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from src.career.catalogue import CATALOGUE, Catalogue
from src.career.models import CareerAnswers, CareerRun, CareerRunOutcome
from src.career.schemas import Answers
from src.catalog.enums import VacancyField
from src.profile_analysis.repository import lock_profile


class Refused(Exception):
    def __init__(self, code: str, *, resets_at: datetime | None = None):
        super().__init__(code)
        self.code = code
        self.resets_at = resets_at


def prefill(looking_for: Sequence[VacancyField], catalogue: Catalogue) -> list[str]:
    kinds = list(dict.fromkeys(catalogue.looking_for_map[field] for field in looking_for
                              if field in catalogue.looking_for_map))
    return kinds if len(kinds) <= 3 else []


async def lock_and_retire(db: AsyncSession, profile_id: int, clock: Callable[[], datetime]) -> tuple[datetime, bool]:
    if not await lock_profile(db, profile_id):
        raise Refused('student_profile_required')
    return await _retire(db, profile_id, clock())


async def _retire(db: AsyncSession, profile_id: int, now: datetime) -> tuple[datetime, bool]:
    retired = await db.execute(update(CareerRun).where(
        CareerRun.profile_id == profile_id, CareerRun.finished_at.is_(None), CareerRun.deadline_at <= now,
    ).values(finished_at=CareerRun.deadline_at, outcome=CareerRunOutcome.failed))
    return now, retired.rowcount > 0


async def save(db: AsyncSession, profile_id: int, kinds: Sequence[str], not_sure: bool, *,
               expected_revision: int | None, clock: Callable[[], datetime]) -> Answers:
    """Return this write's values without committing; the caller owns the transaction."""
    if ((not_sure and kinds) or (not not_sure and not 1 <= len(kinds) <= 3)
            or len(kinds) != len(set(kinds)) or not CATALOGUE.kinds_by_id.keys() >= set(kinds)):
        raise Refused('malformed')
    if not await lock_profile(db, profile_id):
        raise Refused('student_profile_required')
    revision = await db.scalar(select(CareerAnswers.revision).where(CareerAnswers.profile_id == profile_id))
    if expected_revision != revision:
        raise Refused('answers_changed')
    now, _ = await _retire(db, profile_id, clock())
    if await db.scalar(select(CareerRun.id).where(CareerRun.profile_id == profile_id, CareerRun.finished_at.is_(None))):
        raise Refused('career_running')
    values = dict(kinds=sorted(kinds), not_sure=not_sure, saved_at=now)
    row = (await db.execute(insert(CareerAnswers).values(profile_id=profile_id, **values).on_conflict_do_update(
        index_elements=[CareerAnswers.profile_id], set_={**values, 'revision': CareerAnswers.revision + 1},
    ).returning(CareerAnswers.kinds, CareerAnswers.not_sure, CareerAnswers.saved_at, CareerAnswers.revision))).mappings().one()
    return Answers.model_validate(row)
