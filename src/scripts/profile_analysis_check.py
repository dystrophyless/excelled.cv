"""Owner-only SC-002 check. Calls the real provider on the checked-in invented profiles."""

import argparse
import asyncio
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from src.catalog.enums import Degree, LanguageLevel, VacancyField, VacancyType
from src.config import settings
from src.profile_analysis.client import ProviderName, analyze, prepare_request, select_provider
from src.profile_analysis.inputs import build_inputs
from src.profile_analysis.models import ProfileAnalysisOutcome

_FIXTURES = Path(__file__).resolve().parents[2] / 'tests' / 'profile_analysis' / 'fixtures' / 'sc002_profiles.json'


async def main(name: ProviderName | None = None, model: str | None = None) -> int:
    provider = select_provider(settings, name=name, model=model)
    if provider is None:
        print(f'No key configured for {name or "profile analysis"}.')
        return 1
    print(f'Provider: {provider.name}; model: {provider.model}', flush=True)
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
        next_call = loop.time() + 13
        result = await analyze(
            prepare_request(inputs.payload, provider, saved_skills=inputs.raw_skills), deadline,
            fields=inputs.payload['fields'], skills=inputs.raw_skills,
        )
        print(f"\n{profile['id']}: {result.outcome}", flush=True)
        if result.outcome is not ProfileAnalysisOutcome.done:
            all_done = False
        answer = result.answer
        if answer is None:
            continue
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
    args = parser.parse_args()
    raise SystemExit(asyncio.run(main(args.provider, args.model)))
