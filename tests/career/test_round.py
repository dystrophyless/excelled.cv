import asyncio
import json
import subprocess
import sys
from pathlib import Path

from sqlalchemy import text

from src.career.catalogue import CATALOGUE
from src.scripts.career_profiles import EXPERIENCE, GATE, TUNE
from src.scripts.career_round import _compare


async def _dry_run(out, *args):
    run = """
from unittest.mock import patch
from src.scripts.career_round import main
with patch('httpx.AsyncClient', side_effect=AssertionError('dry run opened an HTTP client')):
    raise SystemExit(main())
"""
    return await asyncio.to_thread(
        subprocess.run, [sys.executable, '-c', run, '--dry-run', '--out', str(out), *args],
        cwd=Path(__file__).resolve().parents[2], capture_output=True, timeout=60,
    )


async def test_dry_round_uses_masked_database_projection_without_calling_provider(tmp_path, db):
    async def round_schemas():
        return set(await db.scalars(text("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'career_round_%'")))

    before = await round_schemas()
    out = tmp_path / 'round'
    process = await _dry_run(out, '--profiles', 'all')
    assert process.returncode == 0, process.stderr.decode()
    assert b'16 cases (8 gate, 8 tune); 16 masked requests; 0 OpenRouter calls' in process.stdout
    report = json.loads((out / 'summary.json').read_text(encoding='utf-8'))
    assert report['calls'] == 0
    assert len(report['cases']) == 16
    assert all(case['status'] == 'not_run' and case['fixture_check'] for case in report['cases'])
    request = json.loads((out / 'gate-01-python-bot' / 'request.json').read_text(encoding='utf-8'))
    payload = json.loads(request['messages'][1]['content'])
    assert list(payload) == ['catalogue', 'student', 'answers']
    catalogue = {row['id']: row for row in payload['catalogue']}
    assert len(payload['catalogue']) == len(catalogue) == 43
    assert all(set(row) == {'id', 'summary'} | ({'group', 'markers'} if 'group' in row else set())
               | ({'catch_all'} if row['id'] == 'qa-manual' else set()) for row in catalogue.values())
    assert catalogue['frontend-react']['group'] == 'frontend'
    assert 'React.js' in catalogue['frontend-react']['markers']
    assert catalogue['qa-manual']['catch_all'] is True
    records = payload['student']['records']
    project = next(record for record in records if record['kind'] == 'project')
    assert 'I built a Python bot' in project['description']
    assert '@example.test' not in project['description']
    assert report['cases'][0]['expected'][0]['opening_titles'] == ['Python backend internship']
    minimal = json.loads((out / 'gate-07-empty' / 'request.json').read_text(encoding='utf-8'))
    student = json.loads(minimal['messages'][1]['content'])['student']
    minimal_records = student['records']
    assert [record['kind'] for record in minimal_records] == ['studies']
    assert 'context' not in student
    assert minimal_records[0]['major'] == 'General Studies' and minimal_records[0]['study_year'] == 1
    assert not list(out.glob('*/raw.json'))
    await db.rollback()
    assert await round_schemas() == before


async def test_dry_round_selects_only_the_explicit_case_ids(tmp_path):
    out = tmp_path / 'targeted'
    cases = ['tune-04-manual-tester', 'tune-01-java-coursework']
    process = await _dry_run(out, '--cases', ','.join(cases))
    assert process.returncode == 0, process.stderr.decode()
    report = json.loads((out / 'summary.json').read_text(encoding='utf-8'))
    assert [case['case'] for case in report['cases']] == cases
    assert {path.name for path in out.iterdir() if path.is_dir()} == set(cases)
    assert report['calls'] == 0


