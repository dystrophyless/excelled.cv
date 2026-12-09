import json

import pytest
from fastapi import HTTPException, Request
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError

from src.career.schemas import AnswersIn, RunIn, read_mutation
from src.main import validation_error


def _request(*chunks):
    frames = iter(chunks)

    async def receive():
        body, more = next(frames)
        return {"type": "http.request", "body": body, "more_body": more}

    return Request({"type": "http", "path": "/api/student/career/answers", "headers": []}, receive)


async def test_streaming_limit_counts_raw_bytes_not_parsed_fields():
    body = b'{"account_id":1,"expected_revision":null,"kinds":[],"not_sure":true}'
    padded = body.ljust(1024)
    assert (await read_mutation(_request((padded, False)), AnswersIn)).not_sure
    with pytest.raises(HTTPException) as error:
        await read_mutation(_request((padded, True), (b" ", False)), AnswersIn)
    assert (error.value.status_code, error.value.detail["code"]) == (422, "malformed")


async def test_invalid_body_errors_omit_values_and_unknown_field_names():
    request = _request((b'{"account_id":1,"expected_revision":null,"kinds":[42],"not_sure":true,"invented-contact@example.test":"secret-demo"}', False))
    with pytest.raises(RequestValidationError) as error:
        await read_mutation(request, AnswersIn)
    response = await validation_error(request, error.value)
    assert response.status_code == 422
    details = json.loads(response.body)["detail"]
    assert {tuple(item["loc"]) for item in details} == {("body", "kinds", 0), ("body",)}
    assert all(set(item) == {"loc", "msg", "type"} for item in details)


def test_run_revision_is_required_and_integer():
    with pytest.raises(ValidationError):
        RunIn(account_id=1, expected_made_at=None)
    with pytest.raises(ValidationError):
        RunIn(account_id=1, expected_made_at=None, answers_revision="1")


def test_contract_documents_both_validation_response_shapes():
    from pathlib import Path

    contract = Path(__file__).resolve().parents[2] / 'specs/013-career-recommendations/contracts/career-api.md'
    wire_examples = [json.loads(block.split('```', 1)[0])
                     for block in contract.read_text(encoding='utf-8').split('```json\n')[1:]]
    assert any(isinstance(example['detail'], list) and set(example['detail'][0]) == {'loc', 'msg', 'type'}
               for example in wire_examples)
    assert any(isinstance(example['detail'], dict) and example['detail'].get('code') == 'malformed'
               for example in wire_examples)


def test_put_expected_revision_is_required_nullable_and_strict():
    body = {'account_id': 1, 'kinds': [], 'not_sure': True}
    with pytest.raises(ValidationError) as missing:
        AnswersIn.model_validate(body)
    assert missing.value.errors()[0]['loc'] == ('expected_revision',)
    for revision in (None, 1):
        assert AnswersIn.model_validate(body | {'expected_revision': revision}).expected_revision == revision
    for revision in ('1', True, 1.0):
        with pytest.raises(ValidationError):
            AnswersIn.model_validate(body | {'expected_revision': revision})
