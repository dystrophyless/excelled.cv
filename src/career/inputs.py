"""A single profile snapshot, its masked AI records, and unmasked fingerprints (013 R3)."""

import hashlib
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Literal, NamedTuple, Protocol

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from src.career.catalogue import Catalogue
from src.catalog.enums import (
    EXPERIENCE_KIND_LABELS,
    FIELD_LABELS,
    LABELS,
    Degree,
    ExperienceKind,
    LanguageLevel,
    VacancyField,
    VacancyType,
)
from src.cv.models import StudentCv
from src.profile_analysis.inputs import compact_json, masker, row_private_values
from src.profiles.models import (
    StudentExperience,
    StudentLanguage,
    StudentProfile,
    StudentProject,
    experience_order,
    experience_period,
)
from src.student_skills.models import StudentSkill
from src.users.models import User

Source = Literal["about", "project", "experience", "studies", "skill"]


class SourceRecord(NamedTuple):
    source: Source
    record_hash: str
    label: str


@dataclass(frozen=True, repr=False)
class CareerInputs:
    university: str
    degree: Degree
    major: str
    study_year: int | None
    graduated: bool
    fields: tuple[VacancyField, ...]
    position_types: tuple[VacancyType, ...]
    skills: tuple[str, ...]
    projects: tuple[tuple[str, str | None], ...]
    languages: tuple[tuple[str, LanguageLevel], ...]
    about: str | None
    # (role, organisation, kind, period text, description) in the canonical order; empty without entries
    experiences: tuple[tuple[str, str, ExperienceKind, str, str | None], ...] = ()
    full_name: str | None = field(default=None, compare=False)
    private: Mapping[str, Sequence[str | None]] = field(default_factory=dict, compare=False)


async def read_inputs(db: AsyncSession, profile_id: int) -> CareerInputs | None:
    """Read only the allowlisted facts and the redaction sidecar. The caller controls the transaction."""
    p = StudentProfile
    skills = select(func.array_agg(aggregate_order_by(StudentSkill.name, StudentSkill.position, StudentSkill.key))).where(
        StudentSkill.profile_id == p.id
    )
    projects = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_array(StudentProject.title, StudentProject.description), StudentProject.position, StudentProject.id,
    ))).where(StudentProject.profile_id == p.id)
    experiences = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_object(
            "role", StudentExperience.role, "organisation", StudentExperience.organisation,
            "kind", StudentExperience.kind, "start_month", StudentExperience.start_month,
            "end_month", StudentExperience.end_month, "description", StudentExperience.description,
        ), *experience_order(),
    ))).where(StudentExperience.profile_id == p.id)
    languages = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_array(StudentLanguage.language, StudentLanguage.level), StudentLanguage.position, StudentLanguage.id,
    ))).where(StudentLanguage.profile_id == p.id)
    statement = select(
        p.university, p.degree, p.major, p.study_year, p.graduated, p.looking_for_fields, p.position_types, p.about,
        skills.scalar_subquery().label("skills"), projects.scalar_subquery().label("projects"),
        languages.scalar_subquery().label("languages"), experiences.scalar_subquery().label("experiences"),
        p.full_name, p.city, p.phone, p.whatsapp, p.telegram, p.linkedin_url, p.github_url, p.website_url,
        select(User.email).where(User.id == p.user_id).scalar_subquery().label("email"),
        select(StudentCv.file_name).where(StudentCv.profile_id == p.id).scalar_subquery().label("cv_name"),
    ).where(p.id == profile_id)
    row = (await db.execute(statement)).one_or_none()
    if row is None:
        return None
    return CareerInputs(
        university=row.university, degree=row.degree, major=row.major, study_year=row.study_year, graduated=row.graduated,
        fields=tuple(row.looking_for_fields), position_types=tuple(row.position_types), about=row.about,
        skills=tuple(row.skills or ()), projects=tuple((title, desc) for title, desc in row.projects or ()),
        languages=tuple((name, LanguageLevel(level)) for name, level in row.languages or ()),
        experiences=tuple(
            (e["role"], e["organisation"], ExperienceKind(e["kind"]),
             experience_period(date.fromisoformat(e["start_month"]),
                               date.fromisoformat(e["end_month"]) if e["end_month"] else None),
             e["description"]) for e in row.experiences or ()
        ),
        full_name=row.full_name, private=row_private_values(row),
    )


