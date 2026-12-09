import asyncio
import json
import sys
from datetime import UTC, datetime, timedelta
from threading import Event
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from src.profile_analysis import openrouter
from src.profile_analysis.models import ProfileAnalysisOutcome as Outcome
from tests.profile_analysis.conftest import reply


@pytest.fixture(params=[asyncio.SelectorEventLoop] + ([asyncio.ProactorEventLoop] if sys.platform == 'win32' else []))
def loop_runner(request):
    with asyncio.Runner(loop_factory=request.param) as runner:
        yield runner


def test_analysis_request_keeps_json_object():
    request = openrouter._request({}, 'Test analysis prompt', SecretStr('invented-test-key'))
    assert json.loads(request.content)['response_format'] == {'type': 'json_object'}


def now():
    return datetime.now(UTC)


async def complete(operation, handler, metrics, budget):
    transport = httpx.MockTransport(handler)
    key = SecretStr('invented-test-key')
    if operation == 'analysis':
        prepared = openrouter.PreparedAnalysis(httpx.Request('POST', openrouter.ENDPOINT), {}, ())
        deadline = now() + timedelta(seconds=budget + openrouter._FINISH_MARGIN_S)
        result = await openrouter.analyze(prepared, deadline, transport=transport, metrics=metrics)
        assert not result.confirmed_unsent
        assert (result.outcome, result.answer) == (Outcome.failed, None)
    else:
        deadline = now() + timedelta(seconds=budget)
        assert await openrouter.refine({}, key, deadline, now=now, call_id=uuid4(),
                                       transport=transport, metrics=metrics) is None


class SlowBody(httpx.AsyncByteStream):
    def __init__(self, phase):
        self.phase = phase
        self.chunks = 0
        self.cancelled = False
        self.closed = False

    async def __aiter__(self):
        try:
            self.chunks += 1
            yield b' '
            if self.phase == 'slow_body':
                await asyncio.Future()
            while True:
                await asyncio.sleep(0.005)
                self.chunks += 1
                yield b' '
        except asyncio.CancelledError:
            self.cancelled = True
            raise

    async def aclose(self):
        self.closed = True


@pytest.mark.parametrize('operation', ['analysis', 'refinement'])
@pytest.mark.parametrize('phase', ['slow_headers', 'slow_body', 'trickle'])
def test_total_deadline_cancels_provider_io(loop_runner, operation, phase):
    async def run():
        body = SlowBody(phase)
        headers_cancelled = False

        async def handle(request):
            nonlocal headers_cancelled
            # Each HTTPX inactivity timeout is a separate limit; it does not bound trickling data.
            assert request.extensions['timeout']['read'] > 0
            if phase == 'slow_headers':
                try:
                    await asyncio.Future()
                except asyncio.CancelledError:
                    headers_cancelled = True
                    raise
            return httpx.Response(200, stream=body)

        metrics = openrouter.ProbeMetrics()
        loop = asyncio.get_running_loop()
        started = loop.time()
        await asyncio.wait_for(complete(operation, handle, metrics, budget=0.15), timeout=1)
        assert 0.10 <= loop.time() - started < 0.65
        assert metrics.error_type == 'TimeoutError'
        if phase == 'slow_headers':
            assert headers_cancelled and metrics.status is None
        else:
            assert metrics.status == 200 and body.cancelled and body.closed
            assert body.chunks >= (2 if phase == 'trickle' else 1)

    loop_runner.run(run())


@pytest.mark.parametrize('operation', ['analysis', 'refinement'])
def test_slow_normalization_does_not_hold_the_call_open(loop_runner, monkeypatch, operation):
    parsing = Event()
    release = Event()

    def slow_normalizer(*args):
        parsing.set()
        release.wait(timeout=1.5)
        return {'test': 'answer'}

    if operation == 'analysis':
        monkeypatch.setattr(openrouter.advisor, 'normalize', slow_normalizer)
    else:
        monkeypatch.setattr(openrouter, '_normalize_refinement', slow_normalizer)

    async def run():
        loop = asyncio.get_running_loop()
        metrics = openrouter.ProbeMetrics()
        started = loop.time()
        try:
            await complete(operation, lambda _: reply(), metrics, budget=0.15)
            assert parsing.is_set()
            assert loop.time() - started < 0.65
            assert metrics.status == 200 and metrics.error_type == 'TimeoutError'
        finally:
            release.set()

    loop_runner.run(run())
