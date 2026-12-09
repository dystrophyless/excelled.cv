# Implementation Plan: Career Recommendations

**Branch**: `013-career-recommendations` | **Date**: 2026-12-09 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/013-career-recommendations/spec.md`

## Summary

The feature adds a new student page, **Career** (`/app/career`), approved in design v2 ([ui-spec.md](./ui-spec.md),
from [proposal-ux.md](./proposal-ux.md)).

**The flow** has two screens:
1. One question: "What kind of work would you enjoy?" The student picks up to 3 of 12 work kinds, or "Not sure yet".
   Tiles are prefilled only from the profile's "looking for" fields.
2. One answer: up to three directions in equal trays.

**The run**: one OpenRouter call (the pinned zero-retention DeepSeek route of 008/010, reasoning low) reads the masked
profile records and the saved answers. It picks from a fixed, versioned catalogue of 40 directions plus 3 any-stack
groups. It returns, for each direction:
- evidence marked picked, done or related;
- a "why" made of claim-typed clauses.

The server checks every quote, kind, clause and id, and drops what fails. A stack direction needs a marker in a
profile quote, otherwise it becomes its group. Zero directions is a valid result, and a direction without done
evidence is "Worth exploring".

**Refresh**: the result is stored with two fingerprints, answers and profile. The status line names what is old, with
Update (5 runs a day).

**Openings**: under each direction, up to three current open opportunities are computed on every load, using the 010
match percent. The opportunity must be in the direction's field and, for a direction with markers, carry a marker
among its **required** skills.

**Code**: a new `src/career/` module reuses 008's run lifecycle and masking, and 010's client, quote matching and
score. There is no skill minimum: a student profile is enough.

**Docs**: decisions are in [research.md](./research.md) and the catalogue is in [catalogue.md](./catalogue.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async, httpx; TanStack Query 5, Novio UI kit. Nothing new.

**Storage**: PostgreSQL, 3 new tables (`career_answers`, `career_results`, `career_runs`) through `create_tables`
([data-model.md](./data-model.md)); catalogue as a code asset

**Testing**: pytest `tests/career/` on `novio_test` schema `w013` with a stand-in AI transport; Playwright + axe
`frontend/e2e/career.spec.ts` (desktop; `@mobile` layout tests for the new page only); live round runner
`src/scripts/career_round.py` on invented profiles, run by the main session with the owner's consent, never in CI

**Target Platform**: Linux server (one uvicorn process), Windows for development; browsers at 1440 and 390

**Project Type**: Web application

**Performance Goals**: GET state p95 < 300 ms (openings: one query over active opportunities in at most 3 fields);
a run ends within 60 s in 95 % (SC-001), hard deadline 120 s (FR-006)

**Constraints**: owner-only data; FR-007 allowlist and masking; no DB connection held during the AI call; key only on
the server; English UI; the page works (answers, stored result, openings) with the AI key absent

**Scale/Scope**: 1 new page + nav item, 3 endpoints, 3 tables, 1 catalogue asset; tens of students in the course
project

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | ✅ spec after two review rounds and owner decisions; this plan; design next (after_plan hook) |
| II. One design system | ✅ Detail (own profile) with an equal tray row for ≤ 3 complete items. The design-system additions in ui-spec §6 ("You picked" marker, "Worth exploring" eyebrow, `heart` icon, aligned Tray stretch, templates.md line) are made in this PR |
| III. Owner approves design | ✅ ui-spec.md Approved 2026-12-09 (v2, after 5 rejected rounds and a design-critic PASS WITH NOTES) |
| IV. Every state designed, e2e-ready | ✅ states listed below; `career.spec.ts` covers each story, states and axe |
| V. Verify, then claim | ✅ verifier runs build, lint, lint:css, pytest, e2e; design QA after implement |
| ia.md scope | ✅ adds `/app/career` and the nav item "Career" (ia.md to be amended with the design); no messaging, no skill levels |

No violations. Re-checked after Phase 1: still none.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| Career (new). S1 asks the question: 12 tiles, Not sure yet, prefill, validation, cap announcement. S2 shows the result: 1–3 equal trays, each with name, eyebrow, summary, why, evidence (picked / done / related) and openings footer (rows with percent or none, See all link), plus the thin-profile prompt. Also: running; status tray (previous answers / profile / both, Update, updating, limit, failed, unavailable); S3 Change answers (Save answers at the limit); empty; no profile (Create profile); loading; load error | `/app/career`, `/app/career?answers=edit` | Student | Detail (own profile), equal tray row | `GET /api/student/career`, `PUT …/answers`, `POST …/runs` |
| Student nav (changed): "Matches · Opportunities · Career · Applications" | header | Student | App shell | — |
| Opportunity details (changed): 010 BackLink "← Career" carrying the direction and posting id; focus returns to the row | `/app/opportunities/:id` | Student | Detail (004) | — |

## Project Structure

### Documentation (this feature)

```text
specs/013-career-recommendations/
├── plan.md
├── research.md
├── catalogue.md          # catalogue v2 (directions, groups, kinds, looking-for map)
├── ui-spec.md, proposal-ux.md, design/screens/   # approved design v2
├── data-model.md
├── quickstart.md
├── contracts/career-api.md
├── research-products.md
├── archive/              # proposals r1–r2, rounds 1–5 ui-spec, quiz, screens (history)
├── checklists/requirements.md
└── tasks.md              # /speckit-tasks
```

### Source Code (repository root)

```text
src/career/
├── assets/ (catalogue.json, system-prompt.txt, response-schema.json, openrouter-route.json)
├── catalogue.py      # load + validate the asset (research R2)
├── inputs.py         # masked records, source map, fingerprints (R3)
├── answers.py        # save answers, prefill (R13)
├── grounding.py      # checks of the AI answer (R4)
├── openings.py       # opportunities under a direction (R7)
├── repository.py     # state snapshot, limit (R5, R6)
├── service.py        # admit / claim / finish (R5)
├── models.py, schemas.py, router.py
src/models.py, src/main.py          # register models, service, router
src/scripts/career_round.py, career_profiles.py   # live rounds (R9)
tests/career/
frontend/src/features/career/       # api, hooks, model, views (from the approved career-v2 prototype), CareerPage
frontend/src/app/router.tsx, app/layouts/layouts.tsx   # route + nav
frontend/src/prototypes/013-career-v2.tsx   # approved prototype; round 1–5 prototype removed
design-system/ (patterns.md, templates.md, icons)   # ui-spec §6 additions
frontend/e2e/career.spec.ts
design-system/ia.md                  # Career route and nav
```

**Structure Decision**: web application, existing `src/` + `frontend/` layout; one new backend module and one new
frontend feature folder.

## Complexity Tracking

None.
