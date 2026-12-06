"""T011: analysis API behaviour with an injected transport and a controllable clock."""

import asyncio
import json
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
import pytest
from sqlalchemy import delete, func, select

from src.users.models import User
from src.cv.models import StudentCv
from src.profiles.dependencies import student_profile_id
from src.profiles.models import StudentProfile
from src.skills.models import Skill
from src.student_skills.analysis import _DEADLINE
from src.student_skills.models import (
    CvAnalysis,
    StudentSkill,
    StudentSkillState,
    StudentSkillSuggestion,
)
from src.student_skills.models import CvAnalysisOutcome as Outcome
from tests.cv.helpers import CV_URL, name_header, pdf_bytes
from tests.student_skills.test_repository import NOW, analysis
from tests.student_skills.test_skill_endpoints import (  # noqa: F401  (fixtures are reused)
    _Stream,
    cv_id,
    error,
    found_response,
    runner,
    start,
    state,
)

FIXTURES = Path(__file__).with_name("fixtures")


async def settle(service):
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)


def answer(*names: str) -> httpx.Response:
    content = json.dumps({"entities": [{"text": name} for name in names]})
    body = json.dumps({"choices": [{"message": {"content": content}}]}).encode()
    return httpx.Response(200, stream=_Stream(body))


def fixture_response(name: str, status: int) -> httpx.Response:
    return httpx.Response(status, stream=_Stream((FIXTURES / name).read_bytes()))


def plain(status: int) -> httpx.Response:
    return httpx.Response(status, stream=_Stream(b"{}"))


async def no_check(_):
    return None


async def run_once(client, account, cv_id, service):
    response = await start(client, account, cv_id)
    assert response.status_code == 202
    await settle(service)
    return await state(client, account)


@pytest.fixture
def service(runner):  # noqa: F811
    svc, _ = runner
    svc.checker = no_check
    return svc


