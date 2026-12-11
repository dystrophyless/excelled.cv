"""Run an invented career prompt round. Non-dry runs require the owner's consent.

Set TEST_DATABASE_URL as for pytest-w013. Each invocation creates and drops its
own schema in the local novio_test database. Set OPENROUTER_API_KEY for live
runs. Use a fresh --out directory in the scratchpad for every round.
"""

import argparse
import asyncio
import json
import os
import sys
from contextlib import asynccontextmanager
from dataclasses import asdict, dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from time import monotonic
from typing import TYPE_CHECKING
from uuid import uuid4

import httpx
from sqlalchemy import text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import ArgumentError

from src.scripts.career_profiles import EXPERIENCE, GATE, OPPORTUNITIES, TUNE, Profile

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession

    from src.career.schemas import Result
    from src.career.service import Claim

_API = '/api/student/career'


class RoundError(Exception):
    pass


@dataclass(frozen=True)
class Seeded:
    account_id: int
    profile_id: int
    cookie: str | None


def _database_url(schema: str) -> str:
    try:
        url = make_url(os.environ.get('TEST_DATABASE_URL', ''))
    except ArgumentError:
        raise RoundError('Set TEST_DATABASE_URL using the pytest-w013 recipe.') from None
    if (url.drivername != 'postgresql+psycopg' or url.database != 'novio_test'
            or url.host not in {'localhost', '127.0.0.1', '::1'} or url.query):
        raise RoundError('Expected a loopback postgresql+psycopg URL for novio_test, without query parameters.')
    return url.update_query_dict({'options': f'-c search_path={schema}'}).render_as_string(hide_password=False)


@asynccontextmanager
async def _isolated_database(schema: str):
    from src.database import async_engine
    from src.models import Base

    created = False
    try:
        async with async_engine.begin() as conn:
            # The selected schema must not exist yet, and there must be no fallback (including public).
            target = text("SELECT current_database(), current_setting('search_path'), current_schemas(false)")
            if (await conn.execute(target)).one() != ('novio_test', schema, []):
                raise RoundError('Refusing to write outside a fresh schema in novio_test.')
            # The identifier is generated internally from a UUID, never from the CLI or env.
            await conn.execute(text(f'CREATE SCHEMA {schema}'))
            if (await conn.execute(target)).one() != ('novio_test', schema, [schema]):
                raise RoundError('The new schema is not the only active schema.')
            await conn.run_sync(Base.metadata.create_all)
        created = True
        yield
    finally:
        try:
            if created:
                async with async_engine.begin() as conn:
                    if (await conn.execute(target)).one() != ('novio_test', schema, [schema]):
                        raise RoundError('Refusing to clean up outside the dedicated round schema.')
                    await conn.execute(text(f'DROP SCHEMA {schema} CASCADE'))
        finally:
            await async_engine.dispose()


def _month(value: str) -> date:
    year, month = value.split('-')
    return date(int(year), int(month), 1)


async def _seed(db: 'AsyncSession', profiles: tuple[Profile, ...], *, timing: bool) -> list[Seeded]:
    from src.auth.sessions import create_session
    from src.career.answers import save
    from src.catalog.enums import CompanySize, Degree, ExperienceKind, Industry, VacancyType, WorkFormat
    from src.profiles.models import CompanyProfile, StudentExperience, StudentProfile, StudentProject
    from src.skills.normalize import skill_key
    from src.student_skills.models import StudentSkill
    from src.users.models import User, UserRole
    from src.vacancies.deadlines import closes_at_for
    from src.vacancies.models import Vacancy, VacancyStatus
    from src.vacancies.repository import set_skills
    from src.vacancies.rules import resolve_skills

    now = datetime.now(UTC)
    owner = User(email='round-employer@example.test', hashed_password='!', role=UserRole.employer)
    db.add(owner)
    await db.flush()
    db.add(CompanyProfile(user_id=owner.id, name='Example Workshop Fixture', industry=Industry.it, size=CompanySize.s11_50))
    apply_by = (now + timedelta(days=30)).date()
    for order, posting in enumerate(OPPORTUNITIES, start=1):
        vacancy = Vacancy(employer_id=owner.id, title=posting.title, field=posting.field, type=VacancyType.internship,
                          format=WorkFormat.remote, description='Invented opening for a career prompt round.',
                          status=VacancyStatus.open, published_at=now - timedelta(hours=order),
                          apply_by=apply_by, closes_at=closes_at_for(apply_by))
        db.add(vacancy)
        await db.flush()
        await set_skills(db, vacancy.id, *resolve_skills(list(posting.required), list(posting.nice)))

    seeded = []
    for index, case in enumerate(profiles, start=1):
        user = User(email=f'{case.slug}@example.test', hashed_password='!', role=UserRole.student)
        db.add(user)
        await db.flush()
        profile = StudentProfile(user_id=user.id, full_name=f'Fixture Student {index}', university='Example University',
                                 degree=Degree.bachelor, major=case.major, study_year=case.year,
                                 about=case.about, looking_for_fields=[], position_types=[])
        db.add(profile)
        await db.flush()
        db.add_all(StudentProject(profile_id=profile.id, position=i, title=title, description=description)
                   for i, (title, description) in enumerate(case.projects))
        db.add_all(StudentSkill(profile_id=profile.id, position=i, name=name, key=skill_key(name))
                   for i, name in enumerate(case.skills))
        db.add_all(StudentExperience(
            profile_id=profile.id, position=i, role=role, organisation=organisation, kind=ExperienceKind(kind),
            start_month=_month(start), end_month=_month(end) if end else None, description=description,
        ) for i, (role, organisation, kind, start, end, description) in enumerate(case.experiences))
        await save(db, profile.id, case.picks, case.not_sure, expected_revision=None, clock=lambda: now)
        cookie = (await create_session(db, user, 'career-round'))[1] if timing else None
        seeded.append(Seeded(user.id, profile.id, cookie))
    return seeded


