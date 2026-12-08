---

description: "Task list for 012 Applications"
---

# Tasks: Applications

**Input**: Design documents from `/specs/012-applications/` — [spec.md](./spec.md), [plan.md](./plan.md),
[research.md](./research.md), [data-model.md](./data-model.md), [contracts/applications-api.md](./contracts/applications-api.md),
[ui-spec.md](./ui-spec.md) (Approved 2026-12-08, round 2 + copy-level 2a), [quickstart.md](./quickstart.md).

**Tests**: Included. pytest on `novio_test` only, in schema `w012` (`PGOPTIONS='-c search_path=w012'`,
`TEST_DATABASE_URL` = the main `.env` `DATABASE_URL` with the database name replaced by `novio_test` — never print it;
`--basetemp` in the session scratchpad; never two pytest runs at once). Before any destructive fixture step the tests
check the live connection is `novio_test` with `search_path` `w012`. Email is never really sent: the outbox sender is
given a recording sender and driven step by step (`run_once()`), never by sleeping. Race tests force each order with
two connections and an explicit pause point (advisory lock or event hook), not by repetition alone. Playwright + axe
with a mocked API that returns the real JSON shapes (`{"detail": {...}}` errors), one spec per user story
(`design-system/quality.md`). A test task written before its code is expected to fail first; it is finished only when
its code task makes it pass.

**Agents**: **(ui-builder)** → `ui-builder`; **(sol)** → `implementer-sol` (access, privacy, concurrency, database
upgrades); **(docs-sync)** → `docs-sync`; **(verifier)**, **(design-qa)**, **(quickstart-runner)**, **(code-reviewer)**
→ those agents; **(main)** → the main session; every other task → `implementer`. Invented data only — never real CVs,
real companies or personal data.

**Format**: `[ID] [P?] [Story] Description` — [P] = can run in parallel (different files, no open dependency).

## Phase 1: Setup