@pytest.mark.parametrize(("make", "outcome"), [
    (lambda: found_response(), "found"),
    (lambda: fixture_response("empty.json", 200), "nothing_found"),
    (lambda: fixture_response("wrong_shape.json", 200), "failed"),
    (lambda: fixture_response("password.json", 422), "protected"),
    (lambda: fixture_response("other_422.json", 422), "failed"),
    (lambda: plain(401), "unavailable"),
    (lambda: plain(402), "unavailable"),
    (lambda: plain(403), "unavailable"),
    (lambda: plain(404), "unavailable"),
    (lambda: plain(500), "failed"),
    (lambda: plain(429), "failed"),
])
async def test_service_answers_map_to_outcomes(client, student_with_profile, cv_id, service, make, outcome):
    service.transport = httpx.MockTransport(lambda _: make())
    current = await run_once(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == outcome
    assert current["analysis"]["running"] is None


@pytest.mark.parametrize("outcome", [Outcome.protected, Outcome.unreadable, Outcome.too_long])
async def test_failed_check_is_not_sent_and_not_counted(client, student_with_profile, cv_id, service, outcome, db):
    calls = []

    async def check(_):
        return outcome

    service.checker = check
    service.transport = httpx.MockTransport(lambda r: calls.append(r) or found_response())
    current = await run_once(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == outcome.value
    assert current["analysis"]["remaining"] == 5 and not calls
    job = (await db.scalars(select(CvAnalysis))).one()
    assert job.sent_at is None


async def test_post_refuses_unknown_cv_and_a_second_start(client, student_with_profile, cv_id, service):
    error(await start(client, student_with_profile, str(uuid.uuid4())), 409, "cv_changed")
    gate = asyncio.Event()

    async def hold(_):
        await gate.wait()

    service.checker = hold
    assert (await start(client, student_with_profile, cv_id)).status_code == 202
    detail = error(await start(client, student_with_profile, cv_id), 409, "analysis_running")
    assert detail["state"]["analysis"]["running"] is not None
    gate.set()
    await settle(service)


async def replace(client, account, old_id):
    return await client.put(f"{CV_URL}/{old_id}", content=pdf_bytes(1000),
                            headers={**account.headers, **name_header("new.pdf")})


async def test_cv_replaced_before_dispatch_is_not_sent(client, student_with_profile, cv_id, service):
    service.clock = lambda: datetime.now(UTC)  # `last` compares with the CV's database upload time
    checked, release, calls = asyncio.Event(), asyncio.Event(), []

    async def paused(_):
        checked.set()
        await release.wait()

    service.checker = paused
    service.transport = httpx.MockTransport(lambda r: calls.append(r) or found_response())
    assert (await start(client, student_with_profile, cv_id)).status_code == 202
    await asyncio.wait_for(checked.wait(), timeout=5)
    assert (await replace(client, student_with_profile, cv_id)).status_code == 200
    release.set()
    await settle(service)
    current = await state(client, student_with_profile)
    assert current["analysis"]["last"]["outcome"] == "cv_changed"
    assert current["analysis"]["remaining"] == 5 and not calls and current["suggestions"] == []


async def test_profile_deleted_before_dispatch_is_not_sent(client, student_with_profile, cv_id, service, db):
    checked, release, calls = asyncio.Event(), asyncio.Event(), []

    async def paused(_):
        checked.set()
        await release.wait()

    service.checker = paused
    service.transport = httpx.MockTransport(lambda r: calls.append(r) or found_response())
    assert (await start(client, student_with_profile, cv_id)).status_code == 202
    await asyncio.wait_for(checked.wait(), timeout=5)
    await db.execute(delete(StudentProfile).where(StudentProfile.user_id == student_with_profile.id))
    await db.commit()
    release.set()
    await settle(service)
    assert not calls
    for model in (CvAnalysis, StudentSkillSuggestion, StudentSkill, StudentCv):
        assert await db.scalar(select(func.count()).select_from(model)) == 0


async def test_cv_replaced_during_call_keeps_nothing(client, student_with_profile, cv_id, service):
    service.clock = lambda: datetime.now(UTC)  # `last` compares with the CV's database upload time
    account = student_with_profile

    async def handler(_):
        assert (await replace(client, account, cv_id)).status_code == 200
        return found_response()

    service.transport = httpx.MockTransport(handler)
    current = await run_once(client, account, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == "cv_changed"
    assert current["suggestions"] == []


async def test_late_finish_after_a_new_start_is_discarded(client, student_with_profile, cv_id, service, runner, db):
    _, clock = runner
    account = student_with_profile
    release, first = asyncio.Event(), []

    async def handler(_):
        if not first:
            first.append(1)
            await release.wait()
            return answer("Python")
        return answer("Rust")

    service.transport = httpx.MockTransport(handler)
    old = (await start(client, account, cv_id)).json()["analysis"]["running"]["id"]
    for _ in range(500):
        if first:
            break
        await asyncio.sleep(0.01)
    assert first
    clock.now += _DEADLINE + timedelta(seconds=1)
    assert (await start(client, account, cv_id)).status_code == 202
    release.set()
    await settle(service)
    current = await state(client, account)
    assert current["suggestions"] == ["Rust"]
    assert current["analysis"]["last"]["id"] != old
    retired = await db.get(CvAnalysis, uuid.UUID(old))
    assert retired.outcome == Outcome.failed and retired.finished_at == retired.deadline_at


async def test_expired_row_is_failed_for_get_and_retired_by_post(client, student_with_profile, cv_id, service, runner, db):
    _, clock = runner
    account = student_with_profile
    profile_id = await student_profile_id(db, account.user.id)
    # Restart recovery: a row left unfinished with no task behind it.
    row = analysis(profile_id, uuid.UUID(cv_id), NOW - timedelta(seconds=10), sent_at=NOW - timedelta(seconds=5))
    db.add(row)
    await db.commit()
    reported = (await state(client, account))["analysis"]
    assert reported["running"]["id"] == str(row.id) and reported["last"] is None
    error(await start(client, account, cv_id), 409, "analysis_running")

    clock.now = row.started_at + _DEADLINE  # exactly at the deadline
    expired = (await state(client, account))["analysis"]
    assert expired["running"] is None
    assert expired["last"]["id"] == str(row.id) and expired["last"]["outcome"] == "failed"
    await db.refresh(row)
    assert row.finished_at is None  # GET only reports

    service.transport = httpx.MockTransport(lambda _: plain(500))
    assert (await start(client, account, cv_id)).status_code == 202
    await settle(service)
    await db.refresh(row)
    assert row.outcome == Outcome.failed and row.finished_at == row.deadline_at


async def test_two_starts_at_once_make_one_analysis(client, student_with_profile, cv_id, service, db):
    gate = asyncio.Event()

    async def hold(_):
        await gate.wait()

    service.checker = hold
    first, second = await asyncio.gather(start(client, student_with_profile, cv_id),
                                         start(client, student_with_profile, cv_id))
    assert sorted([first.status_code, second.status_code]) == [202, 409]
    assert await db.scalar(select(func.count()).select_from(CvAnalysis)) == 1
    gate.set()
    await settle(service)


async def seed_claims(db, account, cv_id, sent_times):
    profile_id = await student_profile_id(db, account.user.id)
    for sent in sent_times:
        db.add(analysis(profile_id, uuid.UUID(cv_id), sent, finished_at=sent,
                        sent_at=sent, outcome=Outcome.found))
    await db.commit()


async def test_limit_window_edges_and_resets_at(client, student_with_profile, cv_id, service, runner, db):
    _, clock = runner
    account = student_with_profile
    oldest = NOW - timedelta(hours=24) + timedelta(seconds=1)
    await seed_claims(db, account, cv_id, [oldest] + [NOW - timedelta(hours=h) for h in (1, 2, 3, 4)])
    detail = error(await start(client, account, cv_id), 429, "analysis_limit")
    assert detail["resets_at"] == (NOW + timedelta(seconds=1)).isoformat().replace("+00:00", "Z")
    assert detail["state"]["analysis"]["remaining"] == 0
    clock.now = NOW + timedelta(seconds=1)  # the oldest claim is now exactly 24 h old
    service.transport = httpx.MockTransport(lambda _: found_response())
    assert (await start(client, account, cv_id)).status_code == 202
    await settle(service)


async def test_four_claims_inside_the_window_leave_one(client, student_with_profile, cv_id, service, db):
    await seed_claims(db, student_with_profile, cv_id, [NOW - timedelta(hours=h) for h in (1, 2, 3, 4)])
    service.transport = httpx.MockTransport(lambda _: found_response())
    assert (await state(client, student_with_profile))["analysis"]["remaining"] == 1
    assert (await start(client, student_with_profile, cv_id)).status_code == 202
    await settle(service)
    after = await state(client, student_with_profile)
    assert after["analysis"]["remaining"] == 0 and after["analysis"]["resets_at"] is not None


async def test_connect_error_is_not_counted_but_timeout_is(client, student_with_profile, cv_id, service):
    def refuse(request):
        raise httpx.ConnectError("refused", request=request)

    def slow(request):
        raise httpx.ReadTimeout("slow", request=request)

    service.transport = httpx.MockTransport(refuse)
    current = await run_once(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == "failed" and current["analysis"]["remaining"] == 5
    service.transport = httpx.MockTransport(slow)
    current = await run_once(client, student_with_profile, cv_id, service)
    assert current["analysis"]["last"]["outcome"] == "failed" and current["analysis"]["remaining"] == 4


async def test_failed_analysis_keeps_suggestions_and_empty_entities_clear_them(
    client, student_with_profile, cv_id, service, runner
):
    _, clock = runner
    account = student_with_profile
    service.transport = httpx.MockTransport(lambda _: answer("Python", "SQL"))
    first = await run_once(client, account, cv_id, service)
    assert first["suggestions"] == ["Python", "SQL"] and first["suggestions_version"] == 2

    clock.now += timedelta(minutes=5)  # "last" is ordered by finish time
    service.transport = httpx.MockTransport(lambda _: plain(500))
    failed = await run_once(client, account, cv_id, service)
    assert failed["analysis"]["last"]["outcome"] == "failed"
    assert failed["suggestions"] == ["Python", "SQL"] and failed["suggestions_version"] == 2

    clock.now += timedelta(minutes=5)
    service.transport = httpx.MockTransport(lambda _: fixture_response("empty.json", 200))
    empty = await run_once(client, account, cv_id, service)
    assert empty["analysis"]["last"]["outcome"] == "nothing_found"
    assert empty["suggestions"] == [] and empty["suggestions_version"] == 3


async def test_removing_profile_or_account_removes_skills_data(
    client, student_with_profile, cv_id, service, db, make_user, make_student_profile
):
    account = student_with_profile
    service.transport = httpx.MockTransport(lambda _: answer("Python"))
    await run_once(client, account, cv_id, service)
    profile_id = await student_profile_id(db, account.user.id)
    db.add_all([Skill(key="shared", name="Shared"),
                StudentSkill(profile_id=profile_id, key="own", name="Own", position=0)])
    await db.commit()
    shared_before = await db.scalar(select(func.count()).select_from(Skill))
    models = (CvAnalysis, StudentSkillSuggestion, StudentSkill, StudentSkillState)
    assert await db.scalar(select(func.count()).select_from(CvAnalysis)) == 1

    await db.execute(delete(StudentProfile).where(StudentProfile.id == profile_id))
    await db.commit()
    for model in models:
        assert await db.scalar(select(func.count()).select_from(model)) == 0
    assert await db.scalar(select(func.count()).select_from(Skill)) == shared_before

    other = await make_student_profile(await make_user("second@sdu.edu.kz"))
    db.add_all([StudentSkill(profile_id=other.id, key="own", name="Own", position=0),
                CvAnalysis(id=uuid.uuid4(), profile_id=other.id, cv_id=uuid.uuid4(), started_at=NOW,
                           deadline_at=NOW + _DEADLINE, finished_at=NOW, outcome=Outcome.failed)])
    await db.commit()
    await db.execute(delete(User).where(User.id == other.user_id))
    await db.commit()
    for model in models:
        assert await db.scalar(select(func.count()).select_from(model)) == 0
    assert await db.scalar(select(func.count()).select_from(Skill)) == shared_before
