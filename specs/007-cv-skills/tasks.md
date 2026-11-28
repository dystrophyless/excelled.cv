---
description: "Task list for 007-cv-skills: CV Skills"
---

# Tasks: CV Skills

**Input**: Design documents from `/specs/007-cv-skills/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/skills-api.md, quickstart.md, ui-spec.md
(**Approved 2026-11-28**)

**Tests**: REQUIRED (constitution IV, V): API tests on `novio_test` (`TEST_DATABASE_URL`) with a stand-in AI client, never the
network; Playwright + axe with a mocked API per story, one suite at a time in the foreground.

## Novio UI rules for tasks

- Views are wired, not redesigned. Approved views: `frontend/src/features/skills/views/` (`SkillsView.tsx`, `parts.tsx`,
  `waiting.tsx`, `ProfileSkills.tsx`, `types.ts`), `StudentProfileView` (`skills` prop), `CvBlock` (PDF-only copy).
  Screens: ui-spec S1 (profile section), S2 (skills page) with S2a / S2b dialogs, S3 (CV block). Tasks marked
  **(ui-builder)** go to the `ui-builder` agent; tasks marked **(sol)** go to `implementer-sol`; the rest to `implementer`.
- Invented data only. The real AI service is never called by tests or agents.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [ ] T001 Dependencies: move `httpx` from the dev group to runtime and add `pypdfium2` in `pyproject.toml` with `uv add`,
  updating `uv.lock`; nothing else changes version here
- [ ] T002 Settings in `src/config.py`: optional secret `scaledown_api_key: SecretStr | None = None` (env `SCALEDOWN_API_KEY`),
  `scaledown_url` default `https://api.scaledown.xyz/v1/chat/completions`; `.env.example` gets a commented
  `SCALEDOWN_API_KEY=` line with a one-line explanation; `tests/conftest.py` forces it empty (research R2)

## Phase 2: Foundational

- [ ] T003 (sol) Models in `src/student_skills/models.py`, registered in `src/models.py`, `src/scripts/create_tables.py`,
  `tests/conftest.py`, exactly per data-model.md: `student_skills` (PK `profile_id`+`key`; `key` varchar(80) =
  `skill_key(name)`; `name` varchar(40) not null, not empty; `position` smallint 0..29); `student_skill_suggestions` (same,
  `position` 0..49, plus `cv_id` uuid); `student_skill_states` (`profile_id` PK, `version` integer not null default 1);
  `cv_analyses` (`id` uuid PK from the application; `profile_id` indexed; `cv_id` uuid without FK; `started_at` timestamptz
  not null; `sent_at` and `finished_at` nullable; `outcome` enum `cv_analysis_outcome` (`found`, `nothing_found`, `protected`,
  `unreadable`, `too_long`, `cv_changed`, `unavailable`, `failed`) nullable; partial unique index on `profile_id` where
  `finished_at IS NULL`); every FK to `student_profiles.id` `ON DELETE CASCADE`; no reference to the shared `skills` table (R9)
- [ ] T004 (sol) PDF only (research R10): `src/cv/formats.py` accepts only `.pdf` with PDF content; error message "Upload a PDF
  file. The file must match its extension."; `GET /api/student/cv` returns `limits.formats: ["pdf"]`; `create_tables` deletes
  `student_cvs` rows with `format = 'docx'`, prints how many, then adds check `ck_student_cvs_pdf` (`format = 'pdf'`); both
  steps idempotent; update `tests/cv/*` (DOCX now refused with 422 `cv_format_unsupported`; the upgrade deletes only DOCX rows,
  reports the count, a second run reports 0, PDF rows byte-identical)
- [ ] T005 [P] `src/student_skills/names.py` with unit tests in `tests/student_skills/test_names.py` (R8): NFC, control and
  invisible characters removed, `clean_name`, empty and over 40 characters dropped, duplicates by `skill_key`, spoken
  languages (English, Russian, Kazakh forms) dropped, names already in the profile dropped, the known spelling from `skills`
  used, first 50 in order received
