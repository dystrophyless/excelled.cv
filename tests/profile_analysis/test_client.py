import asyncio
import gzip
import json
import logging
from datetime import timedelta

import httpx
import pytest
from pydantic import SecretStr

from src.profile_analysis.client import analyze, prepare_request
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome
from tests.profile_analysis.test_inputs import NOW, PRIVATE, read_inputs, seeded_profile  # noqa: F401

KEY = SecretStr('invented-test-key')
ARGUMENTS = {
    'notes': [{'area': 'Backend', 'shown': 'You list SQL.'}],
    'strengths': [{'title': 'You list SQL', 'reason': 'SQL is listed in Skills.'}],
    'improvements': [{'kind': 'skill', 'title': 'Try Docker', 'reason': 'Docker is not listed.', 'skill': 'Docker'}],
}


class Stream(httpx.AsyncByteStream):
    def __init__(self, body):
        self.body = body

    async def __aiter__(self):
        yield self.body


def envelope(arguments):
    return json.dumps({'choices': [{'message': {'tool_calls': [{'function': {'arguments': arguments}}]}}]}).encode()


async def call(payload, handler, *, seconds=60):
    return await analyze(prepare_request(payload, KEY), NOW + timedelta(seconds=seconds), now=lambda: NOW,
                         fields=payload['fields'], skills=payload['skills'], transport=httpx.MockTransport(handler))


@pytest.fixture
async def payload(db, seeded_profile):
    return (await read_inputs(db, seeded_profile, NOW)).payload


@pytest.mark.parametrize('fields', [[], ['Backend'], ['UI/UX Design', 'Data Science (incl. ML)']])
def test_notes_tool_schema_uses_exact_request_labels(fields):
    body = json.loads(prepare_request({'fields': fields}, KEY).content)
    notes = body['tools'][0]['function']['parameters']['properties']['notes']
    assert notes['type'] == 'array'
    assert notes['maxItems'] == len(fields)
    if fields:
        assert notes['minItems'] == len(fields)
        properties = notes['items']['properties']
        assert set(properties) == {'area', 'shown', 'missing'}
        assert properties['area']['enum'] == fields
        for name in ('shown', 'missing'):
            assert properties[name]['type'] == ['string', 'null']
            assert properties[name]['maxLength'] == 80


async def test_request_and_filter(payload):
    request_count = 0

    def handler(request):
        nonlocal request_count
        request_count += 1
        assert request.method == 'POST'
        assert request.url == 'https://api.scaledown.xyz/v1/chat/completions'
        assert request.headers['x-api-key'] == KEY.get_secret_value()
        assert request.headers['content-type'] == 'application/json'
        body = json.loads(request.content)
        assert set(body) == {'model', 'messages', 'tools', 'tool_choice'}
        assert body['model'] == 'toolcall'
        system, user = body['messages']
        assert (system['role'], user['role']) == ('system', 'user')
        for text in ('Deployment tooling, such as Docker', 'None of your projects says how it runs on a server',
                     'Your About says you build APIs but not with what', '[email]', '[phone]', '[link]',
                     'using its exact label as area', 'at least one of shown or missing'):
            assert text in system['content']
        assert json.loads(user['content']) == payload
        assert all(value.casefold() not in user['content'].casefold() for value in PRIVATE)
        assert body['tool_choice'] == {'type': 'function', 'function': {'name': 'submit_analysis'}}
        (tool,) = body['tools']
        assert tool['type'] == 'function'
        assert tool['function']['name'] == 'submit_analysis'
        params = tool['function']['parameters']
        assert params['required'] == ['notes', 'strengths', 'improvements']
        for name, keys in (('notes', ('area', 'shown', 'missing')), ('strengths', ('title', 'reason')),
                           ('improvements', ('kind', 'title', 'reason', 'section', 'skill'))):
            assert params['properties'][name]['items']['required'] == list(keys)
        return httpx.Response(200, stream=Stream(envelope(json.dumps(ARGUMENTS))))

    result = await call(payload, handler)
    assert request_count == 1 and result.outcome == Outcome.done and not result.confirmed_unsent
    assert result.answer.notes == [{'field': 'backend', 'shown': 'You list SQL.', 'missing': None},
                                   {'field': 'design', 'shown': None, 'missing': None}]
    assert result.answer.improvements[0]['id'] == 's1'


@pytest.mark.parametrize(('status', 'expected'), [
    (401, Outcome.unavailable), (402, Outcome.unavailable), (403, Outcome.unavailable), (404, Outcome.unavailable),
    (400, Outcome.failed), (422, Outcome.failed), (429, Outcome.failed), (500, Outcome.failed), (302, Outcome.failed),
])
async def test_status_only(payload, status, expected):
    result = await call(payload, lambda _: httpx.Response(status, content=b'not JSON'))
    assert (result.outcome, result.answer, result.confirmed_unsent) == (expected, None, False)


@pytest.mark.parametrize(('error', 'sent', 'confirmed'), [
    (httpx.ConnectError, False, True), (httpx.ConnectTimeout, False, True),
    (httpx.ConnectError, True, False), (httpx.ReadTimeout, False, False), (httpx.WriteError, False, False),
])
async def test_failure_logged_by_type_only(payload, caplog, error, sent, confirmed):
    async def handler(request):
        if sent:
            await request.extensions['trace']('http11.send_request_headers.started', {})
        raise error('invented confidential text: ' + request.headers['x-api-key'])

    with caplog.at_level(logging.WARNING):
        result = await call(payload, handler)
    assert (result.outcome, result.answer, result.confirmed_unsent) == (Outcome.failed, None, confirmed)
    assert error.__name__ in caplog.text and 'confidential' not in caplog.text and KEY.get_secret_value() not in caplog.text
    assert all(value not in caplog.text for value in PRIVATE)


@pytest.mark.parametrize('body', [b'bad JSON', b'{}', envelope(ARGUMENTS), envelope('no JSON'),
                                  envelope(json.dumps(ARGUMENTS | {'improvements': []}))])
async def test_malformed_or_unusable_answer(payload, body):
    result = await call(payload, lambda _: httpx.Response(200, stream=Stream(body)))
    assert (result.outcome, result.answer, result.confirmed_unsent) == (Outcome.failed, None, False)


@pytest.mark.parametrize('encoding', ['identity', 'gzip', 'br'])
async def test_bounded_reader(payload, encoding):
    body = b'z' * 1_000_001
    raw = gzip.compress(body) if encoding == 'gzip' else body
    result = await call(payload, lambda _: httpx.Response(200, headers={'content-encoding': encoding}, stream=Stream(raw)))
    assert result.outcome == Outcome.failed and not result.confirmed_unsent


@pytest.mark.parametrize('phase', ['connect', 'read'])
async def test_whole_call_timeout(payload, phase):
    class BlockedStream(httpx.AsyncByteStream):
        async def __aiter__(self):
            await asyncio.Event().wait()
            yield b'never reached'

    async def handler(_):
        if phase == 'connect':
            await asyncio.Event().wait()
        return httpx.Response(200, stream=BlockedStream())

    async with asyncio.timeout(2):
        result = await call(payload, handler, seconds=3.03)
    assert result.outcome == Outcome.failed and not result.confirmed_unsent


async def test_never_dispatches_without_budget(payload):
    def unexpected(_):
        pytest.fail('must not dispatch')

    result = await call(payload, unexpected, seconds=3)
    assert result.outcome == Outcome.failed and result.confirmed_unsent
