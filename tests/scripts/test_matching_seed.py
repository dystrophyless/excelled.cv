import json
from contextlib import asynccontextmanager
from datetime import UTC, date, datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from pypdfium2 import PdfDocument
from sqlalchemy import func, select
from sqlalchemy.orm import undefer

from src import database
from src.candidates.repository import VacancyNotFound, read_candidate, read_candidates
from src.catalog.enums import DEGREE_MAX_YEAR, City
from src.config import settings
from src.cv.models import StudentCv
from src.database import SessionMaker
from src.matching.repository import read_matches
from src.matching.score import score
from src.opportunities.read_model import active
from src.profiles.models import CompanyProfile, StudentLanguage, StudentProfile, StudentProject
from src.scripts import matching_seed as seed
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill
from src.users.models import User, UserRole
from src.vacancies.models import ClosedBy, SkillKind, Vacancy, VacancySkill, VacancyStatus
from src.vacancies.repository import load_skill_rows

QUICKSTART = Path(__file__).resolve().parents[2] / "specs" / "010-opportunity-matching" / "quickstart.md"


async def _run(function, *args, **kwargs):
    async with SessionMaker.begin() as db:
        return await function(db, *args, **kwargs)


async def _count(model, *where):
    async with SessionMaker() as db:
        return await db.scalar(select(func.count()).select_from(model).where(*where))


def _candidate_email(slug):
    return f"{slug}@{seed.CANDIDATES_DOMAIN}"


async def test_candidates_seed_counts_and_is_idempotent(make_user):
    outsider = await make_user(email=f"unrelated@not-{seed.CANDIDATES_DOMAIN}")
    first = await _run(seed.seed_candidates)
    result = await _run(seed.seed_candidates)
    assert (len(result.employers), len(result.opportunities), len(result.students)) == (2, 16, 40)
    assert first.students.keys() == result.students.keys()
    assert first.opportunities.keys() == result.opportunities.keys()
    assert set(first.students.values()).isdisjoint(result.students.values())
    assert await _count(User, User.role == UserRole.employer) == 2
    assert await _count(User) == 43 and await _count(User, User.id == outsider.id) == 1
    assert await _count(CompanyProfile) == 2
    assert await _count(Vacancy) == 16
    assert await _count(StudentProfile) == 40

    async with SessionMaker() as db:
        rows = (await db.scalars(select(Vacancy))).all()
        vacancies = {v.id: v for v in rows}
        catalogue = await load_skill_rows(db, list(vacancies))
        profiles = {p.id: p for p in (await db.scalars(select(StudentProfile))).all()}
        projects = (await db.scalars(select(StudentProject))).all()
        languages = (await db.scalars(select(StudentLanguage))).all()
        cvs = (await db.scalars(select(StudentCv).options(undefer(StudentCv.content)))).all()

    primary_owner, second_owner = result.employers
    assert sum(v.employer_id == primary_owner for v in rows) == 15
    other = vacancies[result.opportunities["other-owner"]]
    assert other.employer_id == second_owner and other.status == VacancyStatus.open
    for posting in seed.POSTINGS:
        job = vacancies[result.opportunities[posting.key]]
        assert job.status == VacancyStatus.open and job.employer_id == primary_owner
        assert job.city in {City.almaty, City.astana} and job.apply_by > date(2026, 12, 31)
        assert 120 <= len(job.description.split()) <= 250
        for kind, names in ((SkillKind.required, posting.required), (SkillKind.nice, posting.nice)):
            assert names and {key for key, _, k in catalogue[job.id] if k == kind} == {skill_key(n) for n in names}
    for stage in ("paused", "draft", "closed"):
        assert vacancies[result.opportunities[stage]].status == VacancyStatus(stage)
    assert vacancies[result.opportunities["closed"]].closed_by == ClosedBy.employer
    assert result.opportunities["legacy-empty"] not in catalogue
    assert {kind for _, _, kind in catalogue[result.opportunities["legacy-optional"]]} == {SkillKind.nice}

    assert {cv.profile_id for cv in cvs} == set(profiles) - {result.students[_candidate_email("no-cv")]}
    for cv in cvs:
        assert cv.file_name.endswith(".pdf") and cv.size_bytes == len(cv.content) < 2048
        with PdfDocument(cv.content) as pdf:
            assert len(pdf) == 1
            assert profiles[cv.profile_id].full_name in pdf[0].get_textpage().get_text_bounded()
    for profile in profiles.values():
        assert profile.university and profile.major and 0 < profile.gpa <= 4
        assert profile.graduated == (profile.study_year is None)
        if profile.study_year is not None:
            assert 1 <= profile.study_year <= DEGREE_MAX_YEAR[profile.degree]
        assert 3 <= profile.about.count(".") <= 6
        own_projects = [p for p in projects if p.profile_id == profile.id]
        assert 2 <= len(own_projects) <= 3 and all(p.description and p.url for p in own_projects)
        assert sum(lang.profile_id == profile.id for lang in languages) >= 2
    assert {p.id for p in profiles.values() if not p.visible_to_employers} == {result.students[_candidate_email("hidden")]}
    assert {p.id for p in profiles.values() if p.visibility_told_at is None} == {
        result.students[_candidate_email(slug)] for slug in ("untold-ok", "untold-hide")
    }
    assert profiles[result.students[_candidate_email("hidden")]].visibility_changed_at is not None
    assert profiles[result.students[_candidate_email("tie-arman")]].updated_at == (
        profiles[result.students[_candidate_email("tie-kamila")]].updated_at
    )


