import asyncio
import json
import logging
import time

import httpx
import pytest

from src.matching import openrouter
from src.matching.openrouter import OpenRouterClient, OpenRouterError
from tests.matching.test_reasons_basic import bridge_item, bridge_supports

VALID_ITEM = bridge_item(1)
BRIDGE = VALID_ITEM['bridge']
VALID_ANSWER = {'reasons': [VALID_ITEM]}
VALID_JSON = json.dumps(VALID_ANSWER)


@pytest.mark.asyncio
async def test_request_shape_and_safe_logs(caplog):
    def handler(request):
        body = json.loads(request.content)
        assert body['model'] == 'deepseek/deepseek-v4.1-flash-1017'
        providers = ['deepinfra/fp8', 'pareto-inference/fp8', 'tenstorrent/fp8']
        assert body['provider'] == {'order': providers, 'only': providers, 'allow_fallbacks': False,
                                    'require_parameters': True, 'zdr': True, 'data_collection': 'deny',
                                    'max_price': {'prompt': 0.10, 'completion': 0.40}}
        assert body['reasoning'] == {'effort': 'low'}
        assert body['usage'] == {'include': True}
        assert body['response_format'] == {'type': 'json_object'}
        prompt = body['messages'][0]['content']
        schema = json.loads(prompt.split('\n\nReturn only JSON matching this schema:\n')[-1])
        item = schema['properties']['reasons']['items']
        assert list(item['properties']) == item['required'] == ['id', 'bridge']
        bridge = item['properties']['bridge']
        assert bridge['type'] == ['object', 'null']
        assert bridge['properties']['reason']['maxLength'] == 200
        assert request.headers['authorization'] == 'Bearer test-key'
        return httpx.Response(200, json={'provider': 'DeepInfra', 'choices': [{'message': {'content': VALID_JSON}}]})

    caplog.set_level(logging.INFO)
    client = OpenRouterClient(api_key='test-key', transport=httpx.MockTransport(handler))
    assert await client.complete('run-1', {'student': {'about': 'private input'}, 'opportunities': []}, timeout=3) == VALID_ANSWER
    assert 'run-1' in caplog.text and 'DeepInfra' in caplog.text
    assert 'private input' not in caplog.text and 'test-key' not in caplog.text and 'reasons' not in caplog.text


@pytest.mark.asyncio
@pytest.mark.parametrize('response', [httpx.Response(500, text='secret answer'), httpx.Response(200, json={'choices': []}), httpx.Response(200, json={'choices': [{'message': {'content': 'not json secret answer'}}]}), httpx.Response(200, json={'choices': [{'message': {'content': '{"reasons":[{"id":true,"reason":"x","evidence":["x"]}]}'}}]})])
async def test_errors_are_mapped_without_response_text(response, caplog):
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: response))
    with pytest.raises(OpenRouterError):
        await client.complete('run-2', {'opportunities': []})
    assert 'secret answer' not in caplog.text


@pytest.mark.asyncio
async def test_timeout_is_capped_and_transport_errors_mapped():
    def handler(request):
        assert request.extensions['timeout']['read'] == 120
        raise httpx.ReadTimeout('private text', request=request)
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(handler))
    with pytest.raises(OpenRouterError, match='timeout'):
        await client.complete('run-3', {'opportunities': []}, timeout=500)


@pytest.mark.asyncio
async def test_response_body_cap(monkeypatch):
    monkeypatch.setattr(openrouter, '_MAX_RESPONSE_BYTES', 20)
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: httpx.Response(200, content=b'x' * 21)))
    with pytest.raises(OpenRouterError):
        await client.complete('run-4', {'opportunities': []})


