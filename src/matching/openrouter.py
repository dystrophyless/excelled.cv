"""OpenRouter client for matching; never log payloads or responses."""

import asyncio
import json
import logging
import time
from dataclasses import dataclass
from hashlib import sha256
from pathlib import Path
from typing import Any

import httpx
from pydantic import SecretStr

logger = logging.getLogger(__name__)
_ASSETS = Path(__file__).parent / 'assets'
_URL = 'https://openrouter.ai/api/v1/chat/completions'
_MAX_RESPONSE_BYTES = 1024 * 1024


class OpenRouterError(Exception):
    """A provider request or response failed, without retaining provider text."""


class _SchemaError(ValueError):
    """Validation failed; `path` is built from schema keys and list indexes only, never from response text."""

    def __init__(self, message: str, path: str):
        super().__init__(message)
        self.path = path


class _Failure(Exception):
    """A classified failure; `category` is a fixed vocabulary string."""

    def __init__(self, category: str):
        super().__init__(category)
        self.category = category


_PROVIDERS = ('DeepInfra', 'Pareto Inference', 'Tenstorrent')
_FINISH_REASONS = ('stop', 'length', 'content_filter', 'error', 'tool_calls')


def _validate(value: Any, schema: dict, path: str = '') -> None:
    """Validate the deliberately small vocabulary used by the matching schema."""
    allowed = {'type', 'additionalProperties', 'required', 'properties', 'items', 'minItems', 'maxItems', 'maxLength', 'enum'}
    if schema.keys() - allowed:
        raise _SchemaError('unsupported schema', path)
    if 'enum' in schema and value not in schema['enum']:
        raise _SchemaError('invalid enum value', path)
    kind = schema['type']
    if kind == ['object', 'null']:
        if value is None:
            return
        kind = 'object'
    if kind == 'object':
        if not isinstance(value, dict):
            raise _SchemaError('invalid object', path)
        properties = schema.get('properties', {})
        if not set(schema.get('required', ())) <= value.keys():
            raise _SchemaError('missing property', path)
        if schema.get('additionalProperties') is False and value.keys() - properties.keys():
            raise _SchemaError('extra property', path)
        for key in properties:
            if key in value:
                _validate(value[key], properties[key], f'{path}.{key}' if path else key)
    elif kind == 'array':
        if not isinstance(value, list) or not schema.get('minItems', 0) <= len(value) <= schema.get('maxItems', float('inf')):
            raise _SchemaError('invalid array', path)
        for index, item in enumerate(value):
            _validate(item, schema['items'], f'{path}[{index}]')
    elif kind == 'string':
        if not isinstance(value, str) or len(value) > schema.get('maxLength', float('inf')):
            raise _SchemaError('invalid string', path)
    elif kind == 'integer':
        if type(value) is not int:
            raise _SchemaError('invalid integer', path)
    else:
        raise _SchemaError('unsupported schema type', path)


def _parse_response(raw: bytes, schema: dict, info: dict[str, Any]) -> tuple[dict, str]:
    """Read the envelope once. `info` is filled before the content is parsed, whatever the outcome."""
    try:
        envelope = json.loads(raw)
    except ValueError:
        raise _Failure('envelope_not_json') from None
    if not isinstance(envelope, dict):
        raise _Failure('envelope_not_json')
    # Provider text is untrusted; only record known names, never arbitrary response data.
    provider = envelope.get('provider')
    info['provider'] = provider if provider in _PROVIDERS else 'unknown'
    info['usage'] = _usage(envelope)
    choices = envelope.get('choices')
    choice = choices[0] if isinstance(choices, list) and choices and isinstance(choices[0], dict) else None
    if choice is not None:
        finish = choice.get('finish_reason')
        if finish is not None:
            info['finish_reason'] = finish if finish in _FINISH_REASONS else 'other'
    error = envelope.get('error')
    if isinstance(error, dict):
        code = error.get('code')
        if type(code) is int:
            info['error_code'] = code
        raise _Failure('envelope_error')
    if choice is None:
        raise _Failure('no_choices')
    message = choice.get('message')
    content = message.get('content') if isinstance(message, dict) else None
    if not isinstance(content, str) or not content.strip():
        raise _Failure('empty_content')
    try:
        result = json.loads(content)
    except ValueError:
        raise _Failure('content_not_json') from None
    try:
        _validate(result, schema)
    except _SchemaError as exc:
        info['failure_path'] = exc.path or '$'
        raise _Failure(f'schema:{exc}') from None
    return result, info['provider']


