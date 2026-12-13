"""US3: editing (US7QATest), FR-011…FR-013, research R1."""

import pytest

from .helpers import COMPANY_URL, STUDENT_URL, company_body, error_locs, student_body


async def create_student(client, account, **overrides):
    response = await client.post(STUDENT_URL, json=student_body(**overrides), headers=account.headers)
    assert response.status_code == 201
    return response.json()


async def test_a_student_edits_their_profile_and_lists_are_replaced(client, student):
    first = await create_student(
        client, student, projects=[{"title": "Old project"}], languages=[{"language": "Russian", "level": "fluent"}]
    )

    body = student_body(
        study_year=4,
        version=first["version"],
        projects=[{"title": "Campus bot"}, {"title": "AQI dashboard"}],
        languages=[{"language": "English", "level": "intermediate"}],
    )
    response = await client.put(STUDENT_URL, json=body, headers=student.headers)

    assert response.status_code == 200
    saved = response.json()
    assert saved["study_year"] == 4 and saved["version"] == first["version"] + 1
    assert [p["title"] for p in saved["projects"]] == ["Campus bot", "AQI dashboard"]
    assert saved["languages"] == [{"language": "English", "level": "intermediate"}]
    assert (await client.get(STUDENT_URL, headers=student.headers)).json() == saved  # persists after reload


@pytest.mark.parametrize("newline", ["\n", "\r\n"], ids=["LF", "CRLF"])
async def test_maximum_student_texts_round_trip(client, student, newline):
    first = await create_student(client, student)
    # Use multibyte letters so the limits are tested as characters, not UTF-8 bytes.
    description = "é" * (1499 - len(newline)) + newline + "a"
    about = "ж" * (1999 - len(newline)) + newline + "b"
    body = student_body(
        version=first["version"], about=about, projects=[{"title": "Campus bot", "description": description}]
    )

    saved = await client.put(STUDENT_URL, json=body, headers=student.headers)
    assert saved.status_code == 200
    reloaded = await client.get(STUDENT_URL, headers=student.headers)
    assert reloaded.status_code == 200
    for response in (saved, reloaded):
        assert response.json()["about"] == about
        assert response.json()["projects"][0]["description"] == description


@pytest.mark.parametrize("field", ["description", "about"])
async def test_student_text_one_character_over_limit_is_rejected(client, student, field):
    first = await create_student(client, student)
    body = student_body(version=first["version"])
    if field == "description":
        body["projects"] = [{"title": "Campus bot", "description": "x" * 1501}]
        loc = ("projects", 0, "description")
    else:
        body["about"] = "x" * 2001
        loc = ("about",)

    response = await client.put(STUDENT_URL, json=body, headers=student.headers)
    assert response.status_code == 422
    assert error_locs(response) == [loc]
    assert response.json()["detail"][0]["ctx"]["max_length"] == (1500 if field == "description" else 2000)
    assert (await client.get(STUDENT_URL, headers=student.headers)).json() == first


async def test_editing_keeps_an_existing_language_and_projects(client, student):
    first = await create_student(
        client,
        student,
        projects=[{"title": "Campus bot"}],
        languages=[{"language": "English", "level": "intermediate"}, {"language": "Russian", "level": "fluent"}],
    )

    body = student_body(
        study_year=4,
        version=first["version"],
        projects=[{"title": "Campus bot"}],
        languages=[{"language": "English", "level": "fluent"}, {"language": "Russian", "level": "fluent"}],
    )
    response = await client.put(STUDENT_URL, json=body, headers=student.headers)

    assert response.status_code == 200
    saved = response.json()
    assert saved["study_year"] == 4 and saved["version"] == first["version"] + 1
    assert [p["title"] for p in saved["projects"]] == ["Campus bot"]
    assert saved["languages"] == [
        {"language": "English", "level": "fluent"},
        {"language": "Russian", "level": "fluent"},
    ]
    assert (await client.get(STUDENT_URL, headers=student.headers)).json() == saved


async def test_changing_only_the_case_of_a_language_is_saved(client, student):
    first = await create_student(client, student, languages=[{"language": "english", "level": "intermediate"}])

    body = student_body(version=first["version"], languages=[{"language": "English", "level": "intermediate"}])
    response = await client.put(STUDENT_URL, json=body, headers=student.headers)

    assert response.status_code == 200
    assert response.json()["languages"] == [{"language": "English", "level": "intermediate"}]
    again = student_body(version=response.json()["version"], languages=[{"language": "ENGLISH", "level": "basic"}])
    second = await client.put(STUDENT_URL, json=again, headers=student.headers)
    assert second.status_code == 200
    assert second.json()["languages"] == [{"language": "ENGLISH", "level": "basic"}]


