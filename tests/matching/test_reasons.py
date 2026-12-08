"""Exercise actual claims, payload preparation, and completion with a manual clock."""

import asyncio
import json
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

import httpx
import pytest
from sqlalchemy import delete, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.database import SessionMaker, async_engine
from src.matching.models import MatchReason, MatchRun
from src.matching.models import MatchReasonStatus as Status
from src.matching.models import MatchRunOutcome as Outcome
from src.matching.reasons import ReasonService
from src.profiles.models import StudentProfile
from src.student_skills.models import StudentSkill
from src.vacancies.models import ClosedBy, Vacancy, VacancyStatus
from tests.matching.test_matches_endpoint_smoke import _setup
from tests.matching.test_reasons_basic import DESCRIPTION, NOW, bridge_item


@dataclass
class Clock:
    now: datetime = NOW

    def __call__(self):
        return self.now

    def advance(self, **delta):
        self.now += timedelta(**delta)


@pytest.fixture
async def services():
    created = []

    def make(clock, provider):
        calls = []

        async def stand_in(request):
            body = json.loads(request.content)
            payload = json.loads(body["messages"][1]["content"])
            calls.append(payload)
            return await provider(payload)

        service = ReasonService(clock=clock, transport=httpx.MockTransport(stand_in), api_key="invented")
        created.append(service)
        return service, calls

    yield make
    for service in created:
        await service.shutdown()


@pytest.fixture
async def pair(db, student_with_profile, employer, make_vacancy):
    profile_id, vacancy = await _setup(db, student_with_profile, employer, make_vacancy)
    return profile_id, vacancy.id


def _success(payload, *, student_field="major"):
    source_id = next(record["source_id"] for record in payload["student"]["records"] if record["kind"] == "education")
    reasons = []
    for opportunity in payload["opportunities"]:
        item = bridge_item(opportunity["id"], source_id)
        item["bridge"]["evidence"]["student"]["field"] = student_field
        reasons.append(item)
    answer = {"reasons": reasons}
    return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})


async def _ready(payload):
    return _success(payload)


async def _failure(payload):
    return httpx.Response(503)


class BlockedProvider:
    def __init__(self):
        self.started = asyncio.Event()
        self.release = asyncio.Event()

    async def __call__(self, payload):
        self.started.set()
        await self.release.wait()
        return _success(payload)


async def _task_done(service):
    task, = service.tasks
    await asyncio.wait_for(task, timeout=5)


async def _runs(profile_id):
    async with SessionMaker() as db:
        return list(await db.scalars(select(MatchRun).where(MatchRun.profile_id == profile_id)
                                     .order_by(MatchRun.started_at)))


async def _reason(pair):
    async with SessionMaker() as db:
        return await db.get(MatchReason, pair)


async def _edit_profile(profile_id):
    async with SessionMaker.begin() as db:
        await db.execute(update(StudentProfile).where(StudentProfile.id == profile_id).values(
            about="I built a test library.", version=StudentProfile.version + 1,
        ))


async def _close_vacancy(vacancy_id):
    async with SessionMaker.begin() as db:
        await db.execute(update(Vacancy).where(Vacancy.id == vacancy_id).values(
            status=VacancyStatus.closed, closed_at=NOW, closed_by=ClosedBy.employer, version=Vacancy.version + 1,
        ))


def _pause_before_payload(service, monkeypatch):
    preparing, resume = asyncio.Event(), asyncio.Event()
    original = service._prepare

    async def gated(job):
        preparing.set()
        await resume.wait()
        return await original(job)

    monkeypatch.setattr(service, "_prepare", gated)
    return preparing, resume


def _assert_released(row, now):
    assert (row.status, row.attempts, row.retry_at) == (Status.failed, 0, now)
    assert row.run_id is row.reason is row.evidence is None


async def test_concurrent_reads_share_one_run(pair, services):
    profile_id, vacancy_id = pair
    provider = BlockedProvider()
    service, calls = services(Clock(), provider)
    reads = await asyncio.wait_for(asyncio.gather(
        service.read_and_admit(profile_id), service.read_and_admit(profile_id),
    ), timeout=5)
    assert [pending for _, pending in reads] == [True, True]
    assert [[p.opportunity.id for p in snapshot.pairs] for snapshot, _ in reads] == [[vacancy_id], [vacancy_id]]
    await asyncio.wait_for(provider.started.wait(), timeout=5)
    run, = await _runs(profile_id)
    assert run.finished_at is None
    row = await _reason(pair)
    assert row.status == Status.running and row.run_id == run.id
    assert len(calls) == 1
    provider.release.set()
    await _task_done(service)
    assert (await _reason(pair)).status == Status.ready


