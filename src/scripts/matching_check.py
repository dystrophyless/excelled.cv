"""T026 live check of opportunity matching on the seeded invented set (SC-001, SC-007, tokens and cost).

    uv run python -m src.scripts.matching_check --dry-run            # no network, no database: calls and a cost ceiling
    uv run python -m src.scripts.matching_check --out <dir>          # the real check: one billable call per student

Needs the live set (`matching_seed --live-set`) in the database the app uses. For each labelled student it runs the same
code path as `GET /api/student/matches`: percent ranking, then one `ReasonService` admission and the one OpenRouter
reason run it starts; it waits for that run, reads the matches again and reports

* SC-001: the labelled best fit is in the first three rows (pass: at least 8 of 10 students);
* SC-007: the share of matches that show an AI sentence (pass: at least 80 %), with every shown sentence and its
  evidence quotes listed for the hand review of unsupported facts;
* tokens and cost per run and in total, from the OpenRouter `usage` fields (recorded by a transport wrapper around the
  real HTTP transport, so the service code is untouched).

A student whose current sentences already exist (an earlier run) makes no call; the report shows calls made per student.
`--max-calls N` (default 12) is a hard cap: no request beyond it is ever sent. SC-006 (timing in the browser) is the
Playwright script `frontend/e2e-live/matching-sc006.mjs`.

Refuses to run unless ENVIRONMENT=development and the database is on this machine (localhost). Never prints the key.
"""

import argparse
import asyncio
import json
import selectors
import sys
from dataclasses import asdict, dataclass, field
from html import escape
from pathlib import Path
from typing import Any

import httpx
from sqlalchemy.engine import make_url

from src.matching.openrouter import CompletionAssets, _usage
from src.scripts.matching_round import _round_input
from src.scripts.matching_seed import EMPLOYERS, LIVE_STUDENTS, OPPS

DEFAULT_MAX_CALLS = 12
SC001_MIN, SC007_MIN, FIRST_ROWS = 0.8, 0.8, 3
LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1", ""}
# Dry-run only: the route's max_price per million tokens (an upper bound) and a generous completion size.
PRICE_PROMPT_PER_M, PRICE_COMPLETION_PER_M, ASSUMED_COMPLETION_TOKENS = 0.10, 0.40, 1500

_OPP_BY_TITLE = {(opp.title, EMPLOYERS[opp.employer].name): opp.key for opp in OPPS}


class CheckRefused(ValueError):
    """The run is disallowed by its environment or database."""


class CapReached(httpx.TransportError):
    """The --max-calls cap was hit; the request is not sent."""


def refusal(environment: str, database_url: str | None) -> str | None:
    """The reason to refuse, or None. The database check is by host only; the URL is never printed."""
    if environment != "development":
        return "Refusing to run: ENVIRONMENT must be development."
    if database_url is not None:
        try:
            host = (make_url(database_url).host or "").casefold()
        except Exception:
            return "Refusing to run: DATABASE_URL could not be read."
        if host not in LOCAL_HOSTS:
            return "Refusing to run: the database is not on this machine (looks like production)."
    return None


# ---------------------------------------------------------------- recording transport


@dataclass
class CallRecord:
    http_status: int | None = None
    prompt_tokens: float | None = None
    completion_tokens: float | None = None
    reasoning_tokens: float | None = None
    cost: float | None = None


class RecordingTransport(httpx.AsyncBaseTransport):
    """Wraps the real transport: counts requests, enforces the cap and keeps the `usage` numbers of each response."""

    def __init__(self, inner: httpx.AsyncBaseTransport, max_calls: int):
        self.inner, self.max_calls = inner, max_calls
        self.records: list[CallRecord] = []

    @property
    def sent(self) -> int:
        return len(self.records)

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if len(self.records) >= self.max_calls:
            raise CapReached(f"--max-calls {self.max_calls} reached")
        record = CallRecord()
        self.records.append(record)  # counted before sending: a failed request still counts against the cap
        response = await self.inner.handle_async_request(request)
        body = b"".join([chunk async for chunk in response.stream])
        await response.stream.aclose()
        rebuilt = httpx.Response(response.status_code, headers=response.headers, content=body, request=request)
        record.http_status = rebuilt.status_code
        try:
            envelope = json.loads(rebuilt.content)
        except ValueError:
            envelope = None
        if isinstance(envelope, dict):
            for name, value in _usage(envelope).items():
                setattr(record, name, value)
        return rebuilt


