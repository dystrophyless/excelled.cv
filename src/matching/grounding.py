"""Mechanical, deliberately limited grounding gate for generated match reasons."""

from collections import Counter
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, Literal, NotRequired, TypedDict


class Support(TypedDict):
    source_id: str
    field: str
    quote: NotRequired[str]


class Evidence(TypedDict):
    student: Support
    opportunity: Support


@dataclass(frozen=True)
class GroundingOutcome:
    status: Literal["ready", "none", "unavailable", "failed"]
    reason: str | None = None
    evidence: Evidence | None = None


_FREE_TEXT = {
    "about": {"about"}, "project": {"title", "description"}, "experience": {"role", "description"},
    "education": {"university", "major"},
    "description": {"description"},
}

_STRUCTURED = {"education": {"degree", "study_year", "graduated"}}
_STUDENT_KINDS = {"about", "project", "experience", "education"}
# What the masking puts in place of private text (src/profile_analysis/inputs.py). A reason cannot repeat it.
_MASK_TOKENS = ("[link]", "[phone]", "[email]", "[redacted]")
_MIN_QUOTE_WORDS, _MIN_QUOTE_CHARS = 3, 12


def _normal(text: str) -> str:
    return " ".join(text.split()).casefold()


def _sources(side: dict) -> dict[str, dict]:
    return {record["source_id"]: record for record in side["records"]}


def _resolves(support: Any, sources: dict[str, dict], allowed_kinds: set[str]) -> bool:
    if not isinstance(support, dict) or not {"source_id", "field"} <= support.keys() <= {"source_id", "field", "quote"}:
        return False
    source_id, field = support["source_id"], support["field"]
    if not isinstance(source_id, str) or not isinstance(field, str) or field in {"source_id", "kind"}:
        return False
    record = sources.get(source_id)
    if record is None or record["kind"] not in allowed_kinds or (value := record.get(field)) is None:
        return False
    if field in _FREE_TEXT.get(record["kind"], ()):
        quote = support.get("quote")
        if not isinstance(quote, str) or not (span := _normal(quote)) or span not in _normal(value):
            return False
        if len(span.split()) < _MIN_QUOTE_WORDS and len(span) < _MIN_QUOTE_CHARS:
            return False
    elif field not in _STRUCTURED.get(record["kind"], ()) or "quote" in support or (isinstance(value, str) and not value.strip()):
        return False
    return True


def _sentence(reason: Any) -> bool:
    if not isinstance(reason, str) or len(reason) > 200 or '\n' in reason or '\r' in reason:
        return False
    text = reason.strip()
    if any(token in text.casefold() for token in _MASK_TOKENS):
        return False
    # A stop is terminal or followed by whitespace plus a capital; Node.js and e.g. are not split internally.
    return bool(text.rstrip('.!?').rstrip()) and not any(
        char in '.!?' and text[index + 1].isspace() and text[index + 1:].lstrip()[:1].isupper()
        for index, char in enumerate(text[:-1])
    )


def judge_reasons(student: dict, opportunities: list[dict], answer: dict) -> dict[int, GroundingOutcome]:
    outcomes = {item["id"]: GroundingOutcome("failed") for item in opportunities}
    by_id = {item["id"]: item for item in opportunities}
    student_sources = _sources(student)
    seen = set()
    for item in answer.get("reasons", []):
        if not isinstance(item, dict):
            continue
        identifier = item.get("id")
        if type(identifier) is not int or identifier not in by_id or identifier in seen:
            continue
        seen.add(identifier)
        opportunity = by_id[identifier]
        bridge = item.get("bridge")
        if item.keys() == {"id", "bridge"} and bridge is None:
            outcomes[identifier] = GroundingOutcome("none")
            continue
        if isinstance(bridge, dict) and bridge.keys() == {"reason", "evidence"}:
            reason, evidence = bridge["reason"], bridge["evidence"]
            if (
                _sentence(reason) and isinstance(evidence, dict) and evidence.keys() == {"student", "opportunity"}
                and _resolves(evidence["student"], student_sources, _STUDENT_KINDS)
                and _resolves(evidence["opportunity"], _sources(opportunity), {"description"})
            ):
                outcomes[identifier] = GroundingOutcome("ready", reason, evidence)
                continue
        outcomes[identifier] = GroundingOutcome("unavailable")
    return outcomes


def summarize_grounding(states: Iterable[str]) -> dict[str, int | float]:
    counts = Counter(states)
    pairs = counts.total()
    bridges = counts["ready"] + counts["unavailable"]
    return {"pairs": pairs, "bridges": bridges, "null": counts["none"],
            "bridge_share": bridges / pairs if pairs else 0.0, "ready": counts["ready"],
            "unavailable": counts["unavailable"], "failed": counts["failed"], "not_run": counts["not_run"],
            "shown_share": counts["ready"] / pairs if pairs else 0.0}
