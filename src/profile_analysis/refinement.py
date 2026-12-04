"""Generate wording from the answers to a saved comparison recommendation."""

from typing import Annotated, Literal

import httpx
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, SecretStr, StringConstraints, TypeAdapter, ValidationError

from src.profile_analysis import comparison
from src.profile_analysis.comparison_history import SavedRun
from src.profile_analysis.inputs import compact_json, mask_contacts


class RefinementFailure(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code


class RefinementOut(BaseModel):
    action: Literal["generate_rewrite", "preserve_original"]
    before: str | None = None
    after: str | None = None
    explanation: str | None = None
    original_text: str | None = None
    guidance: str | None = None


def _nonblank(value: str) -> str:
    if not value.strip():
        raise ValueError("Expected nonblank text.")
    return value


Copy = Annotated[str, AfterValidator(_nonblank)]


class _StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")


class _AnswerAtIndex(_StrictModel):
    index: int = Field(ge=0)


class FactAnswer(_AnswerAtIndex):
    action: Literal["answer"]
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class NotMeasured(_AnswerAtIndex):
    action: Literal["not_measured"]


BatchedAnswer = Annotated[FactAnswer | NotMeasured, Field(discriminator="action")]


class _Evidence(_StrictModel):
    source_field: str
    excerpt: Copy | None


class _Rewrite(_StrictModel):
    action: Literal["generate_rewrite"]
    before: str
    after: Copy
    explanation: Copy
    evidence: Annotated[list[_Evidence], Field(min_length=1)]


class _Preserve(_StrictModel):
    action: Literal["preserve_original"]
    original_text: str
    guidance: Copy


_PROVIDER_OUTPUT = TypeAdapter(Annotated[_Rewrite | _Preserve, Field(discriminator="action")])


def _entity(pointer: str) -> str:
    parts = pointer.split("/")
    if parts[3] in {"projects", "skills", "languages"}:
        return "/".join(parts[:5])
    return "/".join(parts[:4])


def _scope(snapshot: dict, pointers: list[str]) -> dict:
    profile = snapshot["student_data"]["profile"]
    entities = {_entity(pointer) for pointer in pointers}
    scoped = {}
    for entity in sorted(entities):
        parts = entity.split("/")
        name = parts[3]
        if len(parts) == 4:
            scoped[name] = profile[name]
        elif f"/student_data/profile/{name}" not in entities:
            # Preserve source indexes without sending the unrelated entries between them.
            values = scoped.setdefault(name, [None] * len(profile[name]))
            index = int(parts[4])
            values[index] = profile[name][index]
    return {"profile": scoped}


def _selection(snapshot: dict, source: str, target: comparison.EditTarget | None) -> dict:
    entity = _entity(source)
    path = source
    value = comparison.resolve_pointer(snapshot, source)
    if entity == source and isinstance(value, dict) and "description" in value:
        path = source + "/description"
        value = value["description"]
    kind = "no_edit"
    if target and target.path and _entity(target.path) == entity:
        path = target.path
        value = target.original_text
        kind = target.kind
    original = value if isinstance(value, str) else ""
    return {"source_field": source, "entity": entity, "path": path, "original_text": original,
            "edit_scope": {"kind": kind}}


def _bind_answers(questions: list[comparison.RefinementQuestion], answers: list[BatchedAnswer]) -> list[dict]:
    rows = []
    seen = set()
    for answer in sorted(answers, key=lambda item: item.index):
        index = answer.index
        if index >= len(questions) or index in seen:
            raise RefinementFailure(422, "malformed", "Each answer must match a different saved question.")
        seen.add(index)
        question = questions[index]
        row = question.model_dump() | {"index": index, "action": answer.action}
        if isinstance(answer, FactAnswer):
            row["answer"] = mask_contacts(answer.answer)
        elif question.dimension != "quantification":
            raise RefinementFailure(422, "malformed", "Only a measurement question can be marked not measured.")
        rows.append(row)
    return rows


def _evidence_ok(inputs: dict, evidence: _Evidence) -> bool:
    parts = comparison.pointer_parts(evidence.source_field)
    if parts[:2] == ["student_data", "profile"] and len(parts) >= 3:
        if len(parts) >= 4 and parts[2] in {"projects", "skills", "languages"}:
            entry = comparison.resolve_pointer(inputs, "/" + "/".join(parts[:4]))
            if entry is None or entry is comparison.MISSING:
                return False
        return comparison.valid_excerpt(inputs, evidence.source_field, evidence.excerpt)
    if len(parts) == 3 and parts[0] == "answers" and parts[2] == "answer":
        value = comparison.resolve_pointer(inputs, evidence.source_field)
        return isinstance(value, str) and comparison.valid_excerpt(inputs, evidence.source_field, evidence.excerpt)
    return False


def _invalid_output() -> comparison.ProviderFailure:
    return comparison.ProviderFailure("OpenRouter returned an invalid refinement. Please try again.")


async def generate(
    run: SavedRun | None, recommendation_id: str, answers: list[BatchedAnswer], key: SecretStr,
    *, transport: httpx.AsyncBaseTransport | None = None,
) -> RefinementOut:
    analysis = run.result.analysis if run else None
    matches = [item for item in analysis.recommendations if item.id == recommendation_id] if analysis else []
    recommendation = matches[0] if len(matches) == 1 else None
    if (run is None or recommendation is None or not recommendation.refinement_available
            or not recommendation.refinement_questions or not recommendation.source_field):
        raise RefinementFailure(404, "refinement_unavailable", "This recommendation is unavailable for refinement.")

    source = recommendation.source_field
    evidence = [item for item in recommendation.evidence
                if item.source_field and item.source_field.startswith("/student_data/profile/")
                and comparison.valid_excerpt(run.snapshot, item.source_field, item.excerpt)]
    scope = _scope(run.snapshot, [source, *(item.source_field for item in evidence)])
    selection = _selection(run.snapshot, source, recommendation.edit_target)
    recommendation_data = recommendation.model_dump(exclude_none=True, exclude={"suggested_rewrite", "suggested_template"})
    recommendation_data["evidence"] = [item.model_dump() for item in evidence]
    inputs = {"operation": "refinement", "student_data": scope, "selection": selection,
              "recommendation": recommendation_data,
              "answers": _bind_answers(recommendation.refinement_questions, answers)}
    raw = await comparison.refinement_completion(run.result.model, key, compact_json(inputs), transport=transport)
    try:
        response = _PROVIDER_OUTPUT.validate_json(raw)
    except ValidationError:
        raise _invalid_output() from None

    original = selection["original_text"]
    if isinstance(response, _Rewrite):
        if response.before != original or not all(_evidence_ok(inputs, item) for item in response.evidence):
            raise _invalid_output()
        return RefinementOut(action=response.action, before=original, after=response.after,
                             explanation=response.explanation)
    if response.original_text != original:
        raise _invalid_output()
    return RefinementOut(action=response.action, original_text=original, guidance=response.guidance)
