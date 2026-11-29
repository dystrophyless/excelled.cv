"""T024a: account binding, the PUT body read, the `last` rule end to end and the candidate cap."""

import asyncio
import uuid
from datetime import UTC, datetime

import httpx
from sqlalchemy import func, select

from src.database import async_engine
from src.student_skills import analysis as analysis_module
from src.student_skills.models import CvAnalysis, StudentSkill, StudentSkillState, StudentSkillSuggestion
from tests.cv.helpers import CV_URL
from tests.student_skills.test_analysis import answer, replace, service, settle  # noqa: F401
from tests.student_skills.test_save import add_suggestions, body
from tests.student_skills.test_skill_endpoints import BASE, cv_id, error, found_response, runner, start, state  # noqa: F401


def real_clock():
    return datetime.now(UTC)


async def rows(db):
    counts = [await db.scalar(select(func.count()).select_from(model))
              for model in (StudentSkill, CvAnalysis, StudentSkillSuggestion)]
    versions = (await db.execute(select(StudentSkillState.skills_version, StudentSkillState.suggestions_version))).all()
    return counts, versions


async def test_state_carries_the_account_id(client, student_with_profile):
    assert (await state(client, student_with_profile))["account_id"] == student_with_profile.id


async def test_put_with_another_account_changes_nothing(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust"])
    before = await rows(db)
    payload = {**body(["Go"], suggestions_version=2), "account_id": account.id + 1}
    detail = error(await client.put(BASE, headers=account.headers, json=payload), 409, "account_changed")
    assert "state" not in detail
    assert await rows(db) == before


async def test_delete_with_another_account_changes_nothing(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust"])
    before = await rows(db)
    url = f"{BASE}/suggestions?suggestions_version=2&account_id={account.id + 1}"
    detail = error(await client.delete(url, headers=account.headers), 409, "account_changed")
    assert "state" not in detail
    assert await rows(db) == before


async def test_post_with_another_account_changes_nothing(client, student_with_profile, cv_id, runner, db):
    account = student_with_profile
    before = await rows(db)
    response = await client.post(f"{BASE}/analysis", headers=account.headers,
                                 json={"account_id": account.id + 1, "cv_id": cv_id})
    assert "state" not in error(response, 409, "account_changed")
    assert await rows(db) == before


async def test_post_checks_the_account_before_the_key(client, student_with_profile):
    account = student_with_profile  # no runner: no key is configured in this test
    response = await client.post(f"{BASE}/analysis", headers=account.headers,
                                 json={"account_id": account.id + 1, "cv_id": str(uuid.uuid4())})
    error(response, 409, "account_changed")


async def test_account_is_checked_after_access(client, employer):
    response = await client.put(BASE, headers=employer.headers, json={**body([]), "account_id": employer.id + 1})
    error(response, 403, "wrong_role")


async def test_oversize_body_is_malformed_and_changes_nothing(client, student_with_profile, db):
    account = student_with_profile
    payload = {**body(["a" * 40] * 30), "account_id": account.id, "padding": "x" * (16 * 1024)}
    detail = error(await client.put(BASE, headers=account.headers, json=payload), 422, "skills_invalid")
    assert detail["reason"] == "malformed"
    chunked = await client.put(BASE, headers=account.headers, content=b"{" + b" " * (16 * 1024 + 1) + b"}")
    assert error(chunked, 422, "skills_invalid")["reason"] == "malformed"
    assert (await state(client, account))["skills_version"] == 1


async def test_a_slow_body_times_out_as_malformed(client, student_with_profile, monkeypatch):
    monkeypatch.setattr("src.cv.receive.RECEIVE_TIMEOUT", 0.2)

    async def content():
        yield b"{"
        await asyncio.sleep(2)
        yield b"}"

    response = await client.put(BASE, headers=student_with_profile.headers, content=content())
    assert error(response, 422, "skills_invalid")["reason"] == "malformed"


async def test_the_connection_is_released_while_the_body_arrives(client, student_with_profile):
    account = student_with_profile
    checked_out = []
    payload = ('{"account_id": %d, "skills_version": 1, "suggestions_version": 1, "skills": ["Go"]}'
               % account.id).encode()

    async def content():
        yield payload[:10]
        checked_out.append(async_engine.pool.checkedout())
        await asyncio.sleep(0.05)
        yield payload[10:]
        checked_out.append(async_engine.pool.checkedout())

    response = await client.put(BASE, headers=account.headers, content=content())
    assert response.status_code == 200
    assert checked_out == [0, 0]


async def test_replacing_after_another_cv_was_found_leaves_no_last(client, student_with_profile, cv_id, service, runner):
    service.clock = real_clock  # uploads are stamped by the database, so the clock follows real time
    account = student_with_profile
    # A is interrupted: replaced before the answer arrives.
    gate = asyncio.Event()

    async def hold(_):
        await gate.wait()
        return found_response()

    service.transport = httpx.MockTransport(hold)
    assert (await start(client, account, cv_id)).status_code == 202
    b = (await replace(client, account, cv_id)).json()["id"]
    gate.set()
    await settle(service)
    assert (await state(client, account))["analysis"]["last"]["outcome"] == "cv_changed"
    # B is analysed.
    service.transport = httpx.MockTransport(lambda _: answer("Rust"))
    assert (await start(client, account, b)).status_code == 202
    await settle(service)
    assert (await state(client, account))["analysis"]["last"]["outcome"] == "found"
    # B is replaced with C: nothing of A or B is shown for C.
    c = (await replace(client, account, b)).json()["id"]
    current = await state(client, account)
    assert current["cv"]["id"] == c and current["analysis"]["last"] is None


async def test_removal_during_an_analysis_is_still_shown(client, student_with_profile, cv_id, service, runner):
    service.clock = real_clock
    account = student_with_profile
    gate = asyncio.Event()

    async def hold(_):
        await gate.wait()
        return found_response()

    service.transport = httpx.MockTransport(hold)
    assert (await start(client, account, cv_id)).status_code == 202
    assert (await client.delete(f"{CV_URL}/{cv_id}", headers=account.headers)).status_code == 204
    gate.set()
    await settle(service)
    current = await state(client, account)
    assert current["cv"] is None and current["analysis"]["last"]["outcome"] == "cv_changed"


def test_candidates_are_deduplicated_by_key_and_capped():
    names = ([f"Skill {i % 150}" for i in range(400)] + [f" skill {i} " for i in range(150)]
             + [f"Extra {i}" for i in range(300)])
    capped = analysis_module._capped(names)
    assert len(capped) == 200
    assert capped[:150] == [f"Skill {i}" for i in range(150)]
    assert capped[150] == "Extra 0"
    assert len({name.strip().lower() for name in capped}) == 200


async def test_only_the_capped_keys_are_looked_up(client, student_with_profile, cv_id, service, monkeypatch):
    seen = []
    original = analysis_module._capped

    def spy(candidates):
        result = original(candidates)
        seen.append(len(result))
        return result

    monkeypatch.setattr(analysis_module, "_capped", spy)
    service.transport = httpx.MockTransport(lambda _: answer(*[f"Skill {i}" for i in range(500)]))
    assert (await start(client, student_with_profile, cv_id)).status_code == 202
    await settle(service)
    assert seen == [200]
    assert len((await state(client, student_with_profile))["suggestions"]) == 50
