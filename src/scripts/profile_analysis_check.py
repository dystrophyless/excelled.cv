"""Owner-only SC-002 check. Calls the real provider on the checked-in invented profiles."""

import argparse
import asyncio
import json
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from src.catalog.enums import Degree, LanguageLevel, VacancyField, VacancyType
from src.config import settings
from src.profile_analysis.client import ProbeMetrics, ProviderName, analyze, prepare_request, select_provider
from src.profile_analysis.inputs import build_inputs
from src.profile_analysis.models import ProfileAnalysisOutcome

_FIXTURES = Path(__file__).resolve().parents[2] / 'tests' / 'profile_analysis' / 'fixtures' / 'sc002_profiles.json'


async def main(name: ProviderName | None = None, model: str | None = None, max_tokens: int | None = None) -> int:
    provider = select_provider(settings, name=name, model=model)
    if provider is None:
        print(f'Provider unavailable for {name or "profile analysis"}; check the key and model configuration.')
        return 1
    if max_tokens is not None:
        if provider.name != 'neuraldeep' or max_tokens <= 0:
            print('--max-tokens requires NeuralDeep and a positive integer.')
            return 1
        provider = replace(provider, max_tokens=max_tokens)
    print(f'Provider: {provider.name}; model: {provider.model}; '
          f'max_tokens: {provider.max_tokens if provider.name == "neuraldeep" else "provider default"}', flush=True)
    profiles = json.loads(_FIXTURES.read_text(encoding='utf-8'))
    all_done = True
    loop = asyncio.get_running_loop()
    next_call = loop.time()
    for profile in profiles:
        if provider.name == 'neuraldeep':
            # Space fixture calls for the free plan's 5 RPM. No retry on any failure.
            wait = next_call - loop.time()
            if wait > 0:
                await asyncio.sleep(wait)
        inputs = build_inputs(
            university=profile['university'], degree=Degree(profile['degree']), major=profile['major'],
            study_year=profile['study_year'], graduated=profile['graduated'],
            gpa=Decimal(profile['gpa']) if profile['gpa'] is not None else None,
            fields=[VacancyField(field) for field in profile['fields']],
            position_types=[VacancyType(kind) for kind in profile['position_types']], skills=profile['skills'],
            projects=profile['projects'], languages=[(name, LanguageLevel(level)) for name, level in profile['languages']],
            about=profile['about'], demand={VacancyField(field): rows for field, rows in profile['demand'].items()},
        )
        deadline = datetime.now(UTC) + timedelta(seconds=60)
        started = loop.time()
        next_call = started + 13
        metrics = ProbeMetrics()
        request = prepare_request(inputs.payload, provider, saved_skills=inputs.raw_skills)
        result = await analyze(request, deadline, metrics=metrics)
        print(f"\n{profile['id']}: {result.outcome}; {loop.time() - started:.2f} s; "
              f"completion_tokens={metrics.completion_tokens}; HTTP={metrics.status}; "
              f"finish={metrics.finish_reason}; error={metrics.error_type}", flush=True)
        if result.outcome is not ProfileAnalysisOutcome.done:
            all_done = False
        answer = result.answer
        if answer is None:
            continue
        sources = request.extensions['profile_analysis_sources']
        quotes = 0
        matched = 0
        for step in answer.improvements:
            if (quote := step['evidence']) is not None:
                quotes += 1
                refs = (sources.about,) if step['section'] == 'about' else sources.projects
                matched += any(quote in source.values() for source in refs)
        print(f'evidence_matches={matched}/{quotes}; null_evidence={len(answer.improvements) - quotes}', flush=True)
        all_done &= matched == quotes
        print(json.dumps({'notes': answer.notes, 'strengths': answer.strengths,
                          'improvements': answer.improvements, 'dropped': answer.dropped},
                         indent=2, ensure_ascii=False))
    return 0 if all_done else 1


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--provider', choices=('neuraldeep', 'scaledown'),
                        help='Default: use the configured production provider.')
    parser.add_argument('--model',
                        help='Override the model; for NeuralDeep use only models hosted in Russia on its own GPUs.')
    parser.add_argument('--max-tokens', type=int, help='Override the completion budget for this NeuralDeep check only.')
    args = parser.parse_args()
    raise SystemExit(asyncio.run(main(args.provider, args.model, args.max_tokens)))