@pytest.mark.asyncio
async def test_validation_does_not_block_deadline_and_late_result_discarded(monkeypatch):
    original = openrouter._parse_response
    def slow(*args):
        time.sleep(0.2)
        return original(*args)
    monkeypatch.setattr(openrouter, '_parse_response', slow)
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: httpx.Response(200, json={'choices': [{'message': {'content': VALID_JSON}}]})))
    start = time.monotonic()
    with pytest.raises(OpenRouterError, match='timeout'):
        await client.complete('run-5', {'opportunities': []}, timeout=0.03)
    assert time.monotonic() - start < 0.18
    await asyncio.sleep(0.25)


@pytest.mark.asyncio
async def test_last_call_reports_usage_and_provider_without_content():
    envelope = {'provider': 'DeepInfra', 'choices': [{'message': {'content': VALID_JSON}}],
                'usage': {'prompt_tokens': 11, 'completion_tokens': 7, 'cost': 0.0002,
                          'completion_tokens_details': {'reasoning_tokens': 3}}}
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: httpx.Response(200, json=envelope)))
    await client.complete('run-9', {'opportunities': []})
    call = client.last_call
    assert call['http_status'] == 200 and call['provider'] == 'DeepInfra' and call['duration_s'] >= 0
    assert call['usage'] == {'prompt_tokens': 11, 'completion_tokens': 7, 'reasoning_tokens': 3, 'cost': 0.0002}


def _ok(content, **extra):
    return httpx.Response(200, json={'provider': 'DeepInfra', 'usage': {'prompt_tokens': 5, 'completion_tokens': 2, 'cost': 0.1},
                                     'choices': [{'finish_reason': 'stop', 'message': {'content': content}}], **extra})


async def _fail(response, **kwargs):
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: response), **kwargs)
    with pytest.raises(OpenRouterError):
        await client.complete('run-f', {'opportunities': []})
    return client.last_call


@pytest.mark.asyncio
@pytest.mark.parametrize('response, failure', [
    (httpx.Response(500, text='secret'), 'http_500'),
    (httpx.Response(429, text='secret'), 'http_429'),
    (httpx.Response(200, text='<html>secret'), 'envelope_not_json'),
    (httpx.Response(200, json=[1]), 'envelope_not_json'),
    (httpx.Response(200, json={'choices': []}), 'no_choices'),
    (httpx.Response(200, json={'choices': [{'message': {'content': '  '}}]}), 'empty_content'),
    (httpx.Response(200, json={'choices': [{'message': {'content': None}}]}), 'empty_content'),
    (_ok('```json\n{"reasons": []}\n```'), 'content_not_json'),
    (_ok('{"reasons": [{"id": 1}]}'), 'schema:missing property'),
])
async def test_failure_category(response, failure):
    call = await _fail(response)
    assert call['failure'] == failure and call['http_status'] == response.status_code
    assert 'secret' not in json.dumps(call) and 'raw' not in call


@pytest.mark.asyncio
async def test_schema_failure_has_path_and_keeps_usage_provider_finish():
    reasons = [VALID_ITEM | {'id': i} for i in range(2)] + [VALID_ITEM | {'id': 3, 'bridge': BRIDGE | {'reason': 5}}]
    call = await _fail(_ok(json.dumps({'reasons': reasons})))
    assert call['failure'] == 'schema:invalid string' and call['failure_path'] == 'reasons[2].bridge.reason'
    assert call['provider'] == 'DeepInfra' and call['finish_reason'] == 'stop'
    assert call['usage'] == {'prompt_tokens': 5, 'completion_tokens': 2, 'reasoning_tokens': None, 'cost': 0.1}


@pytest.mark.asyncio
async def test_envelope_error_with_200_records_code_and_provider_allowlist():
    call = await _fail(httpx.Response(200, json={'provider': 'Evil <script>', 'error': {'code': 502, 'message': 'private text'},
                                                 'choices': [{'finish_reason': 'weird', 'message': {'content': ''}}]}))
    assert call['failure'] == 'envelope_error' and call['error_code'] == 502
    assert call['provider'] == 'unknown' and call['finish_reason'] == 'other'
    assert 'private' not in json.dumps(call)
    call = await _fail(httpx.Response(200, json={'error': {'code': 'x'}}))
    assert call['failure'] == 'envelope_error' and 'error_code' not in call


