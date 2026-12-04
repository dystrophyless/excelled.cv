"""Temporary OpenRouter comparison for the authenticated local analysis page."""

import hashlib
import json
import re
from pathlib import Path
from time import monotonic
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from pydantic import (
    BaseModel, ConfigDict, Field, SecretStr, StrictBool, StringConstraints, ValidationError,
    ValidatorFunctionWrapHandler, field_validator,
)

from src.config import settings
from src.profile_analysis.inputs import AnalysisPayload, compact_json

EXPERIMENTS = Path(__file__).resolve().parents[2] / "output"
ADVISOR = EXPERIMENTS / "novio-profile-advisor-prompt-sol"
ENDPOINT = "https://openrouter.ai/api/v1/chat/completions"
PROFILE_KEYS = (
    "university", "degree", "major", "study_year", "graduated", "gpa", "skills", "projects", "languages", "about",
)
Model = Literal["deepseek", "oss", "glm", "qwen"]
Dimension = Literal[
    "purpose", "context", "action", "ownership", "methodology", "deliverable", "impact", "quantification",
    "baseline", "scale", "evaluation", "supporting_artifacts",
]
LABELS: dict[Model, str] = {
    "deepseek": "DeepSeek V4.1 Flash 1017",
    "oss": "gpt-oss-120b",
    "glm": "GLM 5.3 Flash",
    "qwen": "Qwen 3.7 Flash",
}
MISSING = object()
_POINTER = re.compile(r"(?:/(?:[^~/]|~[01])*)+")
_EDITABLE = re.compile(r"/student_data/profile/(?:about|projects/(?:0|[1-9][0-9]*)/(?:title|description))")
_QUESTION_MARKS = "?\N{FULLWIDTH QUESTION MARK}\N{ARABIC QUESTION MARK}"
_BULLET_MARKER = r"(?:[-+*•▪◦]|\d+[.)])[ \t]+"
_BULLET = re.compile(
    rf"^[ \t]*{_BULLET_MARKER}(?P<text>[^\r\n]+"
    rf"(?:\r?\n(?![ \t]*{_BULLET_MARKER})[ \t]+[^ \t\r\n][^\r\n]*)*)",
    re.MULTILINE,
)


def enabled() -> bool:
    return (
        settings.environment == "development"
        and settings.profile_analysis_compare
        and urlsplit(settings.frontend_origin).hostname in {"localhost", "127.0.0.1", "::1"}
    )


def assets(schema_name: str = "response-schema.json"):
    rows = (EXPERIMENTS / "novio-profile-benchmark-review" / "routes.json").read_text(encoding="utf-8")
    return _prompt(schema_name), {route["key"]: route for route in json.loads(rows)}


def _prompt(schema_name: str) -> str:
    system = (ADVISOR / "system-prompt.txt").read_text(encoding="utf-8").rstrip()
    schema = (ADVISOR / schema_name).read_text(encoding="utf-8").strip()
    return system + "\n\n" + schema


class Evidence(BaseModel):
    source_field: str | None = None
    excerpt: str | None


class EditTarget(BaseModel):
    kind: Literal["no_edit", "replace_field", "replace_span", "append", "create"]
    path: str | None = None
    original_text: str | None = None


class Orientation(BaseModel):
    summary: str


class Strength(BaseModel):
    title: str
    observation: str


class FieldNote(BaseModel):
    field: str
    shown: str | None = None
    missing: str | None = None


class RefinementQuestion(BaseModel):
    question: str
    dimension: Dimension


class TemplateText(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=360)]


class TemplateBlank(BaseModel):
    model_config = ConfigDict(extra="forbid")

    hint: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=48)]
    example: Annotated[str, StringConstraints(strict=True, min_length=1, max_length=120)]
    from_profile: StrictBool


class Template(BaseModel):
    model_config = ConfigDict(extra="forbid")

    parts: list[TemplateText | TemplateBlank] = Field(min_length=1, max_length=32)

    @field_validator("parts")
    @classmethod
    def _requires_blank(cls, parts: list[TemplateText | TemplateBlank]) -> list[TemplateText | TemplateBlank]:
        if not any(isinstance(part, TemplateBlank) for part in parts):
            raise ValueError("a template must contain at least one blank")
        return parts


class Recommendation(BaseModel):
    id: str
    title: str
    observation: str
    rationale: str
    actionable_recommendation: str
    suggested_rewrite: Annotated[str, StringConstraints(pattern=r"\S")] | None = None
    suggested_template: Template | str | None = None
    evidence: list[Evidence]
    source_field: str | None = None
    edit_target: EditTarget | None = None
    evidence_status: Literal["sufficient", "partial", "insufficient"] | None = None
    refinement_available: StrictBool = False
    refinement_questions: list[RefinementQuestion] = Field(default_factory=list)
    category: str | None = None
    requested_detail: Literal["project_link"] | None = None

    @field_validator("suggested_rewrite", "suggested_template", mode="wrap")
    @classmethod
    def _drop_malformed_copy(
        cls, value: object, handler: ValidatorFunctionWrapHandler,
    ) -> Template | str | None:
        try:
            return handler(value)
        except ValidationError:
            # Display-only copy must not discard the recommendation or the rest of the analysis.
            return None


