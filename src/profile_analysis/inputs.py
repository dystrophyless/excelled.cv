"""Read the allowed profile data once; mask contacts before it can leave the server (R3)."""

import hashlib
import json
import re
from bisect import bisect_right
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import TypedDict

from sqlalchemy import distinct, func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import ACCEPTED_FIELDS, LABELS, Degree, LanguageLevel, VacancyField, VacancyType
from src.cv.models import StudentCv
from src.opportunities.repository import active_vacancies
from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
from src.skills.models import Skill
from src.student_skills.models import StudentSkill
from src.users.models import User
from src.vacancies.models import SkillKind, Vacancy, VacancySkill

_EMAIL = r"[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)+"
_URL_CHARS = r"[^\s<>\"'\[\]]"
_BRACKETED_HOST = rf"(?:{_URL_CHARS}*@)?\[[^\s<>\"'\[\]/]+\]"
_URL = (
    rf"(?<![\w@])(?:[a-z][\w+.-]*://(?:{_BRACKETED_HOST}{_URL_CHARS}*|{_URL_CHARS}+)"
    rf"|(?:mailto:|tel:|www\.){_URL_CHARS}+|(?:[\w-]+\.)+[a-z]{{2,}}/{_URL_CHARS}*)"
)
_PHONE_SEPARATORS = r"[ \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000()\[\]-]"
_PHONE = rf"(?<![\w.+-])\+?[\[(]?(?=(?:\d{_PHONE_SEPARATORS}*){{6}}\d)\d(?:\d|{_PHONE_SEPARATORS})*\d[\])]?(?![\w+-]|\.\d)"
_HANDLE = r"(?<![\w@])@\w+(?:[.-]\w+)*"
_CONTACT_PATTERNS = (('link', _URL), ('email', _EMAIL), ('phone', _PHONE), ('handle', _HANDLE))
_CONTACTS = re.compile('|'.join(f'(?P<{name}>{pattern})' for name, pattern in _CONTACT_PATTERNS), re.IGNORECASE)
# Leave 16 KiB of the client's 64 KiB limit for the prompt, tool schema and request envelope.
_PAYLOAD_BYTE_BUDGET = 48 * 1024


class ProjectInput(TypedDict):
    title: str
    description: str | None


class ProfileData(TypedDict):
    university: str
    degree: str
    major: str
    study_year: int | None
    graduated: bool
    gpa: str | None
    fields: list[str]
    position_types: list[str]
    skills: list[str]
    projects: list[ProjectInput]
    languages: list[str]
    about: str | None


class AnalysisPayload(ProfileData):
    demand: dict[str, list[list[str | int]]]


@dataclass(frozen=True)
class AnalysisInputs:
    payload: AnalysisPayload
    fingerprint: str
    raw_skills: tuple[str, ...]


def compact_json(value: object, *, sort_keys: bool = False) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=sort_keys)


def _nested_json_size(value: object) -> int:
    # The client puts the serialized payload in a string inside the outer request JSON.
    return len(compact_json(compact_json(value)).encode('utf-8'))


def _bound_project_descriptions(payload: AnalysisPayload) -> None:
    payload_size = _nested_json_size(payload)
    if payload_size <= _PAYLOAD_BYTE_BUDGET:
        return

    # Preserve About and the other fields. Budget the non-null descriptions after masking,
    # as redaction can grow them and the full unmasked text is already fingerprinted.
    projects = [p for p in payload['projects'] if p['description'] is not None]
    if not projects:
        return
    empty_size = _nested_json_size('')
    descriptions = [(p, p['description'] or '') for p in projects]
    sizes = [_nested_json_size(value) - empty_size for _, value in descriptions]
    budget = max(0, _PAYLOAD_BYTE_BUDGET - payload_size + sum(sizes))
    # Short descriptions keep their bytes and leave their unused share to longer ones.
    for i, size in enumerate(sorted(sizes)):
        share = budget // (len(sizes) - i)
        if size > share:
            break
        budget -= size

    def fit(value: str) -> str:
        end = bisect_right(range(len(value)), share, key=lambda n: _nested_json_size(value[:n] + '…') - empty_size) - 1
        if end < 0:
            return ''
        if end and value[end - 1:end + 1] == '\r\n':
            # Do not split an interior CRLF pair at the truncation boundary.
            end -= 1
        return value[:end] + '…'

    for (project, value), size in zip(descriptions, sizes, strict=True):
        if size > share:
            project['description'] = fit(value)


def _mask(value: str, pattern: re.Pattern) -> str:
    def replace(match: re.Match) -> str:
        part = match.group()
        match_type = match.lastgroup
        if match_type == 'link':
            tail = part[len(part.rstrip('.,;:!?)}')):]
            return '[link]' + tail
        if match_type == 'handle':
            return '[link]'
        if match_type and match_type.startswith('known_'):
            match_type = match_type.removeprefix('known_')
        return f'[{match_type}]'

    return pattern.sub(replace, value)


def mask_contacts(value: str) -> str:
    return _mask(value, _CONTACTS)


def _mask_pattern(private: Mapping[str, Sequence[str | None]]) -> re.Pattern:
    # These values are only a redaction sidecar and never enter the input or fingerprint.
    parts = [f'(?P<{name}>{pattern})' for name, pattern in _CONTACT_PATTERNS]
    for kind, values in private.items():
        literals = '|'.join(re.escape(value) for value in sorted({v for v in values if v}, key=lambda v: (-len(v), v)))
        if literals:
            parts.append(rf'(?P<known_{kind}>(?<!\w)(?:{literals})(?!\w))')
    return re.compile('|'.join(parts), re.IGNORECASE)


