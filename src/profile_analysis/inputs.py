"""Read the allowed profile data once; mask contacts before it can leave the server (R3)."""

import hashlib
import json
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from typing import NotRequired, TypedDict
from urllib.parse import unquote, urlsplit

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import aggregate_order_by
from sqlalchemy.ext.asyncio import AsyncSession

from src.catalog.enums import (
    ACCEPTED_FIELDS,
    EXPERIENCE_KIND_LABELS,
    FIELD_LABELS,
    LABELS,
    Degree,
    ExperienceKind,
    LanguageLevel,
    VacancyField,
)
from src.cv.models import StudentCv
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

_EMAIL = r"[\w.!#$%&'*+/=?^`{|}~-]+@[\w-]+(?:\.[\w-]+)+"
_URL_CHARS = r"[^\s<>\"'\[\]]"
_BRACKETED_HOST = rf"(?:{_URL_CHARS}*@)?\[[^\s<>\"'\[\]/]+\]"
_URL = (
    rf"(?<![\w@])(?:[a-z][\w+.-]*://(?:{_BRACKETED_HOST}{_URL_CHARS}*|{_URL_CHARS}+)"
    rf"|(?:mailto:|tel:|www\.){_URL_CHARS}+)"
)
_BARE_URL = (
    rf"(?<![\w@.\-])(?:[^\W_](?:[\w-]*[^\W_])?\.)+(?!js(?!\w))[^\W\d_]{{2,}}"
    rf"(?![\w@-]|\.[\w-])(?::\d+)?(?:[/?#]{_URL_CHARS}*)?"
)
# There is no ".js" top-level domain: a bare token ending in ".js" (Chart.js, Three.js) is a
# technology and the pattern above never matches it. These other exact bare names are overloaded
# as domain-shaped tokens. URLs with a scheme, path, port or query are still masked, as are
# subdomains of these names.
_DOTTED_TECH_NAMES = frozenset({'node.js', 'next.js', 'vue.js', 'asp.net', 'socket.io'})
_PHONE_SPACE = r" \t\u00a0\u1680\u2000-\u200a\u202f\u205f\u3000"
_PHONE_SEPARATORS = rf"[{_PHONE_SPACE}()\[\]-]"
_PHONE_GROUP_GAP = rf"[{_PHONE_SPACE}()\[\].-]"
# Dates, date ranges and year-months are not phones, even though they are digits and separators.
_NOT_A_DATE = (
    r"(?!(?:19|20)\d\d\s*[-–—]\s*(?:19|20)\d\d(?!\d))(?!(?:19|20)\d\d-\d{2}(?!\d))"
    r"(?!\d{1,2}-\d{1,2}-\d{4}(?!\d))"
    # A round number written in groups ("3 000 000 users") is a quantity, not a phone number.
    r"(?!\d{1,3}(?: \d{3})*(?: 000)(?!\d))"
)
# Numbers may touch letters ("tel202-...", "...0104x12"), but not other digits or a sign.
_PHONE_SEPARATED = (
    rf"(?<![\d+-])(?<!\d\.){_NOT_A_DATE}\+?[\[(]?(?=\d*{_PHONE_SEPARATORS})"
    rf"(?=(?:\d{_PHONE_SEPARATORS}*){{6}}\d)\d(?:\d|{_PHONE_SEPARATORS})*\d[\])]?(?![\d+-]|\.\d)"
)
_PHONE_SOLID = r"(?<![\w.+-])\+?\d{7,}(?![\w+-]|\.\d)"
# Require at least three groups and seven digits for dotted/mixed formats, not a decimal.
# Exclude common dotted dates; known numbers below are matched even in ambiguous shapes.
_PHONE_DOTTED = (
    rf"(?<![\d+-])(?<!\d\.)(?!\d{{1,2}}\.\d{{1,2}}\.\d{{4}}(?!\d|\.\d))"
    rf"(?!(?:19|20)\d{{2}}\.\d{{1,2}}\.\d{{1,2}}(?!\d|\.\d))"
    rf"\+?[\[(]?(?=(?:\d{_PHONE_GROUP_GAP}*){{6}}\d)(?=(?:\d|{_PHONE_GROUP_GAP})*\.{_PHONE_GROUP_GAP}*\d)"
    rf"\d{{1,4}}(?:{_PHONE_GROUP_GAP}+\d{{1,4}}){{2,}}[\])]?(?![\d+-]|\.\d)"
)
_PHONE = f"(?:{_PHONE_DOTTED}|{_PHONE_SEPARATED}|{_PHONE_SOLID})"
_HANDLE = r"(?<![\w@])@\w+(?:[.-]\w+)*"
_CONTACT_PATTERNS = (('link', _URL), ('email', _EMAIL), ('bare_link', _BARE_URL), ('phone', _PHONE), ('handle', _HANDLE))
_CONTACTS = re.compile('|'.join(f'(?P<{name}>{pattern})' for name, pattern in _CONTACT_PATTERNS), re.IGNORECASE)


