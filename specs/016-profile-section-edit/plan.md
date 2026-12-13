# Implementation Plan: Edit the student profile by section

**Branch**: `016-profile-section-edit` | **Date**: 2026-12-12 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/016-profile-section-edit/spec.md`

## Summary

Each section of My profile gets an Edit button; `/app/profile/edit` has no page of its own any more. Each section, and each project and work experience entry, gets its
own address and short form with Cancel and Save after the fields. The API gains one write per section and add / replace /
remove for one entry, all under the existing whole-profile `version` (409 carries the current profile). Entries already
have database ids; they are now exposed to their owner only. No table changes. The whole-profile `PUT` stays for pages
opened before the release. Old `/app/profile/edit#<section>` links redirect to the new addresses.

## Technical Context

**Language/Version**: Python 3.13 (backend), TypeScript strict / React 19 (frontend)

**Primary Dependencies**: FastAPI, SQLAlchemy (async, psycopg), Pydantic v2; Vite, React Router, TanStack Query,
CSS Modules + design tokens. Nothing new.

**Storage**: PostgreSQL, existing tables; no schema change, so `create_tables` has nothing to do

**Testing**: pytest in schema `w016` of `novio_test`; Playwright + axe, `--project=desktop` during work, `@mobile`
layout tests of the changed screens once before the PR

**Target Platform**: Linux server (Docker) + SPA

**Project Type**: Web application (`src/` backend, `frontend/` SPA)

**Performance Goals**: One request per save, as today; opening a section from My profile needs no new request when the
profile is cached

**Constraints**: A write touches only its section (FR-010); the version check and the write are one transaction
(FR-012); employer responses stay byte-for-byte the same (FR-021); no AI prompt, schema or paid call

**Scale/Scope**: 11 new API operations, 5 backend files, 6 student screens (My profile with Edit buttons, section form, 2 lists, 2 entry forms)

## Constitution Check

| Principle | Status |
|---|---|
| I. Spec-driven delivery | PASS — spec approved 2026-12-12; plan → design → tasks follow. `ia.md` row for `/app/profile/edit` is updated in the design step. |
| II. One design system | PASS (planned) — Form archetype and existing field components. My profile keeps its archetype; its section Edit buttons repeat the existing "Edit skills" action. |
| III. Owner approves design | PASS (planned) — `/speckit-design` runs next (after_plan hook). |
| IV. Every state designed, e2e-ready | PASS (planned) — states are listed under UI Surface; one e2e path per story + axe per new state. |
| V. Verify, then claim | PASS (planned) — one desktop verifier run before the PR; design QA. |

Re-check after Phase 1: no violations; no Complexity Tracking entries.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| S1 My profile with an Edit button per section | `/app/profile` | Student | Detail (own profile), existing | GET profile |
| S2 Section form: About you, Studies, Looking for, Languages, Contacts | `/app/profile/edit/about-you`, `/studies`, `/looking-for`, `/languages`, `/contacts` | Student | Form | GET profile, GET catalog, PUT section |
| S3 Projects list | `/app/profile/edit/projects` | Student | to be settled in design | GET profile |
| S4 Project form (new, existing) | `/app/profile/edit/projects/new`, `/projects/:entryId` | Student | Form | POST / PUT / DELETE project |
| S5 Work experience list | `/app/profile/edit/experience` | Student | as S3 | GET profile |
| S6 Work experience form (new, existing) | `/app/profile/edit/experience/new`, `/experience/:entryId` | Student | Form | POST / PUT / DELETE experience |

States: loading, load error, ready; forms add invalid, saving, save error, conflict, leave confirmation; entry forms add
remove confirmation, removing, gone (removed elsewhere), limit reached on save; lists add empty, 10 entries, entry not found.

Design constraints from the owner: no floating or fixed save / exit bar in any form (four were rejected); no
menu of sections (rejected 2026-12-12); no helper text that does not change what the student does.

Unchanged screens whose links change: My profile, Profile Analysis, Career.

## Project Structure

### Documentation (this feature)

```text
specs/016-profile-section-edit/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md
├── contracts/profile-sections-api.md, contracts/edit-routes.md
├── ui-spec.md, design/            # /speckit-design
└── tasks.md                       # /speckit-tasks
```

### Source Code (repository root)

```text
src/profiles/
├── schemas.py       # one body per section; shared validators with the whole-profile body; own-profile entry shapes with id
├── repository.py    # one versioned write path; section, add, replace, remove
└── router.py        # the new operations; error answers
src/candidates/, src/applications/     # unchanged; a test pins that employer answers carry no entry id

frontend/src/
├── app/router.tsx                      # new routes, inside RequireRole student
├── features/profiles/
│   ├── sections.ts                     # section ids, addresses, old-anchor map, return rules
│   ├── api.ts, hooks.ts                # section and entry calls; cache updates in one place
│   ├── edit.ts                         # useEditForm reused for one section or one entry
│   ├── form.ts, model.ts               # validation split by section and entry
│   ├── ProfileSectionPage.tsx, ProfileEntriesPage.tsx, ProfileEntryPage.tsx
│   └── views/                          # approved views; StudentProfileEditView and its page are removed
├── features/profile-analysis/returnTo.ts, features/career/CareerPage.tsx   # new addresses
└── prototypes/016-profile-section-edit.tsx

tests/profiles/test_sections.py, tests/profiles/test_entries.py
frontend/e2e/profile-sections.spec.ts   # profiles / profile-analysis / career specs: long-form tests replaced, not duplicated
```

**Structure Decision**: Existing web layout; the feature extends `profiles` in place. `UnsavedBar` stays for the company
profile page only.

## Delivery order

1. API: sections, then entries — `implementer-sol` (concurrency and access to entries by id).
2. Front-end data layer and routes, then views from the approved ui-spec — `ui-builder`.
3. Links from My profile, Profile Analysis and Career; old-link redirects — `ui-builder`.
4. `code-reviewer`, design QA, quickstart walk, one full desktop `verifier` run, docs and version 0.16.0 (`docs-sync`).

The server goes out with the SPA in one image. Rollback to 0.15.0 needs no data step: no table changes.
An SPA tab of 0.16.0 that is still open then gets 404 from the new operations: it shows the save error and keeps the text; the
student copies it and reloads. The SPA never falls back to the whole-profile `PUT`. After a rollback the new deep addresses open the home page.

## Complexity Tracking

None.
