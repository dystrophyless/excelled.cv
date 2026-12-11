import json
from datetime import UTC, datetime, timedelta
from uuid import uuid4

import httpx
import pytest
from pydantic import SecretStr

from src.profile_analysis.models import ProfileAnalysisOutcome
from src.profile_analysis.openrouter import AnalysisResult, ProbeMetrics, refine
from src.scripts import profile_analysis_check as check
from src.scripts.profile_analysis_check import fixed_wording_cases, save_run
from tests.profile_analysis.conftest import Stream


def test_fixed_wording_cases_cover_acceptance():
    cases = fixed_wording_cases()
    assert len({case['profile_id'] for case in cases}) == 2
    assert {case['id'] for case in cases} == {'range', 'same', 'not_measured', 'contrary'}
    assert any(answer.get('action') == 'not_measured' for case in cases for answer in case['inputs']['answers'])
    assert all(any(answer.get('action') == 'answer' for answer in case['inputs']['answers']) for case in cases)


def test_holdout_is_disjoint_and_profiles_meet_admission_requirements():
    holdout = check.load_profiles(holdout=True)
    ids = {profile['id'] for profile in holdout}
    assert len(holdout) == len(ids) == 9
    assert ids.isdisjoint(profile['id'] for profile in check.load_profiles())
    assert all(len(profile['skills']) >= 5 and profile['projects'] for profile in holdout)


def test_wording_matrix_matches_s3_binding():
    cases = {case['id']: case for case in check.holdout_wording_cases(check.load_profiles(holdout=True))}
    assert set(cases) == {
        'same-contains', 'same-excludes', 'other-attribute', 'same-contains-own',
        'category', 'neutral-effect', 'negative-role', 'partial', 'not-measured', 'skip', 'only-unmeasured',
    }
    selected = cases['same-contains']['inputs']
    own = cases['same-contains-own']['inputs']
    assert selected['answers'][0]['answer'] in selected['answers'][0]['options']
    assert own['answers'][0]['answer'] not in own['answers'][0]['options']
    assert selected['student_data'] == own['student_data']
    partial, = cases['partial']['inputs']['answers']
    assert partial['action'] == 'answer'
    assert 'index' not in partial
    assert all('index' not in row for case in cases.values() if case['inputs'] for row in case['inputs']['answers'])
    assert [row['action'] for row in cases['not-measured']['inputs']['answers']] == ['not_measured', 'answer']
    assert cases['skip']['inputs'] is cases['only-unmeasured']['inputs'] is None


async def test_holdout_filter_sends_only_selected_fixture_and_saves_runs(monkeypatch, tmp_path):
    calls = []

    async def analyze(prepared, *_args, **_kwargs):
        calls.append(prepared.snapshot['operation'])
        return AnalysisResult(ProfileAnalysisOutcome.done, {})

    async def refine(inputs, *_args, **_kwargs):
        calls.append(inputs['operation'])
        return {'action': 'preserve_original'}

    monkeypatch.setenv('OPENROUTER_API_KEY', 'test-key-not-for-output')
    monkeypatch.setattr(check.settings, 'openrouter_api_key', SecretStr('test-key-not-for-output'))
    monkeypatch.setattr(check, 'analyze', analyze)
    monkeypatch.setattr(check, 'refine', refine)
    assert await check.main('holdout-project-pair', tmp_path, holdout=True) == 0
    assert calls == ['analysis', 'refinement', 'refinement']
    outcomes = {path.stem: json.loads(path.read_text(encoding='utf-8'))['outcome'] for path in tmp_path.iterdir()}
    assert outcomes == {
        'analysis-holdout-project-pair': 'done',
        'wording-holdout-project-pair-partial': 'done',
        'wording-holdout-project-pair-not-measured': 'done',
        'wording-holdout-project-pair-only-unmeasured': 'local_keep',
    }
    assert await check.main('holdout-project-pair', tmp_path, holdout=True) == 1
    assert calls == ['analysis', 'refinement', 'refinement']