# ---------------------------------------------------------------- results and math


@dataclass
class Row:
    position: int
    opportunity_id: int
    opportunity: str  # seed key
    percent: int | None
    source: str  # "ai" | "skills"
    sentence: str | None = None
    evidence: Any = None


@dataclass
class StudentResult:
    student: str  # live-set id, "01".."10"
    email: str
    best: str
    rows: list[Row] = field(default_factory=list)
    calls: list[CallRecord] = field(default_factory=list)
    error: str | None = None

    @property
    def best_position(self) -> int | None:
        return next((row.position for row in self.rows if row.opportunity == self.best), None)

    @property
    def best_in_first_rows(self) -> bool:
        return self.best_position is not None and self.best_position <= FIRST_ROWS


def _total(values) -> float | None:
    values = [value for value in values if value is not None]
    return sum(values) if values else None


def summarize(results: list[StudentResult], *, max_calls: int, expected_calls: int) -> dict:
    students = len(results)
    hits = sum(result.best_in_first_rows for result in results)
    rows = [row for result in results for row in result.rows]
    shown = [(result, row) for result in results for row in result.rows if row.source == "ai"]
    share = len(shown) / len(rows) if rows else 0.0
    calls = [call for result in results for call in result.calls]
    totals = {name: _total(getattr(call, name) for call in calls)
              for name in ("prompt_tokens", "completion_tokens", "reasoning_tokens", "cost")}
    return {
        "max_calls": max_calls, "expected_calls": expected_calls, "calls": len(calls),
        "sc001": {"hits": hits, "students": students, "min_share": SC001_MIN,
                  "passed": students > 0 and hits / students >= SC001_MIN},
        "sc007": {"matches": len(rows), "ai_shown": len(shown), "share": share, "min_share": SC007_MIN,
                  "passed": bool(rows) and share >= SC007_MIN},
        "totals": totals,
        "students": [{
            "student": result.student, "email": result.email, "best": result.best,
            "best_position": result.best_position, "best_in_first_rows": result.best_in_first_rows,
            "matches": len(result.rows), "ai_shown": sum(row.source == "ai" for row in result.rows),
            "calls": len(result.calls), "error": result.error,
            "usage": [asdict(call) for call in result.calls],
            "rows": [asdict(row) for row in result.rows],
        } for result in results],
        "sentences": [{"student": result.student, "opportunity_id": row.opportunity_id, "opportunity": row.opportunity,
                       "percent": row.percent, "sentence": row.sentence, "evidence": row.evidence}
                      for result, row in shown],
    }


def _cell(value: object) -> str:
    if value is None:
        return "-"
    return escape(" ".join(str(value).split())).replace("|", r"\|")


def _table(headers: tuple[str, ...], rows: list[tuple]) -> str:
    return "\n".join("| " + " | ".join(map(_cell, row)) + " |" for row in [headers, ("---",) * len(headers), *rows])