async def _prepare(seed: Seeded, case: Profile) -> tuple['Claim', bool]:
    from src.career.catalogue import CATALOGUE
    from src.career.inputs import read_inputs
    from src.career.models import CareerAnswers
    from src.career.openings import read_openings
    from src.career.schemas import Answers
    from src.career.service import Claim
    from src.database import SessionMaker

    async with SessionMaker() as db:
        inputs = await read_inputs(db, seed.profile_id)
        saved = await db.get(CareerAnswers, seed.profile_id)
        assert inputs is not None and saved is not None
        answers = Answers.model_validate(saved, from_attributes=True)
        claim = Claim.from_inputs(inputs, answers)
        expected = [item for order in case.expected_orders for item in order] + list(case.optional)
        directions = [CATALOGUE.directions_by_id[id] for id in dict.fromkeys(item.id for item in expected)]
        openings = await read_openings(db, directions, inputs, datetime.now(UTC))
        fixture_check = all(
            openings[item.id].state == item.openings_state
            and tuple(row.title for row in openings[item.id].items) == item.opening_titles
            for item in expected
        )
    return claim, fixture_check


async def _shown(seed: Seeded, claim: 'Claim', answer: dict) -> 'Result':
    from src.career.catalogue import CATALOGUE
    from src.career.grounding import ground
    from src.career.models import CareerResult
    from src.career.repository import build_state
    from src.database import SessionMaker

    directions = ground(answer, claim.records, claim.sources, claim.answers, CATALOGUE)
    now = datetime.now(UTC)
    async with SessionMaker() as db:
        db.add(CareerResult(profile_id=seed.profile_id, made_at=now, catalogue_version=CATALOGUE.version,
                            profile_fp=claim.profile_fp, answers_fp=claim.answers_fp,
                            not_sure=claim.answers.not_sure, directions=directions))
        await db.flush()
        state = await build_state(db, seed.profile_id, account_id=seed.account_id, available=True, now=now)
        assert state is not None and state.result is not None
        return state.result  # no commit; live timing exercises real persistence separately


class _ResponseCapture(httpx.AsyncByteStream):
    def __init__(self, response: httpx.Response, sink: bytearray):
        self.response, self.sink = response, sink

    async def __aiter__(self):
        async for chunk in self.response.aiter_bytes():
            # Keep at most 2 MiB of diagnostics; let the production client enforce its own limit.
            self.sink.extend(chunk[:max(0, 2 * 1024 * 1024 - len(self.sink))])
            yield chunk

    async def aclose(self):
        await self.response.aclose()


class _RecordingTransport(httpx.AsyncHTTPTransport):
    """Pass through the real provider call, capturing only the body, never the auth header."""

    def __init__(self):
        super().__init__(retries=0)
        self.calls = 0
        self.raw = bytearray()

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        self.calls += 1
        response = await super().handle_async_request(request)
        response.request = request  # the inner response is consumed before AsyncClient can attach its request
        headers = response.headers.copy()
        headers.pop('content-encoding', None)  # the tee already decompresses the provider stream
        headers.pop('content-length', None)
        return httpx.Response(response.status_code, headers=headers, stream=_ResponseCapture(response, self.raw),
                              request=request)