async def test_opt_in_probe_saves_exact_rejected_content(tmp_path, caplog):
    caplog.set_level('INFO', logger='src.profile_analysis.openrouter')
    case = fixed_wording_cases()[0]
    raw = ' {"invalid": "invented café output"}\n'
    envelope = {'choices': [{'finish_reason': 'stop', 'message': {'content': raw}}]}
    transport = httpx.MockTransport(lambda _: httpx.Response(200, stream=Stream(json.dumps(envelope).encode())))
    key = SecretStr('test-key-not-for-output')
    now = datetime.now(UTC)
    for capture in (False, True):
        metrics = ProbeMetrics(capture_content=capture)
        result = await refine(case['inputs'], key, now + timedelta(seconds=120),
                              now=lambda: now, call_id=uuid4(), transport=transport, metrics=metrics)
        assert result is None
        assert metrics.raw_content == (raw if capture else None)
    save_run(tmp_path, 'wording-range', case['inputs'], result, 'failed', 1.5, metrics)
    artifact = (tmp_path / 'wording-range.json').read_text(encoding='utf-8')
    assert json.loads(artifact)['raw_content'] == raw
    assert key.get_secret_value() not in artifact
    assert 'invented café output' not in caplog.text


def test_experience_set_covers_the_015_matrix_in_canonical_order():
    from src.catalog.enums import FIELD_GROUPS, VacancyField

    profiles = check.load_profiles(experience=True)
    ids = [profile['id'] for profile in profiles]
    assert len(ids) == len(set(ids)) == 8
    assert set(ids).isdisjoint(p['id'] for p in check.load_profiles() + check.load_profiles(holdout=True))
    assert all(len(profile['skills']) >= 5 and (profile['projects'] or profile.get('experience')) for profile in profiles)
    with_entries = [profile for profile in profiles if profile.get('experience')]
    assert len(with_entries) == 4
    groups = [{FIELD_GROUPS[VacancyField(field)] for field in profile['fields']} for profile in with_entries]
    assert sum(g == {'it'} for g in groups) == 2 and sum(g == {'non_it'} for g in groups) == 2
    for profile in profiles:
        payload = check.profile_inputs(profile).payload
        assert ('experience' in payload) is bool(profile.get('experience'))
    by_id = {profile['id']: check.profile_inputs(profile).payload for profile in profiles}
    # The fixture lists the internship first; the current freelance entry comes first in the canonical order.
    assert [entry['role'] for entry in by_id['backend-one-delivery']['experience']] == ['Backend developer', 'Backend intern']
    assert by_id['backend-one-delivery']['experience'][0]['period'].endswith('present')
    assert by_id['qa-confidential']['experience'][0]['organisation'] == 'a small company'
    assert by_id['logistics-blank-and-solid']['experience'][1]['description'] is None


def _bound_step(path, kind='replace_span', original='Tested the app.'):
    return {'id': 'r1', 'title': 'Say what you tested', 'action': 'Name the part of the app you tested.',
            'source_field': path, 'edit_target': {'kind': kind, 'path': path, 'original_text': original},
            'refinement': {'questions': [{'question': 'Which part of the app did you test?', 'dimension': 'action',
                                          'options': []}]}}


_E1_PATH = '/student_data/profile/experience/0/description'


async def test_experience_guided_step_answers_the_card_that_bound(monkeypatch, tmp_path):
    calls = []
    path = _E1_PATH

    async def analyze(prepared, *_args, **_kwargs):
        calls.append(prepared.snapshot)
        return AnalysisResult(ProfileAnalysisOutcome.done, {'improvements': [
            _bound_step('/student_data/profile/about'), _bound_step(path)]})

    async def refine(inputs, *_args, **_kwargs):
        calls.append(inputs)
        return {'action': 'preserve_original'}

    monkeypatch.setattr(check.settings, 'openrouter_api_key', SecretStr('test-key-not-for-output'))
    monkeypatch.setattr(check, 'analyze', analyze)
    monkeypatch.setattr(check, 'refine', refine)
    assert await check.main('qa-confidential', tmp_path, experience=True) == 0
    analysis, wording = calls
    assert analysis['student_data']['profile']['experience'][0]['role'] == 'QA intern'
    assert wording['student_data']['profile'] == {'original_text': 'Tested the app.'}
    answer, = wording['answers']
    assert answer['action'] == 'answer' and 'password-reset' in answer['answer']
    assert {path.stem for path in tmp_path.iterdir()} == {
        'analysis-qa-confidential', 'wording-qa-confidential-guided-experience'}


