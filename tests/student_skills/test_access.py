"""T011/T015: access rules for every skills endpoint; every response is no-store."""

import uuid

import pytest

from tests.conftest import Account, cookie
from tests.student_skills.test_skill_endpoints import BASE, cv_id, error, runner, start  # noqa: F401

FOREIGN = {"Origin": "https://foreign.test"}
SAVE_BODY = {"account_id": 1, "skills_version": 1, "suggestions_version": 1, "skills": ["Rust"]}


def call(client, method, headers=None):
    url = f"{BASE}/suggestions?suggestions_version=1&account_id=1" if method == "DELETE" else BASE
    if method == "POST":
        url = f"{BASE}/analysis"
    body = {"POST": {"account_id": 1, "cv_id": str(uuid.uuid4())}, "PUT": SAVE_BODY}.get(method)
    return client.request(method, url, headers=headers, json=body)


METHODS = ["GET", "POST", "PUT", "DELETE"]


@pytest.mark.parametrize("method", METHODS)
async def test_guest_is_401(client, method):
    error(await call(client, method), 401, "not_signed_in")


@pytest.mark.parametrize("method", METHODS)
async def test_employer_is_403(client, employer, method):
    error(await call(client, method, employer.headers), 403, "wrong_role")


@pytest.mark.parametrize("method", METHODS)
async def test_student_without_profile_is_403(client, student, method):
    error(await call(client, method, student.headers), 403, "student_profile_required")


@pytest.mark.parametrize("method", ["POST", "PUT", "DELETE"])
async def test_foreign_origin_is_403(client, student_with_profile, method):
    error(await call(client, method, {**student_with_profile.headers, **FOREIGN}), 403, "origin_not_allowed")


async def test_access_is_checked_before_the_body(client, employer, student):
    for account, status in ((employer, 403), (student, 403)):
        response = await client.put(BASE, headers=account.headers, content=b"not json")
        assert response.status_code == status
        assert response.headers["Cache-Control"] == "no-store"
        assert response.json()["detail"]["code"] != "skills_invalid"
    response = await client.put(BASE, content=b"not json")
    assert response.status_code == 401


async def test_another_student_never_sees_the_data(
    client, student_with_profile, cv_id, runner, make_user, make_session, make_student_profile
):
    mine = student_with_profile
    saved = {"account_id": mine.id, "skills_version": 1, "suggestions_version": 1, "skills": ["Rust", "SQL"]}
    assert (await client.put(BASE, headers=mine.headers, json=saved)).status_code == 200

    other_user = await make_user(email="other@sdu.edu.kz")
    other_id = other_user.id
    _, raw = await make_session(other_user)
    other = Account(user=other_user, headers=cookie(raw), id=other_id)
    await make_student_profile(other_user)
    theirs = (await client.get(BASE, headers=other.headers)).json()
    assert theirs["skills"] == [] and theirs["cv"] is None and theirs["skills_version"] == 1
    assert theirs["analysis"]["last"] is None and theirs["analysis"]["running"] is None
    # my CV id means nothing to them
    error(await start(client, other, cv_id), 409, "cv_changed")
    # their save does not touch mine
    assert (await client.put(BASE, headers=other.headers,
                             json={**saved, "account_id": other_id, "skills": ["Go"]})).status_code == 200
    assert (await client.get(BASE, headers=mine.headers)).json()["skills"] == ["Rust", "SQL"]
