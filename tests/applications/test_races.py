"""Forced transaction orders for US1, through the HTTP handlers."""

import asyncio
from contextlib import asynccontextmanager
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from src.applications.models import Application, ApplicationCv, ApplicationEmail, ApplicationStage
from src.database import SessionMaker, async_engine
from src.vacancies import deadlines
from src.vacancies.models import Vacancy
from tests.applications.conftest import (
    VACANCIES, assert_empty, assert_original_copy, change_application, send_for_tracking,
)

TIMEOUT = 10
_request_tag: ContextVar[str | None] = ContextVar("request_tag", default=None)


@asynccontextmanager
async def _pause_at(monkeypatch, operation, predicate, *, after=False, name="apply-under-test"):
    """Pause a named HTTP request immediately before/after its SQL or rollback."""
    reached, release = asyncio.Event(), asyncio.Event()
    method = getattr(AsyncSession, operation)
    pid = None

    async def intercepted(db, *args, **kwargs):
        nonlocal pid
        if _request_tag.get() != name or not predicate(*args, **kwargs):
            return await method(db, *args, **kwargs)
        result = await method(db, *args, **kwargs) if after else None
        if operation != "rollback":
            pid = await db.scalar(text("SELECT pg_backend_pid()"))
        if not reached.is_set():
            reached.set()
            await asyncio.wait_for(release.wait(), TIMEOUT)
        return result if after else await method(db, *args, **kwargs)

    async def wait_for_pause(task):
        waiter = asyncio.create_task(reached.wait())
        try:
            done, _ = await asyncio.wait({task, waiter}, timeout=TIMEOUT, return_when=asyncio.FIRST_COMPLETED)
            if task in done:
                response = await task
                pytest.fail(f"Request ended with {response.status_code} before reaching its SQL pause")
            assert waiter in done, "Request did not reach its SQL pause"
            return pid
        finally:
            waiter.cancel()
            await asyncio.gather(waiter, return_exceptions=True)

    with monkeypatch.context() as patch:
        patch.setattr(AsyncSession, operation, intercepted)
        try:
            yield wait_for_pause, release
        finally:
            release.set()


def _sql_has(*fragments):
    def matches(statement, *args, **kwargs):
        query = str(statement.compile(dialect=async_engine.sync_engine.dialect))
        return all(fragment in query for fragment in fragments)

    return matches


@asynccontextmanager
async def _running(coroutine, *, name="apply-under-test"):
    async def tagged():
        token = _request_tag.set(name)
        try:
            return await coroutine
        finally:
            _request_tag.reset(token)

    task = asyncio.create_task(tagged(), name=name)
    try:
        yield task
    finally:
        if not task.done():
            task.cancel()
        await asyncio.gather(task, return_exceptions=True)


async def _wait_for_blocked(pid, blocker):
    async with async_engine.connect() as connection, asyncio.timeout(TIMEOUT):
        while blocker not in await connection.scalar(text("SELECT pg_blocking_pids(:pid)"), {"pid": pid}):
            pass  # Each query yields; the next step depends on the actual database lock, not time elapsed.


async def _assert_one(apply_id):
    async with SessionMaker() as db:
        assert list(await db.scalars(select(Application.id))) == [apply_id]
        assert await db.scalar(select(func.count()).select_from(ApplicationCv)) == 1
    await assert_original_copy(apply_id)


async def test_twenty_concurrent_sends_have_one_winner(apply_scenario):
    start = asyncio.Event()

    async def send():
        await start.wait()
        return await apply_scenario.send()

    async with asyncio.timeout(TIMEOUT), asyncio.TaskGroup() as group:
        tasks = [group.create_task(send()) for _ in range(20)]
        start.set()
    answers = [task.result() for task in tasks]
    assert sorted(answer.status_code for answer in answers) == [201] + [409] * 19
    [winner] = [answer.json() for answer in answers if answer.status_code == 201]
    for answer in answers:
        if answer.status_code == 409:
            assert answer.json()["detail"]["code"] == "already_applied"
            assert answer.json()["detail"]["application"] == {
                key: winner[key] for key in ("id", "stage", "applied_at")
            }
    await _assert_one(winner["id"])


def _status_change(scenario, employer, action):
    return scenario.client.post(f"{VACANCIES}/{scenario.vacancy_id}/status", headers=employer.headers,
                                json={"action": action, "version": 1})


