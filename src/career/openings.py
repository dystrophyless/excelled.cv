"""Current, field-scoped opportunities for the saved directions (R7)."""

from collections import defaultdict
from collections.abc import Sequence
from datetime import datetime

from sqlalchemy.ext.asyncio import AsyncSession

from src.career.catalogue import Direction, marker_keys
from src.career.inputs import CareerInputs
from src.career.schemas import Opening, OpeningField, Openings
from src.catalog.enums import LABELS, VacancyField
from src.matching.score import MIN_PERCENT, match_rank_key, score
from src.opportunities.read_model import active
from src.profiles.models import CompanyProfile
from src.vacancies.models import SkillKind, Vacancy
from src.vacancies.repository import load_skill_rows


async def read_openings(db: AsyncSession, directions: Sequence[Direction], inputs: CareerInputs,
                        now: datetime) -> dict[str, Openings]:
    fields = {direction.field for direction in directions if direction.field is not None}
    ranked = defaultdict(list)
    if fields:
        rows = (await db.execute(active(
            now, Vacancy.id, Vacancy.title, CompanyProfile.name, Vacancy.type, Vacancy.format, Vacancy.city,
            Vacancy.field, Vacancy.published_at,
        ).where(Vacancy.field.in_(fields), Vacancy.published_at.is_not(None)))).all()
        by_vacancy = await load_skill_rows(db, [row.id for row in rows])
        for row in rows:
            skills = by_vacancy.get(row.id, [])
            match = score(inputs.skills, inputs.fields, skills, row.field)
            percent = match.percent if match is not None else 0
            required = {key for key, _, kind in skills if kind == SkillKind.required}
            item = Opening(id=row.id, title=row.title, company=row.name, type=row.type, work_format=row.format,
                           city=row.city, percent=percent if inputs.skills and percent >= MIN_PERCENT else None)
            ranked[row.field].append((match_rank_key(percent, row.published_at, row.id), required, item))
        for rows_for_field in ranked.values():
            rows_for_field.sort(key=lambda row: row[0], reverse=True)

    result = {}
    for direction in directions:
        field = direction.field
        if field is None:
            result[direction.id] = Openings(state='no_field', field=None, all_link=False, items=[])
            continue
        markers = marker_keys(direction)
        items = [item for _, required, item in ranked[field] if not markers or markers & required][:3]
        result[direction.id] = Openings(state='listed' if items else 'none_now',
                                        field=OpeningField(value=field, label=LABELS[field]),
                                        all_link=field != VacancyField.other, items=items)
    return result
