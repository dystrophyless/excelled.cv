"""Read the allowed profile data once; mask contacts before it can leave the server (R3)."""

import hashlib
import json
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from decimal import Decimal
from typing import TypedDict

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import ACCEPTED_FIELDS, LABELS, Degree, LanguageLevel, VacancyField
from src.cv.models import StudentCv
from src.profiles.models import StudentLanguage, StudentProfile, StudentProject
from src.student_skills.models import StudentSkill
from src.users.models import User

_EMAIL = r"[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)+"
_URL_CHARS = r"[^\s<>\"'\[\]]"
_BRACKETED_HOST = rf"(?:{_URL_CHARS}*@)?\[[^\s<>\"'\[\]/]+\]"
_URL = (
    rf"(?<![\w@])(?:[a-z][\w+.-]*://(?:{_BRACKETED_HOST}{_URL_CHARS}*|{_URL_CHARS}+)"
    rf"|(?:mailto:|tel:|www\.){_URL_CHARS}+)"
)
_BARE_URL = (
    rf"(?<![\w@.\-])(?:[^\W_](?:[\w-]*[^\W_])?\.)+[^\W\d_]{{2,}}"
    rf"(?![\w@-]|\.[\w-])(?::\d+)?(?:[/?#]{_URL_CHARS}*)?"
)
# These exact bare technology names are overloaded as domain-shaped tokens. URLs with
# a scheme, path, port or query are still masked, as are subdomains of these names.
_DOTTED_TECH_NAMES = frozenset({'node.js', 'next.js', 'vue.js', 'asp.net', 'socket.io'})
_PHONE_SEPARATORS = r"[ \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000()\[\]-]"
_PHONE = rf"(?<![\w.+-])\+?[\[(]?(?=(?:\d{_PHONE_SEPARATORS}*){{6}}\d)\d(?:\d|{_PHONE_SEPARATORS})*\d[\])]?(?![\w+-]|\.\d)"
_HANDLE = r"(?<![\w@])@\w+(?:[.-]\w+)*"
_CONTACT_PATTERNS = (('link', _URL), ('email', _EMAIL), ('bare_link', _BARE_URL), ('phone', _PHONE), ('handle', _HANDLE))
_CONTACTS = re.compile('|'.join(f'(?P<{name}>{pattern})' for name, pattern in _CONTACT_PATTERNS), re.IGNORECASE)


class ProjectInput(TypedDict):
    title: str
    description: str | None
    has_link: bool


class AnalysisPayload(TypedDict):
    university: str
    degree: str
    major: str
    study_year: int | None
    graduated: bool
    gpa: str | None
    fields: list[str]
    skills: list[str]
    projects: list[ProjectInput]
    languages: list[str]
    about: str | None


@dataclass(frozen=True)
class AnalysisInputs:
    payload: AnalysisPayload
    fingerprint: str
    raw_skills: tuple[str, ...]
    _redaction_pattern: re.Pattern = field(repr=False, compare=False)

    def redact(self, value: str) -> str:
        return _mask(value, self._redaction_pattern)


def compact_json(value: object, *, sort_keys: bool = False) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=sort_keys)


PROFILE_KEYS = (
    'university', 'degree', 'major', 'study_year', 'graduated', 'gpa', 'skills', 'projects', 'languages', 'about',
)


def profile_snapshot(payload: AnalysisPayload) -> dict:
    return {'student_data': {'profile': {key: payload[key] for key in PROFILE_KEYS}}}


def analysis_request(payload: AnalysisPayload) -> dict:
    return {'operation': 'analysis', 'target_fields': payload['fields'], **profile_snapshot(payload)}


def _mask(value: str, pattern: re.Pattern) -> str:
    def replace(match: re.Match) -> str:
        part = match.group()
        match_type = match.lastgroup
        if match_type in ('link', 'bare_link'):
            host = part.rstrip('.,;:!?)}')
            if match_type == 'bare_link' and host.casefold() in _DOTTED_TECH_NAMES and host == part:
                return part
            tail = part[len(host):]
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
    gpa: Decimal | None, fields: Sequence[VacancyField], skills: list[str], projects: list[ProjectInput],
    languages: Sequence[tuple[str, LanguageLevel]], about: str | None,
    private: Mapping[str, Sequence[str | None]] | None = None,
) -> AnalysisInputs:
    pattern = _mask_pattern(private) if private else _CONTACTS
    payload: AnalysisPayload = {
        'university': _mask(university, pattern), 'degree': LABELS[degree], 'major': _mask(major, pattern),
        'study_year': study_year, 'graduated': graduated, 'gpa': f'{gpa:.2f}' if gpa is not None else None,
        'fields': [LABELS[field] for field in ACCEPTED_FIELDS if field in fields],
        'skills': sorted(_mask(skill, pattern) for skill in skills),
        'languages': sorted(f'{_mask(name, pattern)} {LABELS[level]}' for name, level in languages),
        'about': _mask(about, pattern) if about is not None else None,
        'projects': [
            {'title': _mask(project['title'], pattern),
             'description': _mask(project['description'], pattern) if project['description'] is not None else None,
             'has_link': project.get('has_link', False)}
            for project in projects
        ],
    }
    fingerprint = hashlib.sha256(compact_json(analysis_request(payload), sort_keys=True).encode('utf-8')).hexdigest()
    return AnalysisInputs(payload, fingerprint, tuple(skills), pattern)


async def read_inputs(db: AsyncSession, profile_id: int) -> AnalysisInputs | None:
    """Read one masked snapshot. The caller controls the transaction and profile lock."""
    p = StudentProfile
    skills = select(func.array_agg(aggregate_order_by(StudentSkill.name, StudentSkill.position))).where(
        StudentSkill.profile_id == p.id
    )
    project_fields = ['title', StudentProject.title, 'description', StudentProject.description,
                      'has_link', func.coalesce(func.btrim(StudentProject.url) != '', False)]
    projects = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_object(*project_fields), StudentProject.position,
    ))).where(StudentProject.profile_id == p.id)
    languages = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_array(StudentLanguage.language, StudentLanguage.level), StudentLanguage.position,
    ))).where(StudentLanguage.profile_id == p.id)
    statement = select(
        p.university, p.degree, p.major, p.study_year, p.graduated, p.gpa,
        p.looking_for_fields.label('fields'), p.about,
        skills.scalar_subquery().label('skills'), projects.scalar_subquery().label('projects'),
        languages.scalar_subquery().label('languages'),
        p.full_name, p.city, p.phone, p.whatsapp, p.telegram, p.linkedin_url, p.github_url, p.website_url,
        select(User.email).where(User.id == p.user_id).scalar_subquery().label('email'),
        select(StudentCv.file_name).where(StudentCv.profile_id == p.id).scalar_subquery().label('cv_name'),
    ).where(p.id == profile_id)
    row = (await db.execute(statement)).one_or_none()
    if row is None:
        return None
    return build_inputs(
        university=row.university, degree=row.degree, major=row.major, study_year=row.study_year,
        graduated=row.graduated, gpa=row.gpa, fields=row.fields,
        skills=row.skills or [], projects=row.projects or [],
        languages=[(name, LanguageLevel(level)) for name, level in row.languages or []],
        about=row.about,
        private={'redacted': [row.full_name, LABELS[row.city] if row.city and row.city.value != 'other' else None,
                              row.cv_name],
                 'email': [row.email], 'phone': [row.phone, row.whatsapp],
                 'link': [row.linkedin_url, row.github_url, row.website_url, row.telegram,
                          f'@{row.telegram}' if row.telegram else None]},
    )
