"""Entry writes (016): position, ownership, rollback and concurrent saves."""

import asyncio
from contextlib import asynccontextmanager

import pytest
from fastapi import Request
from sqlalchemy import select, text
from sqlalchemy.sql.dml import Update

from src.database import SessionMaker, get_session
from src.main import app
from src.profiles.models import StudentExperience, StudentProject

from .helpers import STUDENT_URL
from .test_edit import create_student
from .test_experience import exp
from .test_sections import _read

PROJECT = {"title": "Campus bot", "description": None, "url": None}


def _post(client, account, collection, version, fields, *, account_id=None, headers=None):
    return client.post(f"{STUDENT_URL}/{collection}", headers=account.headers | (headers or {}), json={
        "version": version, "account_id": account.id if account_id is None else account_id, **fields,
    })


def _put(client, account, collection, entry_id, version, fields, *, headers=None):
    return client.put(f"{STUDENT_URL}/{collection}/{entry_id}", headers=account.headers | (headers or {}), json={
        "version": version, "account_id": account.id, **fields,
    })


def _delete(client, account, collection, entry_id, **params):
    return client.delete(f"{STUDENT_URL}/{collection}/{entry_id}", headers=account.headers, params=params)


def _detail(response, status, code):
    assert response.status_code == status
    detail = response.json()["detail"]
    assert detail["code"] == code
    return detail


@pytest.mark.parametrize("collection,entry,label", [("projects", PROJECT, "title"), ("experiences", exp(), "role")])
async def test_entry_writes_leave_siblings_untouched_and_append_after_gap(client, db, student, collection, entry, label):
    first = await create_student(client, student, **{collection: [entry | {label: f"Entry {i}"} for i in range(3)]})
    head, middle, tail = first[collection]
    response = await _delete(
        client, student, collection, middle["id"], version=first["version"], account_id=student.id,
    )
    assert response.status_code == 200
    after_delete = response.json()
    assert after_delete[collection] == [head, tail] and after_delete["version"] == first["version"] + 1
    response = await _post(client, student, collection, after_delete["version"], entry | {label: "New entry"})
    assert response.status_code == 201
    after_add = response.json()
    assert after_add["version"] == after_delete["version"] + 1 and after_add[collection][:2] == [head, tail]
    added = after_add[collection][2]
    assert added == entry | {label: "New entry", "id": added["id"]} and added["id"] != middle["id"]
    response = await _put(client, student, collection, head["id"], after_add["version"], entry | {label: "Edited"})
    assert response.status_code == 200
    saved = response.json()
    assert saved["version"] == after_add["version"] + 1
    assert saved[collection] == [head | {label: "Edited"}, tail, added]
    assert await _read(client, student) == saved
    model = StudentProject if collection == "projects" else StudentExperience
    positions = (await db.execute(select(model.id, model.position).order_by(model.position))).all()
    assert positions == [(head["id"], 0), (tail["id"], 2), (added["id"], 3)]


async def test_experience_edit_can_move_the_entry_by_date_without_reordering_other_entries(client, student):
    first = await create_student(client, student, experiences=[
        exp(role="Older ended", start="2024-01", end="2024-02"), exp(role="Current", end=None), exp(role="Newest ended"),
    ])
    current, recent, older = first["experiences"]
    response = await _put(client, student, "experiences", older["id"], first["version"], exp(
        role="Older ended", start="2025-09", end=None,
    ))
    assert response.status_code == 200
    assert response.json()["experiences"] == [older | {"start": "2025-09", "end": None}, current, recent]


async def test_full_list_refusal_rolls_back_and_stale_version_precedes_the_limit(client, student):
    first = await create_student(client, student, experiences=[exp(role=f"Role {i:02d}") for i in range(10)])
    stale = await _post(client, student, "experiences", first["version"] - 1, exp())
    assert _detail(stale, 409, "version_conflict")["profile"] == first
    limited = await _post(client, student, "experiences", first["version"], exp())
    assert "profile" not in _detail(limited, 409, "entries_limit")
    assert await _read(client, student) == first


