from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import update

from src.database import SessionMaker
from src.matching import repository
from src.matching.models import MatchReason, MatchReasonStatus
from src.matching.repository import MatchMarkers, needs_sentence, read_matches
from src.student_skills.models import StudentSkill, StudentSkillState
from src.vacancies.models import Vacancy, VacancyStatus

NOW = datetime(2026, 12, 5, tzinfo=UTC)


@pytest.fixture
async def profile_id(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user(email="matches@fictional.example"))
    db.add_all([
        StudentSkill(profile_id=profile.id, key="python", name="Python", position=0),
        StudentSkillState(profile_id=profile.id, skills_version=3),
    ])
    await db.commit()
    return profile.id


@pytest.fixture
def vacancy(make_vacancy, employer):
    async def make(**overrides):
        return await make_vacancy(employer, **(dict(
            status=VacancyStatus.open, closes_at=NOW + timedelta(days=2), published_at=NOW,
        ) | overrides))

    return make


@pytest.mark.parametrize(("status", "stale", "attempts", "retry_delta", "expected"), [
    (None, False, 0, None, True),
    ("ready", False, 0, None, False),
    ("ready", True, 0, None, True),
    ("running", False, 0, None, False),
    ("running", True, 0, None, False),
    ("failed", False, 2, 0, True),
    ("failed", False, 0, -60, True),
    ("failed", False, 0, 1, False),
    ("failed", False, 0, None, False),
    ("failed", False, 3, -60, False),
    ("failed", True, 3, 60, True),
    ("unavailable", False, 3, None, False),
    ("unavailable", True, 3, None, True),
])
def test_needs_sentence(status, stale, attempts, retry_delta, expected):
    stored = None if status is None else SimpleNamespace(
        status=MatchReasonStatus(status), vacancy_version=2 if stale else 1, profile_version=1,
        skills_version=1, attempts=attempts, retry_at=None if retry_delta is None else NOW + timedelta(seconds=retry_delta),
    )
    assert needs_sentence(SimpleNamespace(markers=MatchMarkers(1, 1, 1), stored_reason=stored), NOW) is expected


def test_revision_tracks_all_three_markers_in_order():
    original = MatchMarkers(1, 2, 3)
    assert original.rev == MatchMarkers(1, 2, 3).rev
    assert len({original.rev, MatchMarkers(2, 2, 3).rev, MatchMarkers(1, 3, 3).rev,
                MatchMarkers(1, 2, 4).rev, MatchMarkers(3, 2, 1).rev}) == 5


async def test_matches_rank_and_apply_visibility_shared_key_cutoff_and_limit(profile_id, vacancy):
    # Two Required and one missed Nice yields 45. Both Required yields 100 with the field bonus.
    newer = await vacancy(required=["Python", "SQL"], nice=["Redis"], published_at=NOW + timedelta(hours=1))
    older = [await vacancy(required=["Python", "SQL"], nice=["Redis"]) for _ in range(10)]
    best = await vacancy(required=["Python"], published_at=NOW - timedelta(days=1))
    await vacancy(required=["Python"], status=VacancyStatus.paused)
    await vacancy(required=["Python"], status=VacancyStatus.closed)
    await vacancy(required=["Python"], status=VacancyStatus.draft)
    await vacancy(required=["Python"], closes_at=NOW)
    await vacancy(required=[], nice=[])
    await vacancy(required=["Rust"])
    await vacancy(required=["Rust"], nice=["Python", "Redis"])  # 20 with the field bonus

    snapshot = await read_matches(profile_id, NOW)
    assert snapshot.state == "matched"
    expected = [best, newer, *reversed(older[-8:])]
    assert [pair.opportunity.id for pair in snapshot.pairs] == [row.id for row in expected]
    assert [pair.opportunity.match.percent for pair in snapshot.pairs] == [100] + [45] * 9
    assert all(needs_sentence(pair, NOW) for pair in snapshot.pairs)


