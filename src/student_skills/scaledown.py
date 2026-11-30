"""Bounded ScaleDown extraction; never log service data or credentials."""

import base64
import json
import logging
import zlib
from dataclasses import dataclass, field

import httpx
from pydantic import SecretStr

from src.scaledown_http import client as http_client, read as _read
from src.student_skills.models import CvAnalysisOutcome as Outcome

ENDPOINT = 'https://api.scaledown.xyz/v1/chat/completions'
_LOG = logging.getLogger(__name__)


@dataclass
class ExtractionResult:
    outcome: Outcome
    names: list[str] = field(default_factory=list)
    connect_error: bool = False


async def extract(pdf: bytes, key: SecretStr | None, timeout: float, *, transport: httpx.AsyncBaseTransport | None = None) -> ExtractionResult:
    if key is None or not key.get_secret_value():
        return ExtractionResult(Outcome.unavailable)
    properties = {name: {'type': 'string', 'description': description} for name, description in (
        ('technology', 'A technology skill.'), ('tool', 'A tool skill.'),
        ('method', 'A method skill.'), ('soft_skill', 'A soft skill.'),
    )}
    body = {'model': 'extract', 'messages': [{'role': 'user', 'content': 'CV'}],
            'response_format': {'type': 'json_schema', 'json_schema': {'name': 'skills', 'schema': {'type': 'object', 'properties': properties}}},
            'document': base64.b64encode(pdf).decode('ascii'), 'document_mime_type': 'application/pdf'}
    try:
        async with http_client(transport=transport, timeout=timeout) as client:
            async with client.stream('POST', ENDPOINT, headers={'x-api-key': key.get_secret_value()}, json=body) as response:
                status = response.status_code
                raw = await _read(response)
        if status in (401, 402, 403, 404):
            return ExtractionResult(Outcome.unavailable)
        if status == 422:
            detail = json.loads(raw).get('detail')
            if isinstance(detail, str) and detail.startswith('could not open PDF'):
                return ExtractionResult(Outcome.protected if 'password' in detail.lower() else Outcome.unreadable)
        if status != 200:
            return ExtractionResult(Outcome.failed)
        answer = json.loads(raw)
        content = json.loads(answer['choices'][0]['message']['content'])
        entities = content['entities']
        if not isinstance(entities, list) or any(not isinstance(e, dict) or not isinstance(e.get('text'), str) for e in entities):
            raise ValueError('invalid shape')
        names = [e['text'] for e in entities]
        return ExtractionResult(Outcome.found if names else Outcome.nothing_found, names)
    except (httpx.ConnectError, httpx.ConnectTimeout) as exc:
        _LOG.warning('ScaleDown failure: %s', type(exc).__name__)
        return ExtractionResult(Outcome.failed, connect_error=True)
    except (httpx.HTTPError, ValueError, TypeError, KeyError, IndexError, zlib.error) as exc:
        _LOG.warning('ScaleDown failure: %s', type(exc).__name__)
        return ExtractionResult(Outcome.failed)