class AdvisorAnalysis(BaseModel):
    profile_summary: str
    overall_gap: str | None = None
    field_notes: list[FieldNote] | None = None
    professional_orientation: Orientation | None
    strengths: list[Strength]
    recommendations: list[Recommendation]
    missing_information: list[dict]
    inconsistencies: list[dict]


OverviewLine = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)]


class _NewAdvisorAnalysis(AdvisorAnalysis):
    profile_summary: OverviewLine
    overall_gap: OverviewLine | None
    field_notes: list[FieldNote]


class Result(BaseModel):
    run_id: str
    model: Model
    actual_model: str | None
    provider: str | None
    finish_reason: str | None
    elapsed_seconds: float
    profile_fingerprint: str
    analysis: AdvisorAnalysis | None
    content: str | None
    usage: dict


class ProviderFailure(Exception):
    pass


def _object(value):
    return value if isinstance(value, dict) else {}


def _text(value):
    return value if isinstance(value, str) else None


def profile_snapshot(payload: AnalysisPayload) -> dict:
    return {"student_data": {"profile": {name: payload[name] for name in PROFILE_KEYS}}}


def pointer_parts(pointer: str | None) -> list[str]:
    if not pointer or not _POINTER.fullmatch(pointer):
        return []
    return [part.replace("~1", "/").replace("~0", "~") for part in pointer[1:].split("/")]


def resolve_pointer(snapshot: dict, pointer: str | None):
    parts = pointer_parts(pointer)
    if not parts:
        return MISSING
    value = snapshot
    for part in parts:
        if isinstance(value, dict) and part in value:
            value = value[part]
        elif (isinstance(value, list) and len(part) <= len(str(len(value)))
              and re.fullmatch(r"0|[1-9][0-9]*", part) and int(part) < len(value)):
            value = value[int(part)]
        else:
            return MISSING
    return value


def valid_excerpt(snapshot: dict, source: str | None, excerpt: str | None) -> bool:
    value = resolve_pointer(snapshot, source)
    if value is MISSING:
        return False
    if isinstance(value, str) and value.strip():
        return bool(excerpt and excerpt.strip() and excerpt in value)
    return excerpt is None


def _full_excerpt(value: str, excerpt: str) -> str | None:
    excerpt = excerpt.strip()
    start = value.find(excerpt)
    if start < 0 or start != value.rfind(excerpt):
        return None
    end = start + len(excerpt)
    for match in _BULLET.finditer(value):
        if match.start() <= start and end <= match.end():
            return match["text"].strip()
    line_start = value.rfind("\n", 0, start) + 1
    line_end = value.find("\n", end)
    return value[line_start:line_end if line_end != -1 else None].strip()


def complete_quotes(analysis: AdvisorAnalysis, snapshot: dict) -> None:
    for recommendation in analysis.recommendations:
        quotes = []
        for item in recommendation.evidence:
            if not valid_excerpt(snapshot, item.source_field, item.excerpt):
                continue
            if item.excerpt:
                value = resolve_pointer(snapshot, item.source_field)
                excerpt = _full_excerpt(value, item.excerpt)
                if excerpt is None:
                    continue
                item = item.model_copy(update={"excerpt": excerpt})
            if item not in quotes:
                quotes.append(item)
        recommendation.evidence = quotes


def _notes_for_targets(notes: list[FieldNote], fields: list[str]) -> list[FieldNote]:
    by_field = {}
    for note in notes:
        by_field.setdefault(note.field.strip().casefold(), note)
    return [
        FieldNote(field=field, shown=note.shown, missing=note.missing)
        if (note := by_field.get(field.casefold())) else FieldNote(field=field)
        for field in fields
    ]


def _project_already_linked(snapshot: dict, recommendation: Recommendation) -> bool:
    if recommendation.requested_detail != "project_link":
        return False
    parts = pointer_parts(recommendation.source_field)
    if parts[:3] != ["student_data", "profile", "projects"] or len(parts) < 4:
        return False
    return resolve_pointer(snapshot, f"/student_data/profile/projects/{parts[3]}/has_link") is True


def _safe_target(snapshot: dict, target: EditTarget | None) -> EditTarget:
    if target and target.kind != "no_edit" and target.path and _EDITABLE.fullmatch(target.path):
        field = resolve_pointer(snapshot, target.path)
        original = target.original_text
        if target.kind == "create" and (field is None or field == ""):
            return EditTarget(kind="create", path=target.path)
        if isinstance(field, str) and original and original.strip():
            if target.kind in {"replace_field", "append"} and original == field:
                return target
            if target.kind == "replace_span" and field.find(original) == field.rfind(original) >= 0:
                return target
    return EditTarget(kind="no_edit")