async def test_rolling_quota_allows_twelfth_and_keeps_its_claim_pending(pair, services):
    profile_id, vacancy_id = pair
    clock = Clock()
    markers = dict(vacancy_id=vacancy_id, profile_version=1, skills_version=1, vacancy_version=1)
    async with SessionMaker.begin() as db:
        # One exactly outside the rolling window and eleven within it.
        for hours_ago in range(13, 25):
            start = NOW - timedelta(hours=hours_ago)
            db.add(MatchRun(id=uuid.uuid4(), profile_id=profile_id, pairs=[markers], started_at=start,
                            deadline_at=start + timedelta(seconds=150), finished_at=start, outcome=Outcome.failed))

    provider = BlockedProvider()
    service, calls = services(clock, provider)
    assert (await service.read_and_admit(profile_id))[1] is True
    await asyncio.wait_for(provider.started.wait(), timeout=5)
    runs = await _runs(profile_id)
    current = [run for run in runs if run.started_at > NOW - timedelta(hours=24)]
    assert len(current) == 12 and current[-1].finished_at is None
    snapshot, pending = await service.read_and_admit(profile_id)
    assert snapshot.pairs[0].opportunity.match.reason is None and pending is True
    assert len(await _runs(profile_id)) == 13 and len(calls) == 1
    provider.release.set()
    await _task_done(service)

    # A changed pair needs work, but no thirteenth run fits in the window.
    await _edit_profile(profile_id)
    snapshot, pending = await service.read_and_admit(profile_id)
    assert snapshot.pairs[0].opportunity.match.reason is None and pending is False
    assert len(await _runs(profile_id)) == 13 and len(calls) == 1 and not service.tasks

    clock.advance(hours=1)
    assert (await service.read_and_admit(profile_id))[1] is True
    await _task_done(service)
    assert len(await _runs(profile_id)) == 14 and len(calls) == 2


async def test_full_capacity_admits_nothing_but_keeps_eligible_pair_pending(
    pair, db, make_user, make_student_profile, services,
):
    provider = BlockedProvider()
    service, calls = services(Clock(), provider)
    assert service.capacity == 4
    for index in range(service.capacity):
        profile = await make_student_profile(await make_user(email=f"capacity-{index}@fictional.example"))
        db.add(StudentSkill(profile_id=profile.id, name="Python", key="python", position=0))
        await db.commit()
        assert (await service.read_and_admit(profile.id))[1] is True
    assert len(service.tasks) == 4

    snapshot, pending = await service.read_and_admit(pair[0])
    assert snapshot.pairs[0].opportunity.id == pair[1] and pending is True
    assert await _runs(pair[0]) == [] and await _reason(pair) is None
    assert len(service.tasks) == 4
    provider.release.set()
    await asyncio.wait_for(asyncio.gather(*service.tasks), timeout=5)
    assert len(calls) == 4

    assert (await service.read_and_admit(pair[0]))[1] is True
    await _task_done(service)
    assert (await _reason(pair)).status == Status.ready


@pytest.mark.parametrize("change", ["profile_edit", "closure"])
async def test_change_between_claim_and_payload_releases_without_attempt(
    pair, services, monkeypatch, make_vacancy, employer, change,
):
    profile_id, vacancy_id = pair
    # Closure should remove only the closed role from the outgoing batch. Editing
    # the profile invalidates every claim, so that run must not contact the provider.
    second = None
    if change == "closure":
        second = (await make_vacancy(employer, description=DESCRIPTION, required=["Python"], status=VacancyStatus.open,
                                     closes_at=NOW + timedelta(days=1))).id
    clock = Clock()
    service, calls = services(clock, _ready)
    preparing, resume = _pause_before_payload(service, monkeypatch)
    assert (await service.read_and_admit(profile_id))[1] is True
    await asyncio.wait_for(preparing.wait(), timeout=5)
    assert (await _reason(pair)).status == Status.running
    clock.advance(seconds=1)
    if change == "profile_edit":
        await _edit_profile(profile_id)
    else:
        await _close_vacancy(vacancy_id)
    resume.set()
    await _task_done(service)

    _assert_released(await _reason(pair), clock.now)
    run, = await _runs(profile_id)
    assert (run.finished_at, run.outcome) == (clock.now, Outcome.written)
    if second is None:
        assert calls == []
    else:
        assert [[item["id"] for item in payload["opportunities"]] for payload in calls] == [[second]]
        assert (await _reason((profile_id, second))).status == Status.ready


