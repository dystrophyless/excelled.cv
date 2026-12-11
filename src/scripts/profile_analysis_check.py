"""Owner-only SC-002 check on invented profiles through OpenRouter."""

import argparse
import asyncio
import hashlib
import json
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

from pydantic import SecretStr

from src.catalog.enums import Degree, LanguageLevel, VacancyField
from src.config import settings
from src.profile_analysis.advisor import RefinementQuestion
from src.profile_analysis.assets import ANALYSIS_SYSTEM, OPENROUTER_ROUTE, _parse_object, analysis_system
from src.profile_analysis.inputs import AnalysisInputs, build_inputs, compact_json
from src.profile_analysis.models import ProfileAnalysisOutcome
from src.profile_analysis.openrouter import ProbeMetrics, analyze, prepare_request, refine
from src.profile_analysis.refinement import FactAnswer, NotMeasured, _wording_inputs
from src.profiles.models import experience_sort_key

_FIXTURE_DIR = Path(__file__).resolve().parents[2] / 'tests' / 'profile_analysis' / 'fixtures'
_FIXTURES = _FIXTURE_DIR / 'sc002_profiles.json'
_HOLDOUT = _FIXTURE_DIR / 'advisor_holdout_profiles.json'
_WORDING = _FIXTURE_DIR / 'advisor_holdout_wording.json'
# 015 T016: invented profiles with and without work experience, and one guided step on an experience description.
_EXPERIENCE = _FIXTURE_DIR / 'work_experience_profiles.json'
_EXPERIENCE_WORDING = _FIXTURE_DIR / 'work_experience_wording.json'
_DRY_RUN_KEY = SecretStr('dry-run-no-key')
# 015: 008 regression for the shared prepend and wording rules (purpose-prepend profiles, feature-bullet wording).
_REGRESSION = _FIXTURE_DIR / 'advisor_regression_015.json'


def load_profiles(*, holdout: bool = False, experience: bool = False) -> list[dict]:
    source = _EXPERIENCE if experience else _HOLDOUT if holdout else _FIXTURES
    return json.loads(source.read_text(encoding='utf-8'))


def _canonical_experience(entries: list[dict]) -> list[dict]:
    """The order the server reads entries in (current first, latest end, latest start, list order)."""
    keyed = [SimpleNamespace(start_month=date.fromisoformat(entry['start_month']),
                             end_month=date.fromisoformat(entry['end_month']) if entry['end_month'] else None,
                             position=position, entry=entry)
             for position, entry in enumerate(entries)]
    return [item.entry for item in sorted(keyed, key=experience_sort_key)]


def profile_inputs(profile: dict) -> AnalysisInputs:
    return build_inputs(
        university=profile['university'], degree=Degree(profile['degree']), major=profile['major'],
        study_year=profile['study_year'], graduated=profile['graduated'],
        gpa=Decimal(profile['gpa']) if profile['gpa'] is not None else None,
        fields=[VacancyField(field) for field in profile['fields']],
        skills=profile['skills'], projects=profile['projects'],
        languages=[(name, LanguageLevel(level)) for name, level in profile['languages']], about=profile['about'],
        experiences=_canonical_experience(profile.get('experience', [])),
    )


def experience_wording_cases() -> list[dict]:
    """Guided steps whose card is taken from the live analysis of the same run (only a card that actually bound)."""
    return [case | {'inputs': None, 'deferred': True}
            for case in json.loads(_EXPERIENCE_WORDING.read_text(encoding='utf-8'))]


def regression_set() -> tuple[list[dict], list[dict]]:
    """008 profiles whose project never says what it is, and one-line wording cases whose answer also names the project."""
    spec = json.loads(_REGRESSION.read_text(encoding='utf-8'))
    pool = {profile['id']: profile for profile in load_profiles()}
    cases = []
    for case in spec['wording']:
        path = f"/student_data/profile/projects/{case['project']}/description"
        step = {'title': 'Clarify the line', 'action': 'Describe this part of the work accurately.', 'source_field': path,
                'edit_target': {'kind': 'replace_span', 'path': path, 'original_text': case['original_text']},
                'refinement': {'questions': [RefinementQuestion.model_validate(q).model_dump() for q in case['questions']]}}
        answers = [FactAnswer.model_validate(row) for row in case['answers']]
        inputs = _wording_inputs(step, profile_inputs(pool[case['profile_id']]), answers)
        if inputs['student_data']['profile']['original_text'] != case['original_text']:
            raise ValueError(f"{case['id']}: original_text is not an exact line of the fixture description")
        cases.append({'id': case['id'], 'profile_id': case['profile_id'], 'inputs': inputs})
    return [pool[profile_id] for profile_id in spec['analyses']], cases


