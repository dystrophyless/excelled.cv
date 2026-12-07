import json

import httpx
import pytest

from src.config import settings
from src.scripts import matching_wire_check as wire


def _answer(content: str, **extra) -> httpx.Response:
    return httpx.Response(200, json={
        'provider': 'DeepInfra', 'choices': [{'message': {'content': content}}],
        'usage': {'prompt_tokens': 500, 'completion_tokens': 90, 'cost': 0.00012,
                  'completion_tokens_details': {'reasoning_tokens': 20}}, **extra})


async def test_one_call_and_full_report():
    calls = []

    def handler(request):
        calls.append(json.loads(request.content))
        bridge = {
            'reason': 'Your Library API project relates to building small internal APIs.',
            'evidence': {'student': {'source_id': 's2', 'field': 'description', 'quote': 'A REST service in FastAPI'},
                         'opportunity': {'source_id': 'o1.d', 'field': 'description', 'quote': 'small internal APIs'}},
        }
        reasons = [
            {'id': 1, 'bridge': bridge},
            {'id': 1, 'bridge': bridge | {'reason': 'Ignored duplicate.'}},
            {'id': 2, 'bridge': bridge},  # Wrong role's description reference.
            {'id': 3, 'bridge': None},
        ]
        return _answer(json.dumps({'reasons': reasons}))

    code, report = await wire.check(api_key='x', transport=httpx.MockTransport(handler))
    assert code == 0 and len(calls) == 1
    sent = json.loads(calls[0]['messages'][1]['content'])
    assert [item['id'] for item in sent['opportunities']] == [1, 2, 3] and 'Aigerim' not in json.dumps(sent)
    assert all(set(item) == {'id', 'records'} for item in sent['opportunities'])
    assert 'Ignored duplicate' not in report
    for expected in ('Provider: DeepInfra', 'HTTP status: 200', 'Prompt tokens: 500', 'Completion tokens: 90',
                     'Reasoning tokens: 20', 'Cost (USD): 0.00012', 'Parsed and validated: yes',
                     'Opportunity 1: grounding ready', 'Opportunity 2: grounding unavailable',
                     'Opportunity 3: grounding none',
                     'Student 01 (total): 2 bridges, 1 null, bridge share 66.7%; 1 ready, 1 unavailable, 0 failed',
                     "evidence: {'student': {'source_id': 's2', 'field': 'description', 'quote': 'A REST service in FastAPI'}", "evidence: None"):
        assert expected in report


async def test_bad_json_exits_non_zero_after_one_call():
    calls = []

    def handler(request):
        calls.append(request)
        return _answer('this is not json')

    code, report = await wire.check(api_key='x', transport=httpx.MockTransport(handler))
    assert code == 1 and len(calls) == 1
    assert 'Parsed and validated: no' in report and 'HTTP status: 200' in report


def test_refuses_production_and_empty_key(monkeypatch, capsys):
    monkeypatch.setattr(settings, 'environment', 'production')
    assert wire.main([]) == 2
    monkeypatch.setattr(settings, 'environment', 'development')
    monkeypatch.setattr(settings, 'openrouter_api_key', None)
    assert wire.main([]) == 2
    assert 'Refusing' in capsys.readouterr().err


async def test_report_prints_finish_reason_and_failure_category():
    response = httpx.Response(200, json={'provider': 'DeepInfra', 'choices': [{'finish_reason': 'length',
                                                                              'message': {'content': 'not json'}}]})
    code, report = await wire.check(api_key='x', transport=httpx.MockTransport(lambda request: response))
    assert code == 1 and 'Finish reason: length' in report and 'Failure: content_not_json' in report


async def test_raw_dir_writes_request_and_response(tmp_path):
    raw_dir = tmp_path / 'out'
    response = _answer('this is not json')
    code, report = await wire.check(api_key='x', transport=httpx.MockTransport(lambda request: response), raw_dir=raw_dir)
    assert code == 1
    assert json.loads((raw_dir / 'request.json').read_text(encoding='utf-8'))['opportunities'][0]['id'] == 1
    assert 'this is not json' in (raw_dir / 'response.txt').read_text(encoding='utf-8')
    assert str(raw_dir / 'request.json') in report and str(raw_dir / 'response.txt') in report


async def test_no_raw_files_without_raw_dir(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    await wire.check(api_key='x', transport=httpx.MockTransport(lambda request: _answer('x')))
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize('percent, shared', [(24, True), (25, False)])
async def test_refuses_inadmissible_pairs_before_call(monkeypatch, percent, shared):
    real_score = wire.score

    def inadmissible_score(*args):
        result = real_score(*args)
        result.percent = percent
        if not shared:
            result.required.have.clear()
            result.nice.have.clear()
        return result

    def unexpected_call(request):
        pytest.fail('inadmissible pairs must not be sent')

    monkeypatch.setattr(wire, 'score', inadmissible_score)
    with pytest.raises(AssertionError):
        await wire.check(api_key='x', transport=httpx.MockTransport(unexpected_call))
