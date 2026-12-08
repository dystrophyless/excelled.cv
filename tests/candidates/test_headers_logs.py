import asyncio
import logging
from datetime import UTC, datetime
from typing import Annotated

import httpx
import pytest
from fastapi import Depends, HTTPException
from uvicorn import Config
from uvicorn.protocols.http.h11_impl import H11Protocol
from uvicorn.server import ServerState

from src.auth.dependencies import CurrentAccount, require_role
from src.candidates.cursor import encode
from src.config import settings
from src.main import app

CANDIDATES = '/api/company/vacancies/42/candidates'
VISIBILITY = '/api/student/profile/visibility'
ROUTES = [
    ('GET', CANDIDATES, 'employer'),
    ('GET', CANDIDATES + '/7', 'employer'),
    ('GET', CANDIDATES + '/7/cv', 'employer'),
    ('PUT', VISIBILITY, 'student'),
    ('POST', VISIBILITY + '/notice', 'student'),
]


@pytest.fixture
def probe_routes():
    # Later phases supply the endpoints; test real middleware and error handling in isolation.
    existing = app.router.routes[:]
    for method, path, role in ROUTES:
        def handler(account: Annotated[CurrentAccount, Depends(require_role(role))], probe: int = 200):
            if probe == 404:
                raise HTTPException(status_code=404)
            if probe == 500:
                raise RuntimeError('forced 500 to check cache headers')
            return {'ok': True}

        app.add_api_route(path, handler, methods=[method])
    app.router.routes[:] = app.router.routes[len(existing):] + existing
    try:
        yield
    finally:
        app.router.routes[:] = existing


@pytest.mark.parametrize('method,path,role', ROUTES)
async def test_private_headers_on_every_status(probe_routes, employer, student, method, path, role):
    correct, wrong = (employer, student) if role == 'employer' else (student, employer)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url='http://test') as client:
        for status, cookie, probe in [
            (200, correct.headers, '200'), (401, {}, '200'), (403, wrong.headers, '200'),
            (404, correct.headers, '404'), (422, correct.headers, 'invalid-int'), (500, correct.headers, '500'),
        ]:
            response = await client.request(method, path, params={'probe': probe},
                                            headers=cookie | {'Origin': settings.frontend_origin})
            assert response.status_code == status
            if status == 403:
                assert response.json()['detail']['code'] == 'wrong_role'
            assert response.headers['Cache-Control'] == 'no-store'

        # GETs aren't subject to the origin guard; a state-changing request to the same path is.
        bad_origin = await client.request('POST' if method == 'GET' else method, path,
                                          headers=correct.headers | {'Origin': 'https://example.test'})
        assert bad_origin.status_code == 403
        assert bad_origin.json()['detail']['code'] == 'origin_not_allowed'
        assert bad_origin.headers['Cache-Control'] == 'no-store'


async def test_existing_paths_keep_their_cache_headers(client):
    for path in ['/api/student/matches', '/api/student/opportunities', '/api/student/opportunities/1', '/api/company/vacancies/42']:
        assert (await client.get(path)).headers['Cache-Control'] == 'no-store'
    for path in ['/api/company/vacancies-preview/42', CANDIDATES + '-preview', VISIBILITY + '-preview']:
        assert 'Cache-Control' not in (await client.get(path)).headers


async def test_live_uvicorn_access_records_omit_only_candidate_queries(caplog, monkeypatch, tmp_path):
    logger = logging.getLogger('uvicorn.access')
    monkeypatch.setattr(logger, 'filters', logger.filters[:])
    monkeypatch.setattr(logger, 'propagate', True)
    caplog.set_level(logging.INFO, logger='uvicorn.access')
    config = Config(app, http='h11', log_config=None)
    loop = asyncio.get_running_loop()
    cursor = encode(42, 75, datetime(2026, 12, 7, tzinfo=UTC), 7)
    raw_targets = [
        f"{CANDIDATES}?cursor={cursor}&limit=3",
        CANDIDATES + '/7/cv?cursor=another-test-token',
        CANDIDATES.replace('candidates', '%63andidates') + '?cursor=encoded-path-token',
        VISIBILITY + '?example=preserved',
        CANDIDATES + '-preview?example=preserved',
        '/?example=preserved',
    ]
    monkeypatch.setattr(settings, "email_capture_dir", tmp_path)
    async with app.router.lifespan_context(app):
        async with await loop.create_server(lambda: H11Protocol(config, ServerState(), {}), '127.0.0.1', 0) as server:
            port = server.sockets[0].getsockname()[1]
            async with httpx.AsyncClient(base_url=f'http://127.0.0.1:{port}', trust_env=False) as client:
                statuses = [(await client.get(target)).status_code for target in raw_targets]
    records = [record for record in caplog.records if record.name == 'uvicorn.access']
    assert [record.args[2] for record in records] == [
        CANDIDATES, CANDIDATES + '/7/cv', CANDIDATES, *raw_targets[3:],
    ]
    assert [record.args[4] for record in records] == statuses
    assert all(record.args[1] == 'GET' for record in records)
    assert all('cursor=' not in record.getMessage() for record in records)
