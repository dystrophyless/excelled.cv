"""Shared bounded ScaleDown HTTP transport."""

import zlib

import httpx

CHAT_COMPLETIONS_ENDPOINT = 'https://api.scaledown.ai/v1/chat/completions'
_LIMIT = 1_000_000


def client(*, timeout: float, transport: httpx.AsyncBaseTransport | None = None) -> httpx.AsyncClient:
    return httpx.AsyncClient(verify=True, follow_redirects=False, trust_env=False, transport=transport, timeout=timeout)


async def read(response: httpx.Response) -> bytes:
    encoding = response.headers.get('content-encoding', '').lower().strip()
    if encoding not in ('', 'identity', 'gzip', 'deflate'):
        raise ValueError('unsupported encoding')
    decoder = zlib.decompressobj(31 if encoding == 'gzip' else zlib.MAX_WBITS) if encoding in ('gzip', 'deflate') else None
    raw_size = 0
    data = bytearray()
    async for chunk in response.aiter_raw():
        raw_size += len(chunk)
        if raw_size >= _LIMIT:
            raise ValueError('response too large')
        decoded = decoder.decompress(chunk, _LIMIT - len(data)) if decoder else chunk
        data.extend(decoded)
        if len(data) >= _LIMIT or (decoder and decoder.unconsumed_tail):
            raise ValueError('response too large')
    if decoder:
        data.extend(decoder.flush(_LIMIT - len(data)))
        if len(data) >= _LIMIT or not decoder.eof:
            raise ValueError('invalid response')
    return bytes(data)