- [X] T001 (sol) Test schema and skeleton: create schema `w012` in `novio_test` if missing (never touch `public` or
  another worktree's schema), `src/applications/__init__.py`, `tests/applications/__init__.py`; extend the existing root `_database`
  fixture in `tests/conftest.py` to assert `current_database() = 'novio_test'` and `current_schema() = 'w012'` on the
  live connection **before** its `drop_all`; run
  `uv run pytest tests/candidates -q` in `w012` and record the command (no secrets) in `tests/applications/README.md`

---

## Phase 2: Foundational (blocks all stories)

- [X] T002 (sol) Models in `src/applications/models.py` per data-model.md: enum `application_stage`; `Application` —
  `profile_id` "integer NOT NULL, FK student_profiles.id ON DELETE CASCADE", `vacancy_id` "integer NOT NULL, FK
  vacancies.id ON DELETE RESTRICT, constraint fk_applications_vacancy", `stage` NOT NULL default `new`, `note` "text
  NULL, trimmed, ≤ 500 characters, no NUL", `applied_at` / `stage_changed_at` "timestamptz NOT NULL", `withdrawn_at`,
  `withdrawn_from`, `interview_at`, `interview_location` "varchar(300) NULL, trimmed, non-blank; a place or an http(s)
  URL", `interview_note` "varchar(500) NULL", `version` "integer NOT NULL DEFAULT 1"; `uq_applications_live` on
  `(profile_id, vacancy_id) WHERE stage <> 'withdrawn'`; indexes `(vacancy_id, stage, applied_at DESC, id DESC)` and
  `(profile_id, applied_at DESC, id DESC)`; check `stage <> 'interview' OR (interview_at IS NOT NULL AND
  interview_location IS NOT NULL)`. `ApplicationCv` per data-model. `ApplicationEmail` outbox per data-model
  (`application_emails`, both partial indexes). Register all in `src/scripts/create_tables.py` (idempotent); test
  `tests/scripts/test_applications_upgrade.py`: a second run changes nothing, other tables untouched, the database
  refuses deleting a vacancy with an application, a profile delete removes its applications, CV copies and outbox rows
- [X] T003 [P] Schemas in `src/applications/schemas.py` per the contract: `ApplyIn {note ≤ 500, no NUL, trimmed, empty
  → null; cv_id uuid}`, `VersionIn`, `ApplicationOut` (`cv {file_name, size_bytes}`, `interview` only while `stage =
  interview`, `opportunity {id, title, company, state}`), `ApplicationBrief`, `StageCounts`, `ApplicantItem` (with
  `degree` and `interview_at`; `match` = 010 `MatchOut` or null) and the withdrawn shape, `ApplicantOut` (011 profile
  fields without 011's CV metadata, plus application fields and the sent CV), `StageIn {version, stage (not withdrawn),
  interview {at with explicit offset, location, note} | null}` (the email's offset is taken from `at` before
  normalising to UTC); 422 bodies are FastAPI's list without `input` values; explicit fields only, no analysis,
  visibility or AI fields
- [X] T004 (sol) Headers and logs (research R10): extend `_is_private` in `src/main.py` to the new trees
  (`/api/student/applications…`, `/api/student/opportunities/{id}/application`, `/api/company/vacancies/{id}/applicants…`)
  and to every vacancy route whose answer now carries `has_applications`; extend the `uvicorn.access` query filter to
  the applicants routes; 422 answers on the new routes do not echo input values. Tests
  `tests/applications/test_headers_logs.py`: `no-store` on 200, 401, 403, 404, 409, 422 and a forced 500 for every new
  route; an access record for a cursor request has no query string (the full-chain log check moved to T024, once all
  handlers exist)

**Checkpoint**: tables, schemas, headers and log filter exist and are tested.

---

## Phase 3: User Story 1 — Apply to an opportunity (P1) 🎯 MVP

**Goal**: a student with a CV applies to an open opportunity with an optional note; a CV copy is stored; the details,
card and Matches show the status.

**Independent test**: spec US1 — apply with and without a note, no CV, CV changed, double send, paused / closed / past
deadline, races with status changes.

- [X] T005 (sol) [US1] Tests `tests/applications/test_apply.py` (fail first): 201 with and without a note; note trimmed,
  501 characters or a NUL → 422; the CV copy equals the CV bytes, name and size at apply time and stays equal after the
  student replaces and deletes their CV (SC-004); no CV → 409 `cv_required`, nothing written; `cv_id` of a replaced CV
  → 409 `cv_changed` with the current CV metadata, nothing written; draft / unknown / deleted → 404
  `opportunity_not_found`; paused, closed and open-past-deadline → 409 `vacancy_not_accepting` with `status`; live
  application (new … offer, hired, rejected) → 409 `already_applied` with the brief; after withdrawal a new application
  is allowed and the old row stays; 401 / 403 / 403 `profile_required` from the guards; ids outside 1..2147483647 → 404
- [X] T006 (sol) [US1] `tests/applications/test_races.py` part 1 (SC-006): 20 concurrent sends → exactly one application;
  forced orders of apply vs pause, apply vs close, apply vs a deadline that passes while apply waits on the lock, apply
  vs CV replace and CV delete, and a CV replacement forced between the `cv_id` check and the copy (the unreviewed
  file is never copied; answer `cv_changed`) — each order gives either a stored application with the exact CV bytes or a clean refusal,
  never a half-written row; the unique-violation path answers `already_applied` with the winner's brief, or `null` if
  the winner was withdrawn meanwhile
- [X] T007 (sol) [US1] `apply()` in `src/applications/repository.py` (research R5): one transaction; `SELECT … FOR SHARE`
  the vacancy; `now` read after the lock; `rules.accepting_applications`; CV must exist and match `cv_id`; insert and
  `INSERT … SELECT` the copy bound to `profile_id` and `cv_id` (zero rows → rollback, fresh read → `cv_required` or
  `cv_changed`); integrity errors caught after rollback and mapped by
  constraint name only (`uq_applications_live`), others re-raised; the 409 brief read in a new transaction;
  `POST /api/student/opportunities/{opportunity_id}/application` in `src/applications/student_router.py`; router in
  `src/main.py` (after T004)
- [X] T008 (sol) [US1] Read models (research R7, R14): `application` brief (caller's live application) on catalogue items,
  details and Matches items (`MatchItemOut` inherits it; fill it in `src/matching/repository.py` for the caller only);
  details gain `state` and answer for a paused / closed / past-deadline vacancy only when the caller has an application
  to it in any stage — drafts, deleted and never-applied stay 404 — in `src/opportunities/repository.py` and
  `read_model.py`. Tests `tests/opportunities/test_application_field.py`: null without one, present per live stage, null
  after withdrawal, another student's never shown (catalogue, details, Matches); details of paused and closed with own
  history (also withdrawn-only) → 200 with `state`, without history → 404, draft with history → 404; existing
  opportunities and matching tests still pass
- [X] T009 (ui-builder) [US1] Wire S1, S2, S3 (ui-spec §2 S1–S3): `frontend/src/features/applications/api.ts`,
  `hooks.ts` (account-scoped keys `["applications", accountId, …]`); Apply entry in
  `frontend/src/features/opportunities/OpportunityPage.tsx` rendering the approved `views/ApplyModal.tsx` (CV from
  `GET /api/student/cv`, its id sent as `cv_id`; View opens the owner CV in a new tab; states apply-dialog,
  apply-no-cv, apply-sending, apply-error with the note kept, apply-paused / apply-closed from the 409 `status`,
  apply-already, cv-changed from the 409 payload; one request per send); details tray from `state` and `application`
  (Applied on …, paused / closed line, the usual Apply after withdrawal — `application` is null then); status tag on the catalogue card and in Matches
  (`applied` prop of `MatchesView`); after a send invalidate details, catalogue, Matches and Applications
- [X] T010 (ui-builder) [US1] `frontend/e2e/applications.spec.ts` part 1 (mocked API, real JSON shapes): Apply dialog
  every state including cv-changed, double-click sends one request, 409 already_applied and not accepting, details
  and card and Matches status after sending; axe on S2 + S3 at 1440 and 390

**Checkpoint**: US1 works on its own.

---

## Phase 4: User Story 2 — Track and withdraw my applications (P1)

**Goal**: the Applications page with four tabs, withdraw with a 10-second Undo.

**Independent test**: spec US2 — every stage seeded; grouping, order, interview details, withdraw + Undo, vacancy state.

- [X] T011 (sol) [US2] Tests `tests/applications/test_student_list.py`, `test_withdraw.py` and `test_races.py` part 2
  (fail first): list order `(applied_at DESC, id DESC)` with ties, every field, `interview` only in `interview`, vacancy
  `state`, own rows only; withdraw per research R3 (allowed stages, `not_withdrawable`, stale → `application_changed`,
  unknown and another student's → one 404 body); Undo: within 10 s with the returned version, twice (second → 409
  `application_changed`), after 10 s → `undo_expired`, another student's / unknown → 404, after a re-apply that is live
  → `already_applied`, after a re-apply that was withdrawn → restored; check order stage → version → time (a stale
  withdrawal of a hired row → `not_withdrawable`); forced orders: withdraw wins → employer stage write 409; employer
  write wins → withdraw 409; re-apply vs Undo; an Undo that waits on the row lock past 10 s → `undo_expired`
  (`clock_timestamp()`); no outbox row for withdraw or Undo
- [X] T012 (sol) [US2] Also align the apply POST's no-profile refusal with the existing guard code
  `student_profile_required` (contract fixed). `GET /api/student/applications`, `POST …/{id}/withdraw`, `POST …/{id}/undo-withdraw` in
  `src/applications/student_router.py` with the lock-first classification of research R3 (`SELECT … FOR UPDATE`, `clock_timestamp()`)
- [X] T013 (ui-builder) [US2] Wire S4 (ui-spec §2 S4): `ApplicationsPage.tsx` rendering the approved
  `views/ApplicationsView.tsx`; route `/app/applications` under the student layout in `frontend/src/app/router.tsx`;
  "Applications" (last) in `STUDENT_NAV` in `frontend/src/app/layouts/layouts.tsx`; tabs in `?group=`; row → details
  (works for paused / closed); View application and Withdraw dialogs; toast with Undo for 10 s (Undo sends the version
  the withdrawal returned; a 409 shows its reason and refetches); withdraw and Undo invalidate Applications, details,
  catalogue and Matches; interview time in the viewer's zone; empty, tab-empty, loading, error. Privacy in
  `frontend/src/features/auth/private-data.ts`: application queries, pending mutations, their results and the Undo
  toast callback dropped on sign-out and on the cross-tab "signed-out" / "changed" events
- [X] T014 (ui-builder) [US2] Extend `frontend/e2e/applications.spec.ts`: every S4 state, tab survives reload, click a
  paused / closed row → details with the line and no Apply, withdraw + Undo, Undo refused (409), "Not selected" neutral,
  sign-out and cross-tab account change during a pending withdraw drop the data and the Undo; axe on S4 at 1440 and 390

**Checkpoint**: the student half is complete.

---

## Phase 5: User Story 3 — Review applicants and move them through the pipeline (P1)

**Goal**: the Applicants section on the vacancy page and the applicant page with stage changes and interview details.

**Independent test**: spec US3 — every stage on open, paused, closed and draft vacancies; sent CV after a replace; stale
change; access by other employers.

- [X] T015 (sol) [US3] Tests `tests/applications/test_pipeline.py` (fail first): summary counts and `total`; list per
  stage `(applied_at DESC, id DESC)`, `limit` 5 and 20 (0, 21 → 422), keyset paging without repeats or gaps while
  nothing changes, bad cursor → 422 `invalid_cursor`; rows carry `degree`, `interview_at` in the interview stage and the
  current 010 match; `match: null` for a vacancy without skills; applicants who would fail 011's rule (hidden, untold,
  no shared skill, below 25 %, vacancy closed) are listed; withdrawn rows reduced; another employer's vacancy → 404
  `vacancy_not_found`
- [X] T016 (sol) [US3] Tests `tests/applications/test_access.py` and `test_cv.py` (fail first, SC-003, SC-004): applicant
  page fields exactly as the contract (sent-CV metadata, not the profile CV's), also for hidden / untold / no-skill /
  low-match students; withdrawn → reduced shape, CV 404; one byte-identical 404 `applicant_not_available` on page, CV
  and **PUT** for another employer, an application of another vacancy under this path, unknown and out-of-range ids;
  guards 401 / 403 as today; CV = the sent copy after replace and delete, original name in `filename*`, `nosniff`,
  sandbox CSP, `no-store`, 006's header helper reused
- [X] T017 (sol) [US3] Tests `tests/applications/test_stage.py` and `test_races.py` part 3 (fail first): the check order of
  the contract — access, withdrawn (409), version (stale but identical payload → 409), no-op (identical, also with a past
  `at` → 200, nothing written, no outbox row), validation of real changes (missing interview fields, `withdrawn` target,
  `at` not in the future, missing offset, blank / whitespace location, `javascript:` or other scheme → 422, NUL → 422);
  every allowed move; interview edit → version +1; `stage_changed_at` set; two concurrent changes with one version →
  exactly one wins; a change racing a withdrawal → 409
- [X] T018 (sol) [US3] Pipeline in `src/applications/repository.py` and `src/applications/employer_router.py` (research
  R3, R4, R8): routes under `/api/company/vacancies/{vacancy_id}/applicants` behind 002's guard; each read in a fresh
  `REPEATABLE READ READ ONLY` transaction after it; application-first projections (share only the 011 profile-field
  mapping and `src/matching/score.py`, never 011's eligibility query); summary, list (unsigned validated cursor, match
  for the page's rows), applicant, CV (plain `Response`, 006 headers), `PUT …/stage` (guarded UPDATE, re-read
  classification); router in `src/main.py`
- [X] T019 (sol) [US3] 011 interplay (research R9): candidates list, candidate page and candidate CV in
  `src/candidates/repository.py` exclude profiles with a non-withdrawn application to that vacancy; tests
  `tests/candidates/test_applicants_excluded.py`: applied → absent from the list, page and old CV URL 404; withdrawn →
  back if 011's rule holds
- [X] T020 [US3] `tests/applications/test_performance.py` (SC-005, after T018): 500 invented applicants on one vacancy,
  through the HTTP API with the guard, 30 requests each for summary, the first page (limit 5) and an applicant page;
  p95 < 300 ms each; marked like `tests/candidates/test_performance.py`
- [X] T021 (ui-builder) [US3] Wire S5, S6, S7 (ui-spec §2 S5–S7): `frontend/src/features/applicants/api.ts`, `hooks.ts`
  (account-scoped keys `["applicants", accountId, vacancyId, …]`, `staleTime: 0`); the approved
  `views/ApplicantsSection.tsx` in the `applicants` slot of `VacancyPageView` from
  `frontend/src/features/company-vacancies/VacancyPage.tsx` above Candidates, every vacancy status; `limit=5`, then 20
  with the cursor (`FIRST_PAGE` / `NEXT_PAGE`), dedupe by id, "Showing 5 of 24", tab in `?stage=`; `ApplicantPage.tsx`
  rendering the approved `views/ApplicantView.tsx` at `/company/vacancies/:id/applicants/:applicationId`; primary next
  step + "⋯"; Not selected only after the `reject-confirm` Modal; Offer and Hired at once; `InterviewDialog` builds the
  ISO instant with the viewer's offset; list rows in the interview stage show `interview_at` as the date line; `match:
  null` on a row or on the page renders without a percent (update `features/applicants/model.ts` and the views' types);
  toasts per ui-spec 2a ("will get an email"); 409 → stale state with Reload, which refetches before showing the
  current detail; 404 or a reduced Withdrawn 200 → the cached full detail and row evicted; after a change invalidate summary,
  list and page. Privacy in `private-data.ts`: applicant queries and pending mutations dropped on sign-out and cross-tab
  events, and a stage answer arriving after sign-out shows no toast and writes no cache; Download CV through 011's abort registry with an account check after the await before saving
- [X] T022 (ui-builder) [US3] `frontend/e2e/applicants.spec.ts` (mocked API): S5 every state (first page 5, Show more 20,
  more-error, every stage tab, empty by vacancy status, error), S6 every state, S7 validation and the server past-time
  refusal; `match: null` row and page; Withdrawn 200 evicts the old detail; a delayed stage answer after sign-out shows
  nothing; Not selected sends no PUT before confirming and exactly one after, Keep sends none; a delayed CV download
  abandoned on sign-out and on a cross-tab account change; axe on S5, S6, S7 at 1440 and 390

**Checkpoint**: both halves of the loop work.

---

## Phase 6: User Story 4 — Status emails (P2)

**Goal**: one email per emailing change, queued with the change, delivered to Resend with retries in order.

**Independent test**: spec US4 — recording sender; which stages queue, content, a failing sender, order.

- [X] T023 (sol) [US4] Tests `tests/applications/test_outbox.py` (fail first): exactly one outbox row (unique
  `(application_id, version)`) in the change's transaction for interview, interview edit, offer, hired, rejected; none for shortlisted, withdraw, Undo, no-op or a
  refused change (and none if the change rolls back); the email describes its own change (stage, interview `at` shown
  with the employer's offset, location, note, title, company, "Not selected" wording, link to `/app/applications`) even
  after later changes; `run_once()` sends the oldest unsent row per application only — a second change waits until the
  first is sent; two sender instances never claim one row twice (`SKIP LOCKED`); no transaction is open during the send; every send
  carries the idempotency key `application-email-<row id>` and a 30 s timeout; temporary failures (timeout, network,
  429, 5xx) → backoff 30 s, 2 min, 10 min, 1 h, then every 6 h with no limit, later emails of that application wait,
  `application_email_retrying application_id=<id> attempts=<n>` logged from the 6th attempt; a permanent 4xx → `failed_at`,
  `application_email_failed application_id=<id>` and the next email proceeds; accept-then-crash → the retry uses the
  same key; a worker whose lease expired and was re-claimed finalizes nothing (claim token); sent rows lose recipient
  and content; only sent / failed rows older than 30 days are deleted; a student's fresh `GET /api/student/applications`
  right after the change shows it; SC-002: with a working recorder `sent_at - created_at` ≤ one loop interval
- [X] T024 (sol) [US4] `src/applications/outbox.py` (research R6) and, in `tests/applications/test_headers_logs.py`,
  the full-chain check moved from T004: no note, email, contact or interview text in any log record of a full apply →
  stage → email → withdraw run, including validation errors and a forced error. `enqueue()` called by the stage change in its
  transaction; `run_once()` and the loop (every 5 s) started and stopped in the lifespan of `src/main.py`; sends through
  `src/auth/emailer._send_email`, extended with an optional idempotency key (Resend SDK send options) and a timeout,
  auth emails unchanged (plain English copy, HTML-escaped values); a local capture sender selected by
  `EMAIL_CAPTURE_DIR` (writes files, sends nothing) and the sender refused to start against a non-production database
  without it (quickstart)

**Checkpoint**: emails work.

---

## Phase 7: User Story 5 — Delete a vacancy published by mistake (P2)

**Goal**: delete in any status while the vacancy has no applications now.

**Independent test**: spec US5 — delete open / paused / closed without applications; refused with a withdrawn one;
forced races; purge → delete.

- [X] T025 (sol) [US5] Tests `tests/vacancies/test_delete.py` (update the draft-only tests; fail first): 204 for draft,
  open, paused, closed without applications; any application, withdrawn included → 409 `has_applications`; a student
  account purged → its applications gone → delete 204; stale version → existing 409; missing or another employer's →
  404; `has_applications` on list items, detail, write answers and the conflict payload; after a delete: catalogue and a
  fresh `GET /api/student/matches` (that ranked it before) → 200 without it, details → 404 `opportunity_unavailable`, no
  500; SC-007 forced winners with two connections: delete commits first → apply 404 `opportunity_not_found`; the DELETE
  statement paused after its `NOT EXISTS` snapshot while an apply commits → delete fails on `fk_applications_vacancy` →
  rollback → 409; never an application without its vacancy
- [X] T026 (sol) [US5] `DELETE /api/company/vacancies/{id}` in `src/vacancies/router.py` (research R13): drop the
  draft-only rule and the draft-specific zero-row fallback; explicit classification (missing / version / applications);
  FK violation caught after rollback by constraint name only; `has_applications` on every vacancy projection in
  `src/vacancies/schemas.py` / `repository.py`
- [X] T027 (ui-builder) [US5] Wire S8 (ui-spec §2 S8): `hasApplications` in
  `frontend/src/features/company-vacancies/model.ts`; `actionsFor(status, hasApplications)` in `actions.ts` — "Delete
  draft" / "Delete vacancy" in every status's "⋯" only without applications, on the list and the vacancy page; dialog
  copy per ui-spec; 409 `has_applications` → "Delete didn't apply" notice with [Close vacancy], without the button when
  the vacancy is already closed; extend `frontend/e2e/company-vacancies.spec.ts` (each status, refused path open and
  closed, hidden with applications) with axe at 1440 and 390

**Checkpoint**: all five stories done.

---

## Phase 8: Data, docs and checks

- [X] T028 (sol) Realistic invented applications in `src/scripts/matching_seed.py`: `--applications` is accepted only
  with `--candidates` (existing modes unchanged; isolated databases only, the 011 guard); any rerun, also plain
  `--candidates` after an applications seed, deletes the fixture's application and outbox rows before the fixture
  vacancies (RESTRICT) and keeps non-fixture data; if a non-fixture application references a fixture vacancy the seed
  stops with a message instead of deleting it. Research R12:
  every stage on the main opportunity with realistic notes; ≥ 24 in New; interview details; a withdrawn-and-reapplied
  pair; a rejected student; a hidden student who applied; a student who replaced their CV after applying; a paused and a
  closed vacancy with applicants; one open vacancy without applications to delete; separate students for the quickstart
  scenarios (apply, double send, interview-to-withdraw); a "Load test: Data Intern" vacancy with 500 applicants for
  SC-005 timing; invented company and university names only; accounts, the password and the fixture names printed. Tests in `tests/scripts/test_matching_seed.py`
  (second run idempotent, non-fixture rows kept)
- [X] T029 (docs-sync) Update `design-system/ia.md`: vacancy lifecycle — any status without applications can be deleted;
  flow 4 applicant route `/company/vacancies/:id/applicants/:applicationId`; `/app/applications` and the nav item; the
  CV exception for applicants; details of a paused / closed opportunity the student applied to; also `specs/004-student-opportunities/contracts/opportunities-api.md` (inactive details
  open with the caller's application history, R14) and the stale draft-409 docstring in `src/vacancies/rules.py`; the 002 vacancies contract (delete is no longer draft-only)
- [X] T030 (verifier) Full checks: `uv run pytest` (schema `w012`), `npm run build`, `npm run lint`, `npm run lint:css`,
  `npx playwright test` — real output
- [X] T031 (design-qa) Design QA (`/speckit-design-qa`, after_implement hook); the main session saves the report to
  `specs/012-applications/design/qa-report.md`
- [X] T032 (quickstart-runner) Walk `quickstart.md` in a headless browser against servers the main session starts hidden
  on `novio_qs012` seeded by T028, with `EMAIL_CAPTURE_DIR` set (nothing leaves the machine); time the Apply flow
  (click on Apply → "Application sent" toast, SC-001) and, on "Load test: Data Intern", the vacancy page and an
  applicant page five times each (SC-005); check captured emails appear within 10 s in change order (SC-002)
- [ ] T033 (docs-sync) README, CHANGELOG, `specs/backlog.md` (applications ✅), quickstart and these checkboxes; the
  version (0.12.0) and `pyproject.toml` / `uv.lock` / `frontend/package.json` / `package-lock.json` at the PR, after the
  owner's word
- [X] T034 (code-reviewer) Review the diff before the PR is proposed; findings fixed as a class

---

## Dependencies

- T001 → T002–T004. T003 [P] with T002. T004 before T007.
- US1: T005, T006 → T007 → T008; T009 may start on the mocked API after T003; T010 after T009.
- US2: T007 → T011 → T012; T013 on the mocked API; T014 after T013.
- US3: T007 → T015, T016, T017 → T018 → T019, T020; T021 on the mocked API; T022 after T021.
- US4: T018 → T023 → T024 (the stage route calls `enqueue()`).
- US5: T007 → T025 → T026 (the race tests need apply); T027 on the mocked API.
- T028 after T018, T024 and T026. T029 any time. T030–T034 last, in that order. One heavy run at a time (pytest, build,
  Playwright) across all agents.

## Parallel examples

- After Phase 2: implementer-sol works the backend US1 → US2 → US3 → US4 → US5 one task at a time on pytest; ui-builder
  takes T009–T010, T013–T014, T021–T022, T027 on the mocked API meanwhile (never two heavy runs at once).
- T003 alongside T002; T029 any time.

## Implementation strategy

MVP = Phase 1–3 (a student can apply). US2 and US3 complete the loop; US4 and US5 are part of 012 (owner) — 012 ships
only with all five.