class ProjectInput(TypedDict):
    title: str
    description: str | None
    has_link: bool


class ExperienceInput(TypedDict):
    role: str
    organisation: str
    kind: str
    period: str
    description: str | None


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
    experience: NotRequired[list[ExperienceInput]]  # only when the student has entries (015 R5)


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
    profile = {key: payload[key] for key in PROFILE_KEYS}
    if payload.get('experience'):  # absent without entries: a profile without experience keeps its 0.14.1 fingerprint
        profile['experience'] = payload['experience']
    return {'student_data': {'profile': profile}}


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
        if match_type in {'known_full_name', 'known_name_part'}:
            return '[redacted]'
        if match_type == 'known_handle':
            return '[link]'
        if match_type and match_type.startswith('known_'):
            match_type = match_type.removeprefix('known_')
        return f'[{match_type}]'

    return pattern.sub(replace, value)


def mask_contacts(value: str) -> str:
    return _mask(value, _CONTACTS)


def _profile_handle(url: str | None) -> str | None:
    if not url:
        return None
    try:
        parsed = urlsplit(url if '://' in url else f'https://{url}')
    except ValueError:
        return None
    host = (parsed.hostname or '').removeprefix('www.')
    parts = parsed.path.strip('/').split('/')
    if host in {'github.com', 't.me', 'telegram.me'}:
        handle = unquote(parts[0])
    elif (host == 'linkedin.com' or host.endswith('.linkedin.com')) and len(parts) >= 2 and parts[0] == 'in':
        handle = unquote(parts[1])
    else:
        return None
    return handle if re.fullmatch(r'[\w]+(?:[.-][\w]+)*', handle) else None


def _looks_like_handle(handle: str) -> bool:
    return len(handle) >= 4 or any(char.isdigit() or char in '-_.' for char in handle)


def _name_forms(full_name: str) -> list[str]:
    # Standalone parts must be at least three letters and retain their capitalization
    # (or be all caps). Do not redact ordinary lowercase words such as "will".
    parts = {form for part in re.findall(r'[^\W\d_]{3,}', full_name) if part[0].isupper()
             for form in (part, part.upper())}
    return sorted(parts, key=lambda v: (-len(v), v))


def _name_patterns(full_name: str) -> tuple[str, str]:
    full = r'\s+'.join(map(re.escape, full_name.split()))
    return full, '|'.join(map(re.escape, _name_forms(full_name)))


def private_literals(
    *, email: str | None, phone: str | None, whatsapp: str | None, telegram: str | None, links: Sequence[str | None],
) -> dict[str, list[str | None]]:
    """The stored contact values of one student, by kind, as masked from text (R3)."""
    telegram = (telegram or '').strip()
    return {'email': [email], 'phone': [phone, whatsapp],
            'link': [*links, *([telegram] if '/' in telegram else []), f'@{telegram.lstrip("@")}' if telegram else None],
            'handle': [*map(_profile_handle, links), telegram.lstrip('@') if '/' not in telegram else None]}


def redaction_spec(full_name: str | None, private: Mapping[str, Sequence[str | None]] | None = None) -> dict:
    """Patterns and literals as plain data, for the isolated PDF worker that cannot import this module."""
    literals = {}
    for kind, values in (private or {}).items():
        if kind == 'handle':
            values = [v for v in values if v and _looks_like_handle(v)]
        literals[kind] = sorted({v for v in values if v})
    return {
        'contacts': _CONTACTS.pattern, 'tech': sorted(_DOTTED_TECH_NAMES),
        'full': ' '.join((full_name or '').split()), 'parts': _name_forms(full_name or ''), 'literals': literals,
    }


def _mask_pattern(private: Mapping[str, Sequence[str | None]], full_name: str | None) -> re.Pattern:
    # These values are only a redaction sidecar and never enter the input or fingerprint.
    parts = [f'(?P<{name}>{pattern})' for name, pattern in _CONTACT_PATTERNS]
    full, standalone = _name_patterns(full_name or '')
    if full:
        parts.append(rf'(?P<known_full_name>(?<!\w){full}(?!\w))')
    for kind, values in private.items():
        if kind == 'handle':
            values = [v for v in values if v and _looks_like_handle(v)]
        if kind == 'phone':
            digits = {re.sub(r'\D', '', value) for value in values if value} - {''}
            spellings = '|'.join(f'{_PHONE_GROUP_GAP}*'.join(number)
                                 for number in sorted(digits, key=lambda number: (-len(number), number)))
            if spellings:
                parts.append(rf'(?P<known_phone>(?<!\d)(?<!\d\.)\+?[\[(]?(?:{spellings})[\])]?(?!\d|\.\d))')
            continue
        literals = '|'.join(re.escape(value) for value in sorted({v for v in values if v}, key=lambda v: (-len(v), v)))
        if not literals:
            continue
        if kind == 'handle':  # as written: "Python" is not the handle "python"
            parts.append(rf'(?P<known_handle>(?-i:(?<!\w)(?:{literals})(?!\w)))')
        else:
            parts.append(rf'(?P<known_{kind}>(?<!\w)(?:{literals})(?!\w))')
    if standalone:
        parts.append(rf'(?P<known_name_part>(?<!\w)(?-i:{standalone})(?!\w))')
    return re.compile('|'.join(parts), re.IGNORECASE)


