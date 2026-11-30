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
_LISTS = ('notes', 'strengths', 'improvements')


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


def _title_reason(item: object) -> dict[str, str] | None:
    if isinstance(item, dict):
        title, reason = _text(item.get('title'), 60), _text(item.get('reason'), 160)
        if title is not None and reason is not None:
            return {'title': title, 'reason': reason}
    return None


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
        if not isinstance(item, dict) or not (name := _normalize_bounded(item.get('field'), _FIELD_RAW_LIMIT)):
            continue
        key = field_by_name.get(name.casefold())
        if key is not None and key not in matched:
            matched[key] = {'shown': _text(item.get('shown'), 80), 'missing': _text(item.get('missing'), 80)}
    return [
        {'field': key, **matched.get(key, {'shown': None, 'missing': None})}
        for key in map(_FIELD_KEYS.__getitem__, fields)
    ], len(items) - len(matched)


def _strengths(items: list) -> list[dict[str, str]]:
    result = []
    titles: set[str] = set()
    for item in items:
        cleaned = _title_reason(item)
        if cleaned is None or (title := cleaned['title'].casefold()) in titles:
            continue
        titles.add(title)
        result.append(cleaned)
        if len(result) == 5:
            break
    return result


def _improvements(items: list, fields: Sequence[str], skills: Sequence[str]) -> list[dict[str, str | None]]:
    result = []
    saved = {skill_key(normalize(skill)) for skill in skills}
    titles: set[str] = set()
    targets: set[tuple[str, str]] = set()
    for item in items:
        cleaned = _title_reason(item)
        if cleaned is None:
            continue
        kind, raw_section, raw_skill = item.get('kind'), item.get('section'), item.get('skill')
        # Enum tokens use exact string comparisons, never normalization or case-folding.
        if not isinstance(kind, str) or kind not in _KINDS:
            continue
        if raw_section is not None and not isinstance(raw_section, str):
            continue
        skill = _text(raw_skill, 40, shorten=False)
        if raw_skill is not None and skill is None:
            continue
        if kind == 'skill' and skill is not None:
            section = None
            target = (kind, skill_key(skill))
            if target[1] in saved:
                continue
        elif kind == 'profile' and raw_section in SECTIONS:
            section, skill = raw_section, None
            if section == 'looking_for' and not fields:
                continue
            target = (kind, section)
        else:
            continue
        title = cleaned['title'].casefold()
        if title in titles or target in targets:
            continue
        titles.add(title)
        targets.add(target)
        result.append({'id': f's{len(result) + 1}', 'kind': kind, **cleaned, 'section': section, 'skill': skill})
        if len(result) == 5:
            break
    return result


def _invalid_constant(value: str):
    raise InvalidAnswer('invalid JSON constant')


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
    improvements = _improvements(data['improvements'], fields, skills)
    if not strengths or not improvements:
        raise InvalidAnswer('no usable analysis')
    dropped = (dropped_notes, len(data['strengths']) - len(strengths), len(data['improvements']) - len(improvements))
    return AnalysisAnswer(notes, strengths, improvements, dropped)