@pytest.mark.parametrize("action", ["pause", "close"])
async def test_apply_gets_the_vacancy_lock_first(apply_scenario, employer, monkeypatch, action):
    async with _pause_at(monkeypatch, "execute", _sql_has("FOR SHARE"), after=True) as (have_share, release_share):
        async with _running(apply_scenario.send()) as applying:
            blocker = await have_share(applying)
            # The status request reaches its write while the applying transaction holds FOR SHARE.
            async with _pause_at(monkeypatch, "execute", _sql_has("UPDATE vacancies", "RETURNING vacancies.id"), name="status-edit") as (at_update, update_now):
                async with _running(_status_change(apply_scenario, employer, action), name="status-edit") as changing:
                    pid = await at_update(changing)
                    update_now.set()
                    await _wait_for_blocked(pid, blocker)
                    release_share.set()
                    applied, changed = await asyncio.wait_for(asyncio.gather(applying, changing), TIMEOUT)
    assert applied.status_code == 201, applied.text
    assert changed.status_code == 200, changed.text
    assert changed.json()["status"] == {"pause": "paused", "close": "closed"}[action]
    await _assert_one(applied.json()["id"])


@pytest.mark.parametrize("status", ["paused", "closed", "deadline"])
async def test_apply_waits_and_checks_committed_status_and_post_lock_clock(apply_scenario, monkeypatch, status):
    # Fake only the clock so a real vacancy row lock deterministically spans the deadline.
    initial = datetime.now(UTC)
    deadline = initial + timedelta(seconds=1)
    current = initial
    monkeypatch.setattr(deadlines, "now_utc", lambda: current)
    vacancy_id = apply_scenario.vacancy_id
    if status == "deadline":
        async with async_engine.begin() as connection:
            await connection.execute(update(Vacancy).where(Vacancy.id == vacancy_id).values(closes_at=deadline))
    async with _pause_at(monkeypatch, "execute", _sql_has("FOR SHARE")) as (before_lock, take_lock):
        async with _running(apply_scenario.send()) as applying:
            async with async_engine.begin() as owner:
                blocker = await owner.scalar(text("SELECT pg_backend_pid()"))
                await owner.execute(select(Vacancy.id).where(Vacancy.id == vacancy_id).with_for_update())
                if status != "deadline":
                    await owner.execute(update(Vacancy).where(Vacancy.id == vacancy_id).values(status=status))
                pid = await before_lock(applying)
                take_lock.set()
                await _wait_for_blocked(pid, blocker)
                current = deadline
            response = await asyncio.wait_for(applying, TIMEOUT)
    assert response.status_code == 409, response.text
    assert response.json()["detail"]["code"] == "vacancy_not_accepting"
    assert response.json()["detail"]["status"] == ("closed" if status == "deadline" else status)
    await assert_empty()


@pytest.mark.parametrize("remove", [False, True])
async def test_cv_changes_after_id_read_but_before_the_copy(apply_scenario, monkeypatch, remove):
    async with _pause_at(monkeypatch, "scalar", _sql_has("FROM student_cvs"), after=True) as (read_cv, keep_going):
        async with _running(apply_scenario.send()) as applying:
            await read_cv(applying)
            replacement = await asyncio.wait_for(apply_scenario.edit_cv(remove=remove), TIMEOUT)
            keep_going.set()
            response = await asyncio.wait_for(applying, TIMEOUT)
    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    if remove:
        assert detail["code"] == "cv_required"
    else:
        assert (detail["code"], detail["cv"]) == ("cv_changed", replacement)
    await assert_empty()


@pytest.mark.parametrize("remove", [False, True])
async def test_apply_copies_before_the_concurrent_cv_edit(apply_scenario, monkeypatch, remove):
    async with _pause_at(monkeypatch, "execute", _sql_has("INSERT INTO application_cvs"), after=True) as (copied, commit):
        async with _running(apply_scenario.send()) as applying:
            blocker = await copied(applying)
            async with _pause_at(monkeypatch, "scalar", _sql_has("FOR UPDATE"), name="cv-edit") as (at_profile_lock, edit_now):
                async with _running(apply_scenario.edit_cv(remove=remove), name="cv-edit") as editing:
                    pid = await at_profile_lock(editing)
                    edit_now.set()
                    await _wait_for_blocked(pid, blocker)
                    commit.set()
                    response, _ = await asyncio.wait_for(asyncio.gather(applying, editing), TIMEOUT)
    assert response.status_code == 201, response.text
    await _assert_one(response.json()["id"])


async def test_duplicate_brief_is_null_if_winner_withdraws_before_reread(apply_scenario, monkeypatch):
    winner = await apply_scenario.send()
    assert winner.status_code == 201, winner.text
    application_id = winner.json()["id"]
    async with _pause_at(monkeypatch, "rollback", lambda: True, after=True) as (rolled_back, reread):
        async with _running(apply_scenario.send()) as applying:
            await rolled_back(applying)
            async with SessionMaker.begin() as db:
                await db.execute(update(Application).where(Application.id == application_id)
                                 .values(stage=ApplicationStage.withdrawn, withdrawn_at=datetime.now(UTC),
                                         withdrawn_from=ApplicationStage.new, version=2))
            reread.set()
            response = await asyncio.wait_for(applying, TIMEOUT)
    assert response.status_code == 409, response.text
    detail = response.json()["detail"]
    assert detail["code"] == "already_applied" and detail["application"] is None
    await _assert_one(application_id)