def render_markdown(summary: dict) -> str:
    sc1, sc7, totals = summary["sc001"], summary["sc007"], summary["totals"]
    verdict = lambda ok: "PASS" if ok else "FAIL"  # noqa: E731
    parts = [
        "# Matching live check",
        "\n".join((
            f"- SC-001: best fit in the first three rows for {sc1['hits']}/{sc1['students']} students "
            f"(need {sc1['min_share']:.0%}): {verdict(sc1['passed'])}",
            f"- SC-007: {sc7['ai_shown']}/{sc7['matches']} matches show an AI sentence ({sc7['share']:.1%}, "
            f"need {sc7['min_share']:.0%}): {verdict(sc7['passed'])}; unsupported facts need the hand review below",
            f"- Calls: {summary['calls']} (expected up to {summary['expected_calls']}, cap {summary['max_calls']})",
            f"- Tokens: prompt {totals['prompt_tokens']}, completion {totals['completion_tokens']}, "
            f"reasoning {totals['reasoning_tokens']}; cost (USD) {totals['cost']}",
        )),
        "## Students",
        _table(("Student", "Best fit", "Best position", "In first 3", "Matches", "AI shown", "Calls", "Prompt tokens",
                "Completion tokens", "Reasoning tokens", "Cost (USD)", "Error"), [
            (s["student"], s["best"], s["best_position"], "yes" if s["best_in_first_rows"] else "no", s["matches"],
             s["ai_shown"], s["calls"], _total(u["prompt_tokens"] for u in s["usage"]),
             _total(u["completion_tokens"] for u in s["usage"]), _total(u["reasoning_tokens"] for u in s["usage"]),
             _total(u["cost"] for u in s["usage"]), s["error"]) for s in summary["students"]]),
        "## Shown AI sentences (hand review, SC-007)",
    ]
    for item in summary["sentences"]:
        evidence = item["evidence"] or {}
        quotes = "; ".join(f"{side}: {evidence[side].get('quote')!r}" for side in ("student", "opportunity")
                           if isinstance(evidence.get(side), dict))
        parts.append(f"- student {item['student']}, opportunity id {item['opportunity_id']} ({item['opportunity']}, "
                     f"{item['percent']} %): {item['sentence']!r}\n  - evidence: {quotes or '-'}")
    if not summary["sentences"]:
        parts.append("None shown.")
    return "\n\n".join(parts) + "\n"


def write_report(out: Path, summary: dict) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "check.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8", newline="\n")
    (out / "check.md").write_text(render_markdown(summary), encoding="utf-8", newline="\n")


async def check_students(students, run_one, transport: RecordingTransport) -> list[StudentResult]:
    """Run `run_one(student)` sequentially. Stops before a student once the cap is used up and a call could be needed."""
    results = []
    for student in students:
        before = transport.sent
        result = await run_one(student)
        result.calls = transport.records[before:]
        results.append(result)
        if transport.sent >= transport.max_calls and student is not students[-1]:
            break
    return results


# ---------------------------------------------------------------- dry run


