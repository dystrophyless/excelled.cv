# Implementation Plan: Profile Analysis

> **2026-12-04:** the section "Revision 2026-12-04" at the end is current. Where earlier text differs (NeuralDeep or
> ScaleDown for analysis, fallback, 60 s, capacity 4, demand and position types, the old result fields, comparison
> endpoints, the old 503 text, old manual rows and commands), it is historical.

**Branch**: `008-profile-analysis` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-profile-analysis/spec.md`

## Summary

A student with at least 5 saved skills gets AI feedback on their profile. The server builds a compact input (studies,
fields, skills, projects, languages, About, and skill demand of visible vacancies), sends it to NeuralDeep Hub (ScaleDown `toolcall` only if no NeuralDeep key is configured),
validates and filters the answer and keeps the latest result with a fingerprint of the data it came from. The result has,
per field looked for, what the profile shows and what it is missing; 1–5 steps, each leading to an Edit profile section or
one skill in Skills and back; and 1–5 strengths. Steps can be hidden. The first analysis starts when the student opens it
from My profile; updates are manual, and the analysis is marked out of date when the analysed data changes. A new
`src/profile_analysis/` module follows the run lifecycle of 007. Decisions: [research.md](./research.md); approved design:
[ui-spec.md](./ui-spec.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async, httpx; TanStack Query 5, Novio UI kit. Nothing new.

**Storage**: PostgreSQL, 2 new tables ([data-model.md](./data-model.md)), through `create_tables`

**Testing**: pytest on `novio_test` (`tests/profile_analysis/`) with `httpx.MockTransport` for the AI service; Playwright + axe
`frontend/e2e/profile-analysis.spec.ts` (mocked API), one suite at a time in the foreground

**Target Platform**: Linux server, Windows for development; current browsers, 1440 and 390

**Project Type**: Web application

**Performance Goals**: an analysis ends within 60 s; reading the state makes no AI call

**Constraints**: owner-only; only FR-005 data leaves the server; the raw answer is never stored or logged; no database
connection held during a call; the key stays on the server; English UI; output shown as plain text

**Scale/Scope**: 1 new screen, 3 changed screens (My profile, Edit profile, Skills), 3 endpoints, 1 changed endpoint, 2 tables

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | Pass: the spec's decisions are the owner's (Clarifications, 2026-11-29) |
| II. One design system | Pass: Detail (own profile) structure, kit components only; the result layout is `design-system/patterns.md` § 17, added by design-architect |
| III. Owner approves design | Pass: ui-spec Approved 2026-11-30 |
| IV. Every state designed | Pass: states listed below |
| V. Verify, then claim | Pass: [quickstart.md](./quickstart.md), SC-002 measured with the real service |

Re-checked after Phase 1: no violations.

## UI Surface

| Screen | Route | Role | Archetype | API it needs |
|--------|-------|------|-----------|--------------|
| S1 Profile analysis entry on My profile (button beside Edit profile, "Profile changed" tag) | `/app/profile` | Student | Detail (own profile) | `GET /student/profile-analysis` |
| S2 Profile analysis | `/app/profile/analysis` | Student | Detail (own profile), patterns § 17 | [profile-analysis-api.md](./contracts/profile-analysis-api.md) |
| Edit profile from a step (003, changed) | `/app/profile/edit?back=…#section` | Student | Form | existing profile API |
| Skills from a step (007, changed) | `/app/profile/skills?add=…&back=…` | Student | Detail (own profile) | skills API + `keep_suggestions` |

States, copy, focus and test hooks: [ui-spec.md](./ui-spec.md) (27 states of S2, S1 variants). The 007 Skills aside density
change approved with this design (no CV file line, compact waiting, one action row, more room for suggestions) is part of
this feature; it breaks 7 assertions in `frontend/e2e/skills.spec.ts` that must be updated.

Design constraints: the approved two-column profile stays; no consent notice; the tray label "AI feedback on your profile"
is the only AI marker; every line must change what the student does; nothing promises matching, recommendations or employer
access; no scores or grades; plain text only; invented data only.