@pytest.mark.asyncio
async def test_too_large_and_timeout_categories(monkeypatch):
    monkeypatch.setattr(openrouter, '_MAX_RESPONSE_BYTES', 20)
    assert (await _fail(httpx.Response(200, content=b'x' * 21)))['failure'] == 'too_large'

    def handler(request):
        raise httpx.ReadTimeout('t', request=request)
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(handler))
    with pytest.raises(OpenRouterError, match='timeout'):
        await client.complete('run-t', {'opportunities': []})
    assert client.last_call['failure'] == 'timeout'


@pytest.mark.asyncio
async def test_success_has_no_failure_and_raw_only_when_kept(caplog):
    caplog.set_level(logging.INFO)
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: _ok(VALID_JSON)))
    await client.complete('run-s', {'opportunities': []})
    assert 'failure' not in client.last_call and 'raw' not in client.last_call and 'failure=none' in caplog.text
    kept = OpenRouterClient(api_key='x', keep_raw=True, transport=httpx.MockTransport(lambda request: _ok(VALID_JSON)))
    await kept.complete('run-s', {'opportunities': []})
    assert 'DeepInfra' in kept.last_call['raw']


@pytest.mark.asyncio
async def test_raw_kept_on_failure_including_http_error_and_not_logged(caplog):
    caplog.set_level(logging.INFO)
    call = await _fail(_ok('not json secret'), keep_raw=True)
    assert 'not json secret' in call['raw'] and 'secret' not in caplog.text
    call = await _fail(httpx.Response(500, text='upstream body'), keep_raw=True)
    assert call['raw'] == 'upstream body' and call['failure'] == 'http_500'


async def test_nullable_bridge_passes_validation_alongside_a_real_bridge():
    answer = {'reasons': [VALID_ITEM, {'id': 2, 'bridge': None}]}
    client = OpenRouterClient(api_key='x', transport=httpx.MockTransport(lambda request: _ok(json.dumps(answer))))
    assert await client.complete('run-null', {'opportunities': [{'id': 1}, {'id': 2}]}) == answer


@pytest.mark.parametrize('item, path', [
    (VALID_ITEM | {'basis': 'task_bridge'}, ''),
    ({'id': 1}, ''),
    ({'id': 1, 'bridge': False}, '.bridge'),
    (VALID_ITEM | {'bridge': BRIDGE | {'reason': 'x' * 201}}, '.bridge.reason'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': ['Python']}}, '.bridge.evidence'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': {'student': bridge_supports(1)['student']}}}, '.bridge.evidence'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': bridge_supports(1) | {'extra': None}}}, '.bridge.evidence'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': bridge_supports(1) | {
        'student': {'source_id': 's1', 'quote': 'Computer Science'},
    }}}, '.bridge.evidence.student'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': bridge_supports(1) | {
        'opportunity': {'source_id': 1, 'field': 'description'},
    }}}, '.bridge.evidence.opportunity.source_id'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': bridge_supports(1) | {
        'student': bridge_supports(1)['student'] | {'quote': None},
    }}}, '.bridge.evidence.student.quote'),
    (VALID_ITEM | {'bridge': BRIDGE | {'evidence': bridge_supports(1) | {
        'opportunity': bridge_supports(1)['opportunity'] | {'extra': None},
    }}}, '.bridge.evidence.opportunity'),
])
async def test_sourced_schema_rejects_wrong_shapes(item, path):
    call = await _fail(_ok(json.dumps({'reasons': [item]})))
    assert call['failure'].startswith('schema:') and call['failure_path'] == 'reasons[0]' + path


@pytest.mark.parametrize('items', [[], [VALID_ITEM] * 11])
async def test_schema_enforces_size_bounds(items):
    call = await _fail(_ok(json.dumps({'reasons': items})))
    assert call['failure'] == 'schema:invalid array' and call['failure_path'] == 'reasons'