def estimate(students=LIVE_STUDENTS, max_calls: int = DEFAULT_MAX_CALLS) -> dict:
    """Calls and a cost ceiling from the real prompt size; no network and no database."""
    assets = CompletionAssets.load()
    chosen = list(students)[:max_calls]
    sizes = []
    for student in chosen:
        payload, _ = _round_input(student)
        sizes.append(len(json.dumps(assets.build_request(payload), ensure_ascii=False)))
    prompt_tokens = sum(size // 3 for size in sizes)  # about 3 characters per token: deliberately high
    completion_tokens = ASSUMED_COMPLETION_TOKENS * len(chosen)
    cost = prompt_tokens * PRICE_PROMPT_PER_M / 1e6 + completion_tokens * PRICE_COMPLETION_PER_M / 1e6
    return {"calls": len(chosen), "skipped_by_cap": len(list(students)) - len(chosen), "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens, "cost_ceiling_usd": cost}


def render_estimate(info: dict, max_calls: int) -> str:
    text = [
        "DRY RUN: no network and no database.",
        f"Would make {info['calls']} OpenRouter calls (one per student, cap {max_calls}"
        + (f"; {info['skipped_by_cap']} students skipped by the cap" if info["skipped_by_cap"] else "") + ").",
        f"Estimated tokens: prompt about {info['prompt_tokens']}, completion up to {info['completion_tokens']}.",
        f"Estimated cost ceiling: ${info['cost_ceiling_usd']:.4f} "
        f"(route max_price {PRICE_PROMPT_PER_M}/{PRICE_COMPLETION_PER_M} USD per million tokens; real cost is lower).",
    ]
    return "\n".join(text)


# ---------------------------------------------------------------- live run


async def _profile_ids() -> dict[str, int]:
    from sqlalchemy import select

    from src.database import SessionMaker
    from src.profiles.models import StudentProfile
    from src.users.models import User

    async with SessionMaker() as db:
        rows = await db.execute(select(User.email, StudentProfile.id).join(StudentProfile, StudentProfile.user_id == User.id)
                                .where(User.email.in_([student.email for student in LIVE_STUDENTS])))
        return {email: profile_id for email, profile_id in rows}


async def run_live(*, api_key: str, max_calls: int, out: Path | None,
                   inner: httpx.AsyncBaseTransport | None = None) -> dict:
    from datetime import UTC, datetime

    from src.matching.reasons import ReasonService
    from src.matching.repository import read_matches

    profile_ids = await _profile_ids()
    missing = [student.email for student in LIVE_STUDENTS if student.email not in profile_ids]
    if missing:
        raise CheckRefused(f"The live set is not seeded ({len(missing)} students missing): run matching_seed --live-set.")
    transport = RecordingTransport(inner or httpx.AsyncHTTPTransport(), max_calls)
    service = ReasonService(api_key=api_key, transport=transport)

    async def run_one(student) -> StudentResult:
        result = StudentResult(student.slug.rsplit("-", 1)[1], student.email, student.best)
        profile_id = profile_ids[student.email]
        try:
            await service.read_and_admit(profile_id)  # what GET /api/student/matches does on open
            if service.tasks:
                await asyncio.gather(*tuple(service.tasks))
            snapshot = await read_matches(profile_id, datetime.now(UTC))
        except Exception as exc:  # report, never print provider text
            result.error = type(exc).__name__
            return result
        for position, pair in enumerate(snapshot.pairs, start=1):
            item = pair.opportunity
            sentence = item.match.reason
            stored = pair.stored_reason
            result.rows.append(Row(position, item.id, _OPP_BY_TITLE.get((item.title, item.company.name), "?"),
                                   item.match.percent, "ai" if sentence else "skills", sentence,
                                   stored.evidence if sentence and stored is not None else None))
        return result

    try:
        results = await check_students(list(LIVE_STUDENTS), run_one, transport)
    finally:
        await service.shutdown()
        from src.database import async_engine
        await async_engine.dispose()
    summary = summarize(results, max_calls=max_calls, expected_calls=len(LIVE_STUDENTS))
    if out is not None:
        write_report(out, summary)
    return summary


def render_summary(summary: dict) -> str:
    return render_markdown(summary).split("## Shown AI sentences")[0].rstrip()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Live check of matching on the seeded invented set (SC-001, SC-007).")
    parser.add_argument("--dry-run", action="store_true", help="no network, no database: calls and a cost ceiling")
    parser.add_argument("--max-calls", type=int, default=DEFAULT_MAX_CALLS, help="hard cap on OpenRouter requests")
    parser.add_argument("--out", type=Path, default=None, help="directory for check.json and check.md")
    args = parser.parse_args(argv)
    if args.max_calls < 1:
        parser.error("--max-calls must be at least 1")

    if args.dry_run:
        from src.scripts.matching_round import _RoundSettings

        reason = refusal(_RoundSettings().environment, None)
        if reason:
            print(reason, file=sys.stderr)
            return 2
        print(render_estimate(estimate(max_calls=args.max_calls), args.max_calls))
        return 0

    from src.config import settings

    reason = refusal(settings.environment, settings.database_url)
    if reason is None and not (settings.openrouter_api_key and settings.openrouter_api_key.get_secret_value()):
        reason = "Refusing to run: OPENROUTER_API_KEY is empty."
    if reason:
        print(reason, file=sys.stderr)
        return 2
    kwargs = {"loop_factory": lambda: asyncio.SelectorEventLoop(selectors.SelectSelector())} if sys.platform == "win32" else {}
    try:
        summary = asyncio.run(run_live(api_key=settings.openrouter_api_key.get_secret_value(), max_calls=args.max_calls,
                                       out=args.out), **kwargs)
    except CheckRefused as exc:
        print(exc, file=sys.stderr)
        return 1
    print(render_summary(summary))
    if args.out:
        print(f"\nReport written to {args.out} (check.json, check.md).")
    return 0 if summary["sc001"]["passed"] and summary["sc007"]["passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