def _employer_stage_write(entry):
    # T018 will exercise the employer route. This is its R3 compare-and-set statement on the fixture vacancy.
    return (update(Application).where(Application.id == entry["id"], Application.version == entry["version"],
                                      Application.stage != ApplicationStage.withdrawn)
            .values(stage=ApplicationStage.shortlisted, version=Application.version + 1,
                    stage_changed_at=func.clock_timestamp()))


async def _assert_tracking_rows(*expected):
    async with SessionMaker() as db:
        actual = (await db.execute(select(Application.id, Application.stage, Application.version)
                                   .order_by(Application.id))).all()
        copies = list(await db.scalars(select(ApplicationCv.application_id).order_by(ApplicationCv.application_id)))
        assert await db.scalar(select(func.count()).select_from(ApplicationEmail)) == 0
    assert actual == list(expected)
    assert copies == [row[0] for row in expected]
    for application_id in copies:
        await assert_original_copy(application_id)


@pytest.mark.parametrize("withdraw_first", [True, False])
async def test_withdraw_and_employer_change_are_ordered_by_the_row_lock(apply_scenario, monkeypatch, withdraw_first):
    entry = await send_for_tracking(apply_scenario)
    attempt = change_application(apply_scenario, entry, "withdraw")
    if withdraw_first:
        async with _pause_at(monkeypatch, "scalar", _sql_has("FROM applications", "FOR UPDATE"), after=True) as (locked, release):
            async with _running(attempt) as withdrawing:
                blocker = await locked(withdrawing)
                async with async_engine.begin() as employer:
                    pid = await employer.scalar(text("SELECT pg_backend_pid()"))
                    async with asyncio.TaskGroup() as group:
                        write = group.create_task(employer.execute(_employer_stage_write(entry)))
                        await _wait_for_blocked(pid, blocker)
                        release.set()
                    assert write.result().rowcount == 0  # T018 maps this lost/stale write to 409.
                response = await asyncio.wait_for(withdrawing, TIMEOUT)
        assert response.status_code == 200, response.text
        await _assert_tracking_rows((entry["id"], "withdrawn", 2))
    else:
        async with _pause_at(monkeypatch, "scalar", _sql_has("FROM applications", "FOR UPDATE")) as (at_lock, lock_now):
            async with _running(attempt) as withdrawing:
                async with async_engine.begin() as employer:
                    blocker = await employer.scalar(text("SELECT pg_backend_pid()"))
                    assert (await employer.execute(_employer_stage_write(entry))).rowcount == 1
                    pid = await at_lock(withdrawing)
                    lock_now.set()
                    await _wait_for_blocked(pid, blocker)
                response = await asyncio.wait_for(withdrawing, TIMEOUT)
        assert response.status_code == 409 and response.json()["detail"]["code"] == "application_changed"
        await _assert_tracking_rows((entry["id"], "shortlisted", 2))


@pytest.mark.parametrize("undo_first", [True, False])
async def test_reapply_and_undo_are_ordered_by_live_application_index(apply_scenario, monkeypatch, undo_first):
    entry = await send_for_tracking(apply_scenario)
    response = await change_application(apply_scenario, entry, "withdraw")
    assert response.status_code == 200
    withdrawn = response.json()
    undo = change_application(apply_scenario, withdrawn, "undo-withdraw")
    reapply = apply_scenario.send()
    first, second = (undo, reapply) if undo_first else (reapply, undo)
    async with _pause_at(monkeypatch, "flush", lambda *a, **kw: True, after=True, name="first") as (flushed, commit):
        async with _running(first, name="first") as winner:
            blocker = await flushed(winner)
            async with _pause_at(monkeypatch, "flush", lambda *a, **kw: True, name="second") as (at_flush, flush_now):
                async with _running(second, name="second") as loser:
                    pid = await at_flush(loser)
                    flush_now.set()
                    await _wait_for_blocked(pid, blocker)
                    commit.set()
                    won, lost = await asyncio.wait_for(asyncio.gather(winner, loser), TIMEOUT)
    assert won.status_code == (200 if undo_first else 201), won.text
    assert lost.status_code == 409 and lost.json()["detail"]["code"] == "already_applied"
    if undo_first:
        await _assert_tracking_rows((entry["id"], "new", 3))
    else:
        await _assert_tracking_rows((entry["id"], "withdrawn", 2), (won.json()["id"], "new", 1))