async def test_foreign_and_unknown_ids_are_indistinguishable_and_stale_version_wins(client, student, student_with_profile):
    mine = await create_student(client, student, projects=[PROJECT])
    added = await _post(client, student_with_profile, "projects", 1, PROJECT | {"title": "Another student's project"})
    assert added.status_code == 201
    other = added.json()
    foreign_id = other["projects"][0]["id"]
    missing_id = foreign_id + 1000
    stale = await _put(client, student, "projects", missing_id, mine["version"] - 1, PROJECT)
    assert _detail(stale, 409, "version_conflict")["profile"] == mine

    for method in ("PUT", "DELETE"):
        responses = []
        for entry_id in (foreign_id, missing_id):
            if method == "PUT":
                response = await _put(client, student, "projects", entry_id, mine["version"], PROJECT)
            else:
                response = await _delete(client, student, "projects", entry_id, version=mine["version"], account_id=student.id)
            _detail(response, 404, "entry_not_found")
            responses.append(response.content)
        assert responses[0] == responses[1]
    assert await _read(client, student) == mine
    assert await _read(client, student_with_profile) == other


async def test_entry_body_rejects_supplied_id_and_reports_reversed_dates_on_end(client, student):
    first = await create_student(client, student)
    bad = exp(end="2024-06") | {"id": 1}
    response = await _post(client, student, "experiences", first["version"], bad)
    assert response.status_code == 422
    assert {tuple(item["loc"]) for item in response.json()["detail"]} == {("body", "id"), ("body", "end")}
    assert await _read(client, student) == first


async def test_project_write_does_not_inherit_the_legacy_defaults(client, student):
    first = await create_student(client, student)
    response = await _post(client, student, "projects", first["version"], {"title": "Campus bot"})
    assert response.status_code == 422
    assert {(tuple(item["loc"]), item["type"]) for item in response.json()["detail"]} == {
        (("body", "description"), "missing"), (("body", "url"), "missing"),
    }
    assert await _read(client, student) == first


async def test_delete_requires_a_version_and_an_account_id(client, student):
    first = await create_student(client, student, projects=[PROJECT])
    entry_id = first["projects"][0]["id"]
    response = await _delete(client, student, "projects", entry_id)
    assert response.status_code == 422
    assert {tuple(item["loc"]) for item in response.json()["detail"]} == {("query", "version"), ("query", "account_id")}
    assert await _read(client, student) == first


async def test_entry_path_id_outside_integer_range_is_a_validation_error(client, student):
    first = await create_student(client, student, projects=[PROJECT])
    response = await _delete(client, student, "projects", 2**31, version=first["version"], account_id=student.id)
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["path", "id"]
    assert await _read(client, student) == first


async def test_entry_add_and_delete_refuse_a_different_account(client, student, student_with_profile):
    first = await create_student(client, student, projects=[PROJECT])
    other = await _read(client, student_with_profile)
    entry_id = first["projects"][0]["id"]
    for response in (
        await _post(client, student, "projects", first["version"], PROJECT, account_id=student_with_profile.id),
        await _delete(client, student, "projects", entry_id, version=first["version"], account_id=student_with_profile.id),
    ):
        assert "profile" not in _detail(response, 409, "account_changed")
    assert await _read(client, student) == first
    assert await _read(client, student_with_profile) == other


@asynccontextmanager
async def _two_writers():
    """Route two in-process HTTP calls through separate real database sessions."""
    async with SessionMaker() as first, SessionMaker() as second:
        async def override(request: Request):
            yield {"first": first, "second": second}[request.headers["X-Test-Writer"]]

        app.dependency_overrides[get_session] = override
        try:
            yield first, second
        finally:
            app.dependency_overrides.pop(get_session, None)


def _hold_commit(session, monkeypatch):
    ready, release = asyncio.Event(), asyncio.Event()
    commit = session.commit

    async def held_commit():
        ready.set()
        await release.wait()
        await commit()

    monkeypatch.setattr(session, "commit", held_commit)
    return ready, release


