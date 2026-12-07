"""Vacancy-bound, signed pagination keys (011 research R3)."""

import base64
import binascii
import hmac
import json
from datetime import UTC, datetime
from typing import NamedTuple

from src.config import settings


class CursorKey(NamedTuple):
    percent: int
    updated_at: datetime
    profile_id: int


class InvalidCursor(ValueError):
    pass


def _b64(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def _unb64(value: str) -> bytes:
    decoded = base64.b64decode(value + "=" * (-len(value) % 4), altchars=b"-_", validate=True)
    if _b64(decoded) != value:
        raise ValueError
    return decoded


def _sign(body: bytes) -> bytes:
    return hmac.digest(settings.secret_key.get_secret_value().encode(), body, "sha256")


def encode(vacancy_id: int, percent: int, updated_at: datetime, profile_id: int) -> str:
    body = json.dumps({
        "vacancy_id": vacancy_id, "percent": percent,
        "updated_at": updated_at.astimezone(UTC).isoformat(), "profile_id": profile_id,
    }, separators=(",", ":")).encode("utf-8")
    return f"{_b64(body)}.{_b64(_sign(body))}"


def decode(token: str, vacancy_id: int) -> CursorKey:
    try:
        if not isinstance(token, str) or len(token) > 512:
            raise ValueError
        body_segment, signature_segment = token.split(".")
        body = _unb64(body_segment)
        if not hmac.compare_digest(_sign(body), _unb64(signature_segment)):
            raise ValueError
        payload = json.loads(body.decode("utf-8"))
        if not isinstance(payload, dict) or payload.keys() != {"vacancy_id", "percent", "updated_at", "profile_id"}:
            raise ValueError
        if type(payload["vacancy_id"]) is not int or payload["vacancy_id"] != vacancy_id:
            raise ValueError
        percent, updated_at, profile_id = payload["percent"], payload["updated_at"], payload["profile_id"]
        if type(percent) is not int or not 0 <= percent <= 100 or type(profile_id) is not int or profile_id < 1:
            raise ValueError
        if not isinstance(updated_at, str):
            raise ValueError
        moment = datetime.fromisoformat(updated_at)
        if moment.tzinfo is None:
            raise ValueError
        return CursorKey(percent, moment.astimezone(UTC), profile_id)
    except (ValueError, binascii.Error, OverflowError):
        raise InvalidCursor("Invalid cursor.") from None
