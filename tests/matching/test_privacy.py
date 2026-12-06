"""Verify the actual OpenRouter request carries only the scrubbed facts."""

import asyncio
import base64
import json
from datetime import timedelta

import httpx

from src.catalog.enums import LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.matching.reasons import ReasonService
from src.profiles.models import StudentLanguage, StudentProject
from src.skills.normalize import skill_key
from src.skills.repository import upsert_skills
from src.student_skills.models import StudentSkill
from src.vacancies.models import VacancyStatus
from tests.matching.test_reasons_basic import NOW


async def test_provider_request_omits_contacts_name_and_cv(db, make_user, make_student_profile, employer, make_vacancy):
    name = "Zevra Nivott"
    dotted_skills = "Node.js, ASP.NET, Socket.IO, and Vue.js"
    dotted_contacts = ["nodejs.org", "my-portfolio.dev", "https://node.js/x", "www.example.kz", "mail@node.js"]
    dotted_contact_text = " ".join(dotted_contacts)
    phone = "+1 (202) 555-0142"
    embedded_email = "inline@fictional.example"
    handle = "@inline_zeph"
    github = "https://github.com/inline-zephyr"
    embedded = [name, phone, embedded_email, handle, github]
    contact_text = " ".join(embedded)

    account_email = "account-only@fictional.example"
    contacts = {
        "phone": "+1 (202) 555-0127",
        "whatsapp": "+1 (202) 555-0191",
        "telegram": "@profile_only_moon",
        "linkedin_url": "https://linkedin.com/in/contact-only",
        "github_url": "https://github.com/contact-only",
        "website_url": "https://profile-only.example",
    }
    project_url = "https://project-only.example"
    cv_marker = "CVONLY83946PAPERMETEOR"
    cv_name = "private-cv-file.pdf"
    cv_content = f"%PDF-1.7\n% {cv_marker}\n%%EOF\n".encode("ascii")
    profile = await make_student_profile(
        await make_user(email=account_email), full_name=name,
        university=f"Meteor College {contact_text}", about=f"I build libraries with {dotted_skills}. {contact_text} {dotted_contact_text}",
        looking_for_fields=[VacancyField.data_analytics], position_types=[VacancyType.full_time], **contacts,
    )
    profile_id = profile.id
    db.add_all([
        StudentCv(profile_id=profile_id, file_name=cv_name, format=CvFormat.pdf,
                  size_bytes=len(cv_content), content=cv_content),
        StudentLanguage(profile_id=profile_id, language="English Zevra", level=LanguageLevel.fluent, position=0),
        StudentProject(profile_id=profile_id, title="Orbital Notebook Nivott", position=0,
                       description=f"A notebook for observations using {dotted_skills}. {contact_text}", url=project_url),
    ])
    # One contact per saved skill to keep each value within the 40-character model limit.
    db.add_all(StudentSkill(profile_id=profile_id, key=skill_key(value), name=value, position=i)
               for i, value in enumerate(["Python", *(f"Topic {private}" for private in embedded), "Socket.IO"]))
    await upsert_skills(db, ["Node.js", "ASP.NET"])
    await db.commit()
    vacancy = await make_vacancy(
        employer, status=VacancyStatus.open, required=["Python", "Vue.js"], closes_at=NOW + timedelta(days=1),
        title=f"Analyst {name}", field=VacancyField.data_analytics, type=VacancyType.full_time,
        description=f"Maintain the catalogue with {dotted_skills}. Ask {name.upper()} at {phone}. {dotted_contact_text}",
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
    for private in [*embedded, *dotted_contacts, *name.split(), account_email, *contacts.values(), project_url,
                    cv_name, cv_marker, base64.b64encode(cv_content).decode("ascii")]:
        assert private.casefold() not in wire
        assert private.casefold() not in decoded

    assert set(facts) == {"student", "opportunities"}
    student = facts["student"]
    assert set(student) == {"records"}
    records = student["records"]
    assert [record["kind"] for record in records] == ["about", "project", "education"]
    assert [record["source_id"] for record in records] == ["s1", "s2", "s3"]
    about, project, education = records
    masked = " ".join(["[removed]"] * 6)  # Two name tokens and four contact details.
    assert education["university"] == f"Meteor College {masked}"
    masked_dotted = " ".join(["[removed]"] * len(dotted_contacts))
    assert about["about"] == f"I build libraries with {dotted_skills}. {masked} {masked_dotted}"
    assert set(project) == {"source_id", "kind", "title", "description"}
    assert project["title"] == "Orbital Notebook [removed]"
    assert project["description"] == f"A notebook for observations using {dotted_skills}. {masked}"
    opportunity, = facts["opportunities"]
    assert set(opportunity) == {"id", "records"}
    assert opportunity["id"] == vacancy.id
    assert "Analyst" not in decoded  # The display title does not leave the server.
    description, = opportunity["records"]
    assert description["description"] == (
        f"Maintain the catalogue with {dotted_skills}. Ask [removed] [removed] at [removed]. {masked_dotted}"
    )
    assert '"data_analytics"' not in decoded and '"full_time"' not in decoded
