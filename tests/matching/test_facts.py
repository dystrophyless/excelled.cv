import json
import uuid

from src.catalog.enums import LanguageLevel, VacancyField, VacancyType
from src.cv.models import CvFormat, StudentCv
from src.matching.facts import AiOpportunity, build_ai_input, load_student_facts
from src.profiles.models import StudentLanguage, StudentProject
from src.skills.normalize import skill_key
from src.student_skills.models import StudentSkill, StudentSkillState, StudentSkillSuggestion


async def test_facts_load_only_this_students_saved_skills_and_versions(db, make_user, make_student_profile):
    profile = await make_student_profile(await make_user(email="first@fictional.example"), version=3)
    other = await make_student_profile(await make_user(email="second@fictional.example"))
    db.add_all([
        StudentSkill(profile_id=other.id, key="rust", name="Rust", position=0),
        StudentSkillSuggestion(profile_id=profile.id, key="redis", name="Redis", position=0, cv_id=uuid.uuid4()),
    ])
    await db.commit()

    facts = await load_student_facts(db, profile.id)
    assert facts.skills == ()
    assert facts.looking_for_fields == (VacancyField.backend,)
    assert (facts.profile_version, facts.skills_version) == (3, 1)
    assert await load_student_facts(db, 999999) is None

    db.add_all([
        StudentSkill(profile_id=profile.id, key="sql", name="SQL", position=1),
        StudentSkill(profile_id=profile.id, key="python", name="Python", position=0),
        StudentSkillState(profile_id=profile.id, skills_version=7, suggestions_version=9),
    ])
    await db.commit()
    facts = await load_student_facts(db, profile.id)
    assert facts.skills == (("python", "Python"), ("sql", "SQL"))
    assert (facts.profile_version, facts.skills_version) == (3, 7)


async def test_ai_payload_is_allowlisted_and_scrubbed(db, make_user, make_student_profile):
    profile = await make_student_profile(
        await make_user(email="account-only@fictional.example"),
        full_name="Élina Vóss",
        university="Orbit University elina@fictional.example",
        major="VOSS Robotics",
        about="Built simulators. Elina: +7 (700) 123-45-67 @orbit_handle https://github.com/orbit-example",
        phone="+17005550123",
        telegram="@profile_only",
        github_url="https://example.org/profile-only",
        looking_for_fields=[VacancyField.backend, VacancyField.data_analytics],
        position_types=[VacancyType.full_time],
    )
    skill = "Python @orbit_handle"
    cv = b"CV_ONLY_MARKER"
    db.add_all([
        StudentProject(profile_id=profile.id, position=0, title="Elina's Orbit API",
                       description="Uses Python; orbit.fictional.example/docs", url="https://example.org/project-only"),
        StudentLanguage(profile_id=profile.id, position=0, language="English Voss", level=LanguageLevel.fluent),
        StudentSkill(profile_id=profile.id, key=skill_key(skill), name=skill, position=0),
        StudentCv(profile_id=profile.id, file_name="CV_ONLY_MARKER.pdf", format=CvFormat.pdf,
                  size_bytes=len(cv), content=cv),
    ])
    await db.commit()

    opportunities = [AiOpportunity(
        id=12, skill_names=("Python", "Voss SQL", "Redis @orbit_handle"),
        description="Call ELINA at +7 (700) 123-45-67. " + "x" * 4900 + " Task: test billing endpoints.",
    )]
    body = await build_ai_input(db, profile.id, opportunities)
    assert body == await build_ai_input(db, profile.id, opportunities)
    assert body["student"] == {"records": [
        {"source_id": "s1", "kind": "about", "about": "Built simulators. [removed]: [removed] [removed] [removed]"},
        {"source_id": "s2", "kind": "project", "title": "[removed]'s Orbit API", "description": "Uses Python; [removed]"},
        {"source_id": "s3", "kind": "education", "degree": "Bachelor's", "university": "Orbit University [removed]",
         "major": "[removed] Robotics", "study_year": 3, "graduated": False},
    ]}
    assert body["opportunities"] == [{
        "id": 12, "records": [
            {"source_id": "o12.d", "kind": "description",
             "description": "Call [removed] at [removed]. " + "x" * 4900 + " Task: test billing endpoints."},
        ],
    }]
    serialized = json.dumps(body, ensure_ascii=False).casefold()
    for private in (
        "élina", "vóss", "elina", "voss", "+7 (700)", "@orbit_handle", "github.com", "fictional.example",
        "+17005550123", "@profile_only", "profile-only", "project-only", "cv_only_marker", "full_time", "data_analytics",
    ):
        assert private not in serialized