async def test_undo_waiting_on_row_lock_expires_by_the_post_lock_database_clock(apply_scenario, monkeypatch):
    entry = await send_for_tracking(apply_scenario)
    async with async_engine.begin() as db:
        # Set up a withdrawal whose real wall-clock window expires while the Undo is waiting.
        expires = await db.scalar(update(Application).where(Application.id == entry["id"]).values(
            stage=ApplicationStage.withdrawn, version=2, withdrawn_from=ApplicationStage.new,
            withdrawn_at=func.clock_timestamp() - timedelta(seconds=6),
        ).returning(Application.withdrawn_at + timedelta(seconds=10)))
    async with _pause_at(monkeypatch, "scalar", _sql_has("FROM applications", "FOR UPDATE")) as (at_lock, lock_now):
        async with _running(change_application(apply_scenario, entry, "undo-withdraw", version=2)) as undoing:
            async with async_engine.begin() as holder:
                blocker = await holder.scalar(text("SELECT pg_backend_pid()"))
                await holder.execute(select(Application.id).where(Application.id == entry["id"]).with_for_update())
                pid = await at_lock(undoing)
                lock_now.set()
                await _wait_for_blocked(pid, blocker)
                assert await holder.scalar(select(func.clock_timestamp())) < expires
                # Wait for the database deadline, not an arbitrary scheduling delay.
                await holder.execute(text("SELECT pg_sleep_until(:expires)"), {"expires": expires + timedelta(milliseconds=50)})
            response = await asyncio.wait_for(undoing, TIMEOUT)
    assert response.status_code == 409 and response.json()["detail"]["code"] == "undo_expired"
    await _assert_tracking_rows((entry["id"], "withdrawn", 2))


async def test_two_concurrent_undos_restore_the_row_only_once(apply_scenario, monkeypatch):
    entry = await send_for_tracking(apply_scenario)
    response = await change_application(apply_scenario, entry, "withdraw")
    assert response.status_code == 200
    withdrawn = response.json()
    predicate = _sql_has("FROM applications", "FOR UPDATE")
    async with _pause_at(monkeypatch, "scalar", predicate, after=True, name="first") as (locked, release):
        async with _running(change_application(apply_scenario, withdrawn, "undo-withdraw"), name="first") as first:
            blocker = await locked(first)
            async with _pause_at(monkeypatch, "scalar", predicate, name="second") as (at_lock, lock_now):
                async with _running(change_application(apply_scenario, withdrawn, "undo-withdraw"),
                                    name="second") as second:
                    pid = await at_lock(second)
                    lock_now.set()
                    await _wait_for_blocked(pid, blocker)
                    release.set()
                    won, lost = await asyncio.wait_for(asyncio.gather(first, second), TIMEOUT)
    assert won.status_code == 200
    assert lost.status_code == 409 and lost.json()["detail"]["code"] == "application_changed"
    await _assert_tracking_rows((entry["id"], "new", 3))


@pytest.mark.parametrize("withdraw_wins", [False, True])
async def test_employer_write_loses_as_http_409(client, applicant_scenario, apply_scenario, monkeypatch, withdraw_wins):
    from tests.applications.test_stage import stage_write

    _, entry, _ = applicant_scenario
    if withdraw_wins:
        predicate = _sql_has("FROM applications", "FOR UPDATE")
        first_operation, first_predicate = "scalar", predicate
        first = change_application(apply_scenario, entry, "withdraw")
    else:
        first_operation, first_predicate = "execute", _sql_has("UPDATE applications", "RETURNING")
        first = stage_write(client, applicant_scenario, stage="shortlisted")
    second_stage = "shortlisted" if withdraw_wins else "offer"
    async with _pause_at(monkeypatch, first_operation, first_predicate, after=True, name="first") as (locked, release):
        async with _running(first, name="first") as winner:
            blocker = await locked(winner)
            async with _pause_at(monkeypatch, "execute", _sql_has("UPDATE applications", "RETURNING"),
                                 name="second") as (at_write, write_now):
                async with _running(stage_write(client, applicant_scenario, stage=second_stage), name="second") as loser:
                    pid = await at_write(loser)
                    write_now.set()
                    await _wait_for_blocked(pid, blocker)
                    release.set()
                    ok, rejected = await asyncio.wait_for(asyncio.gather(winner, loser), TIMEOUT)
    assert ok.status_code == 200
    assert rejected.status_code == 409 and rejected.json()["detail"]["code"] == "application_changed"
    await _assert_tracking_rows((entry["id"], "withdrawn" if withdraw_wins else "shortlisted", 2))
