"""Check whether an uploaded PDF may be sent for analysis (research R3)."""

import asyncio
import os
import subprocess
import sys
import threading
from pathlib import Path

from src.student_skills.models import CvAnalysisOutcome as Outcome

MAX_PAGES = 10
_TIMEOUT_SECONDS = 10
_WORKER = Path(__file__).with_name("_pdf_worker.py").resolve()
_ALLOWED_ENV = ("PATH", "SYSTEMROOT", "TEMP")
_SLOTS = threading.BoundedSemaphore(2)


async def check_pdf(data: bytes) -> Outcome | None:
    """None permits dispatch; otherwise return the pre-dispatch outcome."""
    return await asyncio.to_thread(_check_in_child, data)


def _check_in_child(data: bytes) -> Outcome | None:
    env = {name: os.environ[name] for name in _ALLOWED_ENV if name in os.environ}
    # The worker thread owns the slot until the process exits, even if its awaiter is cancelled.
    with _SLOTS:
        try:
            result = subprocess.run(
                [sys.executable, "-I", str(_WORKER)],
                env=env,
                input=data,
                timeout=_TIMEOUT_SECONDS,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
            )
        except (OSError, subprocess.TimeoutExpired):
            return Outcome.unreadable
    if result.returncode != 0:
        return Outcome.unreadable
    output = result.stdout.strip()
    if output == b"protected":
        return Outcome.protected
    if not (output.isdigit() and len(output) <= 10):
        return Outcome.unreadable
    pages = int(output)
    if not pages:
        return Outcome.unreadable
    return None if pages <= MAX_PAGES else Outcome.too_long
