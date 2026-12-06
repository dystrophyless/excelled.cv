import pytest

from src.catalog.enums import VacancyField
from src.vacancies.models import VacancyStatus

LIST = "/api/student/opportunities"


async def save_skills(client, account, names):
    response = await client.put(
        "/api/student/skills",
        headers=account.headers,
        json={"account_id": account.id, "skills": names, "skills_version": 1, "suggestions_version": 1},
    )
    assert response.status_code == 200, response.text


async def assert_match(client, account, vacancy_id, expected):
    listing = await client.get(LIST, headers=account.headers)
    detail = await client.get(f"{LIST}/{vacancy_id}", headers=account.headers)
    assert (listing.status_code, detail.status_code) == (200, 200)
    item = next(item for item in listing.json()["items"] if item["id"] == vacancy_id)
    assert item["match"] == detail.json()["match"] == expected


async def test_the_same_opportunity_has_a_match_for_each_student(
    client, student_with_profile, student, make_student_profile, employer, make_vacancy
):
    await make_student_profile(student.user, looking_for_fields=[VacancyField.frontend])
    await save_skills(client, student_with_profile, ["python", "SQL"])
    await save_skills(client, student, ["Docker"])
    vacancy = await make_vacancy(
        employer, status=VacancyStatus.open, required=["Python", "SQL", "Docker"], nice=["Redis"],
    )
    for account, percent, field_match, have, lack in (
        (student_with_profile, 57, True, ["Python", "SQL"], ["Docker"]),
        (student, 23, False, ["Docker"], ["Python", "SQL"]),
    ):
        await assert_match(client, account, vacancy.id, {
            "status": "scored", "percent": percent, "field_match": field_match,
            "required": {"have": have, "lack": lack}, "nice": {"have": [], "lack": ["Redis"]}, "reason": None,
        })


@pytest.mark.parametrize("field,field_match", [(VacancyField.backend, True), (VacancyField.frontend, False)])
async def test_no_vacancy_skills_keeps_field_match(
    client, student_with_profile, employer, make_vacancy, field, field_match,
):
    await save_skills(client, student_with_profile, ["Python"])
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, required=[], field=field)
    await assert_match(client, student_with_profile, vacancy.id, {
        "status": "not_enough_data", "percent": None, "field_match": field_match,
        "required": None, "nice": None, "reason": None,
    })


@pytest.mark.parametrize("required", [[], ["Python"]])
async def test_no_saved_skills_takes_precedence(client, student_with_profile, employer, make_vacancy, required):
    vacancy = await make_vacancy(employer, status=VacancyStatus.open, required=required)
    await assert_match(client, student_with_profile, vacancy.id, {
        "status": "no_skills", "percent": None, "field_match": None,
        "required": None, "nice": None, "reason": None,
    })
