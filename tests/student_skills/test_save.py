"""T015: PUT /api/student/skills and DELETE /api/student/skills/suggestions."""

import asyncio
import uuid

import httpx
import pytest
from sqlalchemy import func, select

from src.profiles.dependencies import student_profile_id
from src.skills.models import Skill
from src.student_skills.models import StudentSkill, StudentSkillState, StudentSkillSuggestion
from tests.profiles.helpers import STUDENT_URL, student_body
from tests.student_skills.test_analysis import answer, no_check, settle
from tests.student_skills.test_skill_endpoints import (  # noqa: F401
    BASE,
    cv_id,
    error,
    runner,
    start,
    state,
)


def body(skills, skills_version=1, suggestions_version=1):
    return {"skills_version": skills_version, "suggestions_version": suggestions_version, "skills": skills}


async def put(client, account, payload):
    if isinstance(payload, dict):
        payload = {"account_id": account.id, **payload}
    return await client.put(BASE, headers=account.headers, json=payload)


async def add_suggestions(db, account, cv_id, names, version=2):
    profile_id = await student_profile_id(db, account.user.id)
    row = await db.get(StudentSkillState, profile_id)
    if row is None:
        row = StudentSkillState(profile_id=profile_id)
        db.add(row)
    row.suggestions_version = version
    for position, name in enumerate(names):
        db.add(StudentSkillSuggestion(profile_id=profile_id, cv_id=uuid.UUID(cv_id), key=name.lower(),
                                      name=name, position=position))
    await db.commit()
    return profile_id


@pytest.mark.parametrize("payload", [
    {"skills_version": "1", "suggestions_version": 1, "skills": []},
    {"skills_version": True, "suggestions_version": 1, "skills": []},
    {"skills_version": 1.0, "suggestions_version": 1, "skills": []},
    {"skills_version": 1, "suggestions_version": None, "skills": []},
    {"skills_version": 1, "suggestions_version": 1},
    {"suggestions_version": 1, "skills": []},
    {"skills_version": 1, "suggestions_version": 1, "skills": "Rust"},
    {"skills_version": 1, "suggestions_version": 1, "skills": [None]},
    {"skills_version": 1, "suggestions_version": 1, "skills": [["Rust"]]},
    {"skills_version": 1, "suggestions_version": 1, "skills": [], "extra": 1},
    [1, 2],
    "text",
    None,
])
async def test_wrong_types_and_shapes_are_malformed(client, student_with_profile, payload):
    response = await put(client, student_with_profile, payload)
    assert error(response, 422, "skills_invalid")["reason"] == "malformed"


async def test_unparsable_body_is_malformed(client, student_with_profile):
    for content in (b"", b"{not json", b"\xff\xfe"):
        response = await client.put(BASE, headers=student_with_profile.headers, content=content)
        assert error(response, 422, "skills_invalid")["reason"] == "malformed"


async def test_101_names_and_a_201_character_name_are_malformed(client, student_with_profile):
    account = student_with_profile
    detail = error(await put(client, account, body(["x"] * 101)), 422, "skills_invalid")
    assert detail["reason"] == "malformed" and "name" not in detail
    detail = error(await put(client, account, body(["y" * 201])), 422, "skills_invalid")
    assert detail["reason"] == "malformed" and detail["name"] == "y" * 201
    ok = await put(client, account, body(["y" * 40]))
    assert ok.status_code == 200
    assert (await state(client, account))["skills"] == ["y" * 40]  # the refusals changed nothing


async def test_nul_characters_are_removed_and_a_name_of_only_nul_is_empty(client, student_with_profile):
    account = student_with_profile
    detail = error(await put(client, account, body(["\u0000"])), 422, "skills_invalid")
    assert detail["reason"] == "empty"
    response = await put(client, account, body(["a\u0000b"]))
    assert response.status_code == 200 and response.json()["skills"] == ["ab"]
    assert "\u0000" not in response.text


@pytest.mark.parametrize(("names", "reason"), [
    ([""], "empty"), (["Rust", "  "], "empty"), (["x" * 41], "too_long"),
    (["Rust", "RUST"], "duplicate"), ([str(i) for i in range(101)], "malformed"),
])
async def test_each_invalid_name_refuses_everything(client, student_with_profile, names, reason):
    account = student_with_profile
    assert (await put(client, account, body(["Kept"]))).status_code == 200
    detail = error(await put(client, account, body(names, skills_version=2)), 422, "skills_invalid")
    assert detail["reason"] == reason
    current = await state(client, account)
    assert current["skills"] == ["Kept"] and current["skills_version"] == 2


