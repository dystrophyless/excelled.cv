---
description: "Task list for 007-cv-skills: CV Skills"
---

# Tasks: CV Skills

**Input**: Design documents from `/specs/007-cv-skills/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/skills-api.md, quickstart.md, ui-spec.md
(**Approved 2026-11-28**)

**Tests**: REQUIRED (constitution IV, V): API tests on `novio_test` (`TEST_DATABASE_URL`) with an injected `httpx.MockTransport`
and the sanitized fixtures, never the network; Playwright + axe with a mocked API per story, one suite at a time in the foreground.

## Novio UI rules for tasks

- Views are wired, not redesigned. Approved views: `frontend/src/features/skills/views/` (`SkillsView.tsx`, `parts.tsx`,
  `waiting.tsx`, `ProfileSkills.tsx`, `types.ts`), `StudentProfileView` (`skills` prop), `CvBlock` (PDF-only copy).
  Screens: ui-spec S1 (profile section), S2 (skills page) with S2a / S2b dialogs, S3 (CV block). Tasks marked
  **(ui-builder)** go to the `ui-builder` agent; tasks marked **(sol)** go to `implementer-sol`; the rest to `implementer`.
- Invented data only. The real AI service is never called by tests or agents.
- Rules that apply to every task: lock order and versions research R5; names research R8; no-store on every
  `/api/student/skills` response; nothing from students enters the shared `skills` table (R9); no key, file, name or service
  body in logs (R2, R7).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Dependencies: move `httpx` from the dev group to runtime and add `pypdfium2` in `pyproject.toml` with `uv add`,
  updating `uv.lock`; no version bump here
- [X] T002 Settings in `src/config.py`: optional secret `scaledown_api_key: SecretStr | None = None` (env
  `SCALEDOWN_API_KEY`); the endpoint is a constant in `src/student_skills/scaledown.py`, not a setting (R1, R2);
  `src/database.py` engine gets `hide_parameters=True`; `.env.example` gets a commented `SCALEDOWN_API_KEY=` line with a
  one-line explanation; `tests/conftest.py` forces the key empty

## Phase 2: Foundational

- [X] T003 (sol) Models in `src/student_skills/models.py`, registered in `src/models.py`, `src/scripts/create_tables.py`,
  `tests/conftest.py`, exactly per data-model.md: `student_skills` (PK `profile_id`+`key`; `key` varchar(80) =
  `skill_key(name)`; `name` varchar(40) not null; `position` smallint 0..29); `student_skill_suggestions` (same, `position`
  0..49, plus `cv_id` uuid); `student_skill_states` (`profile_id` PK; `skills_version` and `suggestions_version` integer not
  null default 1); `cv_analyses` (`id` uuid PK from the application; `profile_id` indexed; `cv_id` uuid without FK;
  `started_at` and `deadline_at` timestamptz not null; `sent_at`, `finished_at` nullable; `outcome` enum `cv_analysis_outcome`
  (`found`, `nothing_found`, `protected`, `unreadable`, `too_long`, `cv_changed`, `unavailable`, `failed`) nullable; check
  `(finished_at IS NULL) = (outcome IS NULL)`; partial unique index on `profile_id` where `finished_at IS NULL`); every FK to
  `student_profiles.id` `ON DELETE CASCADE`; no reference to the shared `skills` table
- [X] T004 (sol) PDF only and the DOCX deletion (research R10): `src/cv/formats.py` and `src/cv/router.py` accept only `.pdf`
  with PDF content, message "Upload a PDF file. The file must match its extension.", `limits.formats: ["pdf"]`; `StudentCv`
  declares `CheckConstraint("format = 'pdf'", name="ck_student_cvs_pdf")`; `create_tables` upgrade in one transaction with
  `LOCK TABLE student_cvs IN EXCLUSIVE MODE`: delete DOCX rows, add the check if missing, print the count after commit, roll
  back everything on error; enum label kept. Tests in `tests/cv/`: DOCX refused (422 `cv_format_unsupported`); a legacy-shaped
  table on `novio_test` (constraint dropped, a DOCX and a PDF row inserted with raw SQL) → first run deletes 1 and adds the
  check, PDF row and profile byte-identical, second run deletes 0; a fresh `create_all` database is a no-op; a failing DDL step
  leaves the DOCX row in place
- [X] T005 [P] `src/student_skills/names.py` with unit tests `tests/student_skills/test_names.py` (research R8): `normalize`
  (NFC, Cc/Cf/Cs removed, whitespace collapsed, trimmed; length in code points); suggestion filter (spoken languages in every
  listed form, already saved, known spelling from `skills`, first 50, order kept); instruction-like text in names is just a name
- [X] T006 [P] `src/student_skills/scaledown.py` with unit tests (research R1, R7): request exactly as R1 through a client built
  with `verify=True, follow_redirects=False, trust_env=False` and an injectable transport; streamed answer refused at 1 MB raw
  or decoded before parsing; parsing of the fixture shapes in `tests/student_skills/fixtures/` (found, empty entities, password
  422, other 422, wrong shape); outcome mapping exactly as the R7 table; a transport-level test decodes the sent document and
  checks it equals the invented PDF, the URL is the constant, and no file name, email, account or profile id is in the request;
  failures are logged by type only
- [X] T007 [P] (sol) `src/student_skills/pdf_check.py` with tests (research R3): child process with `pypdfium2` via
  `subprocess.run` in a thread; minimal environment (no database URL, keys or secrets — asserted in a test); 10 s wall clock then
  killed; process-wide limit of two; Linux `RLIMIT_AS` 512 MB and `RLIMIT_CPU` 10 s; results for invented PDFs generated in the
  test: normal, password, damaged, 11 pages, permissions-only restriction (passes), image-only scan (passes)
- [X] T008 (sol) `src/student_skills/repository.py` and changes in `src/cv/repository.py` / `src/cv/router.py`: helpers that take
  the locks in the R5 order; the `State` snapshot in one `REPEATABLE READ, READ ONLY` transaction with every contract field
  (`cv` with size and date, `running` with id, `last` rules, `remaining`, `resets_at`, `now`); CV upload, replace and remove use
  the same lock order; replace and remove delete the CV's suggestions and bump `suggestions_version` in the same transaction

## Phase 3: User Story 1 - Find skills in the CV (P1) 🎯 MVP

**Independent test**: upload a readable PDF, start, see suggestions; profile skills unchanged; unreadable files and service
errors change nothing.

- [X] T009 [US1] (sol) Analysis service `src/student_skills/analysis.py` (research R4, R6): start (insert with `deadline_at`,
  commit, then schedule on a task-owned session; tasks kept on `app.state` and cancelled and awaited in the lifespan of
  `src/main.py` before the engine is disposed); admission limit 4 (`analysis_busy`); check → locked dispatch claim → call with
  the remaining time → conditional finish on job id, unfinished and deadline; retirement of expired rows; counting and
  `resets_at`; pruning of finished rows older than 24 h; `sent_at` cleared only on a connect error before sending
- [X] T010 [US1] (sol) Router `src/student_skills/router.py` + `schemas.py`, registered in `src/main.py` under
  `/api/student/skills`: `GET /` and `POST /analysis` exactly per contracts/skills-api.md (order of checks, every 409/429 body
  with `state`, 503 codes); `Cache-Control: no-store` on every response under the base, also errors from the origin middleware,
  the session dependency and validation
- [X] T011 [US1] API tests `tests/student_skills/test_analysis.py` and `test_access.py` with the injected transport and a
  controllable clock: every POST status and code; outcome mapping; failed checks not sent and not counted; CV replaced,
  removed or profile deleted **before** the dispatch claim → not sent, `cv_changed` or gone; CV replaced **during** the call →
  `cv_changed`, nothing kept; a late finish after the deadline or after a new start is discarded; expired row reported as
  `failed` by GET and retired by POST; restart recovery (row left unfinished); two starts at once → one analysis; window edges
  of the limit and `resets_at`; connect error not counted, timeout counted; a failed analysis keeps older suggestions; empty
  entities clear them; guest 401, employer 403, no profile 403, other student never sees data, foreign origin 403 with
  no-store; profile and account deletion remove skills, suggestions and analyses; the shared `skills` table is unchanged
- [X] T012 [US1] (ui-builder) `frontend/src/features/skills/{api,hooks}.ts` and `frontend/src/features/skills/SkillsPage.tsx`,
  route `/app/profile/skills` under the student layout and profile guard in `frontend/src/app/router.tsx`: wire ui-spec S2
  (load, retry, session ended, running with `started_at` / `sent_at` / `now`, polling every 1.5 s while running, every
  outcome, limit, not available, busy, phone scroll-into-view) per research R11 (account-scoped keys, panel and foot priority,
  ignoring stale responses, 409 `analysis_running` adoption, the failed-with-older-suggestions toast)
- [X] T013 [US1] (ui-builder) `frontend/e2e/skills.spec.ts` + `frontend/e2e/support/skills-api.ts`: find → running (both phases,
  reload continues the timer) → suggestions; every outcome; fifth result plus limit; failure with older suggestions; busy;
  not available; no CV; notice visible beside Find skills; load error and retry; session ended; reduced motion; axe; desktop
  and mobile

## Phase 4: User Story 2 - Review the suggestions (P1)

**Independent test**: with suggestions waiting, keep some, correct one, add one, save, reload; cancel, failed save, other tab.

- [X] T014 [US2] (sol) `PUT /api/student/skills` and `DELETE /api/student/skills/suggestions?suggestions_version=` per contract
  and research R5: `normalize` then 422 `skills_invalid` (`empty`, `too_long`, `duplicate`, `too_many`, `malformed`, with
  `name`); 409 `skills_changed` / `suggestions_changed` with `state`; a stale `suggestions_version` on PUT saves and keeps the
  newer suggestions; all-or-nothing; profile form version untouched (FR-018)
- [X] T015 [US2] Tests `tests/student_skills/test_save.py`: every refusal and malformed body (wrong types, NUL, 101 names, 201
  characters); order kept; stale versions; save before and after an analysis finishes, in both orders; concurrent saves;
  dismiss and its conflict; profile edit and skills save in either order; access for PUT and DELETE (guest, employer, no
  profile, other student, foreign origin, all with no-store); the shared `skills` table unchanged after saving own names
- [X] T016 [US2] (ui-builder) S2 wiring of the field (add, own value, duplicate / too long / limit messages, half-typed text
  kept, 30-skill disabled field, code-point length in `frontend/src/features/skills/model.ts`) and review: pick, Select all /
  Add n, ✕ back to the panel, Save, Discard, Dismiss all (S2b; rejecting everything uses it), leave guard (S2a: router blocker
  and `beforeunload`, not on session end), save failed keeps the draft, 409 per research R11, toasts; after Save and after
  Discard changes focus moves to `skills-count` (ui-spec §5). Depends on T014 for the mutation shapes
- [X] T017 [US2] (ui-builder) e2e in `frontend/e2e/skills.spec.ts`: review flow and reload; correct a suggestion; failed save keeps
  choices; 409 shows the current list and the notice; a poll during editing does not move the draft's version; leave and
  discard dialogs; dismiss and its failure; focus after each action; dropdown open and typing move nothing; axe

## Phase 5: User Story 3 - Manage skills by hand (P2)

**Independent test**: without a CV add and remove skills, save, reload; invalid values refused.

- [X] T018 [US3] (ui-builder) S1 in `frontend/src/features/profiles/StudentProfilePage.tsx`: pass `skills` to
  `StudentProfileView` (loading, error, none, waiting), then make the prop required and remove the "Coming soon: Skills"
  fallback; CV mutations invalidate the skills query (the nudge disappears after removal); default skills mocks in
  `frontend/e2e/support/profiles-api.ts` so `profiles.spec.ts`, `cv.spec.ts` and `opportunities.spec.ts` keep working
- [X] T019 [US3] (ui-builder) e2e: manual add / remove / save / reload without a CV, every invalid value, 30 skills, profile
  section states, session expiry and account switch show no other account's data, axe
- [X] T020 (ui-builder) S3: `frontend/e2e/cv.spec.ts` and `frontend/e2e/support/cv-api.ts` updated to PDF only (copy, DOCX
  refused by the client and the server); the styleguide sample in `frontend/src/pages/styleguide/templates/form.tsx` accepts
  `.pdf`; the `FileUpload` doc comment example says `.pdf`

## Phase 6: Polish

- [X] T021 [P] Documentation (`docs-sync`): `design-system/ia.md` (`/app/profile/skills`; skills not in Edit profile),
  `README.md` (version table, badge, ScaleDown key, PDF only), `CHANGELOG.md` 0.8.0 (DOCX deletion warning, upgrade order of
  research R10), `specs/backlog.md` (US-17, US-18), a supersession note in `specs/006-cv/spec.md` (formats now PDF only),
  quickstart and tasks checkboxes
- [X] T022 Version 0.8.0 in `pyproject.toml`, `uv.lock`, `frontend/package.json`, `frontend/package-lock.json`
- [ ] T023 Run the quickstart automated checks one at a time (`verifier`): pytest on `novio_test`, build, lint, lint:css, every e2e
  file
- [ ] T024 `code-reviewer` on the branch diff; fix findings as a class
- [ ] T024a (sol) Review fixes, server: `account_id` in State and the account check on PUT / DELETE / POST
  (`account_changed`); PUT body read after releasing the connection, 16 KB cap, timeout; `last` rule of the contract;
  candidates deduplicated and capped at 200 before lookup; `normalize` removes characters before NFC; tests for each
- [ ] T024b (ui-builder) Review fixes, client: profile and CV keys account-scoped; private queries cleared when the signed-in
  account changes (sign-in, verify-email, reset-confirm); states for another account dropped; writes send `account_id`, 409
  `account_changed` refetches the account; an ambiguous start failure refetches instead of inventing an outcome; one refetch
  at `resets_at`; `normalize` order as on the server; e2e for each, including session expiry then another account
- [ ] T025 Design QA (`/speckit-design-qa`) and its fixes
- [ ] T026 The owner follows the quickstart upgrade order, checks manual rows 1–19 with invented CVs and records SC-002
- [ ] T027 After the owner's confirmation: push and open the PR (description as PR #7). After the merge and the owner's
  confirmation: annotated tag `v0.8.0` on the merge commit and the GitHub release with the 0.8.0 changelog section

## Dependencies

T001–T002 → T003 → T004, T005–T008 → T009 → T010 → T011 → T014 → T015. Frontend: T012 needs the contract (mocked API is
enough) → T013 → T016 (after T014) → T017 → T018 → T019; T020 after T004. Backend and frontend touch different files and may
proceed side by side; heavy checks run one at a time.

## Parallel examples

- T005, T006, T007: separate files, no shared state.
- T021 alongside T023 once the code is final.

## Strategy

US1 with US2 is the useful increment (find and save); US3 makes the page usable without a CV. Ship together as 0.8.0.
