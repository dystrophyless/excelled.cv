import json

import pytest

from src.career.assets import load_assets
from src.matching.openrouter import CompletionAssets, _Failure, _parse_response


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


def test_career_assets_build_010_request():
    assets = load_assets()
    request = assets.build_request({"student": {"records": []}})
    route = json.loads(CompletionAssets.load().route)
    assert {key: request[key] for key in route} == route
    assert request["response_format"] == {"type": "json_object"}
    system = request["messages"][0]
    assert system["role"] == "system"
    assert assets.prompt.strip() and assets.prompt != CompletionAssets.load().prompt
    assert system["content"].endswith(assets.schema)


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