async def _timed(seed: Seeded, claim: 'Claim', transport: _RecordingTransport):
    from src.auth.sessions import COOKIE_NAME
    from src.career.service import CareerService
    from src.config import settings
    from src.main import app

    service = CareerService(transport=transport)
    original = app.state.career
    app.state.career = service
    try:
        async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://career-round.test',
                                     headers={'Origin': settings.frontend_origin},
                                     cookies={COOKIE_NAME: seed.cookie}) as api:
            start = monotonic()
            async with asyncio.timeout(125):  # allow a GET after the server-side 120s deadline
                post = await api.post(_API + '/runs', json={
                    'account_id': seed.account_id, 'expected_made_at': None, 'answers_revision': claim.answers.revision,
                })
                if post.status_code != 202:
                    return None, f'post_http_{post.status_code}', monotonic() - start
                run_id = post.json()['run']['running']['id']
                while True:
                    get = await api.get(_API)
                    elapsed = monotonic() - start
                    if get.status_code != 200:
                        return None, f'get_http_{get.status_code}', elapsed
                    state = get.json()
                    last = state['run']['last']
                    if last is not None and last['id'] == run_id:
                        return state['result'], last['outcome'], elapsed
                    await asyncio.sleep(0.25)
    except TimeoutError:
        return None, 'timeout', monotonic() - start
    finally:
        await service.shutdown()
        app.state.career = original


def _write(path: Path, value) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def _accepted_evidence(actual: list, item) -> list:
    """The expected pairs, or the observed ones when they only add allowed extras to the required pairs."""
    required = set(item.evidence)
    observed = {tuple(pair) for pair in actual}
    return actual if required <= observed <= required | set(item.extra_evidence) else sorted(required)


def _compare(case: Profile, shown: dict) -> tuple[list[dict], list[str]]:
    observed = [dict(id=item['id'], evidence=sorted({(e['kind'], e['source']) for e in item['evidence']}),
                     worth_exploring=item['worth_exploring'], openings_state=item['openings']['state'],
                     opening_titles=[row['title'] for row in item['openings']['items']]) for item in shown['directions']]
    by_id = {row['id']: row for row in observed}
    mismatches = []
    optional = tuple(item for item in case.optional if item.id in by_id)
    observed_ids = [row['id'] for row in observed]
    matched = next((order for order in case.expected_orders
                    if observed_ids == [item.id for item in order + optional]), None)
    expected_items = (case.expected if matched is None else matched) + optional
    if matched is None or shown['empty'] != (not expected_items):
        mismatches.append('directions/order/empty')
    for item in expected_items:
        if (row := by_id.get(item.id)) is None:
            continue
        for key, actual, expected in (
            ('evidence', row['evidence'], _accepted_evidence(row['evidence'], item)),
            ('worth_exploring', row['worth_exploring'], item.worth_exploring),
            ('openings_state', row['openings_state'], item.openings_state),
            ('opening_titles', row['opening_titles'], list(item.opening_titles)),
        ):
            if actual != expected:
                mismatches.append(f'{item.id}.{key}')
    return observed, mismatches


