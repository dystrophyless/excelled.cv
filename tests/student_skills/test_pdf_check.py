"""Generate all test PDFs here; no external service, fixture files or extra dependencies."""

import asyncio
import hashlib
import subprocess
import threading
from pathlib import Path

import pytest

from src.student_skills import pdf_check
from src.student_skills.models import CvAnalysisOutcome as Outcome

_PAD = bytes.fromhex("28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a")


def _rc4(key, data):
    state = list(range(256))
    j = 0
    for i in range(256):
        j = (j + state[i] + key[i % len(key)]) % 256
        state[i], state[j] = state[j], state[i]
    out = bytearray()
    i = j = 0
    for byte in data:
        i = (i + 1) % 256
        j = (j + state[i]) % 256
        state[i], state[j] = state[j], state[i]
        out.append(byte ^ state[(state[i] + state[j]) % 256])
    return bytes(out)


def _md5(data):
    return hashlib.md5(data, usedforsecurity=False).digest()


def _pdf(*, pages=1, password=None, scan=False):
    # Build a catalog, page tree and xref with real offsets. For the two encrypted cases, use PDF's
    # revision-2 Standard security handler (40-bit RC4) with empty page content to encrypt.
    kids = ' '.join(f'{i + 3} 0 R' for i in range(pages))
    objects = [b'<< /Type /Catalog /Pages 2 0 R >>', f'<< /Type /Pages /Count {pages} /Kids [{kids}] >>'.encode()]
    content_ref = len(objects) + pages + 1
    resources = b'/Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> '
    page = b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] '
    if password is None:
        page += resources + f'/Contents {content_ref} 0 R '.encode()
    objects.extend([page + b'>>'] * pages)
    trailer = b''
    if password is None:
        content = (b'q 72 0 0 72 0 0 cm BI /W 1 /H 1 /BPC 8 /CS /RGB ID \xff\x00\x00\nEI Q'
                   if scan else b'BT /F1 10 Tf 2 60 Td (Invented CV) Tj ET')
        objects.append(f'<< /Length {len(content)} >>\nstream\n'.encode() + content + b'\nendstream')
    else:
        identifier = b'invented-pdf-abc'
        user = (password + _PAD)[:32]
        owner = _rc4(_md5((b'owner' + _PAD)[:32])[:5], user)
        permissions = -64  # reading allowed with the user password; printing/copying forbidden
        key = _md5(user + owner + permissions.to_bytes(4, 'little', signed=True) + identifier)[:5]
        entry = _rc4(key, _PAD)
        objects.append(f'<< /Filter /Standard /V 1 /R 2 /O <{owner.hex()}> /U <{entry.hex()}> /P {permissions} >>'.encode())
        trailer = f'/Encrypt {len(objects)} 0 R /ID [<{identifier.hex()}> <{identifier.hex()}>] '.encode()
    pdf = bytearray(b'%PDF-1.4\n')
    offsets = []
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf += f'{number} 0 obj\n'.encode() + obj + b'\nendobj\n'
    xref = len(pdf)
    pdf += f'xref\n0 {len(objects) + 1}\n0000000000 65535 f \n'.encode()
    pdf += b''.join(f'{offset:010d} 00000 n \n'.encode() for offset in offsets)
    pdf += f'trailer\n<< /Root 1 0 R /Size {len(objects) + 1} '.encode() + trailer
    pdf += f'>>\nstartxref\n{xref}\n%%EOF\n'.encode()
    return bytes(pdf)


@pytest.mark.parametrize(('data', 'expected'), [
    (_pdf(), None),
    (_pdf(password=b'invented-password'), Outcome.protected),
    (b'%PDF-1.4\nnot an openable document', Outcome.unreadable),
    (_pdf(pages=10), None),
    (_pdf(pages=11), Outcome.too_long),
    (_pdf(password=b''), None),
    (_pdf(scan=True), None),
], ids=['normal', 'password', 'damaged', 'ten-pages', 'eleven-pages', 'permissions-only', 'image-only'])
async def test_real_child_checks_generated_pdf(data, expected):
    assert await pdf_check.check_pdf(data) is expected


async def test_only_allowlisted_environment_and_no_cv_in_arguments(monkeypatch):
    for name in ['DATABASE_URL', 'TEST_DATABASE_URL', 'SECRET_KEY', 'SCALEDOWN_API_KEY', 'PYTHONPATH']:
        monkeypatch.setenv(name, 'invented-not-for-child')
    parent_thread = threading.get_ident()
    data = _pdf()

    def run(args, *, env, input, timeout, **kwargs):
        assert threading.get_ident() != parent_thread
        assert set(env) <= {'PATH', 'SYSTEMROOT', 'TEMP'}
        assert input is data and all('Invented CV' not in arg for arg in args)
        assert timeout == 10
        return subprocess.CompletedProcess(args, 0, b'1\n')

    monkeypatch.setattr(pdf_check.subprocess, 'run', run)
    assert await pdf_check.check_pdf(data) is None


async def test_wall_clock_timeout_is_unreadable(tmp_path, monkeypatch):
    script = tmp_path / 'slow_pdf_worker.py'
    script.write_text('import time\ntime.sleep(60)\n', encoding='utf-8')
    monkeypatch.setattr(pdf_check, '_WORKER', Path(script))
    monkeypatch.setattr(pdf_check, '_TIMEOUT_SECONDS', 0.25)
    assert await asyncio.wait_for(pdf_check.check_pdf(b''), timeout=5) is Outcome.unreadable


async def test_process_wide_slots_stay_held_when_awaiter_is_cancelled(monkeypatch):
    loop = asyncio.get_running_loop()
    occupied = asyncio.Event()
    release = threading.Event()
    counter_lock = threading.Lock()
    active = peak = 0

    def run(args, **kwargs):
        nonlocal active, peak
        with counter_lock:
            active += 1
            peak = max(peak, active)
            if active == 2:
                loop.call_soon_threadsafe(occupied.set)
        try:
            assert release.wait(6)
            return subprocess.CompletedProcess(args, 0, b'1\n')
        finally:
            with counter_lock:
                active -= 1

    monkeypatch.setattr(pdf_check.subprocess, 'run', run)
    first = [asyncio.create_task(pdf_check.check_pdf(b'')) for _ in range(2)]
    queued = []
    try:
        await asyncio.wait_for(occupied.wait(), timeout=4)
        first[0].cancel()
        with pytest.raises(asyncio.CancelledError):
            await first[0]
        queued = [asyncio.create_task(pdf_check.check_pdf(b'')) for _ in range(3)]
        done, _ = await asyncio.wait(queued, timeout=0.15)
        assert not done
    finally:
        release.set()
        await asyncio.gather(*first, *queued, return_exceptions=True)
    assert peak == 2