async def test_profile_edit_during_call_releases_the_pair(pair, services):
    profile_id, vacancy_id = pair
    clock = Clock()
    provider = BlockedProvider()
    service, calls = services(clock, provider)
    assert (await service.read_and_admit(profile_id))[1] is True
    await asyncio.wait_for(provider.started.wait(), timeout=5)
    assert calls[0]["opportunities"][0]["id"] == vacancy_id
    await asyncio.wait_for(_edit_profile(profile_id), timeout=5)
    clock.advance(seconds=1)
    provider.release.set()
    await _task_done(service)
    _assert_released(await _reason(pair), clock.now)
    run, = await _runs(profile_id)
    assert (run.finished_at, run.outcome) == (clock.now, Outcome.written)


def _assert_swept(row, now):
    assert (row.status, row.attempts, row.retry_at) == (Status.failed, 1, now + timedelta(minutes=2))
    assert row.written_at == now and row.run_id is row.reason is row.evidence is None


async def test_late_provider_answer_cannot_write_after_sweep(pair, services):
    clock = Clock()
    provider = BlockedProvider()
    service, calls = services(clock, provider)
    assert (await service.read_and_admit(pair[0]))[1] is True
    await asyncio.wait_for(provider.started.wait(), timeout=5)
    clock.advance(seconds=150)
    swept_at = clock.now
    sweeper, retry_calls = services(clock, _failure)
    assert (await sweeper.read_and_admit(pair[0]))[1] is False
    _assert_swept(await _reason(pair), swept_at)

    clock.advance(seconds=1)
    provider.release.set()
    await _task_done(service)
    _assert_swept(await _reason(pair), swept_at)
    run, = await _runs(pair[0])
    assert (run.finished_at, run.outcome) == (swept_at, Outcome.timed_out)
    assert len(calls) == 1 and retry_calls == []


async def test_task_delayed_until_after_sweep_does_not_call_provider(pair, services, monkeypatch):
    clock = Clock()
    delayed, calls = services(clock, _ready)
    preparing, resume = _pause_before_payload(delayed, monkeypatch)
    assert (await delayed.read_and_admit(pair[0]))[1] is True
    await asyncio.wait_for(preparing.wait(), timeout=5)
    clock.advance(seconds=151)
    sweeper, sweep_calls = services(clock, _failure)
    assert (await sweeper.read_and_admit(pair[0]))[1] is False
    swept_at = clock.now
    clock.advance(seconds=1)
    resume.set()
    await _task_done(delayed)

    _assert_swept(await _reason(pair), swept_at)
    run, = await _runs(pair[0])
    assert (run.finished_at, run.outcome) == (swept_at, Outcome.timed_out)
    assert calls == sweep_calls == []


async def test_restart_sweep_counts_one_attempt_for_each_claimed_pair(
    pair, services, monkeypatch, employer, make_vacancy,
):
    clock = Clock()
    other = (await make_vacancy(employer, status=VacancyStatus.open, required=["Python"],
                                closes_at=NOW + timedelta(days=1))).id
    pairs = [pair, (pair[0], other)]
    before_restart, calls = services(clock, _ready)
    preparing, _ = _pause_before_payload(before_restart, monkeypatch)
    assert (await before_restart.read_and_admit(pair[0]))[1] is True
    await asyncio.wait_for(preparing.wait(), timeout=5)
    for claimed in pairs:
        assert (await _reason(claimed)).status == Status.running
    await before_restart.shutdown()

    clock.advance(seconds=150)
    swept_at = clock.now
    restarted, after_calls = services(clock, _ready)
    assert (await restarted.read_and_admit(pair[0]))[1] is False
    clock.advance(seconds=1)
    assert (await restarted.read_and_admit(pair[0]))[1] is False
    for claimed in pairs:
        _assert_swept(await _reason(claimed), swept_at)
    run, = await _runs(pair[0])
    assert (run.finished_at, run.outcome) == (swept_at, Outcome.timed_out)
    assert {claim["vacancy_id"] for claim in run.pairs} == {pair[1], other}
    assert calls == after_calls == []


