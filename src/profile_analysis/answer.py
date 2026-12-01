"""Validate the tool arguments and prepare only the cleaned values for storage (R5–R6)."""

import json
from collections.abc import Sequence
from dataclasses import dataclass

from src.catalog.enums import ACCEPTED_FIELDS, LABELS
from src.student_skills.names import normalize, skill_key

SECTIONS = ('about', 'projects', 'languages', 'studies', 'looking_for')
_FIELD_KEYS = {LABELS[field]: field.value for field in ACCEPTED_FIELDS}
_FIELD_RAW_LIMIT = 4 * max(len(name) for pair in _FIELD_KEYS.items() for name in pair)
_KINDS = ('skill', 'profile')
PRIORITIES = ('high', 'medium', 'low')
NOTE_LIMIT = 120
TITLE_LIMIT = 80
DETAIL_LIMIT = 220  # Evidence, issue, and reason.
ACTION_LIMIT = 260
EXAMPLE_LIMIT = 360
_REQUIRED_STEP_TEXT = {'title': TITLE_LIMIT, 'issue': DETAIL_LIMIT, 'reason': DETAIL_LIMIT, 'action': ACTION_LIMIT}
_OPTIONAL_STEP_TEXT = {'evidence': DETAIL_LIMIT, 'example': EXAMPLE_LIMIT}
_LISTS = ('notes', 'strengths')


class InvalidAnswer(ValueError):
    pass


@dataclass(frozen=True)
class AnalysisAnswer:
    notes: list[dict[str, str | None]]
    strengths: list[dict[str, str]]
    improvements: list[dict[str, str | None]]
    dropped: tuple[int, int, int]


def _normalize_bounded(value: object, raw_limit: int) -> str | None:
    # NFC can take superlinear time on long runs of combining marks.
    if not isinstance(value, str) or len(value) > raw_limit:
        return None
    return normalize(value)


def _text(value: object, limit: int, *, shorten: bool = True) -> str | None:
    cleaned = _normalize_bounded(value, 4 * limit)
    if not cleaned:
        return None
    if len(cleaned) <= limit:
        return cleaned
    if not shorten:
        return None
    # Normalization collapses whitespace to spaces. A space at limit - 1 is also a valid boundary.
    boundary = cleaned.rfind(' ', 0, limit)
    return cleaned[:boundary if boundary != -1 else limit - 1] + '…'


def _step_text(item: dict) -> dict[str, str | None] | None:
    cleaned: dict[str, str | None] = {}
    for name, limit in _REQUIRED_STEP_TEXT.items():
        value = _text(item.get(name), limit)
        if value is None:
            return None
        cleaned[name] = value
    for name, limit in _OPTIONAL_STEP_TEXT.items():
        if name not in item and not (name == 'example' and item.get('kind') == 'skill'):
            return None
        raw = item.get(name)
        value = _text(raw, limit)
        if raw is not None and value is None:
            return None
        cleaned[name] = value
    return cleaned


def _notes(items: list, fields: Sequence[str]) -> tuple[list[dict[str, str | None]], int]:
    if not fields:
        return [], len(items)
    field_by_name = {
        normalize(name).casefold(): _FIELD_KEYS[label]
        for label in fields
        for name in (label, _FIELD_KEYS[label])
    }
    matched = {}
    for item in items:
        if not isinstance(item, dict) or not (name := _normalize_bounded(item.get('area'), _FIELD_RAW_LIMIT)):
            continue
        key = field_by_name.get(name.casefold())
        if key is not None and key not in matched:
            matched[key] = {'shown': _text(item.get('shown'), NOTE_LIMIT),
                            'missing': _text(item.get('missing'), NOTE_LIMIT)}
    return [
        {'field': key, **matched.get(key, {'shown': None, 'missing': None})}
        for key in map(_FIELD_KEYS.__getitem__, fields)
    ], len(items) - len(matched)


def _strengths(items: list) -> list[dict[str, str]]:
    result = []
    titles: set[str] = set()
    for item in items:
        if not isinstance(item, dict):
            continue
        title, evidence = _text(item.get('title'), TITLE_LIMIT), _text(item.get('evidence'), DETAIL_LIMIT)
        if title is None or evidence is None or title.casefold() in titles:
            continue
        titles.add(title.casefold())
        result.append({'title': title, 'evidence': evidence})
        if len(result) == 5:
            break
    return result


