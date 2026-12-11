"""Run one matching prompt round on invented seed data, with no database access.

    uv run python -m src.scripts.matching_round --out <dir> [--students 01,03] [--dry-run]

Use a fresh output directory for each round. Without --dry-run, this sends one
billable OpenRouter request per selected student, sequentially and without retries.
The CLI requires development settings and a nonempty key, even in dry-run mode.
"""

import argparse
import asyncio
import json
import selectors
import sys
from html import escape
from pathlib import Path
from statistics import median
from types import SimpleNamespace

import httpx
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

from src.matching.facts import AiOpportunity, build_ai_payload
from src.matching.grounding import judge_reasons, summarize_grounding
from src.matching.openrouter import CompletionAssets, OpenRouterClient, OpenRouterError
from src.matching.score import MAX_MATCHES
from src.scripts.matching_seed import EXPERIENCE_STUDENTS, LIVE_STUDENTS, OPPS, Student, shown_matches

_LIVE = {student.slug.rsplit("-", 1)[1]: student for student in LIVE_STUDENTS}
_EXPERIENCE = {student.slug.rsplit("-", 1)[1]: student for student in EXPERIENCE_STUDENTS}  # 015 T022, ids 11-16
_STUDENTS = _LIVE | _EXPERIENCE


class _RoundSettings(BaseSettings):
    """Read only the settings needed by this CLI, even without an app or DB configuration."""

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore", hide_input_in_errors=True)
    environment: str = "production"
    openrouter_api_key: SecretStr = SecretStr("")


def _round_input(student: Student) -> tuple[dict, list[dict]]:
    ids = {opp.key: index for index, opp in enumerate(OPPS, start=1)}
    opportunities, pairs = [], []
    for percent, opp in shown_matches(student)[:MAX_MATCHES]:
        identifier = ids[opp.key]
        opportunities.append(AiOpportunity(identifier, opp.description))
        pairs.append({"id": identifier, "opportunity": opp.key, "percent": percent,
                      "grounding": "not_run", "reason": None, "evidence": None})
    profile = SimpleNamespace(
        full_name=student.name, degree=student.degree, university=student.university, major=student.major,
        study_year=student.year, graduated=student.year is None, about=student.about or None,
    )
    payload = build_ai_payload(profile, list(student.projects), opportunities, experiences=list(student.experiences))
    return payload, pairs


def _write_json(path: Path, value: dict) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")


def _cell(value: object) -> str:
    if value is None:
        return "—"
    return escape(" ".join(str(value).split())).replace("\\", "\\\\").replace("|", r"\|")


def _table(headers: tuple[str, ...], rows: list[tuple]) -> str:
    return "\n".join("| " + " | ".join(map(_cell, row)) + " |" for row in [headers, ("---",) * len(headers), *rows])


def summary_table(summary: dict) -> str:
    totals = summary["totals"]
    durations = [totals["p50_duration_s"], totals["max_duration_s"]]
    def counts(stats):
        return (stats["pairs"], stats["bridges"], stats["null"], f"{stats['bridge_share']:.1%}",
                stats["ready"], stats["unavailable"], stats["failed"], stats["not_run"])

    columns = ("Pairs", "Bridges", "Null", "Bridge share", "Ready", "Unavailable", "Failed", "Not run")
    rows = [(student["student"], *counts(student["stats"]), student["provider"],
             f"{student['duration_s']:.2f}" if student["duration_s"] is not None else None,
             student["prompt_tokens"], student["completion_tokens"], student["reasoning_tokens"],
             student["cost"], student["failure_category"]) for student in summary["students"]]
    return "\n\n".join((
        _table(("Student", *columns, "Provider", "Duration (s)", "Prompt tokens", "Completion tokens", "Reasoning tokens",
                "Cost (USD)", "Failure"), rows),
        _table(("Expected calls", "Actual calls", *columns, "Shown share",
                "Total cost (USD)", "p50 (s)", "Max (s)"), [
            (summary["expected_calls"], summary["calls"], *counts(totals), f"{totals['shown_share']:.1%}", totals["cost"],
             *(f"{value:.2f}" if value is not None else None for value in durations)),
        ]),
    ))


def _markdown(summary: dict) -> str:
    sections = ["# Matching prompt round" + (" (dry run)" if summary["dry_run"] else ""),
                "\n".join(f"- {asset} SHA-256: `{digest}`" for asset, digest in summary["hashes"].items()),
                summary_table(summary)]
    for student in summary["students"]:
        rows = [(pair["opportunity"], pair["percent"], pair["grounding"], pair["reason"],
                 json.dumps(pair["evidence"], ensure_ascii=False) if pair["evidence"] is not None else None)
                for pair in student["pairs"]]
        sections.extend((f"## Student {student['student']}", _table(("Opportunity", "%", "Grounding", "Reason", "Evidence"), rows)))
    return "\n\n".join(sections) + "\n"


