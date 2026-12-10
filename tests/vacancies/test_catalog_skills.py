from sqlalchemy import select

from src.skills.models import Skill
from src.skills.normalize import skill_key
from src.skills.repository import upsert_skills


async def test_the_catalog_is_public_and_complete(client):
    response = await client.get("/api/catalog")

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "types", "fields", "cities", "formats", "industries", "company_sizes", "degrees", "language_levels", "currencies",
    }
    assert {"value": "full_time", "label": "Full-time"} in body["types"]
    assert {"value": "on_site", "label": "On-site"} in body["formats"]
    assert [o["value"] for o in body["types"]] == ["internship", "full_time", "part_time", "research"]
    assert {"value": "almaty", "label": "Almaty"} in body["cities"]
    assert {"value": "1_10", "label": "1–10 employees"} in body["company_sizes"]
    assert {"value": "bachelor", "label": "Bachelor's", "max_year": 4} in body["degrees"]
    assert [o["value"] for o in body["language_levels"]] == ["native", "fluent", "intermediate", "basic"]


async def test_fields_are_refined_and_explained(client):
    body = (await client.get("/api/catalog")).json()
    fields = body["fields"]
    values = [field["value"] for field in fields]
    assert values == [
        "backend", "frontend", "mobile", "data_analytics", "data_science", "data_engineering",
        "qa", "design", "devops", "security", "product", "finance", "marketing", "sales", "hr",
        "logistics", "project_management", "engineering", "education", "healthcare", "law", "media",
        "graphic_design", "translation", "other",
    ]
    assert len(fields) == 25
    assert "data" not in values
    assert all(set(field) == {"value", "label", "description", "group"} and field["description"] for field in fields)
    assert [field["group"] for field in fields] == ["it"] * 11 + ["non_it"] * 13 + ["other"]
    assert len({field["label"] for field in fields}) == 25
    labels = {field["value"]: field["label"] for field in fields}
    assert {key: labels[key] for key in ("finance", "education", "healthcare", "media")} == {
        "finance": "Finance and Accounting", "education": "Education and Teaching",
        "healthcare": "Medicine and Healthcare", "media": "Media and Journalism",
    }
    industries = {industry["value"]: industry["label"] for industry in body["industries"]}
    assert {key: industries[key] for key in ("finance", "education", "healthcare", "media")} == {
        "finance": "Finance & banking", "education": "Education", "healthcare": "Healthcare", "media": "Media & marketing",
    }
    assert {"value": "qa", "label": "QA", "description": "Tests software and finds bugs before users do", "group": "it"} in fields


async def test_skill_suggestions_need_a_session(client):
    response = await client.get("/api/skills?q=py")

    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "not_signed_in"


async def test_skill_suggestions_match_the_start_of_a_name(client, db, employer):
    await upsert_skills(db, ["Python", "PyTorch", "SQL", "Spark"])
    await db.commit()

    response = await client.get("/api/skills?q=Py", headers=employer.headers)

    assert response.status_code == 200
    assert response.json() == {"skills": ["Python", "PyTorch"]}


async def test_skill_suggestions_work_for_students_too(client, db, student):
    await upsert_skills(db, ["Docker"])
    await db.commit()

    response = await client.get("/api/skills?q=d", headers=student.headers)

    assert response.json() == {"skills": ["Docker"]}


async def test_suggestions_without_a_query_are_capped_at_ten(client, db, employer):
    await upsert_skills(db, [f"Skill {i:02d}" for i in range(15)])
    await db.commit()

    response = await client.get("/api/skills", headers=employer.headers)

    assert len(response.json()["skills"]) == 10


async def test_one_skill_in_different_spellings_is_stored_once(db):
    first = await upsert_skills(db, ["Python", " python ", "PYTHON"])
    second = await upsert_skills(db, ["python"])
    await db.commit()

    rows = (await db.execute(select(Skill))).scalars().all()
    assert len(rows) == 1
    assert rows[0].key == skill_key("Python") == "python"
    assert list(first) == list(second) == ["python"]
    assert first["python"].id == second["python"].id


async def test_a_vacancy_with_the_retired_data_field_is_refused(client, employer):
    from .helpers import URL, complete

    refused = await client.post(URL, json=complete(field="data"), headers=employer.headers)
    accepted = await client.post(URL, json=complete(field="data_engineering"), headers=employer.headers)

    assert refused.status_code == 422
    assert accepted.status_code == 201
    assert accepted.json()["field"] == "data_engineering"
