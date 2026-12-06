"""Remove contact details and the student's name without changing the remaining text."""

import re
import unicodedata
from collections.abc import Set

_REMOVED = "[removed]"
_LABEL = r"[^\W_](?:[^\W_]|-)*"
_TLD = r"(?:[^\W\d_]{2,}|xn--[a-z0-9-]+)"
_LINK_TEXT = r'[^\s<>\[\]"]'
_EMAIL_CHAR = r"[\w.!#$%&'*+/=?^`{|}~-]"
_CONTACT = re.compile(
    rf"(?P<url>(?:\b(?:[a-z][a-z0-9+.-]*://|mailto:|tel:)"
    rf"|(?<![\w/])//(?=(?:{_LABEL}\.)+{_TLD})){_LINK_TEXT}+)"
    rf'|(?<!{_EMAIL_CHAR})(?:{_EMAIL_CHAR}+|"[^"\r\n]+")@(?:{_LABEL}\.)+{_TLD}(?![\w-])'
    rf"|(?P<domain>(?<![\w@])(?P<host>(?:{_LABEL}\.)+{_TLD})(?![\w-])(?:\.(?=:\d|[/?#]))?(?::\d+)?(?:[/?#]{_LINK_TEXT}*)?)"
    r"|(?<!\w)(?:\+\s*)?(?:\(\s*)?\d(?:[ \t()./\-‐‑‒–—−]*\d){6,}(?!\w)"
    r"|(?<!\w)@\w+(?:[.-]\w+)*"
)


def _fold_char(char: str) -> str:
    return "".join(
        part for part in unicodedata.normalize("NFKD", char)
        if not unicodedata.category(part).startswith("M")
    ).casefold()


def scrub(text: str, full_name: str = "", *, skill_names: Set[str] = frozenset()) -> str:
    """Mask contacts and names; `skill_names` is the set of casefolded display names."""
    folded_chars = []
    offsets = []
    for i, char in enumerate(text):
        folded = _fold_char(char)
        folded_chars.append(folded)
        offsets.extend([i] * len(folded))
    offsets.append(len(text))
    folded_text = "".join(folded_chars)

    spans = []
    for match in _CONTACT.finditer(folded_text):
        if match.lastgroup == "domain" and match.end("host") == match.end():
            host = text[offsets[match.start()]:offsets[match.end()]].casefold()
            following = folded_text[match.end():match.end() + 2]
            # Exempt an entire bare token, never a suffix/prefix of a dotted token.
            starts_inside = match.start() >= 2 and folded_text[match.start() - 1] == "." and folded_text[match.start() - 2].isalnum()
            continues = len(following) == 2 and following[0] == "." and following[1].isalnum()
            if not starts_inside and not continues and not match['host'].startswith("www.") and host in skill_names:
                continue
        trimmed = match[0]
        if match.lastgroup in {"url", "domain"}:
            # Preserve sentence punctuation and closing parentheses wrapping the link,
            # but not balanced parentheses within the URL itself.
            trimmed = trimmed.rstrip(".,!?;:'")
            extra = trimmed.count(")") - trimmed.count("(")
            while extra > 0 and trimmed.endswith(")"):
                trimmed = trimmed[:-1].rstrip(".,!?;:'")
                extra -= 1
        spans.append((match.start(), match.start() + len(trimmed)))
    name_tokens = re.findall(r"[^\W_]+", "".join(map(_fold_char, full_name)))
    if name_tokens:
        names = "|".join(map(re.escape, name_tokens))
        spans.extend(match.span() for match in re.finditer(rf"(?<![^\W_])(?:{names})(?![^\W_])", folded_text))

    # The name may also be part of a contact detail. Mask the union, rather than
    # letting one replacement break detection of the other.
    result = []
    cursor = 0
    for start, end in sorted(spans):
        start, end = offsets[start], offsets[end]
        if end <= cursor:
            continue
        if start >= cursor:
            result.extend((text[cursor:start], _REMOVED))
        cursor = end
    result.append(text[cursor:])
    return "".join(result)
