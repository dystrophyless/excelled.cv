import math
from time import perf_counter

import pytest

from src.applications.models import Application, ApplicationCv, ApplicationStage
from src.catalog.enums import City, Degree, LanguageLevel, VacancyField, VacancyType
from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
from src.student_skills.models import StudentSkill
from src.users.models import User, UserRole
from src.vacancies.models import VacancyStatus
from tests.applications.conftest import FILENAME, ORIGINAL, applicants_url
from tests.applications.test_pipeline import NOW

pytestmark = pytest.mark.usefixtures("pipeline_clock")


@pytest.fixture
def pipeline_clock(freeze_now):
    freeze_now(NOW)


async def test_employer_pipeline_performance(client, db, employer, make_vacancy, capsys):
    vacancy = await make_vacancy(employer, status=VacancyStatus.closed, field=VacancyField.data_analytics,
                                 required=["Python", "SQL", "Git", "Docker", "Linux"], nice=["Excel"])
    users = [User(email=f"library-applicant-{i}@example.test", role=UserRole.student, hashed_password="not-for-login")
             for i in range(500)]
    db.add_all(users)
    await db.flush()
    profiles = [StudentProfile(
        user_id=user.id, full_name=f"Library Student {i + 1}", university="Example Technical University",
        degree=Degree.bachelor, major="Information Systems", study_year=2 + i % 3, city=City.almaty,
        about="Built a dashboard for local library bookings.", looking_for_fields=[VacancyField.data_analytics],
        position_types=[VacancyType.internship],
        projects=[StudentProject(position=0, title="Library dashboard", description="Tracked reservations in SQL.")],
        languages=[StudentLanguage(position=0, language="English", level=LanguageLevel.fluent)],
    ) for i, user in enumerate(users)]
    db.add_all(profiles)
    await db.flush()
    db.add_all(StudentSkill(profile_id=profile.id, key=name.lower(), name=name, position=position)
               for profile in profiles for position, name in enumerate(("Python", "SQL", "Excel")))
    applications = [Application(profile_id=profile.id, vacancy_id=vacancy.id,
                                stage=ApplicationStage.new if i % 2 else ApplicationStage.shortlisted,
                                applied_at=NOW, stage_changed_at=NOW, note="I tracked library bookings.")
                    for i, profile in enumerate(profiles)]
    db.add_all(applications)
    await db.flush()
    db.add_all(ApplicationCv(application_id=entry.id, file_name=FILENAME, size_bytes=len(ORIGINAL),
                              format="pdf", content=ORIGINAL, copied_at=NOW) for entry in applications)
    await db.commit()

    path = applicants_url(vacancy.id)
    headers = employer.headers
    summary = await client.get(f"{path}/summary", headers=headers)
    assert summary.status_code == 200 and summary.json()["total"] == 500
    assert summary.json()["counts"]["new"] == 250
    first = await client.get(path, headers=headers, params={"limit": 5})
    assert first.status_code == 200 and len(first.json()["items"]) == 5 and first.json()["next_cursor"]
    identifier = first.json()["items"][0]["id"]
    detail = await client.get(f"{path}/{identifier}", headers=headers)
    assert detail.status_code == 200 and detail.json()["id"] == identifier

    async def measure(target):
        times = []
        for _ in range(30):
            start = perf_counter()
            response = await client.get(target, headers=headers)
            times.append((perf_counter() - start) * 1000)
            assert response.status_code == 200
        return sorted(times)[math.ceil(0.95 * len(times)) - 1]

    p95 = {label: await measure(target) for label, target in (
        ("summary", f"{path}/summary"), ("page", f"{path}?limit=5"), ("detail", f"{path}/{identifier}"),
    )}
    with capsys.disabled():
        print("\nApplicants p95 (500 applicants): " + "; ".join(f"{key}={value:.2f} ms" for key, value in p95.items()))
    assert all(value < 300 for value in p95.values()), p95
