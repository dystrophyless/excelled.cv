"""Section writes (016): scoped validation and writes, under the whole-profile version."""

import pytest

from src.catalog.enums import VacancyField

from .helpers import STUDENT_URL, student_body
from .test_edit import create_student
from .test_experience import exp

ABOUT = {"full_name": "Pat Example", "city": None, "about": None}
STUDIES = {
    "university": "Example University", "degree": "master", "major": "Informatics",
    "graduated": True, "study_year": None, "gpa": None,
}
CONTACTS = dict.fromkeys(("phone", "whatsapp", "telegram", "linkedin_url", "github_url", "website_url"))


def _put(client, account, section, version=1, *, account_id=None, body=ABOUT):
    return client.put(
        f"{STUDENT_URL}/sections/{section}", headers=account.headers,
        json={"version": version, "account_id": account.id if account_id is None else account_id} | body,
    )


async def _read(client, account):
    response = await client.get(STUDENT_URL, headers=account.headers)
    assert response.status_code == 200
    return response.json()


@pytest.mark.parametrize(
    "section,body,fields",
    [
        ("about-you", ABOUT, ABOUT),
        ("studies", STUDIES, STUDIES),
        ("looking-for", {"position_types": ["research"], "looking_for_fields": []},
         {"position_types": ["research"], "looking_for_fields": []}),
        ("languages", {"languages": []}, {"languages": []}),
        ("contacts", CONTACTS, {"contacts": CONTACTS}),
    ],
)
async def test_section_saves_only_its_fields(client, student, section, body, fields):
    first = await create_student(
        client, student, city="almaty", about="Before", gpa="3.22", contacts={"phone": "+7 701 123 45 67"},
        languages=[{"language": "English", "level": "fluent"}],
        projects=[{"title": "Campus bot"}], experiences=[exp()],
    )
    response = await _put(client, student, section, first["version"], body=body)
    assert response.status_code == 200
    saved = response.json()
    assert saved == first | fields | {"version": first["version"] + 1, "updated_at": saved["updated_at"]}
    assert await _read(client, student) == saved


async def test_required_nullable_and_foreign_keys_are_validated_before_account_and_version(client, student):
    first = await create_student(client, student)
    body = {"full_name": "Another name", "about": None, "phone": None}  # missing city; phone is from Contacts
    response = await _put(client, student, "about-you", first["version"] - 1, account_id=-1, body=body)
    assert response.status_code == 422
    assert {(tuple(error["loc"]), error["type"]) for error in response.json()["detail"]} == {
        (("body", "city"), "missing"), (("body", "phone"), "extra_forbidden"),
    }
    assert await _read(client, student) == first


async def test_studies_cross_rule_reports_study_year(client, student):
    first = await create_student(client, student)
    for graduated, year, message in (
        (False, 3, "Choose a year from 1 to 2, or Graduated"),
        (True, 1, "Leave the year of study empty for a graduate"),
    ):
        response = await _put(client, student, "studies", first["version"], body=STUDIES | {
            "graduated": graduated, "study_year": year,
        })
        assert response.status_code == 422
        error, = response.json()["detail"]
        assert error["loc"] == ["body", "study_year"] and message in error["msg"]
    assert await _read(client, student) == first


async def test_stale_catalog_value_in_another_section_does_not_block_save(client, student, make_student_profile):
    await make_student_profile(student.user, looking_for_fields=[VacancyField.data], phone="legacy")
    response = await _put(client, student, "about-you")
    assert response.status_code == 200
    assert response.json()["looking_for_fields"] == ["data"]
    assert response.json()["contacts"]["phone"] == "legacy"
    assert response.json()["full_name"] == ABOUT["full_name"]


async def test_languages_use_list_location_for_duplicates_and_row_location_for_bad_fields(client, student):
    first = await create_student(client, student)
    english = {"language": "English", "level": "fluent"}
    for values, loc in (
        ([english, english | {"language": " english "}], ["body", "languages"]),
        ([english | {"level": "nonexistent"}], ["body", "languages", 0, "level"]),
    ):
        response = await _put(client, student, "languages", first["version"], body={"languages": values})
        assert response.status_code == 422
        error, = response.json()["detail"]
        assert error["loc"] == loc
    saved = await _put(client, student, "languages", first["version"], body={"languages": [english]})
    second = await _put(client, student, "languages", saved.json()["version"], body={
        "languages": [english | {"level": "basic"}],
    })
    assert second.status_code == 200 and second.json()["languages"] == [english | {"level": "basic"}]