- [ ] T006 [P] `src/student_skills/scaledown.py` with unit tests (R1, R7): one async call through `httpx` to the configured URL
  with `x-api-key`, model `extract`, base64 `document`, `document_mime_type: application/pdf`, the placeholder message and the
  four-field schema; no redirects; answer over 1 MB or of the wrong shape = `failed`; status mapping exactly as research R7;
  the key, the file and the service's body are never logged; an interface the tests replace (no network in tests)
- [ ] T007 [P] (sol) `src/student_skills/pdf_check.py` with tests (R3): child process with `pypdfium2`, run through
  `subprocess.run` in a thread, 10 s limit then killed, at most two at a time, no rendering; returns page count or `protected`
  / `unreadable`; over 10 pages = `too_long`; tests with invented PDFs generated in the test (normal, password, damaged, 11
  pages, permissions-only restriction which must pass)
- [ ] T008 (sol) `src/student_skills/repository.py`: every writer locks the `student_skill_states` row first (`FOR UPDATE`,
  inserted with `ON CONFLICT DO NOTHING`) in one lock order (R5); state read for `GET` (contract `State`, including `running`
  with `started_at` / `sent_at`, `now`, `last`, `remaining`, `resets_at`); CV replace and remove in `src/cv/repository.py`
  delete the profile's suggestions and bump the version in the same transaction

## Phase 3: User Story 1 - Find skills in the CV (P1) 🎯 MVP

**Independent test**: upload a readable PDF, start, see suggestions; profile skills unchanged; unreadable files and service
errors change nothing.

- [ ] T009 [US1] (sol) `src/student_skills/analysis.py` (R4, R6): `POST /api/student/skills/analysis` validates in contract
  order (access, key, current CV, running, limits: 5 sent and 20 started in 24 h, `resets_at`), inserts the row, starts an
  in-process task, returns 202; the task releases the connection during the check and the call, sets `sent_at` under the lock
  right before sending, enforces 55 s overall, finishes under the lock comparing the current CV id (`cv_changed`) and
  recomputing suggestions against current skills; unfinished after 75 s counts as `failed`; shutdown cancels tasks; rows
  older than 24 h deleted on the next start; logs hold only id, outcome and duration
- [ ] T010 [US1] Router `src/student_skills/router.py` + `schemas.py`, registered in `src/main.py` under `/api/student/skills`:
  `GET` and `POST /analysis` exactly per contracts/skills-api.md, `Cache-Control: no-store`, 503 `analysis_unavailable` without
  a key, errors `{detail: {code, message, ...}}`
- [ ] T011 [US1] API tests `tests/student_skills/test_analysis.py` and `test_access.py` with the stand-in client: every status
  and code of the POST; outcomes mapping (R7); a check failure is not sent and not counted; limits and `resets_at`; two starts
  at once give one analysis; CV replaced or removed during the call gives `cv_changed` and keeps nothing; stuck row after 75 s;
  suggestions skip skills already saved and spoken languages; `running` / `now` in GET; guest 401, employer 403, no profile
  403, other student never sees data, foreign origin 403; profile deletion removes skills, suggestions and analyses
- [ ] T012 [US1] (ui-builder) `frontend/src/features/skills/{api,hooks}.ts` and `SkillsPage.tsx`, route `/app/profile/skills` in
  `frontend/src/app/router.tsx`: wire ui-spec S2 (states, outcomes, limit, not available, running with `started_at` /
  `sent_at` / `now`, polling every 1.5 s while running, phone scroll-into-view) to the real API; API mapping as ui-spec §4
- [ ] T013 [US1] (ui-builder) `frontend/e2e/skills.spec.ts` + `frontend/e2e/support/skills-api.ts`: find → running (both phases,
  reload continues the timer) → suggestions; every outcome; limit; not available; no CV; notice visible beside Find skills;
  reduced motion; axe; desktop and mobile

## Phase 4: User Story 2 - Review the suggestions (P1)

**Independent test**: with suggestions waiting, keep some, correct one, add one, save, reload; cancel, failed save, other tab.

