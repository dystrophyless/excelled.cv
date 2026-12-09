from datetime import UTC, datetime

import pytest

from src.career.answers import Refused, prefill, save
from src.career.catalogue import CATALOGUE
from src.career.models import CareerAnswers
from src.catalog.enums import VacancyField

NOW = datetime(2026, 12, 9, tzinfo=UTC)


@pytest.mark.parametrize('kinds,not_sure', [
    ([], False), (['design'], True), (['imaginary'], False), (['design', 'design'], False),
    (['design', 'data', 'words', 'product'], False),
])
async def test_invalid_answers_never_replace_saved_answers(db, make_user, make_student_profile, kinds, not_sure):
    profile = await make_student_profile(await make_user())
    await save(db, profile.id, ['money'], False, expected_revision=None, clock=lambda: NOW)
    with pytest.raises(Refused, match='malformed'):
        await save(db, profile.id, kinds, not_sure, expected_revision=1, clock=lambda: NOW)
    row = await db.get(CareerAnswers, profile.id)
    assert (row.kinds, row.not_sure, row.revision) == (['money'], False, 1)


async def test_save_returns_sorted_kinds_and_this_writes_revision(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user())
    first = await save(db, profile.id, ['words', 'design', 'build-software'], False, expected_revision=None, clock=lambda: NOW)
    assert (first.kinds, first.not_sure, first.revision, first.saved_at) == (
        ['build-software', 'design', 'words'], False, 1, NOW,
    )
    second = await save(db, profile.id, [], True, expected_revision=1, clock=lambda: NOW)
    assert (second.kinds, second.not_sure, second.revision) == ([], True, 2)
    assert (await save(db, profile.id, [], True, expected_revision=2, clock=lambda: NOW)).revision == 3
    assert first.revision == 1


def test_prefill_maps_fields_in_order_deduplicates_and_never_truncates():
    by_kind = {}
    for field, kind in CATALOGUE.looking_for_map.items():
        by_kind.setdefault(kind, field)
    selected = [by_kind[kind] for kind in ('design', 'build-software', 'data', 'quality')]
    assert prefill([selected[0], VacancyField.backend, VacancyField.frontend, selected[2]], CATALOGUE) == [
        'design', 'build-software', 'data',
    ]
    assert prefill(selected, CATALOGUE) == []
    assert prefill([], CATALOGUE) == []
