import json
from dataclasses import replace
from hashlib import sha256
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from sqlalchemy import text

from src.career.catalogue import CATALOGUE
from src.career.inputs import CareerInputs, answers_fp, answers_payload, build_context, build_records, profile_fp, read_inputs
from src.catalog.enums import City, Degree, LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.profile_analysis.inputs import compact_json
from src.profiles.models import StudentLanguage, StudentProject
from src.student_skills.models import StudentSkill

PHONE = "+1-202-555-0108"
FULL_NAME = "Nova Exampleton"
EMAIL = "invented-career@example.test"
ABOUT = f"{FULL_NAME} built a planner. Call {PHONE}; ask @demo_handle or {EMAIL}."
PROJECT = "Planner in React, see https://invented.example.test/notes and Exampleton; demo-resume_42.pdf"


@pytest.fixture
async def snapshot(db, make_user, make_student_profile):
    user = await make_user(email=EMAIL)
    profile = await make_student_profile(
        user, full_name=FULL_NAME, university="Invented Academy", city=City.almaty,
        phone=PHONE, telegram="demo_handle", github_url="https://github.com/studio-demo", about=ABOUT, gpa=3.25,
    )
    db.add_all([
        StudentProject(profile_id=profile.id, position=0, title="Planning dashboard", description=PROJECT,
                       url="https://example.test/project-only"),
        StudentSkill(profile_id=profile.id, position=0, name="React", key="react"),
        StudentLanguage(profile_id=profile.id, position=0, language="English", level=LanguageLevel.fluent),
        StudentCv(profile_id=profile.id, file_name="demo-resume_42.pdf", format=CvFormat.pdf, size_bytes=4,
                  content=b"demo"),
    ])
    await db.commit()
    return profile.id, user.id


async def test_snapshot_uses_one_query_and_emits_only_masked_allowlisted_records(db, snapshot):
    db_proxy = SimpleNamespace(execute=AsyncMock(wraps=db.execute))
    inputs = await read_inputs(db_proxy, snapshot[0])
    db_proxy.execute.assert_awaited_once()
    records, sources = build_records(inputs)
    assert records == [
        {"source_id": "s1", "kind": "about", "about": "[redacted] built a planner. Call [phone]; ask [link] or [email]."},
        {"source_id": "s2", "kind": "project", "title": "Planning dashboard",
         "description": "Planner in React, see [link] and [redacted]; [link]"},
        {"source_id": "s3", "kind": "studies", "degree": "Bachelor's", "university": "Invented Academy",
         "major": "Computer Science", "study_year": 3, "graduated": False},
        {"source_id": "s4", "kind": "skill", "name": "React"},
    ]
    expected_hash = sha256(compact_json({"title": "Planning dashboard", "description": PROJECT},
                                       sort_keys=True).encode()).hexdigest()
    assert sources["s2"] == ("project", expected_hash, "Planning dashboard")
    assert set(sources) == {record["source_id"] for record in records}
    context = build_context(inputs)
    assert context == {"languages": [{"name": "English", "level": "Fluent"}],
                       "looking_for": {"fields": ["Backend"], "position_types": ["Internship"]}}
    assert build_context(replace(inputs, languages=(), fields=())) == {"looking_for": {"position_types": ["Internship"]}}
    wire = json.dumps({"records": records, "context": context})
    assert not any(private in wire for private in (PHONE, FULL_NAME, EMAIL, "demo_handle", "demo-resume_42.pdf",
                                                   "Almaty", "studio-demo", "project-only", "3.25"))


async def test_private_only_changes_do_not_stale_even_when_masking_changes(db, snapshot):
    profile_id, user_id = snapshot
    await db.execute(text("UPDATE student_profiles SET telegram = 'demo_handle', about = about || ' demo_handle'"))
    inputs = await read_inputs(db, profile_id)
    before, sources = build_records(inputs)
    assert before[0]["about"].endswith("[link]")
    await db.execute(text(
        "UPDATE student_profiles SET full_name = 'Invented Newname', city = 'astana', phone = '+1-202-555-0118', "
        "whatsapp = '+1-202-555-0119', telegram = 'another_handle', github_url = NULL, linkedin_url = NULL, "
        "website_url = 'https://example.test/new-link', visible_to_employers = false, gpa = 4 WHERE id = :id"
    ), {"id": profile_id})
    await db.execute(text("UPDATE users SET email = 'other-address@example.test' WHERE id = :id"), {"id": user_id})
    await db.execute(text("UPDATE student_cvs SET file_name = 'different-file.pdf' WHERE profile_id = :id"), {"id": profile_id})
    await db.execute(text("UPDATE student_projects SET url = NULL WHERE profile_id = :id"), {"id": profile_id})
    after = await read_inputs(db, profile_id)
    current, current_sources = build_records(after)
    assert PHONE not in current[0]["about"]  # An old number is still masked by its shape.
    assert current[0]["about"].endswith("demo_handle")  # Only the current bare handle is special.
    assert current_sources["s1"][1] == sources["s1"][1]
    assert profile_fp(after, CATALOGUE.version) == profile_fp(inputs, CATALOGUE.version)


