import base64
import json
import gzip
from pathlib import Path

import httpx
import pytest
from pydantic import SecretStr

from src.student_skills.models import CvAnalysisOutcome as Outcome
from src.student_skills.scaledown import ENDPOINT, extract


class Stream(httpx.AsyncByteStream):
    def __init__(self, data):
        self.data = data

    async def __aiter__(self):
        yield self.data


def response(status, body):
    return httpx.Response(status, stream=Stream(json.dumps(body).encode()))


@pytest.mark.asyncio
async def test_request_and_answer():
    pdf = b'%PDF-1.4 invented'
    def handler(request):
        assert str(request.url) == ENDPOINT
        body = json.loads(request.content)
        assert base64.b64decode(body['document']) == pdf
        assert body['messages'] == [{'role': 'user', 'content': 'CV'}]
        assert body['model'] == 'extract'
        assert body['document_mime_type'] == 'application/pdf'
        assert all(word not in request.content.decode() for word in ('filename', 'email', 'account', 'profile'))
        return response(200, {'choices': [{'message': {'content': json.dumps({'entities': [{'text': 'Python'}, {'text': 'SQL'}]})}}]})
    result = await extract(pdf, SecretStr('invented-key'), 5, transport=httpx.MockTransport(handler))
    assert result.outcome == Outcome.found
    assert result.names == ['Python', 'SQL']


@pytest.mark.asyncio
@pytest.mark.parametrize(('status', 'body', 'outcome'), [(422, {'detail': 'could not open PDF: incorrect password'}, Outcome.protected), (422, {'detail': 'other'}, Outcome.failed), (401, {}, Outcome.unavailable), (200, {}, Outcome.failed)])
async def test_outcomes(status, body, outcome, caplog):
    result = await extract(b'pdf', SecretStr('invented-key'), 5, transport=httpx.MockTransport(lambda request: response(status, body)))
    assert result.outcome == outcome
    assert 'invented-key' not in caplog.text
    assert 'incorrect password' not in caplog.text


@pytest.mark.asyncio
@pytest.mark.parametrize(('name', 'status', 'outcome'), [('found', 200, Outcome.found), ('empty', 200, Outcome.nothing_found), ('password', 422, Outcome.protected), ('other_422', 422, Outcome.failed), ('wrong_shape', 200, Outcome.failed)])
async def test_fixtures(name, status, outcome):
    data = (Path(__file__).parent / 'fixtures' / f'{name}.json').read_bytes()
    result = await extract(b'pdf', SecretStr('key'), 5, transport=httpx.MockTransport(lambda request: httpx.Response(status, stream=Stream(data))))
    assert result.outcome == outcome


@pytest.mark.asyncio
@pytest.mark.parametrize('compressed', [False, True])
async def test_size_limit(compressed):
    data = b'x' * 1_000_000
    headers = {}
    if compressed:
        data = gzip.compress(data)
        headers = {'content-encoding': 'gzip'}
    result = await extract(b'pdf', SecretStr('key'), 5, transport=httpx.MockTransport(lambda request: httpx.Response(200, headers=headers, stream=Stream(data))))
    assert result.outcome == Outcome.failed


@pytest.mark.asyncio
async def test_connect_error_is_distinct_and_sanitized(caplog):
    def fail(request):
        raise httpx.ConnectError('invented-key private body')
    result = await extract(b'pdf', SecretStr('invented-key'), 5, transport=httpx.MockTransport(fail))
    assert result.outcome == Outcome.failed and result.connect_error
    assert 'ConnectError' in caplog.text
    assert 'invented-key' not in caplog.text and 'private body' not in caplog.text
