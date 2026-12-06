import json
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import func, select

from src.config import settings
from src.database import SessionMaker
from src.matching.repository import read_matches
from src.opportunities.read_model import active
from src.scripts import matching_seed as seed
from src.users.models import User, UserRole
from src.vacancies.models import Vacancy, VacancySkill

QUICKSTART = Path(__file__).resolve().parents[2] / "specs" / "010-opportunity-matching" / "quickstart.md"


async def _run(function, *args, **kwargs):
    async with SessionMaker.begin() as db:
        return await function(db, *args, **kwargs)


async def _count(model, *where):
    async with SessionMaker() as db:
        return await db.scalar(select(func.count()).select_from(model).where(*where))


async def test_quickstart_counts_and_percents_equal_quickstart_md():
    result = await _run(seed.seed_quickstart)
    assert (len(result.employers), len(result.opportunities), len(result.students)) == (1, 5, 2)
    assert await _count(User, User.role == UserRole.employer) == 1 and await _count(User, User.role == UserRole.student) == 2
    # E is legacy data: open, no skills at all.
    assert await _count(VacancySkill, VacancySkill.vacancy_id == result.opportunities["E"]) == 0

    text = QUICKSTART.read_text(encoding="utf-8")
    for fragment in ("**80 % match**", "**55 %**", "**0 %**", "**100 %**"):
        assert fragment in text
    assert seed.QS_PERCENTS == {"A": 80, "B": 55, "C": 0, "D": 100, "E": None}

    now = datetime.now(UTC)
    ids = {vacancy_id: key for key, vacancy_id in result.opportunities.items()}
    for email, profile_id in result.students.items():
        snapshot = await read_matches(profile_id, now)
        assert snapshot.state == "matched"
        assert [(ids[pair.opportunity.id], pair.opportunity.match.percent) for pair in snapshot.pairs] == [
            ("D", 100), ("A", 80), ("B", 55)]
    # C is at 0 % and E has no data: both are absent from Matches (quickstart scenario 2).


async def test_live_set_every_student_has_ten_matches_and_reference_is_written(tmp_path):
    reference = tmp_path / "reference" / "matching-set.json"
    result = await _run(seed.seed_live_set, reference=reference)
    assert (len(result.employers), len(result.opportunities), len(result.students)) == (4, 20, 10)
    now = datetime.now(UTC)
    async with SessionMaker() as db:
        assert len((await db.execute(active(now, Vacancy.id))).all()) == 20

    ids = {vacancy_id: key for key, vacancy_id in result.opportunities.items()}
    students = {student.email: student for student in seed.LIVE_STUDENTS}
    for email, profile_id in result.students.items():
        snapshot = await read_matches(profile_id, now)
        assert len(snapshot.pairs) == 10 and all(pair.opportunity.match.percent >= 25 for pair in snapshot.pairs)
        # The in-memory model used for labelling agrees with the real read path.
        assert [ids[pair.opportunity.id] for pair in snapshot.pairs] == [
            opp.key for _, opp in seed.shown_matches(students[email])[:10]]

    document = json.loads(reference.read_text(encoding="utf-8"))
    assert "NOT the highest percent" in document["labelling_rule"]
    assert [entry["email"] for entry in document["students"]] == list(students)
    assert all(entry["best_fit"]["key"] in result.opportunities and entry["why"] for entry in document["students"])
    assert document == seed.reference_document()


async def test_cold_needs_live_set_then_adds_ten_matching_students(tmp_path):
    try:
        await _run(seed.seed_cold)
    except RuntimeError as exc:
        assert "--live-set" in str(exc)
    else:
        raise AssertionError("cold must refuse without the live set")
    assert await _count(User, User.role == UserRole.student) == 0

    live = await _run(seed.seed_live_set, reference=tmp_path / "set.json")
    cold = await _run(seed.seed_cold)
    assert len(cold.students) == 10 and cold.opportunities == {}
    now = datetime.now(UTC)
    for profile_id in cold.students.values():
        assert len((await read_matches(profile_id, now)).pairs) == 10
    assert set(cold.students).isdisjoint(live.students)


async def test_second_run_writes_nothing(tmp_path):
    for function, kwargs in ((seed.seed_quickstart, {}), (seed.seed_live_set, {"reference": tmp_path / "set.json"})):
        assert (await _run(function, **kwargs)).created
        users, vacancies = await _count(User), await _count(Vacancy)
        assert not (await _run(function, **kwargs)).created
        assert (await _count(User), await _count(Vacancy)) == (users, vacancies)
    assert (await _run(seed.seed_cold)).created
    assert not (await _run(seed.seed_cold)).created


def test_production_is_refused_before_any_connection(monkeypatch, capsys):
    monkeypatch.setattr(settings, "environment", "production")
    for flag in ("--quickstart", "--live-set", "--cold"):
        assert seed.main([flag]) == 2
    assert "ENVIRONMENT=production" in capsys.readouterr().err


def test_every_live_label_names_a_real_opportunity_and_data_is_invented():
    keys = {opp.key for opp in seed.OPPS}
    assert len(keys) == 20 and len(seed.LIVE_STUDENTS) == len(seed.COLD_STUDENTS) == 10
    assert all(student.best in keys for student in seed.LIVE_STUDENTS)
    assert all(student.email.endswith("@fictional.example") for student in (*seed.LIVE_STUDENTS, *seed.COLD_STUDENTS, *seed.QS_STUDENTS))


def test_top_three_are_untied_with_at_most_one_hundred_and_ten_shown_matches():
    """SC-001 must test something: the order of the first three rows is decided by the formula, not by publish time."""
    rows = []
    for group in (seed.LIVE_STUDENTS, seed.COLD_STUDENTS):
        for student in group:
            matches = seed.shown_matches(student)
            percents = [value for value, _ in matches]
            assert len(matches) >= 10, student.slug
            assert len(set(percents[:3])) == 3, (student.slug, percents[:3])
            assert percents.count(100) <= 1, (student.slug, percents[:3])
            rank = [opp.key for _, opp in matches].index(student.best) + 1 if student.best else None
            rows.append((student.slug, rank, percents[:3]))
    print("\nstudent             best-fit rank  top-3 percents")
    for slug, rank, top in rows:
        print(f"{slug:<19} {rank if rank else '-':>13}  {top}")
    ranks = [rank for _, rank, _ in rows if rank]
    assert ranks and all(rank <= 3 for rank in ranks)
    assert 2 <= sum(rank > 1 for rank in ranks) <= 4  # the label is not always the formula's first row