- [ ] T014 [US2] (sol) `PUT /api/student/skills` and `DELETE /api/student/skills/suggestions?version=` per contract: names
  cleaned, 422 `skills_invalid` with `reason` (`empty`, `too_long`, `duplicate`, `too_many`) and `name`; 409 `skills_changed`
  with `state` on a stale version; all-or-nothing; suggestions cleared on save; profile form version untouched (FR-018)
- [ ] T015 [US2] Tests `tests/student_skills/test_save.py`: every refusal; saved list exactly as sent and ordered; stale version;
  concurrent saves; save during an analysis; dismiss; profile edit and skills save in either order do not conflict
- [ ] T016 [US2] (ui-builder) S2 review wiring: pick, Select all / Add n, ✕ back to the panel, Save, Discard, Dismiss all (S2b),
  leave guard (S2a: router blocker and `beforeunload`), save failed, changed elsewhere, toasts; after Save and after Discard
  changes move focus to `skills-count` (ui-spec §5 open point)
- [ ] T017 [US2] (ui-builder) e2e in `frontend/e2e/skills.spec.ts`: review flow and reload, correct-a-suggestion, failed save
  keeps choices, 409 shows the current state, leave and discard dialogs, dismiss and its failure, focus after each action, axe

## Phase 5: User Story 3 - Manage skills by hand (P2)

**Independent test**: without a CV add and remove skills, save, reload; invalid values refused.

- [ ] T018 [US3] (ui-builder) S2 field wiring (no CV and with CV): known skills from `GET /api/skills` as options, own value,
  duplicate / too long / limit messages, half-typed text kept with its hint, 30-skill disabled field, row-snapped scroll on
  desktop; S1 in `frontend/src/features/profiles/StudentProfilePage.tsx`: pass `skills` to `StudentProfileView` (loading,
  error, none, waiting), then make the prop required and remove the "Coming soon: Skills" fallback
- [ ] T019 [US3] (ui-builder) e2e: manual add / remove / save / reload, every invalid value, dropdown open and typing move
  nothing, 30 skills, profile section states in `frontend/e2e/profiles.spec.ts` (skills mock defaults for specs that open the
  profile), axe
- [ ] T020 (ui-builder) S3: `frontend/e2e/cv.spec.ts` and `support/cv-api.ts` updated to PDF only (copy, DOCX refused by the
  client and the server)

## Phase 6: Polish

- [ ] T021 [P] Documentation (`docs-sync`): `design-system/ia.md` (`/app/profile/skills`; skills not in Edit profile),
  `README.md` (version table, badge, ScaleDown key, PDF only), `CHANGELOG.md` 0.8.0 (DOCX deletion warning, back up first),
  `specs/backlog.md` (US-17, US-18), `specs/006-cv` PDF-only note, quickstart and tasks checkboxes
- [ ] T022 Version 0.8.0 in `pyproject.toml`, `uv.lock`, `frontend/package.json`, `frontend/package-lock.json`
- [ ] T023 Run the quickstart checks one at a time (`verifier`): pytest on `novio_test`, build, lint, lint:css, every e2e file
- [ ] T024 `code-reviewer` on the branch diff; fix findings as a class
- [ ] T025 Design QA (`/speckit-design-qa`) and its fixes
- [ ] T026 The owner restores `SCALEDOWN_API_KEY` in `.env` (commented out for 0.7.0), runs `create_tables` after a backup, and
  checks quickstart rows 3–18 with invented CVs

## Dependencies

T001–T002 → T003 → T004, T005–T008 → T009 → T010 → T011 → T014 → T015. Frontend: T012 needs T010's contract (mocked API is
enough) → T013 → T016 → T017 → T018 → T019; T020 after T004. Backend and frontend touch different files and may proceed side
by side; heavy checks run one at a time.

## Parallel examples

- T005, T006, T007: separate files, no shared state.
- T021 alongside T023 once code is final.

## Strategy

US1 with US2 is the useful increment (find and save); US3 makes the page usable without a CV. Ship together as 0.8.0.