def _covers(step: dict, text: str) -> bool:
    """The card changes the scripted line: a span that contains it, or the whole description."""
    target = step.get('edit_target') or {}
    return target.get('kind') in {'replace_field', 'create'} or (
        target.get('kind') == 'replace_span' and text in (target.get('original_text') or ''))


def guided_step(case: dict, analysis: dict | None) -> tuple[str, dict | None]:
    """('ok', step) for a bound card with questions on the scripted line; else ('no_card' | 'card_mismatch', None)."""
    path = f"/student_data/profile/experience/{case['experience']}/description"
    cards = [step for step in (analysis or {}).get('improvements', [])
             if step.get('source_field') == path and (step.get('refinement') or {}).get('questions')]
    if not cards:
        return 'no_card', None
    step = next((step for step in cards if _covers(step, case['target_text'])), None)
    return ('ok', step) if step is not None else ('card_mismatch', None)


def guided_inputs(case: dict, profile: dict, step: dict) -> dict:
    """Answer the first question of the bound card on the entry description."""
    answers = [FactAnswer.model_validate({'index': 0, 'action': 'answer', 'answer': case['answer']})]
    return _wording_inputs(step, profile_inputs(profile), answers)


def _preview_step(profile: dict, index: int) -> dict:
    """Dry run only: a stand-in card on the entry description, to show the wording payload shape."""
    path = f'/student_data/profile/experience/{index}/description'
    first_line = (profile_inputs(profile).payload['experience'][index]['description'] or '').split('.')[0] + '.'
    return {'title': 'Preview card', 'action': 'Preview action.', 'source_field': path,
            'edit_target': {'kind': 'replace_span', 'path': path, 'original_text': first_line},
            'refinement': {'questions': [{'question': 'Preview question (the live run uses the bound card).',
                                          'dimension': 'action', 'options': []}]}}


def _prompt_source() -> str:
    system = analysis_system()
    digest = hashlib.sha256(system.encode('utf-8')).hexdigest()[:12]
    return f"system prompt: {'bundled' if system == ANALYSIS_SYSTEM else 'OVERRIDE'}; {len(system)} chars; sha256 {digest}"


def print_dry_run(profiles: list[dict], cases: list[dict], route: dict) -> int:
    """Print the exact masked user messages and the planned call count; nothing is sent."""
    print(_prompt_source())
    by_id = {profile['id']: profile for profile in profiles}
    for profile in profiles:
        request = prepare_request(profile_inputs(profile).payload, _DRY_RUN_KEY, route=route).request
        content = json.loads(request.content)['messages'][1]['content']
        print(f"--- analysis-{profile['id']} ({request.url.host})\n{content}")
    sent = 0
    for case in cases:
        if case.get('deferred'):
            inputs = _wording_inputs(_preview_step(by_id[case['profile_id']], case['experience']),
                                     profile_inputs(by_id[case['profile_id']]),
                                     [FactAnswer.model_validate({'index': 0, 'action': 'answer', 'answer': case['answer']})])
            label = 'preview; the live run sends this only if a card binds on that description'
        else:
            inputs, label = case['inputs'], 'fixed'
        sent += inputs is not None
        print(f"--- {wording_run_id(case)} ({label})\n{compact_json(inputs) if inputs else 'keep locally; no request'}")
    print(f'planned provider calls: {len(profiles) + sent} (analysis {len(profiles)}, refinement {sent})')
    return 0


def fixed_wording_cases() -> list[dict]:
    profiles = {item['id']: item for item in json.loads(_FIXTURES.read_text(encoding='utf-8'))}
    cases = []
    definitions = [
        ('range', 'backend-no-docker', 'How many cafes used the service?', 'scale',
         ['1–2 cafes', '3–5 cafes', 'More than 5 cafes'], '3–5 cafes'),
        ('same', 'backend-no-docker', 'How did latency change?', 'impact',
         ['Improved', 'About the same', 'Worsened'], 'About the same'),
        ('not_measured', 'fe-weak-text', 'What did you contribute?', 'action', [], 'Built pages with the team.'),
        ('contrary', 'fe-weak-text', 'What was your role?', 'ownership',
         ['Worked independently', 'Worked with others'], 'I followed the team’s existing design rather than designing it.'),
    ]
    for name, profile_id, question, dimension, options, answer in definitions:
        rows = [{'question': question, 'dimension': dimension, 'options': options[:3],
                 'action': 'answer', 'answer': answer}]
        if name == 'not_measured':
            rows.append({'question': 'How many people used the website?', 'dimension': 'scale',
                         'options': [], 'action': 'not_measured'})
        original = profiles[profile_id]['projects'][0]['description']
        cases.append({'id': name, 'profile_id': profile_id, 'inputs': {
            'operation': 'refinement', 'student_data': {'profile': {'original_text': original}},
            'recommendation': {'title': 'Clarify the project', 'action': 'Describe the work accurately.'},
            'answers': rows,
        }})
    return cases


