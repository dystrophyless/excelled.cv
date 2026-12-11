# Implementation Plan: Work experience in the student profile

**Branch**: `015-work-experience` | **Date**: 2026-12-10 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/015-work-experience/spec.md`

## Summary

Add an optional "Work experience" section (0–10 entries: role, organisation, kind, start month, end month or present,
description) to the student profile, stored in a new child table and saved through the existing whole-profile PUT
(a missing key leaves entries untouched, so an old SPA cannot delete them). Entries have one canonical date order used
by My profile, profile editing, employer views (Candidates 011, Applicants 012) and every AI reader. Profile Analysis
(008) reads experience as equal evidence, can target experience descriptions with recommendations and guided steps,
and counts an entry towards its "one project" readiness rule; its prompt replaces the "no Experience section" rule
with one that never asks for experience or treats its absence as a gap. Career recommendations (013) and match reasons
(010, the student's own reasons; 011 shows employers no AI reason) receive experience as citable records. The user data and freshness keys of profiles without experience stay identical, so
the release makes no saved AI result out of date.

## Technical Context

**Language/Version**: Python 3.13 (backend), TypeScript strict / React 19 (frontend)

**Primary Dependencies**: FastAPI, SQLAlchemy (async, psycopg), Pydantic v2; Vite, React Router, TanStack Query,
CSS Modules + design tokens; OpenRouter (008/010/013 AI calls, existing routes)

**Storage**: PostgreSQL; new table `student_experiences` + enum `experience_kind` via `create_tables` (create_all)

**Testing**: pytest (schema `w015` of `novio_test`, PowerShell wrapper for agents), Playwright + axe (`--project=desktop`
during work; `@mobile` layout tests for changed screens once before the PR)

**Target Platform**: Linux server (Docker) + SPA

**Project Type**: Web application (`src/` backend, `frontend/` SPA)

**Performance Goals**: No new requests: experience rides on the existing profile, candidate and applicant responses
(`selectin` load, ≤10 rows). AI request size grows by ≤10 × 1.7 KB.

**Constraints**: No change to fingerprints of profiles without experience (SC-004); prompt/schema changes by Sol with a
prompt-critic round before each; every paid AI call approved by the owner with count and cost; invented data only.

**Scale/Scope**: 1 table, ~15 backend files, 3 prompts + 3 response schemas, ~6 frontend screens touched.

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | PASS — spec with owner clarifications; plan → design → tasks follow. No ia.md scope rule touched. |
| II. One design system | PASS (planned) — section built from Detail (own profile) / Form / Detail (employer) archetypes and the existing kit; any new piece (month picker) is checked against the kit in /speckit-design first. |
| III. Owner approves design | PASS (planned) — /speckit-design runs next (after_plan hook). |
| IV. Every state designed, e2e-ready | PASS (planned) — empty / filled / 10-limit / validation / save-conflict states in the ui-spec; one e2e path per story + axe per new state. |
| V. Verify, then claim | PASS (planned) — one verifier full run before the PR; design QA. |

Re-check after Phase 1: no violations; no Complexity Tracking entries.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| My profile — Work experience section (filled, empty) | /app/profile | Student | Detail (own profile) | GET /api/student/profile |
| Edit profile — Work experience editor (add/edit/remove, month pickers, "present", limit, field errors) | /app/profile/edit | Student | Form | GET/PUT /api/student/profile |
| Profile Analysis — readiness copy ("a project or work experience"), cards with section "experience", apply to an experience description | /app/profile/analysis | Student | existing 008 page | /api/student/profile-analysis |
| Career — evidence label for an experience source | /app/career | Student | existing 013 page | /api/student/career |
| Candidate detail — Work experience section (hidden when empty) | /company/vacancies/:id/candidates/:profileId | Employer | Detail (employer) | GET candidate |
| Applicant detail — Work experience section (hidden when empty) | /company/vacancies/:id/applicants/:applicationId | Employer | Detail (employer) | GET applicant |

Onboarding (/onboarding) is unchanged (FR-005).

## Project Structure

### Documentation (this feature)

```text
specs/015-work-experience/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md
├── contracts/profile-api.md, contracts/ai-inputs.md
├── ui-spec.md, design/            # /speckit-design
├── ai-check.md                    # live AI runs (SC-002, SC-003)
└── tasks.md                       # /speckit-tasks
```

### Source Code

```text
src/
├── catalog/enums.py               # ExperienceKind, EXPERIENCE_KIND_LABELS, experience_kind_enum
├── profiles/models.py             # StudentExperience, StudentProfile.experiences, canonical order
├── profiles/schemas.py            # ExperienceIn/Out, month parsing, field-located validation
├── profiles/repository.py         # create / replace-or-keep / to_out
├── candidates/profile_fields.py   # experiences in the employer projection
├── candidates/schemas.py, applications/schemas.py
├── profile_analysis/inputs.py     # ExperienceInput, payload key only when non-empty, period text
├── profile_analysis/repository.py # readiness counts experience; experiences_count in state
├── profile_analysis/schemas.py, advisor.py, refinement.py   # section "experience", experience text paths
├── profile_analysis/assets/system-prompt.txt, response-schema.json   (Sol)
├── career/inputs.py, grounding.py, assets/system-prompt.txt, response-schema.json   (Sol)
├── matching/facts.py, grounding.py, assets/system-prompt.txt, response-schema.json  (Sol)
└── scripts/create_tables.py       # already imports src.profiles.models; no upgrade function needed

frontend/src/features/
├── profiles/ (model.ts, form.ts, edit.ts, api.ts, views/StudentProfileView.tsx, StudentProfileEditView.tsx, parts)
├── candidates/ (model.ts, views/CandidateView.tsx), applicants/ (api.ts + view)
├── profile-analysis/ (model.ts sections/anchors, path → editor mapping, readiness copy)
└── career/ (evidence label for "experience")

tests/
├── profiles/test_experience.py              # validation, order, keep-on-absent, version, 10 limit
├── candidates/, applications/               # projection includes experiences
├── profile_analysis/                        # pinned fingerprint without experience, payload with it, readiness
└── career/, matching/                       # records, grounding, pinned fp
frontend/e2e/ — one path per story + axe per new state
```

**Structure Decision**: Existing web layout; the feature extends `profiles` and the three AI modules in place.

## Delivery order

1. Backend storage + profile API + employer projection (Stories 1–2) — `implementer`; the DB upgrade task is `(sol)`.
2. UI from the approved ui-spec — `ui-builder`.
3. AI inputs and grounding (code) — `implementer`; prompts and schemas — Sol, each round preceded by `prompt-critic`;
   live checks on invented profiles after the owner approves count and cost; results in `ai-check.md`.
4. Code review (`code-reviewer`), design QA, one full `verifier` run, docs + version 0.15.0 (`docs-sync`).

## Complexity Tracking

None.