async def test_candidates_seed_quickstart_edges_and_best_fit(client, capsys):
    result = await _run(seed.seed_candidates)
    employer, other = result.employers
    analyst = result.opportunities["analyst"]
    now = datetime.now(UTC)
    student_ids = {email.split("@")[0]: profile_id for email, profile_id in result.students.items()}

    async with SessionMaker() as db:
        skills = (await load_skill_rows(db, [analyst]))[analyst]
        vacancy = await db.get(Vacancy, analyst)
        saved_skills = (await db.scalars(select(StudentSkill))).all()
        fields = dict((await db.execute(select(StudentProfile.id, StudentProfile.looking_for_fields))).tuples().all())
    keys = {pid: [s.key for s in saved_skills if s.profile_id == pid] for pid in fields}
    scores = {slug: score(keys[pid], fields[pid], skills, vacancy.field).percent for slug, pid in student_ids.items()}
    assert {slug for slug, percent in scores.items() if percent == 24} == {"fit-24"}
    assert {slug for slug, percent in scores.items() if percent == 25} == {"fit-25"}
    assert [pid for pid, saved in keys.items() if not saved] == [student_ids["no-skills"]]

    first = await read_candidates(employer, analyst, now, after=None, limit=20)
    assert first.next_key is not None
    second = await read_candidates(employer, analyst, now, after=first.next_key, limit=20)
    assert first.total == second.total == 26 and len(first.items) == 20 and not second.next_key
    ranked = first.items + second.items
    ids = {item.profile_id for item in ranked}
    assert len(ids) == len(ranked) == 26
    assert ranked[19].profile_id == student_ids["tie-arman"] and ranked[20].profile_id == student_ids["tie-kamila"]
    assert ranked[19].match.percent == ranked[20].match.percent == 38
    assert ranked[-1].profile_id == student_ids["fit-25"] and ranked[-1].match.percent == 25
    assert all(scores[slug] >= 25 for slug in ("hidden", "untold-ok", "untold-hide"))
    for excluded in ("fit-24", "hidden", "untold-ok", "untold-hide", "no-skills"):
        assert student_ids[excluded] not in ids
        assert await read_candidate(employer, analyst, student_ids[excluded], now, with_cv_bytes=False) is None
    for key in ("paused", "draft", "closed", "legacy-empty", "legacy-optional"):
        page = await read_candidates(employer, result.opportunities[key], now, after=None, limit=3)
        if key == "legacy-optional":
            assert page.state == "candidates" and page.items and all(not item.match.required.have for item in page.items)
        else:
            assert page.state == ("not_enough_data" if key == "legacy-empty" else "not_open")
            assert not page.items
    with pytest.raises(VacancyNotFound):
        await read_candidates(other, analyst, now, after=None, limit=3)

    signed_in = await client.post("/api/auth/token", data={
        "username": seed.CANDIDATE_EMPLOYERS[0].email, "password": seed.SEED_PASSWORD,
    })
    assert signed_in.status_code == 200 and signed_in.json()["account"]["has_profile"]
    base = f"/api/company/vacancies/{analyst}/candidates"
    no_cv = f"{base}/{student_ids['no-cv']}"
    detail = await client.get(no_cv)
    assert detail.status_code == 200 and detail.json()["cv"] is None
    assert (await client.get(f"{no_cv}/cv")).status_code == 404
    contacts = (await client.get(f"{base}/{student_ids['fit-25']}")).json()
    assert contacts["email"] == _candidate_email("fit-25") and not any(contacts["contacts"].values())
    cv = await client.get(f"{base}/{student_ids['aruzhan-imer']}/cv")
    assert cv.status_code == 200 and cv.content.startswith(b"%PDF-") and "Aruzhan_Imer_CV.pdf" in cv.headers["Content-Disposition"]

    reference = json.loads(seed.BEST_FIT_PATH.read_text(encoding="utf-8"))
    assert [label["title"] for label in reference["opportunities"]] == [post.title for post in seed.POSTINGS]
    total = await seed.check_best_fit()
    report = capsys.readouterr().out.splitlines()
    assert 8 <= total <= 10 and report[-1] == f"{total} of 10 best-fit students in the top 3"
    assert len(report) == 11 and all(": yes " in line or ": no " in line for line in report[:-1])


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
    for flag in ("--quickstart", "--live-set", "--cold", "--candidates", "--check-best-fit"):
        assert seed.main([flag]) == 2
    assert "ENVIRONMENT=production" in capsys.readouterr().err