async def _run(args, profiles: tuple[Profile, ...], schema: str) -> int:
    from src.career.assets import load_assets
    from src.config import settings
    from src.database import SessionMaker
    from src.matching.openrouter import OpenRouterClient, OpenRouterError

    assets = load_assets()
    if not args.dry_run and settings.openrouter_api_key is None:
        raise RoundError('OPENROUTER_API_KEY is required for a live round.')
    reports, calls = [], 0
    async with _isolated_database(schema):
        async with SessionMaker.begin() as db:
            seeds = await _seed(db, profiles, timing=args.timing)
        # Preflight all profiles and fixture openings before spending on any calls.
        prepared = [await _prepare(seed, case) for seed, case in zip(seeds, profiles, strict=True)]
        if not all(ok for _, ok in prepared) and not args.dry_run:
            raise RoundError('Fixture openings differ from the pre-registered expectations. Run --dry-run first.')
        for seed, case, (claim, fixture_check) in zip(seeds, profiles, prepared, strict=True):
            out = args.out / case.slug
            out.mkdir()
            request = assets.build_request(claim.payload())
            _write(out / 'request.json', request)
            summary = dict(case=case.slug, expectation=case.expectation,
                           expected=[asdict(item) | {'worth_exploring': item.worth_exploring} for item in case.expected],
                           fixture_check=fixture_check, status='not_run', observed=None, mismatches=None)
            if case.optional:
                summary['optional'] = [asdict(item) | {'worth_exploring': item.worth_exploring}
                                       for item in case.optional]
            if case.alternate_orders:
                summary['alternate_orders'] = [
                    [asdict(item) | {'worth_exploring': item.worth_exploring} for item in order]
                    for order in case.alternate_orders
                ]
            shown, raw = None, None
            if args.dry_run:
                print(case.slug, json.dumps(request, ensure_ascii=True))
            elif args.timing:
                transport = _RecordingTransport()
                shown, outcome, elapsed = await _timed(seed, claim, transport)
                calls += transport.calls
                raw = transport.raw.decode('utf-8', errors='replace') if transport.raw else None
                summary.update(status=outcome, seconds=elapsed, within_60s=outcome == 'done' and shown is not None and elapsed <= 60)
            else:
                client = OpenRouterClient(api_key=settings.openrouter_api_key, assets=assets, keep_raw=True)
                calls += 1
                try:
                    answer = await client.complete(case.slug, claim.payload())
                except OpenRouterError:
                    summary.update(status='failed', failure=client.last_call.get('failure'),
                                   failure_path=client.last_call.get('failure_path'))
                else:
                    shown = (await _shown(seed, claim, answer)).model_dump(mode='json')
                    summary['status'] = 'done'
                raw = client.last_call.get('raw')
                summary['provider'] = client.last_call.get('provider')
                summary['usage'] = client.last_call.get('usage')
            if raw is not None:
                (out / 'raw.json').write_text(raw, encoding='utf-8')  # unmodified provider envelope, even on rejection
            _write(out / 'shown.json', shown)
            if shown is not None:
                summary['observed'], summary['mismatches'] = _compare(case, shown)
                summary['semantic_review'] = 'required (raw and shown)'
            _write(out / 'summary.json', summary)
            reports.append(summary)

    count = len(reports)
    passed_fixtures = sum(item['fixture_check'] for item in reports)
    gate = sum(case.slug.startswith('gate-') for case in profiles)
    report = dict(mode='dry-run' if args.dry_run else 'timing' if args.timing else 'quality', calls=calls,
                  assets=assets.hashes(), cases=reports)
    print(f'{count} cases ({gate} gate, {count - gate} tune); {count} masked requests; {calls} OpenRouter calls')
    print(f'Fixture expectations: {passed_fixtures}/{count} consistent')
    if args.timing:
        within = sum(item['within_60s'] for item in reports)
        report['sc_001'] = dict(within_60s=within, total=count, passed=within / count >= 0.95)
        print(f'SC-001: {within}/{count} within 60 s (failures are misses)')
    _write(args.out / 'summary.json', report)
    print(f'Wrote {args.out}')
    if args.dry_run:
        return int(passed_fixtures != count)
    if args.timing:
        return int(not report['sc_001']['passed'])
    return int(any(item['status'] != 'done' or item['mismatches'] for item in reports))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out', type=Path, required=True, help='fresh scratchpad directory')
    parser.add_argument('--profiles', choices=('gate', 'tune', 'all', 'experience'),
                        help='profile set (default: gate without --cases); experience = the 015 T022 work-experience fixtures')
    parser.add_argument('--cases', metavar='ID,ID', help='run only these case slugs, in the given order')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dry-run', action='store_true', help='write masked requests without making any HTTP calls')
    mode.add_argument('--timing', action='store_true', help='measure SC-001 through the API on the eight gate cases')
    args = parser.parse_args(argv)
    if args.timing and (args.cases is not None or args.profiles not in (None, 'gate')):
        parser.error('--timing requires the complete gate set')
    profile_set = args.profiles or ('all' if args.cases is not None else 'gate')
    profiles = {'gate': GATE, 'tune': TUNE, 'all': GATE + TUNE, 'experience': EXPERIENCE}[profile_set]
    if args.cases is not None:
        slugs = [slug.strip() for slug in args.cases.split(',')]
        if not all(slugs) or len(slugs) != len(set(slugs)):
            parser.error('--cases requires non-empty, distinct case slugs')
        by_slug = {profile.slug: profile for profile in profiles}
        if any(slug not in by_slug for slug in slugs):
            parser.error('--cases contains a slug not in the selected profile set')
        profiles = tuple(by_slug[slug] for slug in slugs)
    args.out = args.out.resolve()
    if args.out.exists() and (not args.out.is_dir() or any(args.out.iterdir())):
        parser.error('--out must be fresh or empty')
    schema = f'career_round_{uuid4().hex}'
    try:
        # Set the production engine's URL before importing any application modules that configure it.
        os.environ['DATABASE_URL'] = _database_url(schema)
        os.environ.setdefault('SECRET_KEY', 'invented-career-round-only')
        os.environ.setdefault('RESEND_API_KEY', 'unused-career-round')
        args.out.mkdir(parents=True, exist_ok=True)
        with asyncio.Runner(loop_factory=asyncio.SelectorEventLoop) as runner:
            return runner.run(_run(args, profiles, schema))
    except (RoundError, OSError) as error:
        print(f'Career round refused: {type(error).__name__}: {error}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