def _sha(value: object) -> str:
    return hashlib.sha256(compact_json(value, sort_keys=True).encode("utf-8")).hexdigest()


def _evidence_records(inputs: CareerInputs) -> list[tuple[Source, dict[str, Any]]]:
    records: list[tuple[Source, dict[str, Any]]] = []
    if inputs.about is not None:
        records.append(("about", {"about": inputs.about}))
    records.extend(("project", {"title": title, "description": description}) for title, description in inputs.projects)
    records.extend(("experience", {"role": role, "organisation": organisation, "kind": kind, "period": period,
                                  "description": description})
                   for role, organisation, kind, period, description in inputs.experiences)
    records.append(("studies", {
        "degree": inputs.degree, "university": inputs.university, "major": inputs.major,
        "study_year": inputs.study_year, "graduated": inputs.graduated,
    }))
    records.extend(("skill", {"name": name}) for name in inputs.skills)
    return records


def build_records(inputs: CareerInputs) -> tuple[list[dict[str, Any]], dict[str, SourceRecord]]:
    """Build citable records and their server-only source map."""
    clean = masker(inputs.full_name, inputs.private)
    records = []
    source_map = {}
    for index, (source, facts) in enumerate(_evidence_records(inputs), start=1):
        source_id = f"s{index}"
        if source == "about":
            masked = {"about": clean(facts["about"])}
            label = "About you"
        elif source == "project":
            description = facts["description"]
            label = clean(facts["title"])
            masked = {"title": label, "description": clean(description) if description is not None else None}
        elif source == "experience":
            role, organisation = clean(facts["role"]), clean(facts["organisation"])
            description = facts["description"]
            label = f"{role}, {organisation}"
            masked = {"role": role, "organisation": organisation, "kind_label": EXPERIENCE_KIND_LABELS[facts["kind"]],
                      "period": facts["period"], "description": clean(description) if description is not None else None}
        elif source == "studies":
            masked = facts | {
                "university": clean(facts["university"]), "major": clean(facts["major"]), "degree": LABELS[facts["degree"]],
            }
            label = "Studies"
        else:
            masked = {"name": clean(facts["name"])}
            label = "Skill"
        records.append({"source_id": source_id, "kind": source, **masked})
        source_map[source_id] = SourceRecord(source, _sha(facts), label)
    return records, source_map


def build_context(inputs: CareerInputs) -> dict[str, Any]:
    """Send non-empty context without source ids: it cannot be cited as evidence."""
    clean = masker(inputs.full_name, inputs.private)
    context = {}
    if inputs.languages:
        context["languages"] = [{"name": clean(name), "level": LABELS[level]} for name, level in inputs.languages]
    looking_for = {key: [(FIELD_LABELS if key == "fields" else LABELS)[value] for value in values]
                   for key, values in (("fields", inputs.fields), ("position_types", inputs.position_types)) if values}
    if looking_for:
        context["looking_for"] = looking_for
    return context


class SavedAnswers(Protocol):
    @property
    def kinds(self) -> Sequence[str]: ...

    @property
    def not_sure(self) -> bool: ...


def answers_payload(answers: SavedAnswers, catalogue: Catalogue) -> dict[str, Any]:
    kinds = [catalogue.kinds_by_id[kind_id] for kind_id in sorted(answers.kinds)]
    return {"not_sure": answers.not_sure, "kinds": [
        {"id": kind.id, "label": kind.label, "directions": list(kind.directions)} for kind in kinds
    ]}


def profile_fp(inputs: CareerInputs, catalogue_version: int) -> str:
    # Keep the canonical hash independent of how context is projected on the wire.
    records = [*_evidence_records(inputs),
               ("languages", {"languages": [{"name": name, "level": level} for name, level in inputs.languages]}),
               ("looking_for", {"fields": inputs.fields, "position_types": inputs.position_types})]
    return _sha({"catalogue_version": catalogue_version, "records": records})


def answers_fp(answers: SavedAnswers) -> str:
    return _sha({"not_sure": answers.not_sure, "kinds": sorted(answers.kinds)})