async def test_order_is_kept_and_an_empty_list_clears(client, student_with_profile):
    account = student_with_profile
    names = ["zeta", "Alpha", "mid dle", "Beta"]
    response = await put(client, account, body(names))
    assert response.status_code == 200 and response.json()["skills"] == names
    assert (await state(client, account))["skills"] == names
    cleared = await put(client, account, body([], skills_version=2))
    assert cleared.status_code == 200 and cleared.json()["skills"] == [] and cleared.json()["skills_version"] == 3


async def test_stale_skills_version_is_409_with_state(client, student_with_profile):
    account = student_with_profile
    assert (await put(client, account, body(["Rust"]))).status_code == 200
    detail = error(await put(client, account, body(["Go"])), 409, "skills_changed")
    assert detail["state"]["skills"] == ["Rust"] and detail["state"]["skills_version"] == 2
    ahead = await put(client, account, body(["Go"], skills_version=9))
    error(ahead, 409, "skills_changed")


async def test_stale_suggestions_version_keeps_newer_suggestions(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust", "SQL", "Go"])
    response = await put(client, account, body(["sql", "Own"], suggestions_version=1))
    assert response.status_code == 200
    saved = response.json()
    assert saved["suggestions"] == ["Rust", "Go"] and saved["suggestions_version"] == 3


async def test_current_suggestions_version_clears_all_suggestions(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust", "SQL"])
    response = await put(client, account, body(["Own"], suggestions_version=2))
    assert response.json()["suggestions"] == [] and response.json()["suggestions_version"] == 3


async def test_save_without_suggestions_leaves_their_version(client, student_with_profile):
    response = await put(client, student_with_profile, body(["Rust"]))
    assert (response.json()["skills_version"], response.json()["suggestions_version"]) == (2, 1)


async def test_shared_skills_table_is_unchanged(client, student_with_profile, db):
    db.add(Skill(key="shared", name="Shared"))
    await db.commit()
    assert (await put(client, student_with_profile, body(["Brand New", "Shared"]))).status_code == 200
    assert (await db.scalars(select(Skill.key))).all() == ["shared"]
    assert await db.scalar(select(func.count()).select_from(StudentSkill)) == 2


async def test_dismiss_and_its_conflicts(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust"])
    url = f"{BASE}/suggestions"
    error(await client.delete(f"{url}?suggestions_version=1&account_id={account.id}", headers=account.headers), 409, "suggestions_changed")
    for bad in ("", "?suggestions_version=abc&account_id=1", "?suggestions_version=&account_id=1",
                "?suggestions_version=2", "?suggestions_version=2&account_id=x"):
        response = await client.delete(url + bad, headers=account.headers)
        assert response.status_code == 422 and response.headers["Cache-Control"] == "no-store"
    done = await client.delete(f"{url}?suggestions_version=2&account_id={account.id}", headers=account.headers)
    assert done.status_code == 200 and done.headers["Cache-Control"] == "no-store"
    assert done.json()["suggestions"] == [] and done.json()["suggestions_version"] == 3
    error(await client.delete(f"{url}?suggestions_version=2&account_id={account.id}", headers=account.headers), 409, "suggestions_changed")


async def test_dismiss_leaves_saved_skills(client, student_with_profile, cv_id, db):
    account = student_with_profile
    assert (await put(client, account, body(["Mine"]))).status_code == 200
    await add_suggestions(db, account, cv_id, ["Rust"], version=2)
    done = await client.delete(f"{BASE}/suggestions?suggestions_version=2&account_id={account.id}", headers=account.headers)
    assert done.json()["skills"] == ["Mine"] and done.json()["skills_version"] == 2


async def test_concurrent_saves_one_wins(client, student_with_profile):
    account = student_with_profile
    first, second = await asyncio.gather(put(client, account, body(["A"])), put(client, account, body(["B"])))
    assert sorted([first.status_code, second.status_code]) == [200, 409]
    winner = first if first.status_code == 200 else second
    assert (await state(client, account))["skills"] == winner.json()["skills"]
    assert (await state(client, account))["skills_version"] == 2


async def test_concurrent_dismisses_one_wins(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ["Rust"])
    url = f"{BASE}/suggestions?suggestions_version=2&account_id={account.id}"
    results = await asyncio.gather(client.delete(url, headers=account.headers),
                                   client.delete(url, headers=account.headers))
    assert sorted(r.status_code for r in results) == [200, 409]


async def test_save_before_the_analysis_finishes(client, student_with_profile, cv_id, runner):
    service, _ = runner
    service.checker = no_check
    account = student_with_profile
    gate = asyncio.Event()

    async def handler(_):
        await gate.wait()
        return answer("Python", "SQL")

    service.transport = httpx.MockTransport(handler)
    assert (await start(client, account, cv_id)).status_code == 202
    assert (await put(client, account, body(["python"]))).status_code == 200
    gate.set()
    await settle(service)
    current = await state(client, account)
    assert current["skills"] == ["python"] and current["suggestions"] == ["SQL"]
    assert current["analysis"]["last"]["outcome"] == "found"


async def test_save_after_the_analysis_finishes_in_either_version_order(client, student_with_profile, cv_id, runner):
    service, _ = runner
    service.checker = no_check
    account = student_with_profile
    service.transport = httpx.MockTransport(lambda _: answer("Python", "SQL"))
    assert (await start(client, account, cv_id)).status_code == 202
    await settle(service)
    # The form was loaded before the finish, so it carries suggestions_version 1.
    response = await put(client, account, body(["Python"], suggestions_version=1))
    assert response.status_code == 200
    assert response.json()["suggestions"] == ["SQL"]
    # Reload and save with the current versions: all suggestions go.
    now = response.json()
    cleared = await put(client, account, body(["Python", "SQL"], now["skills_version"], now["suggestions_version"]))
    assert cleared.json()["suggestions"] == []


async def test_profile_edit_and_skills_save_in_either_order(client, student_with_profile):
    account = student_with_profile
    profile = (await client.get(STUDENT_URL, headers=account.headers)).json()
    edited = await client.put(STUDENT_URL, headers=account.headers, json=student_body(version=profile["version"]))
    assert edited.status_code == 200
    assert (await put(client, account, body(["Rust"]))).status_code == 200  # skills version unaffected
    reloaded = (await client.get(STUDENT_URL, headers=account.headers)).json()
    assert reloaded["version"] == edited.json()["version"]  # the skills save left the form version
    again = await client.put(STUDENT_URL, headers=account.headers,
                             json=student_body(version=reloaded["version"], major="Mathematics"))
    assert again.status_code == 200
    assert (await state(client, account))["skills"] == ["Rust"]
    assert (await put(client, account, body(["Go"], skills_version=2))).status_code == 200


@pytest.mark.parametrize(('keep', 'draft_version', 'names', 'remaining', 'version'), [
    (False, 2, ['Own'], [], 3),
    (False, 1, ['sql', 'Own'], ['Rust'], 3),
    (True, 2, ['sql', 'Own'], ['Rust'], 3),
    (True, 2, ['Own'], ['Rust', 'SQL'], 2),
])
async def test_keep_suggestions_save_policy(
    client, student_with_profile, cv_id, db, keep, draft_version, names, remaining, version,
):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ['Rust', 'SQL'])
    payload = body(names, suggestions_version=draft_version) | {'keep_suggestions': keep}
    response = await put(client, account, payload)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved['skills'] == names and saved['skills_version'] == 2
    assert saved['suggestions'] == remaining and saved['suggestions_version'] == version


async def test_keep_suggestions_preserves_suggestions_arriving_during_edit(client, student_with_profile, cv_id, runner):
    service, _ = runner
    service.checker = no_check
    service.transport = httpx.MockTransport(lambda _: answer('Python', 'SQL'))
    account = student_with_profile
    draft = await state(client, account)
    assert draft['suggestions'] == []
    assert (await start(client, account, cv_id)).status_code == 202
    await settle(service)
    current = await state(client, account)
    assert current['suggestions'] == ['Python', 'SQL']
    payload = body(['python'], draft['skills_version'], draft['suggestions_version']) | {'keep_suggestions': True}
    response = await put(client, account, payload)
    assert response.status_code == 200, response.text
    assert response.json()['suggestions'] == ['SQL']
    assert response.json()['suggestions_version'] == current['suggestions_version'] + 1


@pytest.mark.parametrize('value', ['true', 1, None])
async def test_keep_suggestions_requires_a_json_boolean(client, student_with_profile, value):
    response = await put(client, student_with_profile, body(['Rust']) | {'keep_suggestions': value})
    assert error(response, 422, 'skills_invalid')['reason'] == 'malformed'


async def test_keep_suggestions_does_not_bypass_save_guards(client, student_with_profile, cv_id, db):
    account = student_with_profile
    await add_suggestions(db, account, cv_id, ['Rust'])
    names = [f'Skill {i}' for i in range(100)]
    flags = {'keep_suggestions': True}
    response = await put(client, account, body(names, suggestions_version=2) | flags)
    assert response.status_code == 200, response.text
    assert response.json()['skills'] == names
    error(await put(client, account, body(['Rust'], suggestions_version=2) | flags), 409, 'skills_changed')
    too_many = await put(client, account, body(names + ['Rust'], 2, 2) | flags)
    assert error(too_many, 422, 'skills_invalid')['reason'] == 'malformed'
    current = await state(client, account)
    assert current['skills'] == names and current['skills_version'] == 2
    assert current['suggestions'] == ['Rust'] and current['suggestions_version'] == 2