def _usage(envelope: dict) -> dict[str, float | int | None]:
    """Token counts and cost from the envelope's `usage`; numbers only, anything else becomes None."""
    usage = envelope.get('usage')
    usage = usage if isinstance(usage, dict) else {}
    details = usage.get('completion_tokens_details')
    details = details if isinstance(details, dict) else {}

    def number(value):
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None

    return {'prompt_tokens': number(usage.get('prompt_tokens')), 'completion_tokens': number(usage.get('completion_tokens')),
            'reasoning_tokens': number(details.get('reasoning_tokens')), 'cost': number(usage.get('cost'))}


@dataclass(frozen=True)
class CompletionAssets:
    route: str
    prompt: str
    schema: str

    @classmethod
    def load(cls) -> 'CompletionAssets':
        return cls(*[(_ASSETS / name).read_bytes().decode('utf-8')
                     for name in ('openrouter-route.json', 'system-prompt.txt', 'response-schema.json')])

    def hashes(self) -> dict[str, str]:
        return {name: sha256(getattr(self, name).encode('utf-8')).hexdigest() for name in ('route', 'prompt', 'schema')}

    def build_request(self, payload: dict[str, Any]) -> dict[str, Any]:
        prompt = self.prompt + '\n\nReturn only JSON matching this schema:\n' + self.schema
        body = json.loads(self.route)
        body['messages'] = [{'role': 'system', 'content': prompt},
                            {'role': 'user', 'content': json.dumps(payload, ensure_ascii=False)}]
        body.setdefault('response_format', {'type': 'json_object'})
        return body


class OpenRouterClient:
    def __init__(self, *, api_key: SecretStr | str | None = None, transport: httpx.AsyncBaseTransport | None = None,
                 keep_raw: bool = False, assets: CompletionAssets | None = None):
        # Filled by every call for diagnostics (the wire-check script): numbers, allowlisted names and a fixed failure
        # category. `raw` (the response text) is kept only when keep_raw is set, for diagnostics scripts, never in production.
        self.last_call: dict[str, Any] = {}
        if api_key is None:
            from src.config import settings

            api_key = settings.openrouter_api_key
        # Kept as SecretStr so the key never shows in repr or logs; unwrapped only for the HTTP header.
        self.api_key = SecretStr(api_key) if isinstance(api_key, str) else api_key
        self.transport = transport
        self.keep_raw = keep_raw
        self.assets = assets

    async def complete(self, run_id: str, payload: dict[str, Any], *, timeout: float = 120) -> dict:
        timeout = min(timeout, 120)
        start = time.monotonic()
        status, provider, http_status = 'failed', 'unknown', None
        self.last_call = {}
        info: dict[str, Any] = {}
        try:
            assets = self.assets or CompletionAssets.load()
            schema = json.loads(assets.schema)
            body = assets.build_request(payload)
            async with asyncio.timeout(timeout):
                async with httpx.AsyncClient(transport=self.transport, timeout=timeout) as client:
                    async with client.stream('POST', _URL, headers={'Authorization': 'Bearer ' + (self.api_key.get_secret_value() if self.api_key else '')}, json=body) as response:
                        http_status = response.status_code
                        self.last_call['http_status'] = http_status
                        data = bytearray()
                        try:
                            if response.is_error and not self.keep_raw:
                                response.raise_for_status()
                            async for chunk in response.aiter_bytes():
                                data.extend(chunk)
                                if len(data) > _MAX_RESPONSE_BYTES:
                                    raise _Failure('too_large')
                        finally:
                            if self.keep_raw:
                                self.last_call['raw'] = bytes(data).decode('utf-8', errors='replace')
                        response.raise_for_status()
                try:
                    result, provider = await asyncio.to_thread(_parse_response, bytes(data), schema, info)
                finally:
                    self.last_call |= info
                    provider = info.get('provider', provider)
                if time.monotonic() - start >= timeout:
                    raise TimeoutError
            status = 'success'
            return result
        except (TimeoutError, httpx.TimeoutException):
            status = 'timeout'
            self.last_call['failure'] = 'timeout'
            raise OpenRouterError('timeout') from None
        except _Failure as exc:
            self.last_call['failure'] = exc.category
            raise OpenRouterError('provider error') from None
        except httpx.HTTPStatusError as exc:
            self.last_call['failure'] = f'http_{exc.response.status_code}'
            raise OpenRouterError('provider error') from None
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
            self.last_call['failure'] = 'transport_error'
            raise OpenRouterError('provider error') from None
        finally:
            self.last_call |= {'provider': provider, 'duration_s': time.monotonic() - start}
            logger.info('matching run=%s count=%d status=%s http_status=%s provider=%s failure=%s duration_ms=%d', run_id,
                        len(payload.get('opportunities', [])), status, http_status, provider,
                        self.last_call.get('failure', 'none'), (time.monotonic() - start) * 1000)
