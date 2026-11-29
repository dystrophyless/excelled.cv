"""Normalization and filtering of student-owned skill names."""

import unicodedata
from collections.abc import Iterable, Mapping

from src.skills.normalize import MAX_NAME_LENGTH, clean_name, skill_key

_LANGUAGES = (
    'English', 'Russian', 'Kazakh', 'German', 'French', 'Chinese', 'Turkish', 'Spanish',
    'Arabic', 'Korean', 'Japanese', 'Italian', 'английский', 'русский', 'казахский',
    'ағылшын', 'орыс', 'қазақ',
)
_LANGUAGE_KEYS = {skill_key(f'{name}{suffix}') for name in _LANGUAGES for suffix in ('', ' язык', ' тілі')}


def normalize(name: str) -> str:
    name = ''.join(c for c in name if unicodedata.category(c) not in {'Cc', 'Cf', 'Cs'})
    return clean_name(unicodedata.normalize('NFC', name))


def filter_suggestions(names: Iterable[str], saved: Iterable[str], known: Mapping[str, str]) -> list[str]:
    seen = {skill_key(normalize(name)) for name in saved}
    result = []
    for value in names:
        name = normalize(value)
        key = skill_key(name)
        if not 1 <= len(name) <= MAX_NAME_LENGTH or key in seen or key in _LANGUAGE_KEYS:
            continue
        spelling = normalize(known.get(key, name))
        if not 1 <= len(spelling) <= MAX_NAME_LENGTH:
            continue
        seen.add(key)
        result.append(spelling)
        if len(result) == 50:
            break
    return result
