"""Verify the actual OpenRouter request carries only the scrubbed facts."""

import asyncio
import base64
import json
from datetime import timedelta

import httpx
import pytest

from src.catalog.enums import City, LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.main import app
from src.matching.reasons import ReasonService
from src.profiles.models import StudentLanguage, StudentProject
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.matching.test_reasons_basic import NOW


async def test_provider_request_omits_contacts_name_and_cv(db, make_user, make_student_profile, employer, make_vacancy):
    name = "Zevra Nivott"
    tech = "Chart.js, Node.js and Vue.js"
    kept = f"From 2019-2023 and since 01.09.2020 I served 3 000 000 users with {tech}. A big one."
    # Domains equal to a skill or technology name are still contact details.
    domains = ["ivanpetrov.dev", "nodejs.org", "my-portfolio.dev", "https://node.js/x", "www.example.kz", "mail@node.js"]
    phone = "+1 (202) 555-0142"
    embedded_email = "inline@fictional.example"
    handle = "@inline_zeph"
    github = "https://github.com/inline-zephyr"
    embedded = [name, phone, embedded_email, handle, github]
    # Stored values written the way a student writes them in prose, glued to words and without "@".
    stored_in_text = ["profile_only_moon", "contact-gh", "Almaty", "private-cv-file", "tel+1 (202) 555-0127x12",
                      "tel202-555-0104x12", "+7 999 123 45 67ext 12"]
    private_text = " ".join([*embedded, *domains, *stored_in_text])

    account_email = "account-only@fictional.example"
    contacts = {
        "phone": "+1 (202) 555-0127",
        "whatsapp": "+1 (202) 555-0191",
        "telegram": "profile_only_moon",
        "linkedin_url": "https://linkedin.com/in/contact-only",
        "github_url": "https://github.com/contact-gh",
        "website_url": "https://profile-only.example",
    }
    project_url = "https://project-only.example"
    cv_marker = "CVONLY83946PAPERMETEOR"
    cv_name = "private-cv-file.pdf"
    cv_content = f"%PDF-1.7\n% {cv_marker}\n%%EOF\n".encode("ascii")
    profile = await make_student_profile(
        await make_user(email=account_email), full_name=name, city=City.almaty,
        # university is String(120): a short subset of the private values, not all of private_text.
        university=f"Meteor College {name} {phone} {handle} {stored_in_text[0]}", about=f"{kept} {private_text}",
        looking_for_fields=[VacancyField.data_analytics], position_types=[VacancyType.full_time], **contacts,
    )
    profile_id = profile.id
    db.add_all([
        StudentCv(profile_id=profile_id, file_name=cv_name, format=CvFormat.pdf,
                  size_bytes=len(cv_content), content=cv_content),
        StudentLanguage(profile_id=profile_id, language="English Zevra", level=LanguageLevel.fluent, position=0),
        StudentProject(profile_id=profile_id, title="Orbital Notebook Nivott", position=0,
                       description=f"A notebook for observations. {kept} {private_text}", url=project_url),
        StudentSkill(profile_id=profile_id, key=skill_key("Python"), name="Python", position=0),
    ])
    await db.commit()
    vacancy = await make_vacancy(
        employer, status=VacancyStatus.open, required=["Python", "Vue.js"], closes_at=NOW + timedelta(days=1),
        title=f"Analyst {name}", field=VacancyField.data_analytics, type=VacancyType.full_time,
        description=f"Maintain the catalogue with {tech}. Ask {name.upper()} at {phone}. {private_text}",
    )

    requests = []

    async def provider(request):
        requests.append(request.content)
        return httpx.Response(503)

    service = ReasonService(clock=lambda: NOW, api_key="invented", transport=httpx.MockTransport(provider))
    try:
        snapshot, pending = await service.read_and_admit(profile_id)
        assert snapshot.state == "matched" and pending is True
        task, = service.tasks
        await asyncio.wait_for(task, timeout=5)
    finally:
        await service.shutdown()

    raw, = requests
    body = json.loads(raw)
    facts = json.loads(body["messages"][1]["content"])
    # Inspect the actual wire body as well as the decoded facts, including all messages.
    wire = raw.decode().casefold()
    decoded = json.dumps(facts, ensure_ascii=False).casefold()
    privates = [*embedded, *domains, *stored_in_text, *name.split(), account_email, *contacts.values(), project_url,
                cv_name, cv_marker, base64.b64encode(cv_content).decode("ascii"),
                "profile_only_moon", "contact-gh", "inline-zephyr", "private-cv-file", "almaty", "555-0127", "555-0104",
                "999 123", "contact-only", "profile-only"]
    for private in privates:
        assert private.casefold() not in wire, private
        assert private.casefold() not in decoded, private

    assert set(facts) == {"student", "opportunities"}
    student = facts["student"]
    assert set(student) == {"records"}
    records = student["records"]
    assert [record["kind"] for record in records] == ["about", "project", "education"]
    assert [record["source_id"] for record in records] == ["s1", "s2", "s3"]
    about, project, education = records
    assert about["about"].startswith(kept + " ")  # Dates, years, big numbers, technologies, "I"/"A" survive.
    assert project["description"].startswith(f"A notebook for observations. {kept} ")
    assert education["university"].startswith("Meteor College [")
    assert set(project) == {"source_id", "kind", "title", "description"}
    assert project["title"] == "Orbital Notebook [redacted]"
    opportunity, = facts["opportunities"]
    assert set(opportunity) == {"id", "records"}
    assert opportunity["id"] == vacancy.id
    assert "Analyst" not in decoded  # The display title does not leave the server.
    description, = opportunity["records"]
    assert description["description"].startswith(f"Maintain the catalogue with {tech}. Ask [redacted] at [phone]. ")
    assert '"data_analytics"' not in decoded and '"full_time"' not in decoded
    assert "[removed]" not in wire


@pytest.mark.parametrize("path", [
    "/api/student/matches", "/api/student/matches/anything", "/api/student/opportunities",
    "/api/student/opportunities/1", "/api/student/profile-analysis",
])
async def test_private_routes_are_never_stored_whatever_the_status(path):
    # No credentials: the answer is an error, and it must still carry no-store.
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False),
                                 base_url="http://test") as client:
        response = await client.get(path)
    assert response.status_code >= 400
    assert response.headers["cache-control"] == "no-store"