async def test_failure_backoff_exhaustion_and_first_claim_after_edit(pair, services, monkeypatch):
    clock = Clock()
    service, calls = services(clock, _failure)
    for attempt, backoff in [(1, 2), (2, 4), (3, None)]:
        assert (await service.read_and_admit(pair[0]))[1] is True
        await _task_done(service)
        row = await _reason(pair)
        assert row.attempts == attempt
        assert row.run_id is row.reason is row.evidence is None
        assert len(calls) == attempt
        if backoff is None:
            assert (row.status, row.retry_at) == (Status.unavailable, None)
        else:
            assert (row.status, row.retry_at) == (Status.failed, clock.now + timedelta(minutes=backoff))
            assert (await service.read_and_admit(pair[0]))[1] is False
            if backoff == 4:  # Still not pending at the end of the client's three-minute window.
                clock.advance(minutes=3)
                assert (await service.read_and_admit(pair[0]))[1] is False
                assert len(await _runs(pair[0])) == 2
            clock.now = row.retry_at - timedelta(seconds=1)
            assert (await service.read_and_admit(pair[0]))[1] is False
            assert len(await _runs(pair[0])) == attempt
            clock.advance(seconds=1)

    clock.advance(hours=1)
    assert (await service.read_and_admit(pair[0]))[1] is False
    assert len(await _runs(pair[0])) == 3 and len(calls) == 3
    assert [run.outcome for run in await _runs(pair[0])] == [Outcome.failed] * 3

    await _edit_profile(pair[0])
    preparing, resume = _pause_before_payload(service, monkeypatch)
    assert (await service.read_and_admit(pair[0]))[1] is True
    await asyncio.wait_for(preparing.wait(), timeout=5)
    row = await _reason(pair)
    assert (row.status, row.attempts, row.profile_version, row.retry_at) == (Status.running, 0, 2, None)
    assert row.run_id == (await _runs(pair[0]))[-1].id
    resume.set()
    await _task_done(service)
    row = await _reason(pair)
    assert (row.status, row.attempts, row.retry_at) == (Status.failed, 1, clock.now + timedelta(minutes=2))
    assert len(calls) == 4


async def test_ungrounded_sentence_immediately_becomes_unavailable(pair, services):
    async def ungrounded(payload):
        return _success(payload, student_field="nonexistent")

    clock = Clock()
    service, calls = services(clock, ungrounded)
    assert (await service.read_and_admit(pair[0]))[1] is True
    await _task_done(service)
    row = await _reason(pair)
    assert (row.status, row.attempts, row.retry_at) == (Status.unavailable, 0, None)
    assert row.run_id is row.reason is row.evidence is None
    clock.advance(hours=1)
    snapshot, pending = await service.read_and_admit(pair[0])
    assert snapshot.pairs[0].opportunity.match.reason is None and pending is False
    assert len(await _runs(pair[0])) == len(calls) == 1


@pytest.mark.parametrize("inactive", [False, True])
async def test_vacancy_deleted_before_worker_lock_does_not_rollback_other_results(
    pair, services, employer, make_vacancy, monkeypatch, inactive,
):
    profile_id, doomed = pair
    survivor = (await make_vacancy(employer, description=DESCRIPTION, required=["Python"], status=VacancyStatus.open,
                                   closes_at=NOW + timedelta(days=1))).id
    provider = BlockedProvider()
    clock = Clock()
    service, _ = services(clock, provider)
    assert (await service.read_and_admit(profile_id))[1] is True
    await asyncio.wait_for(provider.started.wait(), timeout=5)
    if inactive:
        await _close_vacancy(doomed)

    before_lock, resume = asyncio.Event(), asyncio.Event()
    scalars = AsyncSession.scalars

    async def pause_before_vacancy_locks(db, statement, *args, **kwargs):
        sql = str(statement.compile(dialect=async_engine.sync_engine.dialect))
        if "FROM vacancies" in sql and "FOR SHARE" in sql:
            before_lock.set()
            await resume.wait()
        return await scalars(db, statement, *args, **kwargs)

    monkeypatch.setattr(AsyncSession, "scalars", pause_before_vacancy_locks)
    provider.release.set()
    try:
        await asyncio.wait_for(before_lock.wait(), timeout=5)
        async with asyncio.timeout(5), SessionMaker.begin() as db:
            await db.execute(delete(Vacancy).where(Vacancy.id == doomed))
    finally:
        resume.set()
    await _task_done(service)
    assert await _reason((profile_id, doomed)) is None
    remaining = await _reason((profile_id, survivor))
    assert remaining.status == Status.ready and remaining.run_id is None
    run, = await _runs(profile_id)
    assert (run.finished_at, run.outcome) == (clock.now, Outcome.written)
