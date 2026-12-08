"""Unsigned keyset cursor for an applicant page (012 R8)."""

import base64
import binascii
import json
from datetime import UTC, datetime
from typing import NamedTuple


class ApplicantKey(NamedTuple):
    applied_at: datetime
    application_id: int


class InvalidCursor(ValueError):
    pass


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def encode(key: ApplicantKey) -> str:
    return _b64(json.dumps({"at": key.applied_at.astimezone(UTC).isoformat(), "id": key.application_id},
                           separators=(",", ":")).encode("ascii"))


def decode(token: str) -> ApplicantKey:
    try:
        if not token or len(token) > 256:
            raise ValueError
        raw = base64.b64decode(token + "=" * (-len(token) % 4), altchars=b"-_", validate=True)
        if _b64(raw) != token:
            raise ValueError
        payload = json.loads(raw.decode("ascii"))
        if not isinstance(payload, dict) or payload.keys() != {"at", "id"}:
            raise ValueError
        if type(payload["id"]) is not int or not 1 <= payload["id"] <= 2**31 - 1:
            raise ValueError
        if not isinstance(payload["at"], str):
            raise ValueError
        moment = datetime.fromisoformat(payload["at"])
        if moment.utcoffset() is None:
            raise ValueError
        return ApplicantKey(moment.astimezone(UTC), payload["id"])
    except (ValueError, binascii.Error, OverflowError, RecursionError):
        raise InvalidCursor from None