async def test_concurrent_entry_edits_from_one_version_have_one_winner(client, student, monkeypatch):
    initial = await create_student(client, student, projects=[PROJECT])
    version = initial["version"]
    entry_id = initial["projects"][0]["id"]
    async with _two_writers() as (first, second):
        winner_ready, release_winner = _hold_commit(first, monkeypatch)
        second_pid = await second.scalar(text("SELECT pg_backend_pid()"))
        async with asyncio.timeout(10), asyncio.TaskGroup() as group:
            winner = group.create_task(_put(client, student, "projects", entry_id, version,
                                           PROJECT | {"title": "First writer"}, headers={"X-Test-Writer": "first"}))
            await winner_ready.wait()
            loser = group.create_task(_put(client, student, "projects", entry_id, version,
                                          PROJECT | {"title": "Second writer"}, headers={"X-Test-Writer": "second"}))
            # Wait for PostgreSQL itself to report that the second UPDATE is blocked by the first transaction.
            while not await first.scalar(text("SELECT pg_backend_pid() = ANY(pg_blocking_pids(:pid))"), {"pid": second_pid}):
                assert not loser.done(), "The second request finished while the first still held the row lock"
            release_winner.set()
    assert winner.result().status_code == 200
    saved = winner.result().json()
    assert saved["version"] == version + 1 and saved["projects"][0]["title"] == "First writer"
    assert _detail(loser.result(), 409, "version_conflict")["profile"] == saved
    assert await _read(client, student) == saved


async def test_concurrent_add_checks_the_limit_after_taking_the_lock(client, student, monkeypatch):
    initial = await create_student(client, student, projects=[PROJECT | {"title": f"Project {i}"} for i in range(9)])
    version = initial["version"]
    async with _two_writers() as (first, second):
        first_ready, release_first = _hold_commit(first, monkeypatch)
        at_update, release_second = asyncio.Event(), asyncio.Event()
        execute = second.execute

        async def held_update(statement, *args, **kwargs):
            if isinstance(statement, Update) and statement.table.name == "student_profiles":
                at_update.set()
                await release_second.wait()
            return await execute(statement, *args, **kwargs)

        monkeypatch.setattr(second, "execute", held_update)
        async with asyncio.timeout(10), asyncio.TaskGroup() as group:
            added = group.create_task(_post(client, student, "projects", version, PROJECT,
                                           headers={"X-Test-Writer": "first"}))
            await first_ready.wait()
            # Target the next version deliberately. If the second writer counts before its UPDATE, it sees nine.
            other = group.create_task(_post(client, student, "projects", version + 1, PROJECT | {"title": "Eleventh"},
                                           headers={"X-Test-Writer": "second"}))
            await at_update.wait()
            release_first.set()
            await added
            release_second.set()
    assert added.result().status_code == 201
    saved = added.result().json()
    assert len(saved["projects"]) == 10 and saved["version"] == version + 1
    _detail(other.result(), 409, "entries_limit")
    assert await _read(client, student) == saved


async def test_retry_after_a_different_entry_changed_preserves_both_writes(client, student):
    initial = await create_student(client, student, projects=[PROJECT, PROJECT | {"title": "Language quiz"}])
    first, second = initial["projects"]
    edited_first = PROJECT | {"title": "Updated bot"}
    edited_second = PROJECT | {"title": "Updated quiz"}
    response = await _put(client, student, "projects", first["id"], initial["version"], edited_first)
    assert response.status_code == 200
    changed = response.json()
    stale = await _put(client, student, "projects", second["id"], initial["version"], edited_second)
    assert _detail(stale, 409, "version_conflict")["profile"] == changed == await _read(client, student)
    retry = await _put(client, student, "projects", second["id"], changed["version"], edited_second)
    assert retry.status_code == 200 and retry.json()["version"] == changed["version"] + 1
    assert retry.json()["projects"] == [first | edited_first, second | edited_second]
    assert await _read(client, student) == retry.json()