@pytest.mark.parametrize("gpa", ["NaN", "sNaN", "Infinity", "-Infinity", "1e-999999", "9" * 1000])
async def test_invalid_gpa_does_not_write(client, student, gpa):
    first = await create_student(client, student)
    response = await _put(client, student, "studies", first["version"], body=STUDIES | {"gpa": gpa})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "gpa"]
    assert await _read(client, student) == first


async def test_gpa_zero_with_positive_exponent_is_valid(client, student):
    first = await create_student(client, student)
    response = await _put(client, student, "studies", first["version"], body=STUDIES | {"gpa": "0e5"})
    assert response.status_code == 200
    assert (await _read(client, student))["gpa"] == "0.00"


@pytest.mark.parametrize("url", ["a" * 189 + ".com", "a" * 196 + ".com", "http://["])
async def test_invalid_contact_url_does_not_write(client, student, url):
    first = await create_student(client, student)
    response = await _put(client, student, "contacts", first["version"], body=CONTACTS | {"website_url": url})
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "website_url"]
    assert await _read(client, student) == first


async def test_maximum_normalised_url_is_stored(client, student):
    first = await create_student(client, student)
    url = "a" * 188 + ".com"
    response = await _put(client, student, "contacts", first["version"], body=CONTACTS | {"website_url": url})
    assert response.status_code == 200
    assert (await _read(client, student))["contacts"]["website_url"] == "https://" + url


async def test_project_url_invalid_does_not_write(client, student):
    first = await create_student(client, student)
    response = await client.post(f"{STUDENT_URL}/projects", headers=student.headers, json={
        "version": first["version"], "account_id": student.id, "title": "Example", "description": None,
        "url": "a" * 189 + ".com",
    })
    assert response.status_code == 422
    assert response.json()["detail"][0]["loc"] == ["body", "url"]
    assert await _read(client, student) == first


async def test_role_precedes_field_validation_and_origin_is_checked(client, student, employer):
    first = await create_student(client, student)
    url = f"{STUDENT_URL}/sections/about-you"
    for headers, status, code in (({}, 401, "not_signed_in"), (employer.headers, 403, "wrong_role")):
        response = await client.put(url, headers=headers, json={})
        assert response.status_code == status and response.json()["detail"]["code"] == code
    response = await client.put(url, headers=student.headers | {"Origin": "https://other.example"}, json={
        "version": first["version"], "account_id": student.id, **ABOUT,
    })
    assert response.status_code == 403
    assert await _read(client, student) == first


async def test_profile_missing_is_reported_only_after_account_check(client, student, student_with_profile):
    stale_account = await _put(client, student, "about-you", account_id=student_with_profile.id)
    assert stale_account.status_code == 409 and stale_account.json()["detail"]["code"] == "account_changed"
    missing_profile = await _put(client, student, "about-you")
    assert missing_profile.status_code == 404 and missing_profile.json()["detail"]["code"] == "profile_not_found"


async def test_account_changed_at_matching_version_leaks_no_profile_and_saves_nothing(
    client, student, student_with_profile,
):
    original = await create_student(client, student)
    current = await _read(client, student_with_profile)
    assert original["version"] == current["version"]
    response = await _put(client, student_with_profile, "about-you", original["version"], account_id=student.id)
    assert response.status_code == 409
    detail = response.json()["detail"]
    assert detail["code"] == "account_changed" and "profile" not in detail
    assert await _read(client, student) == original
    assert await _read(client, student_with_profile) == current


async def test_retry_after_a_different_section_changed_preserves_both_writes(client, student):
    initial = await create_student(client, student, projects=[{"title": "Campus bot"}])
    first = await _put(client, student, "about-you", initial["version"])
    assert first.status_code == 200
    changed = first.json()
    contacts = CONTACTS | {"telegram": "@campus_example"}
    stale = await _put(client, student, "contacts", initial["version"], body=contacts)
    assert stale.status_code == 409
    assert stale.json()["detail"]["code"] == "version_conflict"
    assert stale.json()["detail"]["profile"] == changed == await _read(client, student)
    retry = await _put(client, student, "contacts", changed["version"], body=contacts)
    assert retry.status_code == 200
    latest = retry.json()
    assert latest == changed | {
        "contacts": CONTACTS | {"telegram": "campus_example"},
        "version": changed["version"] + 1, "updated_at": latest["updated_at"],
    }
    assert await _read(client, student) == latest
