from datetime import timedelta

import pytest
from sqlalchemy import delete, text, update

from src.candidates.cursor import CursorKey
from src.candidates import repository
from src.catalog.enums import LanguageLevel, VacancyField
from src.cv.models import CvFormat
from src.cv.repository import remove, replace
from src.database import SessionMaker
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkill
from src.vacancies.models import ClosedBy, Vacancy, VacancyStatus
from src.vacancies.router import vacancy_db
from tests.candidates.helpers import NICE, NOW, ORIGINAL, REPLACEMENT, REQUIRED


@pytest.fixture
async def opportunity(opportunity_factory):
    return await opportunity_factory()


async def test_ranked_pages_exclude_hidden_untold_no_skills_and_low_matches(employer, opportunity, candidate_factory):
    oldest, _ = await candidate_factory('oldest', ('Python', 'Excel'), at=NOW - timedelta(days=1))
    first_tie, _ = await candidate_factory('first', ('Python', 'Excel'))
    second_tie, _ = await candidate_factory('second', ('Python', 'Excel'))
    best, _ = await candidate_factory('best', tuple(REQUIRED + NICE), at=NOW - timedelta(days=5))
    excluded = [
        await candidate_factory('hidden', visible=False), await candidate_factory('untold', told=False),
        await candidate_factory('noskills', ()), await candidate_factory('below', ('Python',)),
        await candidate_factory('unrelated', ('Rust',)),
    ]
    for profile_id, _ in excluded:
        assert await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, False) is None

    async def page(after=None):
        return await repository.read_candidates(employer.id, opportunity.id, NOW, after, 2)

    first = await page()
    assert first.state == 'candidates' and first.total == 4
    assert [(row.profile_id, row.match.percent) for row in first.items] == [(best, 100), (second_tie, 25)]
    assert first.next_key == CursorKey(25, NOW, second_tie)
    second = await page(first.next_key)
    assert [(row.profile_id, row.match.percent) for row in second.items] == [(first_tie, 25), (oldest, 25)]
    assert second.total == 4 and second.next_key is None
    empty = await page(CursorKey(25, NOW - timedelta(days=1), oldest))
    assert empty.state == 'candidates' and empty.total == 4 and empty.items == [] and empty.next_key is None


async def test_24_percent_and_stale_cursor_with_no_candidates(employer, make_vacancy, candidate_factory):
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, closes_at=NOW + timedelta(days=7),
                                 required=REQUIRED[:5], nice=['Excel'], field=VacancyField.data_analytics)
    profile_id, _ = await candidate_factory('borderline', ('Python',))
    assert await repository.read_candidate(employer.id, vacancy.id, profile_id, NOW, True) is None
    first = await repository.read_candidates(employer.id, vacancy.id, NOW, None, 20)
    last = await repository.read_candidates(employer.id, vacancy.id, NOW, CursorKey(25, NOW, profile_id), 20)
    assert (first.state, first.total, first.items, first.next_key) == ('no_candidates', 0, [], None)
    assert (last.state, last.total, last.items, last.next_key) == ('candidates', 0, [], None)


@pytest.mark.parametrize('status, offset, expected', [
    (VacancyStatus.open, 1, 'not_enough_data'), (VacancyStatus.open, 0, 'not_open'),
    (VacancyStatus.draft, 1, 'not_open'), (VacancyStatus.paused, 1, 'not_open'),
    (VacancyStatus.closed, 1, 'not_open'),
])
async def test_closed_and_skillless_vacancy_states(employer, make_vacancy, candidate_factory, status, offset, expected):
    profile_id, _ = await candidate_factory('lina')
    vacancy = await make_vacancy(employer, status=status, closes_at=NOW + timedelta(days=offset), required=[])
    page = await repository.read_candidates(employer.id, vacancy.id, NOW, None, 20)
    assert (page.state, page.total, page.items, page.next_key) == (expected, None, [], None)
    assert page.vacancy.status == status and page.vacancy.closed_by == vacancy.closed_by
    assert await repository.read_candidate(employer.id, vacancy.id, profile_id, NOW, True) is None


async def test_wrong_owner_or_missing_vacancy_and_unknown_profile(employer, other_employer, opportunity):
    for owner, vacancy_id in [(other_employer, opportunity.id), (employer, opportunity.id + 1)]:
        with pytest.raises(repository.VacancyNotFound):
            await repository.read_candidates(owner.id, vacancy_id, NOW, None, 20)
        assert await repository.read_candidate(owner.id, vacancy_id, 1, NOW, True) is None
    assert await repository.read_candidate(employer.id, opportunity.id, 1, NOW, True) is None


