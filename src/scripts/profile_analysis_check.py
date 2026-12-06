"""Owner-only SC-002 check on invented profiles through OpenRouter."""

import argparse
import asyncio
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path
from uuid import uuid4

from src.catalog.enums import Degree, LanguageLevel, VacancyField
from src.config import settings
from src.profile_analysis.advisor import RefinementQuestion
from src.profile_analysis.assets import OPENROUTER_ROUTE, _parse_object
from src.profile_analysis.inputs import AnalysisInputs, build_inputs
from src.profile_analysis.models import ProfileAnalysisOutcome
from src.profile_analysis.openrouter import ProbeMetrics, analyze, prepare_request, refine
from src.profile_analysis.refinement import FactAnswer, NotMeasured, _wording_inputs

_FIXTURE_DIR = Path(__file__).resolve().parents[2] / 'tests' / 'profile_analysis' / 'fixtures'
_FIXTURES = _FIXTURE_DIR / 'sc002_profiles.json'
_HOLDOUT = _FIXTURE_DIR / 'advisor_holdout_profiles.json'
_WORDING = _FIXTURE_DIR / 'advisor_holdout_wording.json'


def load_profiles(*, holdout: bool = False) -> list[dict]:
    return json.loads((_HOLDOUT if holdout else _FIXTURES).read_text(encoding='utf-8'))


def profile_inputs(profile: dict) -> AnalysisInputs:
    return build_inputs(
        university=profile['university'], degree=Degree(profile['degree']), major=profile['major'],
        study_year=profile['study_year'], graduated=profile['graduated'],
        gpa=Decimal(profile['gpa']) if profile['gpa'] is not None else None,
        fields=[VacancyField(field) for field in profile['fields']],
        skills=profile['skills'], projects=profile['projects'],
        languages=[(name, LanguageLevel(level)) for name, level in profile['languages']], about=profile['about'],
    )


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
    provider: str | None = None, reasoning: dict | None = None,
) -> int:
    key = settings.openrouter_api_key
    if key is None:
        print('Set OPENROUTER_API_KEY to run the check.')
        return 1
    route = experiment_route(provider, reasoning)
    pool = load_profiles(holdout=holdout)
    profiles = [profile for profile in pool if profile_id is None or profile['id'] == profile_id]
    if not profiles:
        print('Unknown invented profile in this fixture set.')
        return 1
    cases = [case for case in (holdout_wording_cases(pool) if holdout else fixed_wording_cases())
             if profile_id is None or case['profile_id'] == profile_id]
    if raw_dir is not None:
        raw_dir.mkdir(parents=True, exist_ok=True)
        run_ids = [f"analysis-{profile['id']}" for profile in profiles] + [wording_run_id(case) for case in cases]
        if any((raw_dir / f'{run_id}.json').exists() for run_id in run_ids):
            print('A selected run already has an artifact. Use a new output directory for a new run.')
            return 1
    all_done = True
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
        if raw_dir is None and result.answer is not None:
            print(json.dumps(result.answer, indent=2, ensure_ascii=False))
    for case in cases:
        metrics = ProbeMetrics(capture_content=raw_dir is not None)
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
    parser.add_argument('--holdout', action='store_true', help='Use the fixed advisor holdout and wording matrix.')
    parser.add_argument('--raw-dir', type=Path, help='Save exact provider content for invented fixtures in a scratch directory.')
    parser.add_argument('--provider', help='Pin one provider endpoint slug for an experiment, without fallback.')
    parser.add_argument('--reasoning', type=_reasoning_arg, help='Override the route reasoning with a JSON object.')
    args = parser.parse_args()
    if args.provider is not None and (not args.provider or args.provider.strip() != args.provider):
        parser.error('--provider must be a nonempty endpoint slug')
    raise SystemExit(asyncio.run(main(args.profile, args.raw_dir, holdout=args.holdout,
                                      provider=args.provider, reasoning=args.reasoning)))