@pytest.mark.parametrize("flag", ("--quickstart", "--live-set", "--cold", "--candidates"))
def test_development_refuses_disallowed_connected_database(flag, monkeypatch, capsys):
    monkeypatch.setattr(settings, "environment", "development")
    info = SimpleNamespace(host="localhost", hostaddr="127.0.0.1")
    connection = SimpleNamespace(
        scalar=AsyncMock(return_value="novio"),
        get_raw_connection=AsyncMock(return_value=SimpleNamespace(driver_connection=SimpleNamespace(info=info))),
    )

    @asynccontextmanager
    async def begin():
        # The configured URL still points at novio_test. Only the live result is disallowed.
        # No methods other than the guard's connection check are available on this session.
        yield SimpleNamespace(connection=AsyncMock(return_value=connection))

    monkeypatch.setattr(SessionMaker, "begin", begin)
    monkeypatch.setattr(database, "async_engine", SimpleNamespace(dispose=AsyncMock()))
    assert seed.main([flag]) != 0
    statement, = connection.scalar.await_args.args
    assert str(statement) == "SELECT current_database()"
    assert "Use an isolated local database such as novio_qs011." in capsys.readouterr().err


async def test_seed_target_allows_live_novio_test(db):
    await seed._require_seed_target(db)


@pytest.mark.parametrize("name, host, hostaddr, allowed", [
    ("novio_dev011", "localhost", "127.0.0.1", True),
    ("novio_qs011", "::1", "::1", True),
    ("novio", "localhost", "127.0.0.1", False),
    ("production_db", "localhost", "127.0.0.1", False),
    ("novio_dev011", "db.example.test", "192.0.2.5", False),
    ("novio_test", "localhost", "192.0.2.5", False),
    ("novio_qs011", "db.example.test", "192.0.2.5", False),
])
async def test_seed_target_requires_an_allowed_name_and_loopback_host(name, host, hostaddr, allowed):
    info = SimpleNamespace(host=host, hostaddr=hostaddr)
    connection = SimpleNamespace(
        scalar=AsyncMock(return_value=name),
        get_raw_connection=AsyncMock(return_value=SimpleNamespace(driver_connection=SimpleNamespace(info=info))),
    )
    session = SimpleNamespace(connection=AsyncMock(return_value=connection))
    if allowed:
        await seed._require_seed_target(session)
    else:
        with pytest.raises(RuntimeError, match="Refusing to seed"):
            await seed._require_seed_target(session)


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