@pytest.mark.parametrize('invalid_id', [2147483648, 0, -1])
async def test_out_of_range_ids_do_not_open_a_snapshot(monkeypatch, invalid_id):
    def unexpected_session():
        pytest.fail('Out-of-range IDs must not open a candidate snapshot')

    monkeypatch.setattr(repository.SessionMaker, 'begin', unexpected_session)
    with pytest.raises(repository.VacancyNotFound):
        await repository.read_candidates(1, invalid_id, NOW, None, 20)
    for with_cv_bytes in (False, True):
        assert await repository.read_candidate(1, invalid_id, 1, NOW, with_cv_bytes) is None
        assert await repository.read_candidate(1, 1, invalid_id, NOW, with_cv_bytes) is None


async def test_detail_returns_contacts_projects_ordered_saved_names_and_optional_cv_bytes(
    employer, opportunity, candidate_factory,
):
    profile_id, _ = await candidate_factory('casey', ('Excel', 'Python', 'Rust'), with_cv=True)
    metadata = await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, False)
    download = await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, True)
    assert metadata.cv_bytes is None and download.cv_bytes == ORIGINAL
    detail = metadata.candidate
    assert detail == download.candidate
    assert detail.match.percent == 25 and detail.match.reason is None
    assert detail.email == 'casey@example.test' and detail.contacts.telegram == 'bike_share_student'
    assert detail.gpa == '3.62' and detail.projects[0].title == 'Bike-share dashboard'
    assert detail.languages[0].level == LanguageLevel.fluent
    assert [skill.name for skill in detail.skills] == ['Excel', 'Python', 'Rust']
    assert detail.cv.file_name == 'Bike_share_CV.pdf'
    assert detail.cv.size_bytes == len(ORIGINAL) and detail.cv.uploaded_at == NOW


@pytest.mark.parametrize('change', ['hide', 'close', 'skills', 'replace', 'delete', 'hide_and_replace', 'hide_and_delete'])
async def test_changes_committed_between_guard_and_snapshot(
    db, employer, opportunity, candidate_factory, change,
):
    profile_id, cv_id = await candidate_factory('riley', ('Python', 'Excel'), with_cv=True)
    await vacancy_db(employer, db, NOW)
    async with SessionMaker.begin() as writer:
        if change.startswith('hide'):
            await writer.execute(update(StudentProfile).where(StudentProfile.id == profile_id)
                                 .values(visible_to_employers=False, updated_at=StudentProfile.updated_at))
        if change == 'close':
            await writer.execute(update(Vacancy).where(Vacancy.id == opportunity.id)
                                 .values(status=VacancyStatus.closed, closed_by=ClosedBy.employer, closed_at=NOW))
        if change == 'skills':
            await writer.execute(delete(StudentSkill).where(StudentSkill.profile_id == profile_id, StudentSkill.key == 'excel'))
    if change.endswith('replace'):
        async with SessionMaker() as writer:
            await replace(writer, profile_id, cv_id, 'Revised_CV.pdf', CvFormat.pdf, REPLACEMENT)
    elif change.endswith('delete'):
        async with SessionMaker() as writer:
            assert await remove(writer, profile_id, cv_id)

    detail = await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, True)
    page = await repository.read_candidates(employer.id, opportunity.id, NOW, None, 20)
    if change == 'replace':
        assert detail.candidate.cv.file_name == 'Revised_CV.pdf' and detail.cv_bytes == REPLACEMENT
        assert page.total == 1
    elif change == 'delete':
        assert detail is None  # Download mode treats a missing CV as unavailable.
        page_detail = await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, False)
        assert page_detail.candidate.cv is None and page.total == 1
    else:
        assert detail is None and page.items == []
        assert page.state == ('not_open' if change == 'close' else 'no_candidates')


async def test_detail_keeps_one_read_only_snapshot_during_concurrent_hide_and_cv_replacement(
    monkeypatch, employer, opportunity, candidate_factory,
):
    profile_id, cv_id = await candidate_factory('avery', ('Python', 'Excel'), with_cv=True)
    original = repository.load_skill_rows

    async def interleave(reader, vacancy_ids):
        assert await reader.scalar(text('SHOW transaction_isolation')) == 'repeatable read'
        assert await reader.scalar(text('SHOW transaction_read_only')) == 'on'
        async with SessionMaker.begin() as writer:
            await writer.execute(update(StudentProfile).where(StudentProfile.id == profile_id)
                                 .values(visible_to_employers=False, updated_at=StudentProfile.updated_at))
        async with SessionMaker() as writer:
            await replace(writer, profile_id, cv_id, 'Revised_CV.pdf', CvFormat.pdf, REPLACEMENT)
        return await original(reader, vacancy_ids)

    with monkeypatch.context() as patch:
        patch.setattr(repository, 'load_skill_rows', interleave)
        in_flight = await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, True)
    assert in_flight.candidate.cv.file_name == 'Bike_share_CV.pdf' and in_flight.cv_bytes == ORIGINAL
    assert await repository.read_candidate(employer.id, opportunity.id, profile_id, NOW, True) is None
