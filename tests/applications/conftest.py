from dataclasses import dataclass, field

import httpx
import pytest
from sqlalchemy import func, select

from src.applications.models import Application, ApplicationCv
from src.database import SessionMaker
from src.vacancies.models import VacancyStatus
from tests.cv.helpers import pdf_bytes, upload

ORIGINAL = pdf_bytes()
REPLACEMENT = pdf_bytes(size=100)
FILENAME = "Library Intern CV.pdf"
OPPORTUNITIES = "/api/student/opportunities"
VACANCIES = "/api/company/vacancies"


@dataclass(frozen=True)
class ApplyScenario:
    client: httpx.AsyncClient
    headers: dict[str, str] = field(repr=False)
    vacancy_id: int
    cv_id: str

    async def send(self, **data):
        return await self.client.post(f"{OPPORTUNITIES}/{self.vacancy_id}/application", headers=self.headers,
                                      json={"cv_id": self.cv_id} | data)

    async def edit_cv(self, *, remove=False):
        path = f"/api/student/cv/{self.cv_id}"
        if remove:
            result = await self.client.delete(path, headers=self.headers)
            assert result.status_code == 204, result.text
            return None
        result = await self.client.put(path, content=REPLACEMENT,
                                       headers=self.headers | {"X-File-Name": "Replacement.pdf"})
        assert result.status_code == 200, result.text
        body = result.json()
        return {key: body[key] for key in ("id", "file_name", "size_bytes", "uploaded_at")}


@pytest.fixture
async def apply_scenario(client, student_with_profile, employer, make_vacancy):
    response = await upload(client, student_with_profile, ORIGINAL, name=FILENAME)
    assert response.status_code == 201, response.text
    vacancy = await make_vacancy(employer, status=VacancyStatus.open)
    return ApplyScenario(client, student_with_profile.headers, vacancy.id, response.json()["id"])


async def assert_empty():
    async with SessionMaker() as db:
        for model in (Application, ApplicationCv):
            assert await db.scalar(select(func.count()).select_from(model)) == 0


async def assert_original_copy(application_id):
    async with SessionMaker() as db:
        copy = (await db.execute(
            select(ApplicationCv.file_name, ApplicationCv.size_bytes, ApplicationCv.content)
            .where(ApplicationCv.application_id == application_id)
        )).one()
    assert copy == (FILENAME, len(ORIGINAL), ORIGINAL)


APPLICATIONS = "/api/student/applications"


async def send_for_tracking(scenario, **data):
    response = await scenario.send(**data)
    assert response.status_code == 201, response.text
    return response.json()


def change_application(scenario, entry, action, **body):
    return scenario.client.post(f"{APPLICATIONS}/{entry['id']}/{action}", headers=scenario.headers,
                                json={"version": entry["version"]} | body)


def applicants_url(vacancy_id):
    return f"{VACANCIES}/{vacancy_id}/applicants"


@pytest.fixture
async def applicant_scenario(apply_scenario, employer):
    entry = await send_for_tracking(apply_scenario, note="I sorted the donated books.")
    return (applicants_url(apply_scenario.vacancy_id), entry, employer.headers)
