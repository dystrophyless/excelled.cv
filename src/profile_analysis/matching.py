"""Bind model quotations to exact text in the masked request snapshot."""

import re

_SOURCE_TOKENS = re.compile(r'\s+|\S')


def match_text(source: str, quote: str, *, unique: bool = False, whole: bool = False) -> str | None:
    """Return the original source slice, ignoring only whitespace-run differences.

    Whole-field echoes may be empty and return the field verbatim, including outer
    whitespace. A span must contain non-whitespace text.
    """
    needle = ' '.join(quote.split())
    if whole:
        return source if ' '.join(source.split()) == needle else None
    if not needle:
        return None

    characters = []
    offsets = []
    for token in _SOURCE_TOKENS.finditer(source):
        text = token.group()
        characters.append(' ' if text.isspace() else text)
        offsets.append(token.start())
    offsets.append(len(source))  # Also map the final end-exclusive boundary.

    normalized = ''.join(characters)
    start = normalized.find(needle)
    # Search one character later to count overlapping occurrences as ambiguous too.
    if start < 0 or (unique and normalized.find(needle, start + 1) >= 0):
        return None
    return source[offsets[start]:offsets[start + len(needle)]]