async def test_each_allowlisted_value_and_catalogue_version_affect_profile_fingerprint(db, snapshot):
    inputs = await read_inputs(db, snapshot[0])
    version = CATALOGUE.version
    changes = {
        "university": "Other Academy", "degree": Degree.master, "major": "Mathematics", "study_year": 2,
        "graduated": True, "fields": (VacancyField.frontend,), "position_types": (VacancyType.part_time,),
        "about": "Another text", "skills": ("Vue",), "projects": (("Other title", PROJECT),),
    }
    baseline = profile_fp(inputs, version)
    for field, value in changes.items():
        assert profile_fp(replace(inputs, **{field: value}), version) != baseline, field
    assert profile_fp(replace(inputs, projects=(("Planning dashboard", "Different text"),)), version) != baseline
    assert profile_fp(replace(inputs, languages=(("French", LanguageLevel.fluent),)), version) != baseline
    assert profile_fp(replace(inputs, languages=(("English", LanguageLevel.basic),)), version) != baseline
    assert profile_fp(inputs, version + 1) != baseline


def test_answers_payload_and_fingerprint_use_choices_not_revision_or_order():
    original = SimpleNamespace(kinds=["design", "data"], not_sure=False, revision=1)
    repeated = SimpleNamespace(kinds=["data", "design"], not_sure=False, revision=2)
    changed = SimpleNamespace(kinds=["design"], not_sure=False, revision=1)
    not_sure = SimpleNamespace(kinds=[], not_sure=True, revision=1)
    assert answers_fp(original) == answers_fp(repeated)
    assert len({answers_fp(original), answers_fp(changed), answers_fp(not_sure)}) == 3
    assert answers_payload(changed, CATALOGUE) == {
        "not_sure": False,
        "kinds": [{"id": "design", "label": "Design screens and visuals", "directions": ["ui-ux-designer", "graphic-designer"]}],
    }
    assert answers_payload(not_sure, CATALOGUE) == {"not_sure": True, "kinds": []}


async def test_all_free_text_in_provider_payload_masks_phone_variants(db, snapshot):
    from datetime import UTC, datetime

    from src.career.schemas import Answers
    from src.career.service import Claim

    inputs = await read_inputs(db, snapshot[0])
    inputs = replace(
        inputs, private={"phone": ["707 555 0182", "123 456"]}, about="Call 707.555.0182.",
        projects=(("Call (707) 555.0183", "Call +1 [707] 555.0184"),), university="Call 707.5550.1820",
        major="Call +1.707-555.0185", skills=("Call 707 555-0186",), languages=(("Call 123.456", LanguageLevel.fluent),),
    )
    claim = Claim.from_inputs(inputs, Answers(kinds=[], not_sure=True, saved_at=datetime.now(UTC), revision=1))
    wire = json.dumps(claim.payload()["student"])
    assert wire.count("[phone]") == 7, wire
    assert "707" not in wire and "123.456" not in wire


# 015: a profile without work experience keeps its 0.14.1 fingerprint, so no saved career result goes stale on release.
# Pinned from the code of commit 514a265 (git archive of src; profile_fp on exactly these inputs, catalogue version 7).
PINNED_0141_PROFILE_FP = "90ff9af9fc869bbfab449e068b0a7131c87cddeb0e0115cebd3ca6e9a71c3145"


def _fixed_inputs(**changes):
    return CareerInputs(
        "Invented Academy", Degree.bachelor, "Interaction Design", 3, False, (VacancyField.backend,),
        (VacancyType.internship,), ("Figma", "React"),
        (("Campus dashboard", "I designed the screens in Figma."), ("Notes", None)),
        (("English", LanguageLevel.fluent),), "My work is mostly visual design.",
    ) if not changes else replace(_fixed_inputs(), **changes)


def test_profile_without_experience_keeps_its_0141_profile_fingerprint():
    assert profile_fp(_fixed_inputs(), 7) == PINNED_0141_PROFILE_FP
    assert profile_fp(_fixed_inputs(experiences=()), 7) == PINNED_0141_PROFILE_FP


async def test_experience_records_are_masked_ordered_and_change_the_fingerprint(db, snapshot):
    from datetime import date

    from src.catalog.enums import ExperienceKind
    from src.profiles.models import StudentExperience

    profile_id, _ = snapshot
    before = await read_inputs(db, profile_id)
    db.add_all([
        StudentExperience(profile_id=profile_id, position=0, role=f"Intern for {FULL_NAME}", kind=ExperienceKind.internship,
                          organisation=f"Studio {EMAIL}", start_month=date(2024, 6, 1), end_month=date(2024, 8, 1),
                          description=f"Called {PHONE}; asked {FULL_NAME}."),
        StudentExperience(profile_id=profile_id, position=1, role="Library helper", kind=ExperienceKind.volunteering,
                          organisation="Riverside Library", start_month=date(2025, 1, 1), end_month=None,
                          description=None),
    ])
    await db.commit()
    inputs = await read_inputs(db, profile_id)
    records, sources = build_records(inputs)
    assert [r["kind"] for r in records] == ["about", "project", "experience", "experience", "studies", "skill"]
    assert records[2] == {
        "source_id": "s3", "kind": "experience", "role": "Library helper", "organisation": "Riverside Library",
        "kind_label": "Volunteering", "period": "Jan 2025 – present", "description": None}
    assert records[3] == {
        "source_id": "s4", "kind": "experience", "role": "Intern for [redacted]", "organisation": "Studio [email]",
        "kind_label": "Internship", "period": "Jun 2024 – Aug 2024", "description": "Called [phone]; asked [redacted]."}
    assert sources["s3"].label == "Library helper, Riverside Library"
    assert sources["s4"].label == "Intern for [redacted], Studio [email]" and sources["s4"].source == "experience"
    wire = json.dumps(records)
    assert not any(private in wire for private in (PHONE, FULL_NAME, EMAIL))
    assert profile_fp(inputs, CATALOGUE.version) != profile_fp(before, CATALOGUE.version)
