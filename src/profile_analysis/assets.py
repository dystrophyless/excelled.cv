"""Bundled profile advisor system messages, full schemas, and route."""

import json
import logging
from math import isfinite
from pathlib import Path
from typing import Any

from src.config import settings

_LOG = logging.getLogger(__name__)
_ASSETS = Path(__file__).with_name("assets")
_DRAFT = "https://json-schema.org/draft/2020-12/schema"
_ANALYSIS = "ANALYSIS  |  response-schema.json"
_REFINEMENT = "REFINEMENT  |  refinement-response-schema.json"


def _reject_constant(value: str) -> None:
    raise ValueError(f"{value} is not valid JSON")


def _parse_object(name: str, source: str) -> dict[str, Any]:
    try:
        value = json.loads(source, parse_constant=_reject_constant)
    except ValueError as exc:
        raise ValueError(f"{name}: {exc}") from exc
    if not isinstance(value, dict):
        raise ValueError(f"{name} must contain a JSON object")
    return value


def _load_schema(name: str) -> tuple[dict[str, Any], str]:
    source = (_ASSETS / name).read_text(encoding="utf-8").strip()
    schema = _parse_object(name, source)
    if (
        schema.get("$schema") != _DRAFT
        or schema.get("type") != "object"
        or not isinstance(schema.get("$defs"), dict)
    ):
        raise ValueError(f"{name} must be a draft 2020-12 object schema with definitions")
    return schema, source


def _load_route() -> dict[str, Any]:
    name = "openrouter-route.json"
    route = _parse_object(name, (_ASSETS / name).read_text(encoding="utf-8"))
    required = {"model", "order", "zdr", "max_price"}
    order = route.get("order")
    if (
        route.keys() - {"reasoning"} != required
        or not isinstance(route["model"], str) or not route["model"].strip()
        or not isinstance(order, list) or not order
        or any(not isinstance(tag, str) or not tag or tag.strip() != tag for tag in order)
        or len(set(order)) != len(order)
        or route["zdr"] is not True
    ):
        raise ValueError("openrouter-route.json must name a model and an ordered list of unique ZDR provider tags")
    if route.get("reasoning") is not None and not isinstance(route["reasoning"], dict):
        raise ValueError("openrouter-route.json reasoning must be an object or null")
    prices = route["max_price"]
    if (
        not isinstance(prices, dict)
        or prices.keys() != {"prompt", "completion", "request"}
        or any(type(price) not in (int, float) or price < 0 or not isfinite(price) for price in prices.values())
    ):
        raise ValueError("openrouter-route.json must specify finite, nonnegative price caps")
    return route


def _load_prompts(text: str) -> tuple[str, str]:
    shared, analysis_heading, operations = text.partition(f"\n{_ANALYSIS}\n")
    analysis, refinement_heading, refinement = operations.partition(f"\n{_REFINEMENT}\n")
    if not all((analysis_heading, refinement_heading, shared.strip(), analysis.strip(), refinement.strip())):
        raise ValueError("system-prompt.txt must contain shared instructions and both operations")
    return (
        "\n\n".join((shared.strip(), f"{analysis_heading}{analysis}".strip())),
        "\n\n".join((shared.strip(), f"{refinement_heading}{refinement}".strip())),
    )


_analysis_prompt, _refinement_prompt = _load_prompts(
    (_ASSETS / "system-prompt.txt").read_text(encoding="utf-8")
)
ANALYSIS_SCHEMA, _analysis_schema_text = _load_schema("response-schema.json")
RECOMMENDATION_LIMIT = ANALYSIS_SCHEMA["properties"]["recommendations"]["maxItems"]
REFINEMENT_SCHEMA, _refinement_schema_text = _load_schema("refinement-response-schema.json")
ANALYSIS_SYSTEM = _analysis_prompt + "\n\n" + _analysis_schema_text
REFINEMENT_SYSTEM = _refinement_prompt + "\n\n" + _refinement_schema_text
OPENROUTER_ROUTE = _load_route()


def _system(index: int, bundled: str, schema: str) -> str:
    path = settings.profile_analysis_prompt_override
    if settings.environment != "development" or path is None:
        return bundled
    try:
        prompts = _load_prompts(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError) as exc:
        _LOG.warning("Profile advisor prompt override unavailable: %s", exc)
        return bundled
    return prompts[index] + "\n\n" + schema


def analysis_system() -> str:
    return _system(0, ANALYSIS_SYSTEM, _analysis_schema_text)


def refinement_system() -> str:
    return _system(1, REFINEMENT_SYSTEM, _refinement_schema_text)