@pytest.mark.parametrize(('improvements', 'outcome'), [
    ([_bound_step('/student_data/profile/about')], 'no_card'),
    ([_bound_step(_E1_PATH, original='Wrote a checklist for password-reset emails.'),
      _bound_step(_E1_PATH, kind='append', original=None)], 'card_mismatch'),
], ids=['no_card', 'card_mismatch'])
async def test_experience_guided_step_without_a_card_on_the_scripted_line_fails_without_a_request(
    monkeypatch, tmp_path, improvements, outcome,
):
    calls = []

    async def analyze(prepared, *_args, **_kwargs):
        calls.append('analysis')
        return AnalysisResult(ProfileAnalysisOutcome.done, {'improvements': improvements})

    async def refine(*_args, **_kwargs):
        calls.append('refinement')

    monkeypatch.setattr(check.settings, 'openrouter_api_key', SecretStr('test-key-not-for-output'))
    monkeypatch.setattr(check, 'analyze', analyze)
    monkeypatch.setattr(check, 'refine', refine)
    assert await check.main('qa-confidential', tmp_path, experience=True) == 1
    assert calls == ['analysis']
    saved = json.loads((tmp_path / 'wording-qa-confidential-guided-experience.json').read_text(encoding='utf-8'))
    assert saved['outcome'] == outcome and saved['input'] is None


def test_guided_step_accepts_a_whole_description_edit():
    case, = check.experience_wording_cases()
    step = _bound_step(_E1_PATH, kind='replace_field', original=None)
    assert check.guided_step(case, {'improvements': [step]}) == ('ok', step)
    span = _bound_step(_E1_PATH, original='Tested the app. Wrote a checklist for password-reset emails.')
    assert check.guided_step(case, {'improvements': [span]}) == ('ok', span)


def test_regression_set_sends_one_exact_line_per_wording_case():
    profiles, cases = check.regression_set()
    assert [profile['id'] for profile in profiles] == ['web-bot-feature-list', 'opus-fullstack-bot', 'pdf-wrapped-design']
    assert len(cases) == 3
    for case in cases:
        original = case['inputs']['student_data']['profile']['original_text']
        assert original and '\n•' not in original
        assert [row['action'] for row in case['inputs']['answers']] == ['answer']


async def test_dry_run_prints_masked_payloads_and_never_calls_the_provider(monkeypatch, capsys):
    async def forbidden(*_args, **_kwargs):
        raise AssertionError('a dry run must not call the provider')

    monkeypatch.setattr(check.settings, 'openrouter_api_key', None)
    monkeypatch.setattr(check, 'analyze', forbidden)
    monkeypatch.setattr(check, 'refine', forbidden)
    assert await check.main(None, None, experience=True, dry_run=True) == 0
    out = capsys.readouterr().out
    assert 'planned provider calls: 9 (analysis 8, refinement 1)' in out
    assert out.count('"operation":"analysis"') == 8
    assert 'system prompt: bundled' in out


def test_experiment_applies_only_explicit_overrides():
    from src.profile_analysis.assets import OPENROUTER_ROUTE
    from src.profile_analysis.openrouter import _request

    key = SecretStr('test-key-not-for-output')
    pinned = check.experiment_route('deepinfra/fp8', check._reasoning_arg('{"enabled": false}'))
    body = json.loads(_request({}, 'invented', key, route=pinned).content)
    assert body['provider']['order'] == body['provider']['only'] == ['deepinfra/fp8']
    assert body['provider']['allow_fallbacks'] is False
    assert body['provider']['max_price'] == OPENROUTER_ROUTE['max_price']
    assert body['reasoning'] == {'enabled': False}
    default = check.experiment_route(None, None)
    assert default == OPENROUTER_ROUTE
    assert json.loads(_request({}, 'invented', key, route=default).content)['reasoning'] == {'effort': 'high'}
    for route in (dict(default, reasoning=None), {k: v for k, v in default.items() if k != 'reasoning'}):
        assert 'reasoning' not in json.loads(_request({}, 'invented', key, route=route).content)


async def test_probe_captures_bounded_http_error_without_logging_body(caplog):
    caplog.set_level('INFO', logger='src.profile_analysis.openrouter')
    key = SecretStr('test-key-not-for-output')
    body = b'provider-only diagnostic test-key-not-for-output ' + b'x' * 3000
    transport = httpx.MockTransport(lambda _: httpx.Response(429, stream=Stream(body)))
    now = datetime.now(UTC)
    for capture in (False, True):
        metrics = ProbeMetrics(capture_content=capture)
        await refine(fixed_wording_cases()[0]['inputs'], key, now + timedelta(seconds=120),
                     now=lambda: now, call_id=uuid4(), transport=transport, metrics=metrics)
        assert metrics.status == 429
        assert metrics.error_type == 'HTTPStatusError'
        if capture:
            assert 0 < len(metrics.error_body.encode('utf-8')) <= 2048
            assert metrics.error_body.startswith('provider-only diagnostic [redacted]')
        else:
            assert metrics.error_body is None
    assert 'provider-only diagnostic' not in caplog.text
