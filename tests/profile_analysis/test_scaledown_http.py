import httpx
import pytest


@pytest.mark.asyncio
async def test_shared_client_and_bounded_reader():
    from src.scaledown_http import client, read

    class Stream(httpx.AsyncByteStream):
        async def __aiter__(self):
            yield b'invented response'

    transport = httpx.MockTransport(lambda request: httpx.Response(200, stream=Stream()))
    async with client(timeout=5, transport=transport) as session:
        async with session.stream('GET', 'https://example.invalid') as response:
            assert await read(response) == b'invented response'