def _refinement_questions(recommendation: Recommendation) -> list[RefinementQuestion]:
    if (not recommendation.source_field or not recommendation.refinement_available
            or recommendation.evidence_status not in {"partial", "insufficient"}
            or recommendation.requested_detail is not None):
        return []
    questions = []
    seen = set()
    for item in recommendation.refinement_questions:
        question = item.question.strip()
        text = " ".join(question.rstrip(_QUESTION_MARKS).split()).casefold()
        if (not text or len(question) > 300 or len(question.splitlines()) != 1 or text in seen
                or question[-1] not in _QUESTION_MARKS or sum(question.count(mark) for mark in _QUESTION_MARKS) != 1):
            continue
        questions.append(item.model_copy(update={"question": question}))
        seen.add(text)
    return questions


async def analyze(
    payload: AnalysisPayload, model: Model, key: SecretStr, *, run_id: str | None = None,
    transport: httpx.AsyncBaseTransport | None = None,
) -> Result:
    snapshot = profile_snapshot(payload)
    fields = payload["fields"]
    user = compact_json({"operation": "analysis", "target_fields": fields, **snapshot})
    started = monotonic()
    envelope, choice, content = await _completion(model, key, user, transport=transport)
    analysis = None
    if content and choice.get("finish_reason") == "stop":
        try:
            analysis = _NewAdvisorAnalysis.model_validate_json(content)
        except ValidationError:
            pass
    if analysis:
        analysis.field_notes = _notes_for_targets(analysis.field_notes, fields)
        removed = {item.id for item in analysis.recommendations if _project_already_linked(snapshot, item)}
        if removed:
            analysis.recommendations = [item for item in analysis.recommendations if item.id not in removed]
            analysis.missing_information = [
                item for item in analysis.missing_information if item.get("recommendation_id") not in removed
            ]
            analysis.inconsistencies = [
                item for item in analysis.inconsistencies if item.get("recommendation_id") not in removed
            ]
        complete_quotes(analysis, snapshot)
        for recommendation in analysis.recommendations:
            source = recommendation.source_field
            if (not source or not source.startswith("/student_data/profile/")
                    or resolve_pointer(snapshot, source) is MISSING):
                recommendation.source_field = None
            # Check the model's original refinement flag before normalizing it; disabling
            # invalid refinement questions must not make a forbidden rewrite eligible.
            if recommendation.evidence_status != "sufficient" or recommendation.refinement_available:
                recommendation.suggested_rewrite = None
            if recommendation.suggested_rewrite is None:
                recommendation.edit_target = EditTarget(kind="no_edit")
            else:
                recommendation.suggested_template = None
                recommendation.edit_target = _safe_target(snapshot, recommendation.edit_target)
            if isinstance(recommendation.suggested_template, str):
                recommendation.suggested_template = None  # Only stored history accepts legacy strings.
            recommendation.refinement_questions = _refinement_questions(recommendation)
            recommendation.refinement_available = bool(recommendation.refinement_questions)
    usage = _object(envelope.get("usage"))
    cost = usage.get("cost")
    return Result(
        run_id=run_id or uuid4().hex, model=model, actual_model=_text(envelope.get("model")),
        provider=_text(envelope.get("provider")), finish_reason=_text(choice.get("finish_reason")),
        elapsed_seconds=round(monotonic() - started, 2), profile_fingerprint=hashlib.sha256(user.encode()).hexdigest(),
        analysis=analysis, content=None, usage={"cost": cost} if type(cost) in (int, float) else {},
    )


async def refinement_completion(
    model: Model, key: SecretStr, user: str, *, transport: httpx.AsyncBaseTransport | None = None,
) -> str:
    _, choice, content = await _completion(
        model, key, user, refinement=True, transport=transport,
    )
    if choice.get("finish_reason") != "stop" or not content:
        raise ProviderFailure("OpenRouter returned an incomplete refinement.")
    return content


async def _completion(
    model: Model, key: SecretStr, user: str, *, refinement: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
):
    system, routes = assets("refinement-response-schema.json" if refinement else "response-schema.json")
    route = routes[model]
    body = {
        "model": route["model"],
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": user}],
        "response_format": {"type": "json_object"},
        "provider": {
            "only": [route["tag"]], "require_parameters": True, "allow_fallbacks": False,
            "zdr": route["zdr"], "data_collection": "deny" if route["zdr"] else "allow",
            "max_price": {"prompt": route["input"], "completion": route["output"], "request": 0},
        },
        "usage": {"include": True},
        "stream": False,
    }
    secret = key.get_secret_value()
    try:
        async with httpx.AsyncClient(
            transport=transport, timeout=httpx.Timeout(20, read=None), follow_redirects=False, trust_env=False,
        ) as client:
            response = await client.post(
                ENDPOINT, json=body, headers={"Authorization": f"Bearer {secret}", "X-OpenRouter-Metadata": "enabled"},
            )
    except httpx.HTTPError as exc:
        raise ProviderFailure(f"Could not connect to OpenRouter ({type(exc).__name__}).") from None

    try:
        envelope = _object(response.json())
    except ValueError:
        envelope = {}
    if response.status_code != 200 or envelope.get("error"):
        raise ProviderFailure(f"OpenRouter could not complete the request (HTTP {response.status_code}).")

    choices = envelope.get("choices")
    choice = _object(choices[0]) if isinstance(choices, list) and choices else {}
    content = _text(_object(choice.get("message")).get("content"))
    return envelope, choice, content

