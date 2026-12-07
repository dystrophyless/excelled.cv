import base64
import hmac
import json
from datetime import UTC, datetime, timedelta, timezone

import pytest

from src.candidates.cursor import CursorKey, InvalidCursor, decode, encode
from src.config import settings


UPDATED = datetime(2026, 12, 7, 13, 12, 37, 673401, tzinfo=timezone(timedelta(hours=5)))


def test_round_trip_preserves_the_exact_rank_key():
    key = decode(encode(17, 25, UPDATED, 341), 17)
    assert key == CursorKey(25, UPDATED.astimezone(UTC), 341)


def test_cursor_is_vacancy_bound_and_signature_is_required():
    token = encode(17, 25, UPDATED, 341)
    with pytest.raises(InvalidCursor):
        decode(token, 18)
    body, signature = token.split('.')
    with pytest.raises(InvalidCursor):
        decode(body + '.' + ('A' if signature[0] != 'A' else 'B') + signature[1:], 17)
    with pytest.raises(InvalidCursor):
        decode(encode(17, 90, UPDATED, 341).split('.')[0] + '.' + signature, 17)


def _sign(body: bytes) -> str:
    def b64(value):
        return base64.urlsafe_b64encode(value).rstrip(b'=').decode('ascii')

    return f"{b64(body)}.{b64(hmac.digest(settings.secret_key.get_secret_value().encode(), body, 'sha256'))}"


@pytest.mark.parametrize('body', [b'not-json', b'[]', b'null', b'\xff'])
def test_signed_malformed_json_is_invalid(body):
    with pytest.raises(InvalidCursor):
        decode(_sign(body), 17)


@pytest.mark.parametrize('change', [
    {'vacancy_id': '17'}, {'percent': True}, {'percent': 25.0}, {'percent': 101},
    {'profile_id': False}, {'profile_id': 0}, {'updated_at': 123}, {'updated_at': '2026-12-07T00:00:00'},
    {'updated_at': 'bad date'}, {'unknown': 1},
])
def test_signed_payload_requires_valid_keys_and_types(change):
    body = {'vacancy_id': 17, 'percent': 25, 'updated_at': UPDATED.isoformat(), 'profile_id': 341} | change
    with pytest.raises(InvalidCursor):
        decode(_sign(json.dumps(body).encode()), 17)


@pytest.mark.parametrize('token', ['', 'broken', 'a.b.c', 'a.!!', 'è.b', 'a' * 513])
def test_malformed_tokens_are_invalid(token):
    with pytest.raises(InvalidCursor):
        decode(token, 17)
