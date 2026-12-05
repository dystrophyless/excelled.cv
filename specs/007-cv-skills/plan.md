# Implementation Plan: CV Skills

**Branch**: `007-cv-skills` | **Date**: 2026-11-25 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/007-cv-skills/spec.md`

## Summary

A student starts an analysis of the stored PDF, which is sent to ScaleDown Extract; the skills found become suggestions that
enter the profile only after review on `/app/profile/skills`, where skills are also added and removed by hand. A new
`src/student_skills/` module owns skills, suggestions and analyses. CV uploads become PDF only; the database upgrade deletes
stored DOCX files. Decisions: [research.md](./research.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async; TanStack Query 5, Novio UI kit. New at runtime: `httpx` (was dev),
`pypdfium2`

**Storage**: PostgreSQL, 4 new tables, 1 new check ([data-model.md](./data-model.md)), through `create_tables`

**Testing**: pytest on `novio_test` (`tests/student_skills/`, changes in `tests/cv/`) with a stand-in AI client; Playwright + axe
`frontend/e2e/skills.spec.ts` (mocked API), one suite at a time in the foreground

**Target Platform**: Linux server, Windows for development; current browsers, 1440 and 390

**Project Type**: Web application

**Performance Goals**: an analysis ends within 180 s (raised from 60 s on 2026-12-04: ScaleDown latency); reading skills never loads CV content

**Constraints**: owner-only; nothing read from the CV is stored or logged; no database connection held during a call; the
key stays on the server; English UI

**Scale/Scope**: 1 new screen, 2 changed areas, 4 endpoints, 4 tables

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | Pass: the spec is approved |
| II. One design system | Pass: Detail (own profile) structure and Modal, kit components only; no new archetype (ui-spec approved 2026-11-28) |
| III. Owner approves design | Pass: `/speckit-design` follows this plan |
| IV. Every state designed | Pass: states listed below |
| V. Verify, then claim | Pass: [quickstart.md](./quickstart.md) |

Re-checked after Phase 1: no violations.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| S1 Skills section on My profile (changed) | `/app/profile` | Student | Detail (own profile) | `GET /student/skills` |
| S2 Skills: find, review, edit | `/app/profile/skills` | Student | Detail (own profile) structure | [skills-api.md](./contracts/skills-api.md) |
| S2a Leave with unsaved changes | dialog on S2 | Student | — | — |
| S2b Dismiss suggestions | dialog on S2 | Student | — | `DELETE …/suggestions` |
| S3 CV block, PDF only (changed 006 S1) | `/app/profile` | Student | Detail | existing |

S1 states: loading; load error with retry; none (with and without CV); skills (few, 30, long names); suggestions waiting.

S2 states: loading; load error; no CV and no skills; no CV with skills; CV and ready, with the notice beside the button; running
(also after a reload); suggestions to review; suggestions and existing skills together; nothing found; outcomes
`protected`, `unreadable`, `too_long`, `cv_changed`, `unavailable`, `failed`; daily limit; unavailable (no key); invalid input
(empty, duplicate, too long, limit of 30); more suggestions than free places; unsaved changes; saving; save failed; changed
elsewhere; dismiss confirm / failed; session ended.

S3 states: PDF-only hint; DOCX refused.

Design constraints: the approved two-column profile stays; suggestions and profile skills must be clearly different and nothing
looks saved before saving; correcting a suggestion means removing it and adding the right one; the notice is always visible
beside the button with the wording in the spec; no promises about
matching or employers; no levels,
scores, confidence or rankings; invented data only.

## Project Structure

### Documentation (this feature)

```text
specs/007-cv-skills/
├── spec.md  plan.md  research.md  data-model.md  quickstart.md
├── contracts/skills-api.md
├── ui-spec.md, design/    # /speckit-design
└── tasks.md               # /speckit-tasks
```

### Source Code (repository root)

```text
src/student_skills/{__init__,models,schemas,repository,router,analysis,scaledown,pdf_check,names}.py
tests/student_skills/fixtures/                             # sanitized service answers (research R1)
src/cv/{formats,models,repository,router,schemas}.py       # PDF only; suggestions deleted with the CV
src/config.py, src/main.py, src/models.py, src/scripts/create_tables.py, .env.example
tests/student_skills/, tests/cv/, tests/conftest.py
frontend/src/features/skills/{api,hooks,model,mocks}.ts
frontend/src/features/skills/SkillsPage.tsx
frontend/src/features/skills/views/                         # approved views
frontend/src/features/profiles/, frontend/src/features/cv/
frontend/src/prototypes/007-cv-skills.tsx
frontend/e2e/skills.spec.ts, frontend/e2e/{cv,profiles,opportunities}.spec.ts
frontend/e2e/support/{skills-api,cv-api,profiles-api}.ts
frontend/src/pages/styleguide/templates/form.tsx            # accepted formats sample
design-system/ia.md, README.md, CHANGELOG.md, specs/backlog.md, specs/006-cv (PDF-only note)
pyproject.toml, uv.lock, frontend/package.json, frontend/package-lock.json   # 0.8.0
```

**Structure Decision**: a separate `student_skills` module: skills have their own lifecycle and version; `src/skills/` stays the
shared list of known skills.