def masker(full_name: str | None, private: Mapping[str, Sequence[str | None]] | None = None) -> Callable[[str], str]:
    """The same masking as the analysis payload, for other features that send profile text out."""
    pattern = _mask_pattern(private or {}, full_name) if private or full_name else _CONTACTS
    return lambda value: _mask(value, pattern)


def build_inputs(
    *, university: str, degree: Degree, major: str, study_year: int | None, graduated: bool,
    gpa: Decimal | None, fields: Sequence[VacancyField], skills: list[str], projects: list[ProjectInput],
    languages: Sequence[tuple[str, LanguageLevel]], about: str | None,
    private: Mapping[str, Sequence[str | None]] | None = None,
    full_name: str | None = None,
    experiences: Sequence[Mapping] = (),
) -> AnalysisInputs:
    pattern = _mask_pattern(private or {}, full_name) if private or full_name else _CONTACTS
    payload: AnalysisPayload = {
        'university': _mask(university, pattern), 'degree': LABELS[degree], 'major': _mask(major, pattern),
        'study_year': study_year, 'graduated': graduated, 'gpa': f'{gpa:.2f}' if gpa is not None else None,
        'fields': [FIELD_LABELS[field] for field in ACCEPTED_FIELDS if field in fields],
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
    if experiences:
        payload['experience'] = [
            {'role': _mask(entry['role'], pattern), 'organisation': _mask(entry['organisation'], pattern),
             'kind': EXPERIENCE_KIND_LABELS[ExperienceKind(entry['kind'])],
             'period': experience_period(date.fromisoformat(entry['start_month']),
                                         date.fromisoformat(entry['end_month']) if entry['end_month'] else None),
             'description': _mask(entry['description'], pattern) if entry['description'] is not None else None}
            for entry in experiences
        ]
    fingerprint = hashlib.sha256(compact_json(analysis_request(payload), sort_keys=True).encode('utf-8')).hexdigest()
    return AnalysisInputs(payload, fingerprint, tuple(skills), pattern)


def _cv_name_literals(cv_name: str | None) -> list[str]:
    """The stored CV file name plus its stem, since text rarely repeats the extension.

    The stem is masked only when distinctive: at least 6 characters and containing a non-letter
    (digit, "_", "-", space, dot), or at least 10 characters. So "CV.pdf" or "resume.pdf" never
    masks the ordinary words "CV" / "resume". Separators "_", "-" and space are treated alike.
    """
    if not cv_name:
        return []
    literals = [cv_name]
    stem = cv_name.rsplit('.', 1)[0] if '.' in cv_name.strip('.') else cv_name
    stem = stem.strip()
    if stem != cv_name and (len(stem) >= 10 or (len(stem) >= 6 and not stem.isalpha())):
        literals.append(stem)
        literals.extend(re.sub(r'[_\- ]', sep, stem) for sep in ('_', '-', ' '))
    return list(dict.fromkeys(literals))


def row_private_values(row) -> dict[str, list[str | None]]:
    """Stored private values of a row with the columns city, cv_name, email, phone, whatsapp, telegram, *_url."""
    links = (row.linkedin_url, row.github_url, row.website_url)
    return {'redacted': [LABELS[row.city] if row.city and row.city.value != 'other' else None,
                         *_cv_name_literals(row.cv_name)],
            **private_literals(email=row.email, phone=row.phone, whatsapp=row.whatsapp,
                               telegram=row.telegram, links=links)}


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
    experience_fields = ['role', StudentExperience.role, 'organisation', StudentExperience.organisation,
                         'kind', StudentExperience.kind, 'start_month', StudentExperience.start_month,
                         'end_month', StudentExperience.end_month, 'description', StudentExperience.description]
    experiences = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_object(*experience_fields), *experience_order(),
    ))).where(StudentExperience.profile_id == p.id)
    languages = select(func.jsonb_agg(aggregate_order_by(
        func.jsonb_build_array(StudentLanguage.language, StudentLanguage.level), StudentLanguage.position,
    ))).where(StudentLanguage.profile_id == p.id)
    statement = select(
        p.university, p.degree, p.major, p.study_year, p.graduated, p.gpa,
        p.looking_for_fields.label('fields'), p.about,
        skills.scalar_subquery().label('skills'), projects.scalar_subquery().label('projects'),
        languages.scalar_subquery().label('languages'),
        experiences.scalar_subquery().label('experiences'),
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
        about=row.about, experiences=row.experiences or [],
        full_name=row.full_name,
        private=row_private_values(row),
    )
