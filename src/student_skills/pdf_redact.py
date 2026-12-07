"""Redact a CV before it leaves the server: contacts and the student's name are blacked out, and the
PDF is rebuilt as page images, so no text layer, link or metadata survives (research R13). Parsing and
rendering the untrusted file run in the isolated worker."""

import asyncio
import json
import os
import struct
import subprocess
import sys
from collections.abc import Mapping, Sequence

from src.profile_analysis.inputs import redaction_spec
from src.student_skills.pdf_check import MAX_PAGES, _ALLOWED_ENV, _SLOTS, _WORKER

_TIMEOUT_SECONDS = 40
_MAX_OUTPUT = 25 * 1024 * 1024


class RedactionFailed(Exception):
    """Redaction did not complete; the original must not be sent."""


async def redact_pdf(data: bytes, full_name: str | None, private: Mapping[str, Sequence[str | None]] | None = None) -> bytes:
    """An image-only copy of the PDF with the name, contacts and stored private values blacked out.

    A file without a text layer is re-rendered the same way, with nothing to mask. Raises RedactionFailed."""
    return await asyncio.to_thread(_redact_in_child, data, full_name, private)


def _redact_in_child(data: bytes, full_name: str | None, private) -> bytes:
    header = json.dumps({**redaction_spec(full_name, private), 'max_pages': MAX_PAGES}).encode('utf-8')
    env = {name: os.environ[name] for name in _ALLOWED_ENV if name in os.environ}
    with _SLOTS:
        try:
            result = subprocess.run(
                [sys.executable, '-I', str(_WORKER), 'redact'],
                env=env,
                input=struct.pack('>I', len(header)) + header + data,
                timeout=_TIMEOUT_SECONDS,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
        except (OSError, subprocess.TimeoutExpired):
            raise RedactionFailed from None
    output = result.stdout
    if result.returncode != 0 or not output or len(output) > _MAX_OUTPUT:
        raise RedactionFailed
    if output[:1] == b'R' and output[1:6] == b'%PDF-':
        return output[1:]
    raise RedactionFailed