async def test_a_stale_edit_is_refused_with_the_current_profile(client, student):
    first = await create_student(client, student)
    await client.put(STUDENT_URL, json=student_body(full_name="Tab One", version=first["version"]), headers=student.headers)

    stale = await client.put(
        STUDENT_URL, json=student_body(full_name="Tab Two", version=first["version"]), headers=student.headers
    )

    assert stale.status_code == 409
    detail = stale.json()["detail"]
    assert detail["code"] == "version_conflict"
    assert detail["profile"]["full_name"] == "Tab One" and detail["profile"]["version"] == first["version"] + 1


async def test_invalid_changes_keep_the_previous_valid_data(client, student):
    first = await create_student(client, student)

    response = await client.put(
        STUDENT_URL, json=student_body(full_name="", version=first["version"]), headers=student.headers
    )

    assert response.status_code == 422
    assert (await client.get(STUDENT_URL, headers=student.headers)).json() == first


async def test_editing_without_a_profile_is_not_found(client, student):
    response = await client.put(STUDENT_URL, json=student_body(version=1), headers=student.headers)

    assert response.status_code == 404 and response.json()["detail"]["code"] == "profile_not_found"


async def test_each_account_reads_and_changes_only_its_own_profile(client, student, student_with_profile):
    mine = await create_student(client, student, full_name="Maya")

    other = (await client.get(STUDENT_URL, headers=student_with_profile.headers)).json()
    await client.put(
        STUDENT_URL, json=student_body(full_name="Renamed", version=other["version"]), headers=student_with_profile.headers
    )

    assert other["full_name"] != "Maya"
    assert (await client.get(STUDENT_URL, headers=student.headers)).json() == mine


async def test_an_employer_edits_the_company_profile(client, employer, other_employer):
    current = (await client.get(COMPANY_URL, headers=employer.headers)).json()

    response = await client.put(
        COMPANY_URL, json=company_body(name="Kaspi Bank", version=current["version"]), headers=employer.headers
    )

    assert response.status_code == 200
    assert response.json()["name"] == "Kaspi Bank" and response.json()["version"] == current["version"] + 1
    assert (await client.get(COMPANY_URL, headers=other_employer.headers)).json()["name"] == "Other Co"


async def test_a_stale_company_edit_conflicts(client, employer):
    current = (await client.get(COMPANY_URL, headers=employer.headers)).json()
    await client.put(COMPANY_URL, json=company_body(name="First", version=current["version"]), headers=employer.headers)

    stale = await client.put(
        COMPANY_URL, json=company_body(name="Second", version=current["version"]), headers=employer.headers
    )

    assert stale.status_code == 409
    assert stale.json()["detail"]["profile"]["name"] == "First"


async def test_whole_profile_put_preserves_equal_normalized_lists_and_replaces_only_a_changed_list(client, student):
    projects = [{"title": "Campus bot", "url": "example.com"}, {"title": "AQI dashboard"}]
    old = {"role": "Tutor", "organisation": "Campus Lab", "kind": "part_time", "start": "2024-01", "end": "2024-06"}
    current = old | {"role": "Lab assistant", "start": "2025-02", "end": None}
    first = await create_student(client, student, projects=projects, experiences=[old, current])
    # The GET order for work experience is by date, not insertion position. IDs in a legacy PUT are ignored.
    body = student_body(
        version=first["version"], contacts={"phone": "+7 701 123 45 67"},
        projects=[projects[0] | {"title": " Campus bot "}, projects[1]], experiences=first["experiences"],
    )
    response = await client.put(STUDENT_URL, json=body, headers=student.headers)
    assert response.status_code == 200
    saved = response.json()
    assert saved["contacts"]["phone"] == "+7 701 123 45 67" and saved["updated_at"] != first["updated_at"]
    assert saved["projects"] == first["projects"] and saved["experiences"] == first["experiences"]
    assert all(isinstance(entry["id"], int) for entry in saved["projects"] + saved["experiences"])

    body.update(version=saved["version"], projects=[projects[0] | {"title": "New title"}, projects[1]])
    response = await client.put(STUDENT_URL, json=body, headers=student.headers)
    assert response.status_code == 200
    changed = response.json()
    assert not ({p["id"] for p in saved["projects"]} & {p["id"] for p in changed["projects"]})
    assert changed["projects"][1] | {"id": saved["projects"][1]["id"]} == saved["projects"][1]
    assert changed["experiences"] == saved["experiences"]