async def test_matches_empty_states_and_exact_cutoff(db, profile_id, vacancy, make_user, make_student_profile):
    other = await make_student_profile(await make_user(email="no-skills@fictional.example"))
    await vacancy(required=["Rust"], nice=["Python", "Redis"])
    empty = await read_matches(profile_id, NOW)
    no_skills = await read_matches(other.id, NOW)
    assert (empty.state, empty.pairs) == ("no_matches", ())
    assert (no_skills.state, no_skills.pairs) == ("no_skills", ())
    edge = await vacancy(required=["Rust"], nice=["Python", "SQL", "Redis", "Go"])
    db.add(StudentSkill(profile_id=profile_id, key="sql", name="SQL", position=1))
    db.add(StudentSkill(profile_id=profile_id, key="go", name="Go", position=2))
    await db.commit()
    pairs = (await read_matches(profile_id, NOW)).pairs
    assert [(pair.opportunity.id, pair.opportunity.match.percent) for pair in pairs] == [(edge.id, 25)]


@pytest.mark.parametrize("stale_marker", [None, "profile_version", "skills_version", "vacancy_version"])
async def test_ready_reason_requires_own_profile_and_all_current_markers(
    db, profile_id, vacancy, make_user, make_student_profile, stale_marker,
):
    other = await make_student_profile(await make_user(email="other@fictional.example"))
    role = await vacancy(required=["Python"], version=5)
    markers = dict(profile_version=1, skills_version=3, vacancy_version=5)
    db.add(MatchReason(
        profile_id=other.id, vacancy_id=role.id, **markers, status=MatchReasonStatus.ready,
        reason="Another student's sentence.", written_at=NOW,
    ))
    await db.commit()
    own, = (await read_matches(profile_id, NOW)).pairs
    assert own.stored_reason is None and own.opportunity.match.reason is None

    if stale_marker:
        markers[stale_marker] += 1
    db.add(MatchReason(
        profile_id=profile_id, vacancy_id=role.id, **markers, status=MatchReasonStatus.ready,
        reason="Your Orbit project uses Python.", written_at=NOW,
    ))
    await db.commit()
    own, = (await read_matches(profile_id, NOW)).pairs
    assert own.opportunity.match.reason == (None if stale_marker else "Your Orbit project uses Python.")
    assert own.rev == MatchMarkers(5, 1, 3).rev
    assert needs_sentence(own, NOW) == bool(stale_marker)


async def test_edit_between_reads_cannot_mix_old_percent_with_new_revision(profile_id, vacancy, monkeypatch):
    role = await vacancy(required=["Python", "SQL"])
    original = repository.load_student_facts

    async def commit_edit_after_first_read(db, caller_id):
        facts = await original(db, caller_id)
        async with SessionMaker.begin() as writer:
            writer.add(StudentSkill(profile_id=profile_id, key="sql", name="SQL", position=1))
            await writer.execute(update(StudentSkillState).where(
                StudentSkillState.profile_id == profile_id,
            ).values(skills_version=4))
            # Change another part of the revision too. Under READ COMMITTED, the next read would
            # pick up vacancy version 2 while still using the old student skills and score of 55.
            await writer.execute(update(Vacancy).where(Vacancy.id == role.id).values(title="Orbit Intern", version=2))
            writer.add(MatchReason(
                profile_id=profile_id, vacancy_id=role.id, profile_version=1, skills_version=4, vacancy_version=2,
                status=MatchReasonStatus.ready, reason="Your Orbit project uses Python and SQL.", written_at=NOW,
            ))
        return facts

    with monkeypatch.context() as patch:
        patch.setattr(repository, "load_student_facts", commit_edit_after_first_read)
        old, = (await read_matches(profile_id, NOW)).pairs
    new, = (await read_matches(profile_id, NOW)).pairs
    assert (old.opportunity.match.percent, old.rev) == (55, MatchMarkers(1, 1, 3).rev)
    assert (new.opportunity.match.percent, new.rev) == (100, MatchMarkers(2, 1, 4).rev)
    assert old.opportunity.match.required.lack == ["SQL"]
    assert new.opportunity.match.required.lack == []
    assert old.stored_reason is None
    assert new.opportunity.match.reason == "Your Orbit project uses Python and SQL."