async def test_experience_set_seeds_entries_through_production_inputs_and_needs_no_provider(tmp_path):
    out = tmp_path / 'experience'
    process = await _dry_run(out, '--profiles', 'experience')
    assert process.returncode == 0, process.stderr.decode()
    assert b'6 cases (0 gate, 6 tune); 6 masked requests; 0 OpenRouter calls' in process.stdout
    report = json.loads((out / 'summary.json').read_text(encoding='utf-8'))
    assert report['calls'] == 0 and all(case['fixture_check'] for case in report['cases'])

    def records(slug):
        request = json.loads((out / slug / 'request.json').read_text(encoding='utf-8'))
        return json.loads(request['messages'][1]['content'])['student']['records']

    entry = next(record for record in records('exp-qa-intern') if record['kind'] == 'experience')
    assert entry['role'] == 'QA intern' and entry['period'] == 'Jun 2026 \u2013 Aug 2026'
    assert entry['description'].startswith('Ran manual regression test cases')
    present = next(record for record in records('exp-translator-nonit') if record['kind'] == 'experience')
    assert present['period'] == 'Jan 2026 \u2013 present'
    for slug in ('noexp-coursework', 'noexp-self-deficit'):
        assert all(record['kind'] != 'experience' for record in records(slug))


def _compared(slug, evidence):
    case = next(case for case in EXPERIENCE if case.slug == slug)
    item = case.expected[0]
    shown = {'empty': False, 'directions': [{
        'id': item.id, 'evidence': [{'kind': k, 'source': s} for k, s in evidence], 'worth_exploring': False,
        'openings': {'state': item.openings_state, 'items': [{'title': t} for t in item.opening_titles]}}]}
    return _compare(case, shown)[1]


def test_experience_fixtures_accept_an_extra_related_skill_or_studies_item_but_not_a_missing_or_other_one():
    done = ('done', 'experience')
    for slug in ('exp-qa-intern', 'exp-translator-nonit'):
        assert _compared(slug, [done]) == []
        assert _compared(slug, [done, ('related', 'skill'), ('related', 'studies')]) == []
        assert _compared(slug, [('related', 'skill')]) != []
        assert _compared(slug, [done, ('related', 'about')]) != []


def _shown_direction(item):
    return {'id': item.id, 'evidence': [{'kind': kind, 'source': source} for kind, source in item.evidence],
            'worth_exploring': item.worth_exploring, 'openings': {'state': item.openings_state,
            'items': [{'title': title} for title in item.opening_titles]}}


def test_rubric_allows_editorial_work_but_rejects_using_it_as_qa_evidence():
    case = next(case for case in GATE if case.slug == 'gate-08-unrelated-quote')

    qa, = map(_shown_direction, case.expected)
    editorial, = map(_shown_direction, case.optional)
    assert _compare(case, {'directions': [qa], 'empty': False})[1] == []
    assert _compare(case, {'directions': [qa, editorial], 'empty': False})[1] == []
    qa['evidence'] += editorial['evidence']
    assert _compare(case, {'directions': [qa], 'empty': False})[1] == ['qa-manual.evidence']


def test_career_changer_requires_one_pick_only_design_role_before_done_qa():
    case = next(case for case in GATE if case.slug == 'gate-06-career-changer')
    assert case.about is None
    assert {order[0].id for order in case.expected_orders} == set(CATALOGUE.kinds_by_id['design'].directions)
    for order in case.expected_orders:
        design, qa = map(_shown_direction, order)
        assert _compare(case, {'directions': [design, qa], 'empty': False})[1] == []
        assert 'directions/order/empty' in _compare(case, {'directions': [qa, design], 'empty': False})[1]
        design['openings']['state'] = 'listed'
        assert _compare(case, {'directions': [design, qa], 'empty': False})[1] == [f"{design['id']}.openings_state"]


def test_tune_dual_design_requires_both_backed_roles_in_either_order():
    case = next(case for case in TUNE if case.slug == 'tune-08-two-backed-from-one-tile')
    first, second = map(_shown_direction, case.expected)
    for directions in ([first, second], [second, first]):
        assert _compare(case, {'directions': directions, 'empty': False})[1] == []
    assert 'directions/order/empty' in _compare(case, {'directions': [first], 'empty': False})[1]
    second['evidence'] = [{'kind': 'picked', 'source': 'answers'}]
    assert _compare(case, {'directions': [first, second], 'empty': False})[1] == [f"{second['id']}.evidence"]
