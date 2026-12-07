"""T025 wire-format checkpoint: one real OpenRouter call on invented data (never on production).

    uv run python -m src.scripts.matching_wire_check

Builds one invented student and three invented opportunities in memory (no database), builds the request with the same
`build_ai_payload` the reason worker uses, calls the real client once and runs the real grounding check. Prints the
answering provider, HTTP status, duration, token counts and cost (when the response carries them), whether the answer
parsed and validated, and each sentence with its grounding outcome. The data is invented, so printing it is fine here
(and only here). With `--raw-dir <path>` the request payload and the raw response are written to files there (invented
data and provider text, for diagnosing a failed call). Exit code 1 when the answer did not parse or validate, 2 when the script refuses to run.
"""

import argparse
import asyncio
import json
import selectors
import sys
from pathlib import Path
from types import SimpleNamespace

import httpx
from pydantic import SecretStr

from src.catalog.enums import Degree, VacancyField
from src.config import settings
from src.matching.facts import AiOpportunity, build_ai_payload
from src.matching.grounding import judge_reasons, summarize_grounding
from src.matching.openrouter import OpenRouterClient, OpenRouterError
from src.matching.repository import MIN_PERCENT
from src.matching.score import score
from src.skills.normalize import skill_key

def invented_payload() -> dict:
    profile = SimpleNamespace(
        full_name="Aigerim Testova", degree=Degree.bachelor, university="Northern Plains University",
        major="Information Systems", study_year=3, graduated=False,
        about="Third-year student who likes building small web services and cleaning messy spreadsheets.",
        looking_for_fields=[VacancyField.backend, VacancyField.data_analytics],
    )
    projects = [("Library API", "A REST service in FastAPI with PostgreSQL for lending books in a student library.")]
    student_skills = ["Python", "SQL", "Git"]
    examples = [
        (VacancyField.backend, ["Python", "SQL"], ["Docker"],
         "Help the platform team build and test small internal APIs for a logistics company."),
        (VacancyField.data_analytics, ["SQL", "Excel"], ["Python"],
         "Prepare weekly sales reports and keep the reporting tables tidy."),
        (VacancyField.qa, ["Python", "Playwright", "Jira"], [],
         "Write regression tests for a mobile ticketing app with the QA lead."),
    ]
    opportunities = []
    for identifier, (field, required, nice, description) in enumerate(examples, start=1):
        result = score(
            list(map(skill_key, student_skills)), profile.looking_for_fields,
            [(skill_key(name), name, "required") for name in required]
            + [(skill_key(name), name, "nice") for name in nice], field,
        )
        assert result is not None and result.percent >= MIN_PERCENT and (result.required.have or result.nice.have)
        opportunities.append(AiOpportunity(identifier, description, tuple(required + nice)))
    return build_ai_payload(profile, projects, opportunities, scrub_skill_names=student_skills)


async def check(*, api_key: SecretStr | str, transport: httpx.AsyncBaseTransport | None = None,
                raw_dir: Path | None = None) -> tuple[int, str]:
    """One call, one report. Returns (exit code, report text)."""
    payload = invented_payload()
    client = OpenRouterClient(api_key=api_key, transport=transport, keep_raw=raw_dir is not None)
    lines: list[str] = []
    code = 0
    answer = None
    try:
        answer = await client.complete("wire-check", payload)
    except OpenRouterError as exc:
        code = 1
        lines.append(f"Answer did not parse or validate, or the request failed: {exc}")
    call = client.last_call
    usage = call.get("usage") or {}
    lines[:0] = [
        f"Provider: {call.get('provider', 'unknown')}",
        f"HTTP status: {call.get('http_status')}",
        f"Finish reason: {call.get('finish_reason')}",
        f"Failure: {call.get('failure', 'none')}"
        + (f" at {call['failure_path']}" if call.get("failure_path") else "")
        + (f" (error code {call['error_code']})" if call.get("error_code") is not None else ""),
        f"Duration: {call.get('duration_s', 0):.2f} s",
        f"Prompt tokens: {usage.get('prompt_tokens')}",
        f"Completion tokens: {usage.get('completion_tokens')}",
        f"Reasoning tokens: {usage.get('reasoning_tokens')}",
        f"Cost (USD): {usage.get('cost')}",
        f"Parsed and validated: {'yes' if answer is not None else 'no'}",
    ]
    if raw_dir is not None:
        raw_dir.mkdir(parents=True, exist_ok=True)
        request_file, response_file = raw_dir / "request.json", raw_dir / "response.txt"
        request_file.write_bytes(json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8"))
        response_file.write_bytes(call.get("raw", "").encode("utf-8"))
        lines.append(f"Request payload written to: {request_file}")
        lines.append(f"Raw response written to: {response_file}")
    outcomes = judge_reasons(payload["student"], payload["opportunities"], answer or {})
    totals = summarize_grounding(outcome.status for outcome in outcomes.values())
    lines.append(f"Student 01 (total): {totals['bridges']} bridges, {totals['null']} null, "
                 f"bridge share {totals['bridge_share']:.1%}; {totals['ready']} ready, "
                 f"{totals['unavailable']} unavailable, {totals['failed']} failed")
    if answer is not None:
        returned = {}
        for item in answer["reasons"]:
            returned.setdefault(item["id"], item)
        for item in payload["opportunities"]:
            outcome = outcomes[item["id"]]
            bridge = returned.get(item["id"], {}).get("bridge") or {}
            lines.append(f"Opportunity {item['id']}: grounding {outcome.status}; "
                         f"sentence: {bridge.get('reason')!r}; evidence: {bridge.get('evidence')!r}")
    return code, "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="One real OpenRouter call on invented data.")
    parser.add_argument("--raw-dir", type=Path, default=None, help="write the request payload and raw response here")
    args = parser.parse_args(argv)
    if settings.environment == "production":
        print("Refusing to run: ENVIRONMENT=production. Set ENVIRONMENT=development.", file=sys.stderr)
        return 2
    if not settings.openrouter_api_key:
        print("Refusing to run: OPENROUTER_API_KEY is empty.", file=sys.stderr)
        return 2
    kwargs = {"loop_factory": lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())} if sys.platform == "win32" else {}
    code, report = asyncio.run(check(api_key=settings.openrouter_api_key, raw_dir=args.raw_dir), **kwargs)
    print(report)
    return code


if __name__ == "__main__":
    sys.exit(main())
