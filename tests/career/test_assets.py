import json
from pathlib import Path

import httpx
import pytest

from datetime import UTC, datetime

from src.career.assets import load_assets
from src.career.inputs import CareerInputs
from src.career.schemas import Answers
from src.career.service import Claim
from src.catalog.enums import Degree, VacancyField
from src.matching.openrouter import CompletionAssets, OpenRouterClient, _Failure, _parse_response


def test_pre014_payload_and_fingerprints_are_unchanged():
    inputs = CareerInputs(university='Example University', degree=Degree.bachelor, major='Accounting', study_year=3,
                          graduated=False, fields=(VacancyField.other,), position_types=(), skills=('IFRS', '1C'),
                          projects=(('Budget', 'Prepared a budget'),), languages=(), about='I study accounting.')
    answers = Answers(kinds=['money'], not_sure=False, saved_at=datetime(2026, 1, 1, tzinfo=UTC), revision=1)
    claim = Claim.from_inputs(inputs, answers)
    snapshot = (Path(__file__).parent / 'fixtures/pre014_payload.json').read_bytes()
    assert json.dumps(claim.payload(), ensure_ascii=False, separators=(',', ':')).encode('utf-8') == snapshot
    assert claim.profile_fp == '99cd17ca79611a7105679af32f1b8472ed1f070f443558a99815b00171f81101'
    assert claim.answers_fp == 'd8090e468259b4580437e63ede94a429ece97e52bd1921ff2c79c5a6fdaa5e16'


@pytest.fixture
def strict_schema():
    path = Path(__file__).resolve().parents[2] / "src/career/assets/response-schema.json"
    return json.loads(path.read_text(encoding="utf-8"))


def _parse(answer, schema, info=None):
    envelope = {"choices": [{"message": {"content": json.dumps(answer)}}]}
    result, _ = _parse_response(json.dumps(envelope).encode(), schema, {} if info is None else info)
    return result


@pytest.fixture
def answer():
    return {"directions": [{
        "id": "backend-python",
        "evidence": [
            {"id": "e1", "kind": "picked", "kind_id": "build-software", "source_id": "", "field": "", "quote": ""},
            {"id": "e2", "kind": "done", "kind_id": "", "source_id": "s1", "field": "description",
             "quote": "I built a reminder bot in Python"},
            {"id": "e3", "kind": "related", "kind_id": "", "source_id": "s2", "field": "name", "quote": "Python"},
        ],
        "why_clauses": [
            {"text": "You picked writing code.", "claim": "picked", "support": ["e1"]},
            {"text": "You built a reminder bot in Python.", "claim": "did", "support": ["e2"]},
        ],
    }]}


@pytest.fixture
def schema():
    return json.loads(load_assets().schema)


@pytest.mark.asyncio
async def test_career_sends_strict_schema(strict_schema, answer):
    assets = load_assets()
    matching_assets = CompletionAssets.load()

    def handler(request):
        body = json.loads(request.content)
        route = json.loads(matching_assets.route)
        assert {key: body[key] for key in route} == route
        assert body["provider"]["require_parameters"] is True
        assert body["response_format"] == {
            "type": "json_schema",
            "json_schema": {"name": "career_directions", "strict": True, "schema": strict_schema},
        }
        system = body["messages"][0]
        assert system["role"] == "system"
        assert assets.prompt.strip() and assets.prompt != matching_assets.prompt
        assert system["content"].endswith(assets.schema)
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps(answer)}}]})

    client = OpenRouterClient(api_key="test-key", transport=httpx.MockTransport(handler), assets=assets)
    assert await client.complete("test-run", {"student": {"records": []}}) == answer


def test_career_provider_schema_uses_portable_strict_subset(strict_schema):
    def check(node):
        match node["type"]:
            case "object":
                assert node.keys() == {"type", "additionalProperties", "required", "properties"}
                assert node["additionalProperties"] is False
                assert sorted(node["required"]) == sorted(node["properties"])
                for prop in node["properties"].values():
                    check(prop)
            case "array":
                assert node.keys() == {"type", "items"}
                check(node["items"])
            case "string":
                assert node.keys() <= {"type", "enum"}
            case other:
                pytest.fail(f"Unsupported schema type: {other}")

    assert strict_schema["type"] == "object"
    check(strict_schema)


def test_parse_scripted_direction(schema, answer):
    assert _parse(answer, schema) == answer


def test_parse_empty_result(schema):
    assert _parse({"directions": []}, schema) == {"directions": []}


@pytest.mark.parametrize(("key", "value", "path"), [
    ("evidence", [], "directions[0].evidence"),
    ("why_clauses", [], "directions[0].why_clauses"),
])
def test_direction_requires_evidence_and_a_why(schema, answer, key, value, path):
    answer["directions"][0][key] = value
    info = {}
    with pytest.raises(_Failure, match="schema:invalid array"):
        _parse(answer, schema, info)
    assert info["failure_path"] == path


@pytest.mark.parametrize(("key", "path"), [
    ("directions", "directions"),
    ("evidence", "directions[0].evidence"),
    ("why_clauses", "directions[0].why_clauses"),
])
def test_local_validation_still_enforces_array_maxima(schema, answer, key, path):
    parent = answer if key == "directions" else answer["directions"][0]
    parent[key] = parent[key][:1] * (3 if key == "why_clauses" else 4)
    info = {}
    with pytest.raises(_Failure, match="schema:invalid array"):
        _parse(answer, schema, info)
    assert info["failure_path"] == path


def test_unused_evidence_strings_are_not_nullable(schema, answer):
    answer["directions"][0]["evidence"][0]["source_id"] = None
    info = {}
    with pytest.raises(_Failure, match="schema:invalid string"):
        _parse(answer, schema, info)
    assert info["failure_path"] == "directions[0].evidence[0].source_id"


def test_unused_evidence_strings_cannot_be_omitted(schema, answer):
    del answer["directions"][0]["evidence"][0]["quote"]
    info = {}
    with pytest.raises(_Failure, match="schema:missing property"):
        _parse(answer, schema, info)
    assert info["failure_path"] == "directions[0].evidence[0]"
