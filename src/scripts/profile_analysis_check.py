"""Owner-only SC-002 check. Calls the real provider on the checked-in invented profiles."""

import asyncio
import json
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from src.catalog.enums import Degree, LanguageLevel, VacancyField, VacancyType
from src.config import settings
from src.profile_analysis.client import analyze, prepare_request
from src.profile_analysis.inputs import build_inputs
from src.profile_analysis.models import ProfileAnalysisOutcome

_FIXTURES = Path(__file__).resolve().parents[2] / 'tests' / 'profile_analysis' / 'fixtures' / 'sc002_profiles.json'


async def main() -> int:
    key = settings.scaledown_api_key
    if key is None or not key.get_secret_value():
        print('SCALEDOWN_API_KEY is not configured.')
        return 1
    profiles = json.loads(_FIXTURES.read_text(encoding='utf-8'))
    all_done = True
    for profile in profiles:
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
        result = await analyze(
            prepare_request(inputs.payload, key), deadline, fields=inputs.payload['fields'], skills=inputs.raw_skills,
        )
        print(f"\n{profile['id']}: {result.outcome}", flush=True)
        if result.outcome is not ProfileAnalysisOutcome.done:
            all_done = False
        answer = result.answer
        if answer is None:
            continue
        for note in answer.notes:
            print(f"  {note['field']}: shown={note['shown']!r}, missing={note['missing']!r}")
        for strength in answer.strengths:
            print(f"  Strength: {strength['title']} — {strength['reason']}")
        for step in answer.improvements:
            print(f"  {step['id']} ({step['skill'] or step['section']}): {step['title']} — {step['reason']}")
    return 0 if all_done else 1


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
