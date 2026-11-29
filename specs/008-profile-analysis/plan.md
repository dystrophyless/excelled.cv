# Implementation Plan: Profile Analysis

**Branch**: `008-profile-analysis` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/008-profile-analysis/spec.md`

## Summary

A student with at least 5 saved skills starts an analysis of their profile. The server builds a compact input (studies,
fields, skills, projects, languages, About, and skill demand of visible vacancies), sends it to ScaleDown `toolcall` for the
text and to ScaleDown Decisions for one readiness score per field, validates the answer and keeps the latest result with a
fingerprint of the data it came from. The analysis is shown on My profile and on `/app/profile/analysis`, marked out of date
when the analysed data changes. A new `src/profile_analysis/` module follows the run lifecycle of 007. Decisions:
[research.md](./research.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async, httpx; TanStack Query 5, Novio UI kit. Nothing new.

**Storage**: PostgreSQL, 2 new tables ([data-model.md](./data-model.md)), through `create_tables`

**Testing**: pytest on `novio_test` (`tests/profile_analysis/`) with `httpx.MockTransport` for both services; Playwright + axe
`frontend/e2e/profile-analysis.spec.ts` (mocked API), one suite at a time in the foreground

**Target Platform**: Linux server, Windows for development; current browsers, 1440 and 390

**Project Type**: Web application

**Performance Goals**: an analysis ends within 60 s (about 4 s observed); reading the state makes no AI call

**Constraints**: owner-only; only FR-005 data leaves the server; the raw answer is never stored or logged; no database
connection held during a call; the key stays on the server; English UI; output shown as plain text

**Scale/Scope**: 1 new screen, 1 changed area, 2 endpoints, 2 tables

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | Pass: the spec's decisions are the owner's (Clarifications, 2026-11-29) |
| II. One design system | Pass: Detail (own profile) structure, kit components only; scores as kit progress/meter if one exists, otherwise a new pattern goes to design-architect |
| III. Owner approves design | Pass: `/speckit-design` follows this plan |
| IV. Every state designed | Pass: states listed below |
| V. Verify, then claim | Pass: [quickstart.md](./quickstart.md), SC-002 measured with the real service |

Re-checked after Phase 1: no violations.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| S1 Profile analysis section on My profile (new section) | `/app/profile` | Student | Detail (own profile) | `GET /student/profile-analysis` |
| S2 Profile analysis | `/app/profile/analysis` | Student | Detail (own profile) structure, like `/app/profile/skills` | [profile-analysis-api.md](./contracts/profile-analysis-api.md) |

S1 states: loading; load error with retry; incomplete (fewer than 5 skills, with the count and a link to Skills); ready, no
analysis yet; running; analysis (summary and scores, link to the full page); out of date; unavailable with and without an
analysis.

S2 states: loading; load error; incomplete; ready with the notice beside the button; running (also after a reload); analysis
(summary, 3–5 strengths, 3–5 areas with skill/profile kind, scores per field, date, AI note); analysis without scores (no
fields, with the hint to choose fields); out of date with Update; running an update over an old analysis; failed (with and
without an earlier analysis); daily limit (with and without an analysis); unavailable (no key); busy; session ended; long
texts at their limits.

Design constraints: the approved two-column profile stays; the notice is always visible beside the start and update actions;
the result says it was written by AI and may be inaccurate; nothing promises matching, recommendations or employer access;
scores are labelled as readiness for a field, never as a grade of the student; plain text only; invented data only.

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
src/main.py, src/models.py, src/scripts/create_tables.py
tests/profile_analysis/, tests/conftest.py
frontend/src/features/profile-analysis/{api,hooks,model,mocks}.ts
frontend/src/features/profile-analysis/ProfileAnalysisPage.tsx
frontend/src/features/profile-analysis/views/     # approved views
frontend/src/features/profiles/            # S1 section; profile save invalidates the analysis query
frontend/src/features/skills/              # skills save invalidates the analysis query
frontend/src/app/router.tsx
frontend/src/prototypes/008-profile-analysis.tsx
frontend/e2e/profile-analysis.spec.ts, frontend/e2e/support/profile-analysis-api.ts, frontend/e2e/{profiles,skills}.spec.ts
design-system/ia.md, README.md, CHANGELOG.md, specs/backlog.md
pyproject.toml, uv.lock, frontend/package.json, frontend/package-lock.json   # 0.9.0
```

**Structure Decision**: a separate `profile_analysis` module with its own service on `app.state`; it reads profiles, skills
and vacancies through their tables and changes none of them.