def holdout_wording_cases(profiles: list[dict]) -> list[dict]:
    by_id = {profile['id']: profile for profile in profiles}
    cases = []
    for case in json.loads(_WORDING.read_text(encoding='utf-8')):
        profile = by_id[case['profile_id']]
        source = f"/student_data/profile/projects/{case['project']}/description"
        step = {
            'title': 'Clarify the project', 'action': 'Describe the work accurately.', 'source_field': source,
            'edit_target': {'kind': 'no_edit'},
            'refinement': {'questions': [RefinementQuestion.model_validate(q).model_dump() for q in case['questions']]},
        }
        answers = [(FactAnswer if row['action'] == 'answer' else NotMeasured).model_validate(row)
                   for row in case['answers']]
        # S3 finishes locally if there is no fact; skipped questions are not submitted at all.
        inputs = _wording_inputs(step, profile_inputs(profile), answers) if any(
            isinstance(answer, FactAnswer) for answer in answers
        ) else None
        cases.append({'id': case['id'], 'profile_id': case['profile_id'], 'inputs': inputs})
    return cases


def wording_run_id(case: dict) -> str:
    return f"wording-{case['profile_id']}-{case['id']}"


def save_run(raw_dir: Path, run: str, inputs: dict | None, output: dict | None,
             outcome: str, duration: float, metrics: ProbeMetrics) -> None:
    artifact = {'input': inputs, 'output': output, 'raw_content': metrics.raw_content,
                'outcome': outcome, 'duration_s': duration, 'status': metrics.status,
                'finish_reason': metrics.finish_reason, 'error_type': metrics.error_type,
                'provider': metrics.provider, 'error_body': metrics.error_body,
                'prompt_tokens': metrics.prompt_tokens, 'completion_tokens': metrics.completion_tokens,
                'reasoning_tokens': metrics.reasoning_tokens, 'cost': metrics.cost}
    with (raw_dir / f'{run}.json').open('x', encoding='utf-8') as file:
        json.dump(artifact, file, indent=2, ensure_ascii=True)
        file.write('\n')


def experiment_route(provider: str | None, reasoning: dict | None) -> dict:
    route = OPENROUTER_ROUTE.copy()
    if provider is not None:
        route['order'] = [provider]
    if reasoning is not None:
        route['reasoning'] = reasoning
    return route


def _reasoning_arg(source: str) -> dict:
    try:
        return _parse_object('--reasoning', source)
    except ValueError as exc:
        raise argparse.ArgumentTypeError(str(exc)) from exc


def _metrics_summary(metrics: ProbeMetrics) -> str:
    return (f'HTTP={metrics.status}; finish={metrics.finish_reason}; error={metrics.error_type}; '
            f'provider={metrics.provider}; prompt_tokens={metrics.prompt_tokens}; '
            f'completion_tokens={metrics.completion_tokens}; reasoning_tokens={metrics.reasoning_tokens}; '
            f'cost={metrics.cost}')