## Project Structure

### Documentation (this feature)

```text
specs/008-profile-analysis/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/profile-analysis-api.md
├── ui-spec.md, design/    # /speckit-design
└── tasks.md               # /speckit-tasks
```

### Source Code (repository root)

```text
src/profile_analysis/{__init__,models,schemas,repository,router,service,inputs,client,answer}.py
src/scaledown_http.py                      # bounded reader moved from src/student_skills/scaledown.py (research R1)
src/student_skills/scaledown.py            # imports the shared reader; behaviour unchanged
src/student_skills/{schemas,router,repository}.py   # PUT keep_suggestions (research R12)
src/main.py, src/models.py, src/scripts/create_tables.py
src/scripts/profile_analysis_check.py          # SC-002 run with the owner's key (manual)
tests/profile_analysis/ (fixtures/sc002_profiles.json: 6 invented profiles), tests/conftest.py
frontend/src/features/profile-analysis/{api,hooks,model,mocks}.ts
frontend/src/features/profile-analysis/ProfileAnalysisPage.tsx
frontend/src/features/profile-analysis/views/     # approved views
frontend/src/features/profiles/            # S1 entry; Edit profile ?back= / ?edited=; profile save invalidates the analysis query
frontend/src/features/skills/              # ?add= / ?back=, keep_suggestions, aside density; save invalidates the analysis query
frontend/src/app/router.tsx
frontend/src/prototypes/008-profile-analysis.tsx
frontend/e2e/profile-analysis.spec.ts, frontend/e2e/support/profile-analysis-api.ts, frontend/e2e/{profiles,skills}.spec.ts
design-system/ia.md, README.md, CHANGELOG.md, specs/backlog.md
pyproject.toml, uv.lock, frontend/package.json, frontend/package-lock.json   # 0.9.0
```

**Structure Decision**: a separate `profile_analysis` module with its own service on `app.state`; it reads profiles, skills
and vacancies through their tables and changes none of them; the only change outside it is the opt-in
`keep_suggestions` of the skills PUT.

## Revision 2026-12-04: production on OpenRouter

Spec Clarifications "Session 2026-12-04", research R16–R19, data-model and contract revisions of the same date.

- **Summary**: the advisor analysis (quotes, priorities, templates, rewrites, AI questions) replaces the NeuralDeep /
  ScaleDown analysis inside the existing run lifecycle; one model on OpenRouter; wording requests (US4, ui-spec S3) on the
  stored analysis with their own limit.
- **Technical context**: tables `profile_analyses` (+ `format`), `profile_analysis_runs`, `profile_refinement_calls`;
  analysis deadline 330 s, wording 120 s; capacity 8; endpoints GET `/`, POST `/runs`, PUT `/hidden`, POST `/refinements`.
- **Structure**: `src/profile_analysis/assets/` (prompt, schemas, route) + `assets.py`; `advisor.py` (models and
  normalisation, from `comparison.py`); `openrouter.py` (replaces `client.py`); `refinement.py` on PostgreSQL. Removed:
  `client.py`, `answer.py`, `comparison.py`, `comparison_history.py`, the comparison endpoints and settings
  (`profile_analysis_compare`, `neuraldeep_*`); frontend `ModelComparison.tsx`, `ComparisonRefinement.tsx`, the
  `LOCAL_MODEL_COMPARISON` gate. Kept: `scaledown_api_key` (CV skills, 007).
- **Deploy**: `OPENROUTER_API_KEY` in `deploy/compose.yaml`, SSM parameter `/novio/production/openrouter-api-key` with
  read permission and runtime env in `deploy/aws.yaml`.
- **Routing/privacy**: Owner decision 2026-12-05 after Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR and data collection denied.
  The image bundles the endpoint order and price caps; this is not a regional residency guarantee. Data sent shrinks
  (no position types, no demand); answers are masked and never stored or logged.