def build_inputs(
    *, university: str, degree: Degree, major: str, study_year: int | None, graduated: bool,
    gpa: Decimal | None, fields: Sequence[VacancyField], position_types: Sequence[VacancyType],
    skills: list[str], projects: list[ProjectInput], languages: Sequence[tuple[str, LanguageLevel]],
    about: str | None, demand: Mapping[VacancyField, list[list[str | int]]],
    private: Mapping[str, Sequence[str | None]] | None = None,
) -> AnalysisInputs:
    ordered_fields = [field for field in ACCEPTED_FIELDS if field in fields]
    data: ProfileData = {
        'university': university, 'degree': LABELS[degree], 'major': major,
        'study_year': study_year, 'graduated': graduated, 'gpa': f'{gpa:.2f}' if gpa is not None else None,
        'fields': [LABELS[field] for field in ordered_fields],
        'position_types': [LABELS[kind] for kind in VacancyType if kind in position_types],
        'skills': skills, 'projects': projects, 'languages': [f'{name} {LABELS[level]}' for name, level in languages],
        'about': about,
    }
    canonical = dict(data, skills=sorted(skills), languages=sorted(data['languages']))
    fingerprint = hashlib.sha256(compact_json(canonical, sort_keys=True).encode('utf-8')).hexdigest()
    pattern = _mask_pattern(private) if private else _CONTACTS
    payload: AnalysisPayload = {
        **data,
        'university': _mask(university, pattern),
        'major': _mask(major, pattern),
        'skills': [_mask(skill, pattern) for skill in skills],
        'languages': [f'{_mask(name, pattern)} {LABELS[level]}' for name, level in languages],
        'about': _mask(about, pattern) if about is not None else None,
        'projects': [
            {'title': _mask(project['title'], pattern),
             'description': _mask(project['description'], pattern) if project['description'] is not None else None}
            for project in projects
        ],
        'demand': {LABELS[field]: demand.get(field, []) for field in ordered_fields},
    }
    _bound_project_descriptions(payload)
    return AnalysisInputs(payload, fingerprint, tuple(skills))


async def read_inputs(db: AsyncSession, profile_id: int, now: datetime, *, include_demand: bool = True) -> AnalysisInputs | None:
    """Read one snapshot. The caller controls the transaction and takes the profile lock first for claims."""
    p = StudentProfile
    skills = select(func.array_agg(aggregate_order_by(StudentSkill.name, StudentSkill.position))).where(
        StudentSkill.profile_id == p.id
    )
    projects = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_object('title', StudentProject.title, 'description', StudentProject.description),
        StudentProject.position,
    ))).where(StudentProject.profile_id == p.id)
    languages = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_array(StudentLanguage.language, StudentLanguage.level), StudentLanguage.position,
    ))).where(StudentLanguage.profile_id == p.id)
    statement = select(
        p.university, p.degree, p.major, p.study_year, p.graduated, p.gpa,
        p.looking_for_fields.label('fields'), p.position_types, p.about,
        skills.scalar_subquery().label('skills'), projects.scalar_subquery().label('projects'),
        languages.scalar_subquery().label('languages'),
        p.full_name, p.city, p.phone, p.whatsapp, p.telegram, p.linkedin_url, p.github_url, p.website_url,
        select(User.email).where(User.id == p.user_id).scalar_subquery().label('email'),
        select(StudentCv.file_name).where(StudentCv.profile_id == p.id).scalar_subquery().label('cv_name'),
    ).where(p.id == profile_id)
    if include_demand:
        fields = select(func.unnest(p.looking_for_fields)).where(p.id == profile_id)
        count = func.count(distinct(Vacancy.id))
        # Top 10 per field, with a deterministic name tie-break independent of DB locale.
        order = (count.desc(), Skill.name.collate('C'))
        ranked = (
            active_vacancies(now, Vacancy.field, Skill.name, count.label('n'),
                             func.row_number().over(partition_by=Vacancy.field, order_by=order).label('rank'))
            .join(VacancySkill, VacancySkill.vacancy_id == Vacancy.id)
            .join(Skill, Skill.id == VacancySkill.skill_id)
            .where(Vacancy.field.in_(fields), VacancySkill.kind.in_((SkillKind.required, SkillKind.nice)))
            .group_by(Vacancy.field, Skill.name)
            .subquery()
        )
        demand = select(func.jsonb_agg(aggregate_order_by(
            func.jsonb_build_array(ranked.c.field, ranked.c.name, ranked.c.n), ranked.c.rank,
        ))).where(ranked.c.rank <= 10)
        statement = statement.add_columns(demand.scalar_subquery().label('demand'))
    row = (await db.execute(statement)).one_or_none()
    if row is None:
        return None
    demand_by_field = {}
    for field, name, count in (row.demand or []) if include_demand else []:
        demand_by_field.setdefault(VacancyField(field), []).append([name, count])
    return build_inputs(
        university=row.university, degree=row.degree, major=row.major, study_year=row.study_year,
        graduated=row.graduated, gpa=row.gpa, fields=row.fields, position_types=row.position_types,
        skills=row.skills or [], projects=row.projects or [],
        languages=[(name, LanguageLevel(level)) for name, level in row.languages or []],
        about=row.about, demand=demand_by_field,
        private={'redacted': [row.full_name, LABELS[row.city] if row.city and row.city.value != 'other' else None,
                              row.cv_name],
                 'email': [row.email], 'phone': [row.phone, row.whatsapp],
                 'link': [row.linkedin_url, row.github_url, row.website_url, row.telegram,
                          f'@{row.telegram}' if row.telegram else None]},
    )
