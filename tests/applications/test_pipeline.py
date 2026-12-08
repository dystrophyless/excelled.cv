import base64
import json
from datetime import UTC, datetime, timedelta

import pytest

from src.applications.models import Application, ApplicationCv, ApplicationStage
from src.catalog.enums import VacancyField
from src.vacancies.models import VacancyStatus
from tests.applications.conftest import FILENAME, ORIGINAL, applicants_url
from tests.candidates.conftest import candidate_factory  # noqa: F401 - invented profile fixture

NOW = datetime(2026, 12, 8, 12, tzinfo=UTC)
WITHDRAWN_KEYS = {"id", "stage", "full_name", "applied_at", "withdrawn_at"}
ITEM_KEYS = {"id", "version", "stage", "full_name", "university", "degree", "major", "study_year", "graduated",
             "city", "applied_at", "stage_changed_at", "interview_at", "match"}


async def seed_applicant(db, profile_id, vacancy_id, stage=ApplicationStage.new, applied_at=NOW):
    row = Application(profile_id=profile_id, vacancy_id=vacancy_id, stage=stage, note="Fictional applicant note.",
                      applied_at=applied_at, stage_changed_at=applied_at,
                      interview_at=NOW, interview_location="Reading room", interview_note="Second floor",
                      withdrawn_at=NOW if stage == ApplicationStage.withdrawn else None,
                      withdrawn_from=ApplicationStage.interview if stage == ApplicationStage.withdrawn else None)
    db.add(row)
    await db.flush()
    db.add(ApplicationCv(application_id=row.id, file_name=FILENAME, size_bytes=len(ORIGINAL), format="pdf",
                         content=ORIGINAL, copied_at=applied_at))
    await db.commit()
    return row.id


@pytest.mark.parametrize("status", list(VacancyStatus))
async def test_summary_and_stage_rows_in_every_vacancy_status(client, db, employer, make_vacancy, candidate_factory, status):
    vacancy = await make_vacancy(employer, status=status, field=VacancyField.data_analytics, required=["Python"])
    path = applicants_url(vacancy.id)
    empty = await client.get(path + "/summary", headers=employer.headers)
    assert empty.status_code == 200
    assert empty.json() == {"counts": dict.fromkeys(ApplicationStage, 0), "total": 0}
    rows = {}
    for stage in ApplicationStage:
        profile, _ = await candidate_factory(f"pipeline-{stage}", visible=False, told=False, skills=["Python"])
        identifier = await seed_applicant(db, profile, vacancy.id, stage)
        rows[stage] = identifier
    summary = await client.get(path + "/summary", headers=employer.headers)
    assert summary.status_code == 200
    assert summary.json() == {"counts": dict.fromkeys(ApplicationStage, 1), "total": 7}
    for stage, identifier in rows.items():
        response = await client.get(path, headers=employer.headers, params={"stage": stage})
        assert response.status_code == 200
        [item] = response.json()["items"]
        assert (item["id"], item["stage"], response.json()["next_cursor"]) == (identifier, stage, None)
        if stage == ApplicationStage.withdrawn:
            assert item.keys() == WITHDRAWN_KEYS
        else:
            assert item.keys() == ITEM_KEYS and item["degree"] == "bachelor"
            assert item["match"]["percent"] == 100
            assert item["match"]["required"] == {"have": ["Python"], "lack": []}
            assert item["match"]["reason"] is None
            if stage == ApplicationStage.interview:
                assert datetime.fromisoformat(item["interview_at"]) == NOW
            else:
                assert item["interview_at"] is None


async def test_keyset_order_limits_and_stage_default(client, db, employer, make_vacancy, candidate_factory):
    vacancy = await make_vacancy(employer)
    path = applicants_url(vacancy.id)
    ids = []
    for i in range(26):
        profile, _ = await candidate_factory(f"page-{i}", skills=[])
        applied = NOW - timedelta(days=i % 3)
        ids.append((applied, await seed_applicant(db, profile, vacancy.id, applied_at=applied)))
    seen = []
    params = {"limit": 5}
    for size in (5, 20, 1):
        response = await client.get(path, params=params, headers=employer.headers)
        assert response.status_code == 200
        page = response.json()
        assert len(page["items"]) == size
        seen += [item["id"] for item in page["items"]]
        params = {"limit": 20, "cursor": page["next_cursor"]}
    assert params["cursor"] is None
    assert seen == [identifier for _, identifier in sorted(ids, reverse=True)]
    for limit in (0, 21):
        assert (await client.get(path, params={"limit": limit}, headers=employer.headers)).status_code == 422


def _token(at, identifier):
    return base64.urlsafe_b64encode(json.dumps({"at": at, "id": identifier}).encode()).decode().rstrip("=")


@pytest.mark.parametrize("cursor", ["", "!", "x" * 513, _token("2026-12-08T12:00:00", 1),
                                    _token(NOW.isoformat(), 2**31), _token(NOW.isoformat(), True)])
async def test_invalid_cursor(client, employer, make_vacancy, cursor):
    vacancy = await make_vacancy(employer)
    response = await client.get(applicants_url(vacancy.id), params={"cursor": cursor}, headers=employer.headers)
    assert response.status_code == 422 and response.json()["detail"]["code"] == "invalid_cursor"


async def test_matching_is_current_without_eligibility_or_score_cutoff(
    client, db, employer, make_vacancy, candidate_factory,
):
    vacancy = await make_vacancy(employer, field=VacancyField.backend,
                                 required=["Python", "SQL", "Git", "Docker", "Linux"])
    path = applicants_url(vacancy.id)
    expected = {}
    for label, skills, flags, score in (
        ("hidden", ["Python"], {"visible": False}, 18),
        ("untold", ["Python"], {"told": False}, 18),
        ("other-skill", ["Excel"], {}, 0),
        ("no-skills", [], {}, 0),
        ("low-match", ["Python"], {}, 18),
    ):
        profile, _ = await candidate_factory(label, skills=skills, **flags)
        expected[await seed_applicant(db, profile, vacancy.id)] = score
    response = await client.get(path, headers=employer.headers)
    assert response.status_code == 200
    assert {row["id"]: row["match"]["percent"] for row in response.json()["items"]} == expected
    for identifier, score in expected.items():
        detail = await client.get(f"{path}/{identifier}", headers=employer.headers)
        assert detail.status_code == 200 and detail.json()["match"]["percent"] == score

    unscored = await make_vacancy(employer, required=[], nice=[])
    identifier = await seed_applicant(db, profile, unscored.id)
    path = applicants_url(unscored.id)
    assert (await client.get(path, headers=employer.headers)).json()["items"][0]["match"] is None
    assert (await client.get(f"{path}/{identifier}", headers=employer.headers)).json()["match"] is None


async def test_collection_404_uniform(client, employer, other_employer, make_vacancy):
    own = await make_vacancy(employer)
    for suffix in ("", "/summary"):
        responses = []
        for identifier in (own.id, 999999, -1, 2**31):
            responses.append(await client.get(applicants_url(identifier) + suffix, headers=other_employer.headers))
        assert all(r.status_code == 404 and r.headers.get("Cache-Control") == "no-store" for r in responses)
        assert len({r.content for r in responses}) == 1
        assert responses[0].json().get("detail") == {"code": "vacancy_not_found", "message": "Vacancy not found."}
