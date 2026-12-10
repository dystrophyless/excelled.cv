"""Bounded, single-attempt transport for the ordered profile advisor route (R16)."""

import asyncio
import json
import logging
import zlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from math import isfinite
from time import monotonic
from uuid import UUID

import httpx
from jsonschema import Draft202012Validator
from pydantic import SecretStr

from src.catalog.enums import ACCEPTED_FIELDS, FIELD_LABELS, VacancyField
from src.profile_analysis import advisor
from src.profile_analysis.assets import (
    OPENROUTER_ROUTE,
    REFINEMENT_SCHEMA,
    analysis_system,
    refinement_system,
)
from src.profile_analysis.inputs import AnalysisPayload, analysis_request, compact_json
from src.profile_analysis.matching import match_text
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome
from src.scaledown_http import client as http_client
from src.scaledown_http import read

ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions'
_REQUEST_LIMIT = 256 * 1024  # Includes the full system prompt and twice-escaped profile text.
_FINISH_MARGIN_S = 3
_LOG = logging.getLogger(__name__)
_REFINEMENT_VALIDATOR = Draft202012Validator(REFINEMENT_SCHEMA)
_UNAVAILABLE = {401, 402, 403, 404}


@dataclass(frozen=True)
class AnalysisResult:
    outcome: Outcome
    answer: dict | None = None
    confirmed_unsent: bool = False


@dataclass
class ProbeMetrics:
    status: int | None = None
    finish_reason: str | None = None
    error_type: str | None = None
    capture_content: bool = False  # Only the invented-fixture check opts in.
    raw_content: str | None = None
    provider: str | None = None
    prompt_tokens: int | None = None
    completion_tokens: int | None = None
    reasoning_tokens: int | None = None
    cost: float | None = None
    error_body: str | None = None


@dataclass(frozen=True)
class PreparedAnalysis:
    request: httpx.Request
    snapshot: dict
    fields: Sequence[VacancyField]


def prepare_request(
    payload: AnalysisPayload, key: SecretStr, *, route: dict | None = None,
) -> PreparedAnalysis:
    snapshot = analysis_request(payload)
    fields = tuple(field for field in ACCEPTED_FIELDS if FIELD_LABELS[field] in snapshot['target_fields'])
    return PreparedAnalysis(_request(snapshot, analysis_system(), key, route=route), snapshot, fields)


def _request(snapshot: dict, system: str, key: SecretStr, *, route: dict | None = None) -> httpx.Request:
    route = OPENROUTER_ROUTE if route is None else route
    # order is the explicit retry sequence; disabling fallback prevents trying other
    # public providers after it. only separately restricts endpoint eligibility.
    body = {
        'model': route['model'],
        'messages': [{'role': 'system', 'content': system},
                     {'role': 'user', 'content': compact_json(snapshot)}],
        'response_format': {'type': 'json_object'},
        'provider': {'order': route['order'], 'only': route['order'], 'require_parameters': True, 'allow_fallbacks': False,
                     'zdr': route['zdr'], 'data_collection': 'deny', 'max_price': route['max_price']},
        'stream': False,
    }
    if route.get('reasoning') is not None:
        body['reasoning'] = route['reasoning']
    encoded = compact_json(body).encode('utf-8')
    if len(encoded) > _REQUEST_LIMIT:
        raise ValueError('OpenRouter request exceeds byte cap')
    return httpx.Request('POST', ENDPOINT, content=encoded, headers={
        'Authorization': f'Bearer {key.get_secret_value()}', 'Content-Type': 'application/json',
    })


def _reject_constant(_: str) -> None:
    raise ValueError('Invalid JSON constant')


def _record_metadata(envelope: dict, metrics: ProbeMetrics) -> None:
    provider = envelope.get('provider')
    if (isinstance(provider, str) and 0 < len(provider) <= 100 and provider.isascii()
            and all(char.isalnum() or char in ' ./_-&()' for char in provider)):
        metrics.provider = provider
    usage = envelope.get('usage')
    if not isinstance(usage, dict):
        return
    details = usage.get('completion_tokens_details')
    for name, value in (
        ('prompt_tokens', usage.get('prompt_tokens')),
        ('completion_tokens', usage.get('completion_tokens')),
        ('reasoning_tokens', details.get('reasoning_tokens') if isinstance(details, dict) else None),
    ):
        if type(value) is int and 0 <= value < 2**63:
            setattr(metrics, name, value)
    cost = usage.get('cost')
    if type(cost) in (float, int) and 0 <= cost < 2**63 and isfinite(cost):
        metrics.cost = cost


async def _probe_error_body(response: httpx.Response, request: httpx.Request) -> str:
    data = bytearray()
    async for chunk in response.aiter_bytes():
        data.extend(chunk[:2048 - len(data)])
        if len(data) == 2048:
            break
    text = data.decode('utf-8', errors='ignore')
    key = request.headers['Authorization'].removeprefix('Bearer ')
    return text.replace(key, '[redacted]').encode('utf-8')[:2048].decode('utf-8', errors='ignore')


def _content(raw: bytes, metrics: ProbeMetrics) -> str:
    envelope = json.loads(raw, parse_constant=_reject_constant)
    if not isinstance(envelope, dict):
        raise ValueError('Invalid OpenRouter envelope')
    _record_metadata(envelope, metrics)
    if envelope.get('error') is not None:
        raise ValueError('OpenRouter envelope error')
    choice = envelope['choices'][0]
    finish_reason = choice['finish_reason']
    if finish_reason in ('stop', 'length', 'content_filter', 'tool_calls', 'error'):
        metrics.finish_reason = finish_reason
    if metrics.capture_content:
        content = (choice.get('message') or {}).get('content')
        if isinstance(content, str):
            metrics.raw_content = content
    if finish_reason != 'stop' or choice.get('error') is not None:
        raise ValueError('OpenRouter did not finish normally')
    content = choice['message']['content']
    if not isinstance(content, str):
        raise ValueError('Invalid OpenRouter content')
    return content


