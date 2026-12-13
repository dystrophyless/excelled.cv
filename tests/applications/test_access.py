from datetime import datetime


from src.applications.models import ApplicationStage
from tests.applications.conftest import FILENAME, ORIGINAL, applicants_url, change_application
from tests.applications.test_pipeline import ITEM_KEYS, WITHDRAWN_KEYS, candidate_factory, seed_applicant  # noqa: F401


async def test_detail_exact_fields_with_sent_cv_and_hidden_profile(client, db, employer, make_vacancy, candidate_factory):
    profile, _ = await candidate_factory("applicant", visible=False, told=False, with_cv=True, skills=["Excel"])
    vacancy = await make_vacancy(employer)
    identifier = await seed_applicant(db, profile, vacancy.id, ApplicationStage.interview)
    response = await client.get(f"{applicants_url(vacancy.id)}/{identifier}", headers=employer.headers)
    assert (response.status_code, response.headers.get("Cache-Control")) == (200, "no-store")
    item = response.json()
    assert item.keys() == (ITEM_KEYS - {"interview_at"}) | {
        "profile_id", "vacancy", "gpa", "about", "looking_for_fields", "position_types", "projects", "experiences", "languages",
        "skills", "email", "contacts", "note", "interview", "cv",
    }
    assert item["profile_id"] == profile and item["id"] == identifier
    assert item["vacancy"] == {"id": vacancy.id, "title": vacancy.title}
    assert item["email"] == "applicant@example.test" and item["contacts"]["telegram"] == "bike_share_student"
    assert item["projects"][0]["title"] == "Bike-share dashboard" and item["languages"][0]["language"] == "English"
    assert item["skills"] == [{"name": "Excel"}] and item["note"] == "Fictional applicant note."
    assert item["interview"]["location"] == "Reading room" and item["match"]["percent"] == 0
    assert item["cv"].keys() == {"file_name", "size_bytes", "copied_at"}
    assert item["cv"]["file_name"] == FILENAME and item["cv"]["size_bytes"] == len(ORIGINAL)
    assert datetime.fromisoformat(item["cv"]["copied_at"]) == datetime.fromisoformat(item["applied_at"])


async def test_withdrawn_detail_is_reduced_and_cv_is_gone(client, applicant_scenario, apply_scenario):
    path, entry, headers = applicant_scenario
    assert (await change_application(apply_scenario, entry, "withdraw")).status_code == 200
    page = f"{path}/{entry['id']}"
    response = await client.get(page, headers=headers)
    assert response.status_code == 200 and response.json().keys() == WITHDRAWN_KEYS
    assert response.json()["stage"] == "withdrawn"
    cv = await client.get(page + "/cv", headers=headers)
    missing = await client.get(path + "/99999", headers=headers)
    assert cv.status_code == missing.status_code == 404 and cv.content == missing.content


async def test_one_detail_404_for_all_mismatches(client, applicant_scenario, employer, other_employer, make_vacancy):
    path, entry, owner = applicant_scenario
    identifier = entry["id"]
    different = await make_vacancy(employer)
    responses = []
    for root, app_id, headers in (
        (path, identifier, other_employer.headers), (applicants_url(different.id), identifier, owner),
        (path, 999999, owner), (path, 2**31, owner), (path, 0, owner),
        (applicants_url(2**31), identifier, owner), (applicants_url(999999), identifier, owner),
    ):
        page = f"{root}/{app_id}"
        responses += [await client.get(page, headers=headers), await client.get(page + "/cv", headers=headers),
                      await client.put(page + "/stage", headers=headers, json={"version": 1, "stage": "interview"})]
    assert all(r.status_code == 404 and r.headers.get("Cache-Control") == "no-store" for r in responses)
    assert len({r.content for r in responses}) == 1
    detail = responses[0].json()["detail"]
    assert isinstance(detail, dict) and detail["code"] == "applicant_not_available"


async def test_applicant_routes_keep_guard_errors(client, applicant_scenario, student_with_profile, employer_without_profile):
    path, entry, _ = applicant_scenario
    page = f"{path}/{entry['id']}"
    for headers, status, code in (({}, 401, "not_signed_in"), (student_with_profile.headers, 403, "wrong_role"),
                                  (employer_without_profile.headers, 403, "company_profile_required")):
        for url in (path, path + "/summary", page, page + "/cv"):
            r = await client.get(url, headers=headers)
            assert r.status_code == status and r.json()["detail"]["code"] == code
        r = await client.put(page + "/stage", headers=headers, json={"version": 1, "stage": "offer"})
        assert r.status_code == status and r.json()["detail"]["code"] == code


async def test_detail_carries_experience_for_an_active_applicant_hidden_from_candidates(
    client, db, employer, other_employer, make_vacancy, candidate_factory,
):
    from tests.candidates.helpers import EXPERIENCE_JSON, invented_experience

    profile, _ = await candidate_factory("exp-active", visible=False, told=False, skills=["Excel"])
    other, _ = await candidate_factory("exp-plain", skills=["Excel"])
    for entry in invented_experience():
        entry.profile_id = profile
        db.add(entry)
    await db.commit()
    vacancy = await make_vacancy(employer)
    identifier = await seed_applicant(db, profile, vacancy.id, ApplicationStage.new)
    plain = await seed_applicant(db, other, vacancy.id, ApplicationStage.new)
    path = applicants_url(vacancy.id)
    detail = await client.get(f"{path}/{identifier}", headers=employer.headers)
    assert detail.status_code == 200 and detail.json()["experiences"] == EXPERIENCE_JSON
    assert set(detail.json()["projects"][0]) == {"title", "description", "url"}
    assert all(
        set(entry) == {"role", "organisation", "kind", "start", "end", "description"}
        for entry in detail.json()["experiences"]
    )
    assert (await client.get(f"{path}/{plain}", headers=employer.headers)).json()["experiences"] == []
    page = await client.get(path, headers=employer.headers)
    assert page.status_code == 200 and len(page.json()["items"]) == 2
    assert "experience" not in page.text and "QA intern" not in page.text
    refused = await client.get(f"{path}/{identifier}", headers=other_employer.headers)
    assert refused.status_code == 404 and "QA intern" not in refused.text


async def test_withdrawn_detail_has_no_projects_and_no_experience(client, db, employer, make_vacancy, candidate_factory):
    from tests.candidates.helpers import invented_experience

    profile, _ = await candidate_factory("exp-withdrawn", skills=["Excel"])
    for entry in invented_experience():
        entry.profile_id = profile
        db.add(entry)
    await db.commit()
    vacancy = await make_vacancy(employer)
    identifier = await seed_applicant(db, profile, vacancy.id, ApplicationStage.withdrawn)
    response = await client.get(f"{applicants_url(vacancy.id)}/{identifier}", headers=employer.headers)
    assert response.status_code == 200 and response.json().keys() == WITHDRAWN_KEYS
    assert "QA intern" not in response.text and "Bike-share" not in response.text
