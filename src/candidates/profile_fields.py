"""The employer-facing profile projection shared by Candidates and Applicants."""

from collections.abc import Iterable

from src.candidates.schemas import CandidateContacts, CandidateSkill
from src.profiles.models import StudentProfile
from src.profiles.repository import experiences_out
from src.profiles.schemas import LanguageOut, ProjectOut

PROFILE_ITEM_FIELDS = ("full_name", "degree", "major", "university", "study_year", "graduated", "city")


def profile_item_fields(row) -> dict:
    return {name: getattr(row, name) for name in PROFILE_ITEM_FIELDS}


def profile_detail_fields(profile: StudentProfile, email: str, skill_names: Iterable[str]) -> dict:
    return dict(
        gpa=str(profile.gpa) if profile.gpa is not None else None, about=profile.about,
        looking_for_fields=profile.looking_for_fields, position_types=profile.position_types,
        projects=[ProjectOut.model_validate(project, from_attributes=True) for project in profile.projects],
        experiences=experiences_out(profile.experiences),
        languages=[LanguageOut.model_validate(language, from_attributes=True) for language in profile.languages],
        skills=[CandidateSkill(name=name) for name in skill_names], email=email,
        contacts=CandidateContacts.model_validate(profile, from_attributes=True),
    )