class RoundRefused(ValueError):
    """The run is disallowed by its environment or credentials."""


async def run_round(
    *, out: Path, environment: str, api_key: str, student_ids: tuple[str, ...] | None = None, dry_run: bool = False,
    transport: httpx.AsyncBaseTransport | None = None,
) -> dict:
    if environment.strip().casefold() == "production":
        raise RoundRefused("Refusing to run: ENVIRONMENT=production.")
    if environment != "development":
        raise RoundRefused("Refusing to run: ENVIRONMENT must be development.")
    if not api_key.strip():
        raise RoundRefused("Refusing to run: OPENROUTER_API_KEY is empty.")

    assets = CompletionAssets.load()
    client = None if dry_run else OpenRouterClient(api_key=api_key, transport=transport, keep_raw=True, assets=assets)
    students, calls = [], 0
    for student_id in (_LIVE if student_ids is None else dict.fromkeys(student_ids)):
        payload, pairs = _round_input(_STUDENTS[student_id])
        folder = out / student_id
        folder.mkdir(parents=True, exist_ok=True)
        _write_json(folder / "request.json", assets.build_request(payload))
        call = {}
        if client is not None:
            calls += 1
            try:
                answer = await client.complete(f"round-{student_id}", payload)
            except OpenRouterError:
                answer = {"reasons": []}
            call = client.last_call
            (folder / "response.txt").write_text(call.get("raw", ""), encoding="utf-8", newline="\n")
            outcomes = judge_reasons(payload["student"], payload["opportunities"], answer)
            returned = {}
            for item in answer["reasons"]:
                returned.setdefault(item["id"], item)
            for pair in pairs:
                identifier = pair["id"]
                result = returned.get(identifier, {}).get("bridge") or {}
                pair.update(grounding=outcomes[identifier].status,
                            reason=result.get("reason"), evidence=result.get("evidence"))

        usage = call.get("usage", {})
        students.append({"student": student_id, "provider": call.get("provider"), "duration_s": call.get("duration_s"),
                         "failure_category": call.get("failure"), "pairs": pairs,
                         "stats": summarize_grounding(pair["grounding"] for pair in pairs),
                         **{key: usage.get(key) for key in ("prompt_tokens", "completion_tokens", "reasoning_tokens", "cost")}})

    durations = [student["duration_s"] for student in students if student["duration_s"] is not None]
    states = [pair["grounding"] for student in students for pair in student["pairs"]]
    totals = {**summarize_grounding(states),
              "cost": sum(student["cost"] or 0.0 for student in students),
              "p50_duration_s": median(durations) if durations else None, "max_duration_s": max(durations, default=None)}
    summary = {"dry_run": dry_run, "hashes": assets.hashes(), "expected_calls": len(students), "calls": calls,
               "students": students, "totals": totals}
    _write_json(out / "summary.json", summary)
    (out / "summary.md").write_text(_markdown(summary), encoding="utf-8", newline="\n")
    return summary


def _student_ids(value: str) -> tuple[str, ...]:
    ids = tuple(dict.fromkeys(part.strip() for part in value.split(",")))
    if any(student_id not in _STUDENTS for student_id in ids):
        raise argparse.ArgumentTypeError("--students expects comma-separated IDs: 01 through 10 (live set), 11 through 16 (experience set)")
    return ids


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run a matching prompt round on invented seed data.")
    parser.add_argument("--out", type=Path, required=True, help="directory for requests, responses and summary")
    parser.add_argument("--students", type=_student_ids, help="comma-separated live student IDs, e.g. 01,03")
    parser.add_argument("--experience", action="store_true",
                        help="run the 015 T022 work-experience set (students 11-16) instead of the live set")
    parser.add_argument("--dry-run", action="store_true", help="write requests without calling OpenRouter")
    args = parser.parse_args(argv)
    if args.experience:
        if args.students is not None:
            parser.error("--experience cannot be combined with --students")
        args.students = tuple(_EXPERIENCE)
    settings = _RoundSettings()
    kwargs = {"loop_factory": lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())} if sys.platform == "win32" else {}
    try:
        summary = asyncio.run(run_round(out=args.out, student_ids=args.students, dry_run=args.dry_run,
                                        environment=settings.environment, api_key=settings.openrouter_api_key.get_secret_value()), **kwargs)
    except RoundRefused as exc:
        print(exc, file=sys.stderr)
        return 2
    print(summary_table(summary))
    return 0


if __name__ == "__main__":
    sys.exit(main())