async def main(
    profile_id: str | None = None, raw_dir: Path | None = None, *, holdout: bool = False,
    provider: str | None = None, reasoning: dict | None = None, experience: bool = False, dry_run: bool = False,
    regression: bool = False,
) -> int:
    route = experiment_route(provider, reasoning)
    if regression:
        pool, all_cases = regression_set()
    else:
        pool = load_profiles(holdout=holdout, experience=experience)
        all_cases = (experience_wording_cases() if experience else
                     holdout_wording_cases(pool) if holdout else fixed_wording_cases())
    profiles = [profile for profile in pool if profile_id is None or profile['id'] == profile_id]
    cases = [case for case in all_cases if profile_id is None or case['profile_id'] == profile_id]
    if not profiles and not cases:
        print('Unknown invented profile in this fixture set.')
        return 1
    if dry_run:
        return print_dry_run(profiles, cases, route)
    key = settings.openrouter_api_key
    if key is None:
        print('Set OPENROUTER_API_KEY to run the check.')
        return 1
    if raw_dir is not None:
        raw_dir.mkdir(parents=True, exist_ok=True)
        run_ids = [f"analysis-{profile['id']}" for profile in profiles] + [wording_run_id(case) for case in cases]
        if any((raw_dir / f'{run_id}.json').exists() for run_id in run_ids):
            print('A selected run already has an artifact. Use a new output directory for a new run.')
            return 1
    print(_prompt_source(), flush=True)
    all_done = True
    analyses = {}
    loop = asyncio.get_running_loop()
    for profile in profiles:
        inputs = profile_inputs(profile)
        metrics = ProbeMetrics(capture_content=raw_dir is not None)
        prepared = prepare_request(inputs.payload, key, route=route)
        started = loop.time()
        result = await analyze(prepared, datetime.now(UTC) + timedelta(seconds=settings.profile_analysis_deadline_s),
                               metrics=metrics)
        duration = loop.time() - started
        if raw_dir is not None:
            save_run(raw_dir, f"analysis-{profile['id']}", prepared.snapshot, result.answer,
                     result.outcome.value, duration, metrics)
        print(f"{profile['id']}: {result.outcome}; {duration:.2f} s; "
              + _metrics_summary(metrics), flush=True)
        all_done &= result.outcome is ProfileAnalysisOutcome.done
        analyses[profile['id']] = result.answer
        if raw_dir is None and result.answer is not None:
            print(json.dumps(result.answer, indent=2, ensure_ascii=False))
    by_id = {profile['id']: profile for profile in profiles}
    for case in cases:
        metrics = ProbeMetrics(capture_content=raw_dir is not None)
        if case.get('deferred'):
            status, step = guided_step(case, analyses.get(case['profile_id']))
            if step is None:  # a lost or misplaced guided card fails the analysis check; it is not a skip
                if raw_dir is not None:
                    save_run(raw_dir, wording_run_id(case), None, None, status, 0, metrics)
                print(f"{case['profile_id']} wording {case['id']}: {status} (no bound card with questions on "
                      f"\"{case['target_text']}\" in experience/{case['experience']}/description); no request",
                      flush=True)
                all_done = False
                continue
            case = case | {'inputs': guided_inputs(case, by_id[case['profile_id']], step)}
        if case['inputs'] is None:
            if raw_dir is not None:
                save_run(raw_dir, wording_run_id(case), None, None, 'local_keep', 0, metrics)
            print(f"{case['profile_id']} wording {case['id']}: keep locally; no request", flush=True)
            continue
        started = loop.time()
        result = await refine(case['inputs'], key, datetime.now(UTC) + timedelta(seconds=settings.refinement_deadline_s),
                              now=lambda: datetime.now(UTC), call_id=uuid4(), metrics=metrics, route=route)
        duration = loop.time() - started
        outcome = 'done' if result is not None else 'failed'
        if raw_dir is not None:
            save_run(raw_dir, wording_run_id(case), case['inputs'], result,
                     outcome, duration, metrics)
        print(f"{case['profile_id']} wording {case['id']}: {outcome}; "
              f"{duration:.2f} s; " + _metrics_summary(metrics), flush=True)
        if raw_dir is None:
            print(json.dumps({'input': case['inputs'], 'output': result}, indent=2, ensure_ascii=False))
        all_done &= result is not None
    return 0 if all_done else 1


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--profile', help='Check just one invented fixture ID.')
    fixture_set = parser.add_mutually_exclusive_group()
    fixture_set.add_argument('--holdout', action='store_true', help='Use the fixed advisor holdout and wording matrix.')
    fixture_set.add_argument('--experience', action='store_true',
                             help='Use the 015 work experience set and its guided step (specs/015-work-experience/ai-check.md).')
    fixture_set.add_argument('--regression-008', action='store_true',
                             help='Use the 008 regression subset for the prepend and wording rules changed in 015.')
    parser.add_argument('--dry-run', action='store_true',
                        help='Print the exact masked payloads and the planned call count; send nothing.')
    parser.add_argument('--raw-dir', type=Path, help='Save exact provider content for invented fixtures in a scratch directory.')
    parser.add_argument('--provider', help='Pin one provider endpoint slug for an experiment, without fallback.')
    parser.add_argument('--reasoning', type=_reasoning_arg, help='Override the route reasoning with a JSON object.')
    args = parser.parse_args()
    if args.provider is not None and (not args.provider or args.provider.strip() != args.provider):
        parser.error('--provider must be a nonempty endpoint slug')
    raise SystemExit(asyncio.run(main(args.profile, args.raw_dir, holdout=args.holdout,
                                      provider=args.provider, reasoning=args.reasoning,
                                      experience=args.experience, dry_run=args.dry_run,
                                      regression=args.regression_008)))
