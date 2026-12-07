# Implementation Plan: Recommended Candidates

**Branch**: `011-candidate-matching` | **Date**: 2026-12-07 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/011-candidate-matching/spec.md`

## Summary

An employer sees, for each of their **open** opportunities, every student who matches it at 25 % or more, ranked by
010's match percent (same formula, same number as the student sees), 20 at a time. Opening a candidate shows the full
profile, the match split for that opportunity, the contacts with the sign-in email, and the CV download. Access is
re-checked on every request: only through the employer's own open opportunity that the student currently matches, and
only while the student is visible. Students get a visibility setting (visible by default, also for existing students),
explained on their profile and in onboarding. No AI, nothing stored but the setting. A new `src/candidates/` module
reuses `src/matching/score.py`; decisions in [research.md](./research.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async; TanStack Query 5 (`useInfiniteQuery` for "Show more"), Novio UI
kit. Nothing new.

**Storage**: PostgreSQL; three columns on `student_profiles` through `create_tables` ([data-model.md](./data-model.md)).
No new table.

**Testing**: pytest on `novio_test` (`tests/candidates/`, changes in `tests/profiles/`); Playwright + axe
`frontend/e2e/candidates.spec.ts` (mocked API) and additions to `profiles.spec.ts` for the setting

**Target Platform**: Linux server (`deploy/compose.yaml`), Windows for development; current browsers at 1440 and 390

**Project Type**: Web application

**Performance Goals**: first candidates page and a candidate page p95 < 300 ms with 500 eligible students (SC-004)

**Constraints**: access re-checked per request, one "not available" answer for every refusal (FR-017); no candidate
data cached or sent outside (FR-019, FR-020); the setting must not bump the profile `version` (010 AI markers, edit
form lock); English UI

**Scale/Scope**: 2 new employer screens, 1 changed employer screen (vacancy page), 2 changed student screens and 1
notice, 3 new employer endpoints, 2 new and 2 changed student endpoints (profile GET / POST / PUT payload, POST body),
3 columns

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | ✅ spec with owner answers (2026-12-07); this plan; design and tasks next |
| II. One design system | ✅ candidate page uses the existing **Detail (employer)** archetype (`/styleguide/templates/candidate`); the list is proposed as a ranked list in the vacancy context (Browse / Tracker list) — the ui-designer confirms the archetype or escalates; `MatchBars`, `MatchPercent`, `MatchBreakdown` reused with "candidate" copy (ia.md: "Same component, different copy") |
| III. Owner approves design | ⏳ `/speckit-design` next (after_plan hook) |
| IV. Every state designed, e2e-ready | ✅ states in the UI Surface; `candidates.spec.ts` covers list, Show more, back-restore, candidate page, not available, not open, no candidates, not enough data, error, axe; `profiles.spec.ts` the setting |
| V. Verify, then claim | ✅ verifier runs build, lint, lint:css, pytest, e2e; design QA after implement |
| ia.md scope: "no cross-vacancy candidates view in MVP" | ✅ candidates exist only inside one opportunity; no search, no global list |
| ia.md: `/company/candidates/:id` route; CV owner-only | ⚠️ route changed to `/company/vacancies/:id/candidates` and `/:profileId` (a candidate exists only relative to one opportunity, research R5); the CV is readable by a matching employer through its own route, an exception for 011 — 006's owner-only routes stay as they are. ia.md and templates.md are updated in the tasks (designer's §5 list) |

No violations. Re-checked after Phase 1: still none.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| Candidates (new): ranked list of matching students — name, studies, city, bars + percent, "x of y required skills"; "Show more"; states: loading, candidates, no candidates, not enough data, not open (draft / paused / closed notes), error | `/company/vacancies/:id/candidates` | Employer | Browse (ranked list) in the vacancy context — designer to confirm | `GET /api/company/vacancies/{id}/candidates` |
| Candidate (new): profile, match for this opportunity (percent, Required / Nice split, field line, caption), contacts with email as links, Download CV / "No CV uploaded"; "← Candidates" back; state "This candidate is not available"; loading; error | `/company/vacancies/:id/candidates/:profileId` | Employer | Detail (employer) `/styleguide/templates/candidate` | `GET …/candidates/{profile_id}`, `GET …/candidates/{profile_id}/cv` |
| Vacancy page (changed): "Candidates" section below "Applicants" — top three rows and "See all N", open vacancies only (approved 1b) | `/company/vacancies/:id` | Employer | existing | `GET /api/company/vacancies/{id}/candidates?limit=3` |
| Student profile (changed): "Visible to employers" block — what employers see, current state, one-action toggle, "Hidden from employers" state | `/app/profile` | Student | Detail (own profile) | `GET /api/student/profile`, `PUT /api/student/profile/visibility` |
| Student onboarding (changed): one line about visibility on the last step, before the profile is created | `/onboarding` | Student | Wizard | `POST /api/student/profile` (sets told) |
| Visibility notice (new, approved 1a): one-time kit Modal for students from before 011 — "OK" / "Hide from employers"; Esc / X record nothing; saving, save-fails | any student page after sign-in | Student | Modal | `GET /api/student/profile` (`visibility_notice`), `PUT /api/student/profile/visibility` |

## Project Structure

### Documentation (this feature)

```text
specs/011-candidate-matching/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/candidates-api.md
├── checklists/requirements.md
├── ui-spec.md           # /speckit-design
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── candidates/
│   ├── __init__.py
│   ├── repository.py       # candidates query (R2), ranking, keyset page (R3), candidate_access (R5), CV row
│   ├── cursor.py           # signed cursor: encode / verify (research R3)
│   ├── schemas.py          # CandidateItem, CandidatesOut, CandidateOut (explicit fields, R8)
│   └── router.py           # 3 employer routes under /company/vacancies/{id}/candidates (002's vacancy_db guard, no-store)
├── matching/score.py       # reused unchanged
├── profiles/               # models: 3 columns; schemas: StudentProfileOut + visibility fields; router: PUT /student/profile/visibility; POST sets told; repository: atomic update without version / updated_at bump
├── main.py                 # include candidates router
└── scripts/
    ├── create_tables.py    # ADD COLUMN IF NOT EXISTS ×2
    └── matching_seed.py    # extended with the realistic candidates set (R11)

tests/candidates/           # test_cursor.py, test_repository.py, test_candidates_api.py, test_access.py, test_cv.py, test_headers_logs.py, test_performance.py
tests/profiles/             # test_visibility.py (fields, POST flag, PUT, notice, races)

frontend/src/features/candidates/
├── CandidatesPage.tsx, CandidatePage.tsx
├── api.ts, hooks.ts, model.ts   # useInfiniteQuery, scroll / loaded pages restored on Back (FR-007)
└── views/                       # approved views from /speckit-design
frontend/src/features/company-vacancies/   # vacancy page entry to the candidates
frontend/src/features/profiles/            # visibility block on the profile, onboarding line, one-time notice in the student layout
frontend/src/app/router.tsx                # two employer routes
frontend/e2e/candidates.spec.ts
```

**Structure Decision**: Web application, the existing `src/` + `frontend/` layout. Candidates are their own backend
module (employer side) that depends on `src/matching/score.py`; nothing in `src/matching/` changes.

## Complexity Tracking

None.
