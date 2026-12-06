# Implementation Plan: Opportunity Matching

**Branch**: `010-opportunity-matching` | **Date**: 2026-12-04 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/010-opportunity-matching/spec.md`

## Summary

Every student opportunity gets a match percent from 0 to 100, computed on each request from saved skill keys and the
fields the student looks for (FR-004), so it is the same on every screen and never stale. A new **Matches** page
(`/app/matches`, first in the student nav) lists the student's ten best active opportunities at 25 % or more, by percent,
as a ranked index with a reading pane (approved design, ui-spec round 7 B). For those matches an in-process background
worker asks the AI (OpenRouter, the pinned zero-retention route chosen in 008) for one sentence on why each fits, backed by
quotes; sentences are stored per pair with the versions they were written from and redone lazily when a version changes.
The AI decides nothing else: no levels, no order, no hiding. The catalogue cards and the details gain the percent; the
details also the skills split and the AI sentence. A new `src/matching/` module owns the score, the sentences and the
worker; `src/opportunities/` adds `match` to its answers. Decisions: [research.md](./research.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async, httpx (already a runtime dependency since 007); TanStack Query 5,
Novio UI kit. Nothing new.

**Storage**: PostgreSQL, 2 new tables (`match_reasons`, `match_runs`) through `create_tables`
([data-model.md](./data-model.md))

**Testing**: pytest on `novio_test` (`tests/matching/`, changes in `tests/opportunities/`) with a stand-in AI transport;
Playwright + axe `frontend/e2e/matching.spec.ts` (mocked API); a live script `src/scripts/matching_check.py` on the
invented set for SC-001, SC-006 and SC-007, run by the main session, never in CI

**Target Platform**: Linux server (one uvicorn process, `deploy/compose.yaml`), Windows for development; current
browsers at 1440 and 390

**Project Type**: Web application

**Performance Goals**: percents add no visible wait (one extra query for the student's skills, scores computed in Python
over at most one page, or over the active set sharing a skill for Matches): `GET /api/student/matches` p95 < 300 ms on
200 opportunities (SC-002); all ten AI sentences shown within 60 s of opening Matches (SC-006)

**Constraints**: owner-only data; no name, contacts, CV or account data sent to the AI (FR-015); no database connection
held during an AI call; key only on the server; English UI; Matches works with the AI off (SC-005)

**Scale/Scope**: 1 new page, 2 changed screens, 1 new endpoint, 2 changed endpoints, 2 tables; tens of students and
opportunities in the course project

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | ✅ spec rewritten after the approved design; this plan; tasks next |
| II. One design system | ✅ Matches uses the new Split view archetype (ranked index + reading pane, added to `design-system/templates.md` by the design-architect in round 3, reference `/styleguide/templates/split`); catalogue and details reuse 004's views; `MatchBars` is extracted from `MatchScore` |
| III. Owner approves design | ✅ approved 2026-12-05 (ui-spec §7) |
| IV. Every state designed, e2e-ready | ✅ states listed in UI Surface; `matching.spec.ts` covers matches, pane, sentence swap in place, back-restore, narrow dialog, empty, no-skills, error and axe |
| V. Verify, then claim | ✅ verifier runs build, lint, lint:css, pytest, e2e; design QA after implement |
| ia.md scope ("no cross-vacancy candidates view in MVP") | ✅ not touched here; it matters for 011 |

No violations. Re-checked after Phase 1: still none.

## UI Surface

| Screen | Route | Role | Archetype | API it needs |
|--------|-------|------|-----------|--------------|
| Matches (new): ranked index (bars + percent, title, company) and reading pane (company, title, facts, percent, skill lines, "Why it matches" strip, deadline, Open opportunity); < 1024 the pane is a dialog; states: loading, matches (sentences swap in place), no matches, no skills, error with Try again | `/app/matches` | Student | Split view | `GET /api/student/matches` |
| Opportunities (changed): percent in each card footer and a skills summary line; "Not enough data to match" when no skills | `/app/opportunities` | Student | Browse (004 S1) | `GET /api/student/opportunities` (adds `match`) |
| Opportunity details (changed): percent with caption, "Why it fits" when ready, Required / Nice split with counts, field line; back link "← Matches" when opened from Matches | `/app/opportunities/:id` | Student | Detail (004 S2) | `GET /api/student/opportunities/{id}` (adds `match`) |

Student nav: "Matches · Opportunities"; `/app/opportunities/:id` opened from Matches keeps "Matches" current.

## Project Structure

### Documentation (this feature)

```text
specs/010-opportunity-matching/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/matching-api.md
├── ui-spec.md           # /speckit-design
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── matching/
│   ├── __init__.py
│   ├── score.py            # pure: score(student facts, opportunity skills) -> Score | None (FR-003–007)
│   ├── facts.py            # loads a student's skill keys, fields and version markers; builds the AI input (FR-015)
│   ├── scrub.py            # removes contacts and the student's name from free text (research R10)
│   ├── models.py           # MatchReason, MatchRun
│   ├── repository.py       # sentences by pair, stale detection, matches query (R3)
│   ├── grounding.py        # one-sentence, quote and named-term check (research R6)
│   ├── openrouter.py       # route file, high reasoning, json_object and schema in prompt, deadline (research R4)
│   ├── reasons.py          # ReasonService: admit, run, check quotes, store, retry (FR-013–018)
│   ├── skill_sentence.py   # the skills-based sentence (R9)
│   ├── schemas.py          # MatchOut, MatchesOut (reason_text, sentences_pending)
│   ├── router.py           # GET /student/matches (runs are admitted lazily on read, R7)
│   └── assets/
│       ├── system-prompt.txt
│       ├── response-schema.json
│       └── openrouter-route.json
├── opportunities/          # repository/schemas add `match` to items and details
├── config.py               # openrouter_api_key (optional; empty = AI off); deploy/compose.yaml passes it through
├── main.py                 # app.state.match_reasons = ReasonService(); shutdown in lifespan
└── scripts/
    ├── create_tables.py    # 2 new tables
    ├── matching_seed.py    # invented quickstart and live sets (never in production)
    └── matching_check.py   # live check on the invented set

tests/matching/             # test_score.py, test_matches_api.py, test_reasons.py, test_grounding.py,
                            # test_skill_sentence.py, test_privacy.py, test_performance.py
tests/opportunities/        # match field in list and details

frontend/src/features/matches/
├── MatchesPage.tsx          # page wiring: ?selected=, focus restore, sentences swapped in place
├── api.ts, hooks.ts, model.ts  # useMatches: quiet re-read while sentences_pending, rows frozen (R8)
└── views/                   # approved MatchesView (prototype views, already built)
frontend/src/features/opportunities/  # `match` mapping in api/model; approved list and details views
frontend/src/app/            # route /app/matches, student nav "Matches · Opportunities"
frontend/e2e/matching.spec.ts
```

**Structure Decision**: Web application, the existing `src/` + `frontend/` layout; matching is its own backend module so
that 011 (HR candidates) reuses `score.py` and the worker pattern from the other side of the pair.

## Complexity Tracking

None.