def _normalize_refinement(content: str, inputs: dict) -> dict | None:
    answer = json.loads(content, parse_constant=_reject_constant)
    if not _REFINEMENT_VALIDATOR.is_valid(answer):
        return None
    # JSON escapes can yield lone surrogates that cannot be emitted as UTF-8.
    compact_json(answer).encode('utf-8')
    original = inputs['student_data']['profile']['original_text']
    if answer['action'] == 'preserve_original':
        if (bound := match_text(original, answer['original_text'], whole=True)) is None:
            return None
        return answer | {'original_text': bound}
    allowed = {'/student_data/profile/original_text'} | {
        f'/answers/{i}/answer' for i, row in enumerate(inputs['answers']) if 'answer' in row
    }
    if 'surrounding_text' in inputs['student_data']['profile']:
        allowed.add('/student_data/profile/surrounding_text')
    before = match_text(original, answer['before'], whole=True)
    if before is None or not all(
        item['source_field'] in allowed and advisor.valid_excerpt(inputs, item['source_field'], item['excerpt'])
        for item in answer['evidence']
    ):
        return None
    return {key: answer[key] for key in ('action', 'after', 'explanation')} | {'before': before}


async def analyze(
    prepared: PreparedAnalysis, deadline_at: datetime, *,
    now: Callable[[], datetime] = lambda: datetime.now(UTC), run_id: UUID | None = None,
    transport: httpx.AsyncBaseTransport | None = None, metrics: ProbeMetrics | None = None,
) -> AnalysisResult:
    def normalize(content: str) -> dict | None:
        return advisor.normalize(content, prepared.snapshot, prepared.fields)

    return await _complete(prepared.request, normalize, deadline_at, now=now, call_id=run_id,
                           transport=transport, metrics=metrics, operation='analysis', margin=_FINISH_MARGIN_S)


async def refine(
    inputs: dict, key: SecretStr, deadline_at: datetime, *, now: Callable[[], datetime], call_id: UUID,
    transport: httpx.AsyncBaseTransport | None = None, metrics: ProbeMetrics | None = None,
    route: dict | None = None,
) -> dict | None:
    request = _request(inputs, refinement_system(), key, route=route)
    result = await _complete(request, lambda content: _normalize_refinement(content, inputs), deadline_at, now=now,
                             call_id=call_id, transport=transport, metrics=metrics, operation='refinement', margin=0)
    return result.answer


async def _complete(
    request: httpx.Request, normalize: Callable[[str], dict | None], deadline_at: datetime, *,
    now: Callable[[], datetime], call_id: UUID | None, transport: httpx.AsyncBaseTransport | None,
    metrics: ProbeMetrics | None, operation: str, margin: int,
) -> AnalysisResult:
    metrics = metrics if metrics is not None else ProbeMetrics()
    started = monotonic()
    result = AnalysisResult(Outcome.failed)
    sending = False

    async def trace(event: str, _: dict) -> None:
        nonlocal sending
        if event.endswith('.send_request_headers.started'):
            sending = True

    budget = (deadline_at - now()).total_seconds() - margin
    if budget <= 0:
        metrics.error_type = 'NoDispatchBudget'
        result = AnalysisResult(Outcome.failed, confirmed_unsent=True)
    else:
        request.extensions['trace'] = trace
        try:
            async with asyncio.timeout(budget):
                raw = None
                async with http_client(timeout=budget, transport=transport) as client:
                    response = await client.send(request, stream=True)
                    try:
                        sending = True
                        metrics.status = response.status_code
                        if metrics.status in _UNAVAILABLE:
                            result = AnalysisResult(Outcome.unavailable)
                        if metrics.status == 200:
                            raw = await read(response)
                        else:
                            metrics.error_type = 'HTTPStatusError'
                            if metrics.capture_content:
                                metrics.error_body = await _probe_error_body(response, request)
                    finally:
                        await response.aclose()
                if raw is not None:
                    content = _content(raw, metrics)
                    # Schema validation and normalization are synchronous. Keep the loop free
                    # to enforce the deadline; abandoned workers cannot save a result.
                    answer = await asyncio.to_thread(normalize, content)
                    if answer is None:
                        metrics.error_type = 'InvalidNormalizedAnswer'
                    else:
                        result = AnalysisResult(Outcome.done, answer)
                # Reject late results even if the timeout callback has not run yet.
                if monotonic() - started >= budget or (deadline_at - now()).total_seconds() <= margin:
                    raise TimeoutError
        except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
            metrics.error_type = type(exc).__name__
            result = AnalysisResult(Outcome.failed, confirmed_unsent=not sending)
        except (httpx.HTTPError, TimeoutError, ValueError, TypeError, KeyError,
                IndexError, AttributeError, RecursionError, zlib.error) as exc:
            metrics.error_type = type(exc).__name__
            result = AnalysisResult(Outcome.failed)
    _LOG.info('Profile %s call=%s outcome=%s status=%s duration_ms=%d error_type=%s provider=%s',
              operation, call_id, result.outcome, metrics.status, (monotonic() - started) * 1000, metrics.error_type, metrics.provider)
    return result
