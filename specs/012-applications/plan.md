# Implementation Plan: Applications

**Branch**: `012-applications` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/012-applications/spec.md`

## Summary

Students apply to an open opportunity with a copy of their CV and an optional note, follow their applications in a new
Applications page and can withdraw (with Undo). Employers work an applicants pipeline on each vacancy page (Applicants
above Candidates): stage counts, applicant pages with the sent CV, stage changes with interview details and
optimistic locking. Interview / Offer / Hired / Not selected changes queue an email in the same transaction, sent by a retrying sender loop. A vacancy that
has no applications can be deleted in any status. A new `src/applications/` module; decisions in
[research.md](./research.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async; existing Resend emailer; TanStack Query 5; Novio UI kit. Nothing
new.

**Storage**: PostgreSQL; three new tables (applications, sent CVs, email outbox) and one enum through `create_tables` ([data-model.md](./data-model.md)).

**Testing**: pytest on `novio_test` (`tests/applications/`, changes in `tests/vacancies/`, `tests/candidates/`,
`tests/opportunities/`); Playwright + axe `frontend/e2e/applications.spec.ts`, `applicants.spec.ts` (mocked API) and additions to
`company-vacancies.spec.ts` and `opportunities.spec.ts`

**Target Platform**: Linux server (`deploy/compose.yaml`), Windows for development; current browsers at 1440 and 390

**Project Type**: Web application

**Performance Goals**: applicants summary + first page + applicant page p95 < 300 ms with 500 applicants (SC-005)

**Constraints**: one live application per student and vacancy, enforced by the database (SC-006); access re-checked per
request with one "not available" answer (FR-013); stale stage changes refused (FR-011); email never blocks a change
(FR-016); no-store and no logging of notes, contacts or cursors (FR-017); English UI; no AI

**Scale/Scope**: student: Apply dialog, Applications page (4 tabs), status on catalogue card and details, nav item;
employer: Applicants section, applicant page, stage-change and interview dialog, Delete in every status; 4 student
endpoints + 3 changed read models (catalogue, details, Matches), 5 employer endpoints, 1 changed delete; 3 tables;
an in-process email sender loop with retries (R6)

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | ✅ spec with owner answers (2026-12-07/08); this plan; design and tasks next |
| II. One design system | ✅ Applications = **Tracker** (`/app/applications` in ia.md); applicant page = **Detail (employer)** with status actions (its original use); Apply = kit Modal; Applicants section in the vacancy page as ia.md's Tracker for `/company/vacancies/:id`; `StatusTag` reused ("Not selected" neutral) — the ui-designer confirms or escalates |
| III. Owner approves design | ⏳ `/speckit-design` next (after_plan hook) |
| IV. Every state designed, e2e-ready | ✅ states listed in the UI Surface; e2e for apply, tabs, withdraw/Undo, pipeline, stale change, access, delete |
| V. Verify, then claim | ✅ verifier: build, lint, lint:css, pytest, e2e; design QA after implement |
| ia.md vacancy lifecycle: "Draft can be deleted; Open / Paused / Closed cannot" | ⚠️ changed by the owner (2026-12-08): any status without applications can be deleted; ia.md is updated in the tasks |
| ia.md flow 4 route `/company/candidates/:id` | ⚠️ applicant route becomes `/company/vacancies/:id/applicants/:applicationId` (an applicant exists only within one vacancy, as 011's candidates); ia.md updated in the tasks |

No unjustified violations. Re-checked after Phase 1: still none.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| Apply dialog (new): CV row with View, note with counter, Send / Cancel; states: ready, no CV, sending, send fails (note kept), not accepting, already applied | on `/app/opportunities/:id` | Student | Modal | `POST …/opportunities/{id}/application`, `GET /api/student/cv` |
| Opportunity details (changed): Apply → "Applied on …" + status; Apply again after withdrawal | `/app/opportunities/:id` | Student | Detail | details read model `application` |
| Catalogue / Matches card (changed): status tag in the footer corner | `/app/opportunities`, `/app/matches` | Student | Browse / Split view | list read models `application` |
| Applications (new): tabs Active / Interviews / Offers / Closed, rows with status, dates, interview details, vacancy state, note; withdraw with confirm + Undo toast; empty states; loading; error | `/app/applications` | Student | Tracker | `GET /api/student/applications`, withdraw, undo |
| Vacancy page (changed): Applicants section above Candidates — stage counts, stage list: first 5, then 20 per Show more; every vacancy status; Delete in "⋯" only without applications | `/company/vacancies/:id` | Employer | Tracker within the vacancy page | summary, list, `DELETE /api/company/vacancies/{id}` |
| Applicant (new): profile, match, note, contacts with email, Download CV (sent copy), stage actions, interview dialog (date, time, link/place, note), stale-change and not-available states; Withdrawn reduced view | `/company/vacancies/:id/applicants/:applicationId` | Employer | Detail (employer) | applicant, cv, stage |
| Vacancies list (changed): Delete in every status's "⋯" when no applications | `/company/vacancies` | Employer | Browse | vacancy read model `has_applications` |

## Project Structure

### Documentation (this feature)

```text
specs/012-applications/
├── plan.md, research.md, data-model.md, quickstart.md
├── contracts/applications-api.md
├── checklists/requirements.md
├── ui-spec.md           # /speckit-design
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── applications/
│   ├── models.py          # Application, ApplicationCv, ApplicationStage (R1, R2)
│   ├── repository.py      # apply (CV copy), student list, withdraw/undo, pipeline reads, stage change (R3–R8)
│   ├── outbox.py          # email outbox: queue in the change's transaction, sender loop with retries (R6)
│   ├── schemas.py
│   ├── student_router.py  # /api/student/opportunities/{id}/application, /api/student/applications…
│   └── employer_router.py # /api/company/vacancies/{id}/applicants… (002 guard, one snapshot)
├── candidates/repository.py   # exclude live applicants (R9)
├── opportunities/read_model.py # `application` on list and details (R7)
├── matching/                   # Matches skips deleted vacancies (R13)
├── vacancies/router.py         # delete rule: no applications (R13); read model has_applications
├── main.py                     # routers, _is_private, access-log filter (R10)
└── scripts/create_tables.py, matching_seed.py (--applications)

tests/applications/   # test_apply, test_student_list, test_withdraw, test_pipeline, test_stage, test_access, test_cv,
                      # test_emails, test_races, test_headers_logs, test_performance
tests/vacancies/      # delete rule and race

frontend/src/features/applications/   # Applications page, Apply dialog, hooks, api, views
frontend/src/features/applicants/     # Applicants section, applicant page, stage + interview dialog
frontend/src/features/opportunities/  # Apply entry and status on card / details
frontend/src/features/company-vacancies/ # section placement, Delete rule
frontend/src/app/router.tsx, layouts.tsx  # routes, student nav "Applications"
frontend/e2e/applications.spec.ts
```

**Structure Decision**: Web application, existing layout. Applications are their own backend module (both roles'
routers) depending on `src/vacancies/rules.py`, `src/matching/score.py`, the CV store and the emailer. The applicant
page is read application-first; it shares only 011's profile-field mapping and the 010 score, never 011's eligibility
query.

## Complexity Tracking

None.