def _improvements(items: list, fields: Sequence[str], skills: Sequence[str]) -> list[dict[str, str | None]]:
    result = []
    saved = {skill_key(normalize(skill)) for skill in skills}
    titles: set[str] = set()
    targets: set[tuple[str, str]] = set()
    # Visit priorities in order before deduping and capping, preserving provider order within a priority.
    ordered = ((priority, item) for priority in PRIORITIES for item in items
               if isinstance(item, dict) and item.get('priority') == priority)
    for priority, item in ordered:
        cleaned = _step_text(item)
        if cleaned is None:
            continue
        kind, raw_section, raw_skill = item.get('kind'), item.get('section'), item.get('skill')
        # Enum tokens use exact string comparisons, never normalization or case-folding.
        if not isinstance(kind, str) or kind not in _KINDS:
            continue
        if raw_section is not None and (not isinstance(raw_section, str) or raw_section not in SECTIONS):
            continue
        skill = _text(raw_skill, 40, shorten=False)
        if raw_skill is not None and skill is None:
            continue
        if kind == 'skill' and skill is not None and raw_section is None and cleaned['example'] is None:
            section = None
            target = (kind, skill_key(skill))
            if target[1] in saved:
                continue
        elif kind == 'profile' and raw_section in SECTIONS and raw_skill is None:
            section, skill = raw_section, None
            if section == 'looking_for' and not fields:
                continue
            target = (kind, section)
        else:
            continue
        title = cleaned['title']
        assert title is not None  # Required by _step_text.
        if title.casefold() in titles or target in targets:
            continue
        titles.add(title.casefold())
        targets.add(target)
        result.append({'id': f's{len(result) + 1}', 'kind': kind, 'section': section, 'skill': skill,
                       'priority': priority, **cleaned})
        if len(result) == 5:
            break
    return result


def _invalid_constant(value: str):
    raise InvalidAnswer('invalid JSON constant')


def _step_buckets(data: dict) -> tuple[list, list, list]:
    if any(key in data for key in ('about_edit', 'project_edits', 'practice')):
        about, projects, practice = data.get('about_edit'), data.get('project_edits', []), data.get('practice', [])
        if not all(isinstance(bucket, list) for bucket in (about, projects, practice)):
            raise InvalidAnswer('invalid arguments envelope')
        # Section and inactive targets come from the wire block, not the model. Blank About has no evidence property.
        profile_steps = [
            ({'evidence': None} | item if section == 'about' else item)
            | {'kind': 'profile', 'section': section, 'skill': None}
            if isinstance(item, dict) else item
            for section, bucket in (('about', about), ('projects', projects)) for item in bucket
        ]
        skill_steps = [item | {'kind': 'skill', 'section': None} if isinstance(item, dict) else item
                       for item in practice]
    else:
        profile_steps, skill_steps = data.get('profile_steps'), data.get('skill_steps', [])
        if not isinstance(profile_steps, list) or not isinstance(skill_steps, list):
            raise InvalidAnswer('invalid arguments envelope')
    steps = [item for kind, bucket in (('profile', profile_steps), ('skill', skill_steps))
             for item in bucket if isinstance(item, dict) and item.get('kind') == kind]
    return profile_steps, skill_steps, steps


def parse_answer(arguments: str, *, fields: Sequence[str], skills: Sequence[str]) -> AnalysisAnswer:
    if not isinstance(arguments, str):
        raise InvalidAnswer('arguments must be a JSON string')
    try:
        data = json.loads(arguments, parse_constant=_invalid_constant)
    except (ValueError, RecursionError):
        raise InvalidAnswer('invalid arguments JSON') from None
    if not isinstance(data, dict) or any(not isinstance(data.get(key), list) for key in _LISTS):
        raise InvalidAnswer('invalid arguments envelope')
    notes, dropped_notes = _notes(data['notes'], fields)
    strengths = _strengths(data['strengths'])
    profile_steps, skill_steps, steps = _step_buckets(data)
    improvements = _improvements(steps, fields, skills)
    if not strengths or not improvements:
        raise InvalidAnswer('no usable analysis')
    dropped = (dropped_notes, len(data['strengths']) - len(strengths),
               len(profile_steps) + len(skill_steps) - len(improvements))
    return AnalysisAnswer(notes, strengths, improvements, dropped)
