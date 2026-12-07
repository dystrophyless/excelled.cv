---

description: "Task list for 010 Opportunity Matching"
---

# Tasks: Opportunity Matching

**Input**: Design documents from `/specs/010-opportunity-matching/` — [spec.md](./spec.md), [plan.md](./plan.md),
[research.md](./research.md), [data-model.md](./data-model.md), [contracts/matching-api.md](./contracts/matching-api.md),
[ui-spec.md](./ui-spec.md) (Approved, round 7 B + 7a), [quickstart.md](./quickstart.md).

**Tests**: Included. pytest on `novio_test` only (stand-in AI transport, never the live route); Playwright + axe with a
mocked API, one spec per user story (`design-system/quality.md`). A test task written before its code is expected to
fail first; it is finished only when its code task makes it pass.

**Agents**: tasks marked **(ui-builder)** go to the `ui-builder` agent; tasks marked **(sol)** go to `implementer-sol`
(access, privacy, concurrency, database upgrades); every other task goes to `implementer`. Invented data only.

**Format**: `[ID] [P?] [Story] Description` — [P] = can run in parallel (different files, no open dependency).

## Phase 1: Setup

- [X] T001 Add `openrouter_api_key: str = ""` (optional; empty = AI off, research R4) to `src/config.py`, document
  `OPENROUTER_API_KEY` in `.env.example`, pass it to the `api` service in `deploy/compose.yaml` as
  `OPENROUTER_API_KEY: ${OPENROUTER_API_KEY:-}` with one line in `deploy/README.md` on setting the secret (never print
  its value), and add a case to `tests/test_config.py`
- [X] T002 [P] Create `src/matching/__init__.py` and the assets: `src/matching/assets/openrouter-route.json` (model
  `deepseek/deepseek-v4.1-flash-1017`, ordered/only providers `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`,
  no fallbacks, require parameters, ZDR, deny collection, price ceiling and high reasoning, as in 008), `src/matching/assets/response-schema.json` (`{reasons: [{id: int, reason: string
  maxLength 200, evidence: array of 1–3 strings}]}`, no level field) and `src/matching/assets/system-prompt.txt` (one
  sentence per opportunity on why it fits this student; only facts from the input; name skills, projects and
  organisations exactly as written in the input; quotes in `evidence`; no levels, advice or hiring prediction)

---

## Phase 2: Foundational (blocks both stories)

- [X] T003 [P] Implement the pure score in `src/matching/score.py`: input = the student's skill keys, `looking_for_fields`,
  and the opportunity's skills as `(key, display name, kind)` plus its field; output `Score(percent, field_match,
  required: {have: [names], lack: [names]}, nice: {have, lack})` or `None` when the opportunity lists no skills
  (research R1–R2: 70 × Required share + 20 × Nice share + 10 field; a missing part's points go to the other, so a single
  part carries 90; round half up; keys from `src/skills/normalize.skill_key`; FR-003–FR-005, FR-007)
- [X] T004 [P] Unit tests in `tests/matching/test_score.py` (fail until T003): quickstart values (A 80, B 55, C 0, D 100,
  E None; after removing SQL A 45, B 20, D 55), Required-only, Nice-only, field bonus, rounding at .5, duplicate keys,
  case and spacing via `skill_key`
- [X] T005 Implement the skills sentence in `src/matching/skill_sentence.py` from a `Score` (research R9: "Python and SQL
  are on your profile; Docker is not." / "All required skills are on your profile: …" / Nice-only wording; more than three
  names end "and N more") with `tests/matching/test_skill_sentence.py` (after T003)
- [X] T006 (sol) Implement `src/matching/facts.py` and `src/matching/scrub.py`: load a student's saved skill keys and
  names, `looking_for_fields` and the markers `profile_version` (`student_profiles.version`) and `skills_version`
  (`student_skill_states.skills_version`, 1 when no state row); `build_ai_input(...)` from degree, university, major,
  study year, graduated, About, project titles and descriptions, languages with levels, saved skill names, looking-for
  fields and position types ONLY — never phones, messengers, URLs, email or the CV (FR-015); every student text value in
  the payload passes `scrub()` (research R10: emails, phone numbers, URLs and bare domains, @handles, every token of
  `full_name` → `[removed]`); `full_name` is read only to build that mask and never serialized
- [X] T007 (sol) Add `match` to the opportunities answers: `MatchOut` in `src/matching/schemas.py` (`status`
  `scored|not_enough_data|no_skills` with `no_skills` winning, `percent`, `field_match` boolean or null for `no_skills`,
  `required {have, lack}`, `nice {have, lack}`, `reason`); in `src/opportunities/router.py` pass the profile id resolved by
  `require_student_profile` (today it is discarded) into `src/opportunities/repository.py`; the list scores the page only
  with one extra query for the student's skills and always sends `reason: null` (contract "The match object", FR-006)

**Checkpoint**: percents exist in the API; both stories can start.

---

## Phase 3: User Story 1 — See my best matches on their own page (P1) 🎯 MVP

**Goal**: `/app/matches` with up to ten matches by percent, the reading pane and the "Why it matches" sentence (skill
sentence first, the AI sentence swapped in place when ready).

**Independent Test**: twelve active opportunities + one closed best fit → ten rows by percent, closed absent; the pane
shows a grounded sentence; Back restores the row (quickstart 2–4, 6–8).

### Data and AI (backend)

- [X] T008 [US1] (sol) Add models `MatchReason` and `MatchRun` in `src/matching/models.py` and create them in
  `src/scripts/create_tables.py` exactly as in data-model.md: `match_reasons` (PK `profile_id` FK `student_profiles.id`
  ON DELETE CASCADE + `vacancy_id` FK `vacancies.id` ON DELETE CASCADE, indexed; `status` enum `match_reason_status`
  `running, ready, failed, unavailable`; `run_id` uuid FK `match_runs.id` nullable (no SET NULL: runs go only with the profile, which cascades to both tables;
  test: deleting a profile with an unfinished run removes both rows); `reason`
  varchar(200) "NOT NULL iff `status = ready`"; `evidence` jsonb 1–3 strings nullable; `profile_version`,
  `skills_version`, `vacancy_version` int; `attempts` smallint default 0 "0–3"; `retry_at` timestamptz nullable;
  `written_at` timestamptz; checks `ck_match_reasons_ready` `(status = 'ready') = (reason IS NOT NULL)`,
  `ck_match_reasons_attempts` `attempts BETWEEN 0 AND 3`, `ck_match_reasons_running` `(status = 'running') = (run_id IS
  NOT NULL)`) and `match_runs` (`id` uuid PK, `profile_id` FK indexed, `started_at`, `deadline_at` = started + 150 s,
  `finished_at` nullable, `outcome` enum `match_run_outcome` `written, failed, timed_out` "NOT NULL iff finished", `pairs`
  jsonb 1–10 `{vacancy_id, profile_version, skills_version, vacancy_version}`; unique partial index
  `ux_match_runs_running` on `profile_id` where `finished_at IS NULL`). Existing rows untouched; verify a second
  `create_tables` run on `novio_test` is a no-op; rollback = drop both tables and the two enums
- [X] T009 [US1] (sol) Implement the matches query in `src/matching/repository.py` (research R3), always scoped to the
  caller's profile id: opportunities passing 004's `visible_in_search` and sharing ≥ 1 skill key (one SQL with `EXISTS`
  on `vacancy_skills`), score in Python, drop < 25 and no-skills, order percent desc, `published_at` desc, `id` desc,
  first 10; join the pair's `match_reasons` row and expose `reason` only for a `ready` row whose three markers equal the
  current ones; `needs_sentence(pair)` exactly as data-model ("no row, old markers, or `failed` with `attempts < 3` and
  `retry_at <= now`, and it is not `running`"); each item's `rev` = hash of `vacancy_version`, `profile_version`,
  `skills_version`; facts, split, versions and the stored sentence come from one repeatable-read transaction (test: an
  edit between two reads cannot pair an old percent with a new `rev`)
- [X] T010 [P] [US1] Implement the minimal client `src/matching/openrouter.py` (research R4): POST chat completions with
  the route file, `json_object`, full schema appended to the system prompt, 120 s deadline, `OPENROUTER_API_KEY`; injectable
  transport for tests; logs safe metadata including answering provider, never request or answer text
- [X] T011 [P] [US1] Implement the grounding check in `src/matching/grounding.py` (research R6): one non-empty sentence ≤
  200 characters; every `evidence` quote and every named term (skill names from the catalogue and both skill lists,
  student project titles, capitalised multi-word names) found case-insensitively after whitespace collapse in the student
  facts or that opportunity's text; per-id outcomes `ready` / `unavailable` / `failed` (missing) / first-of-duplicates /
  unknown id ignored. Named terms exactly as R6 (catalogue skill names, both skill lists, project titles, runs of 2+
  capitalised words not at the start). Tests in `tests/matching/test_grounding.py`: invented skill from the catalogue,
  invented project title, invented "Nazarbayev University", fake quote, two sentences, 201 characters, empty, missing
  id, duplicate id, unknown id; plus one documented pass case ("Your two internships used Python") showing what the
  check cannot catch (R6, handled by the prompt and SC-007)
- [X] T012 [US1] (sol) Implement `ReasonService` in `src/matching/reasons.py` (research R5, R7; FR-013–FR-018) on 007's
  guard / claim / finish pattern (`src/student_skills/analysis.py`): admission (AI on; pairs needing a sentence; no
  unfinished run; < 12 runs in 24 h; capacity 4 per process; sweep of runs past `deadline_at` first); claim in one
  transaction (`match_runs` with `pairs` + markers, `match_reasons` rows `running` with `run_id`; `attempts` reset to 0
  when the claimed markers differ from the row's previous ones); the task builds the input from T006 (scrubbed) in one
  repeatable-read transaction, drops and releases pairs whose markers changed or whose opportunity is no longer visible
  (`failed`, attempts unchanged, `retry_at = now`), and in the same transaction guards the send (run unfinished, claims
  held, ≥ 10 s before `deadline_at`; otherwise send nothing; no pairs left → finish `written` without a call); the call's
  timeout is min(120 s, time left − 5 s); releases the DB connection, calls T010 with the rest, judges with T011; finish
  in one
  transaction only while the run is unfinished and before `deadline_at`: write pairs still claimed with unchanged
  markers, release changed ones (`failed`, attempts unchanged, `retry_at = now`), set the outcome, clear `run_id`; a
  failed or timed-out run (and the sweep) sets its claimed pairs `failed`, `attempts + 1`, `retry_at = now + 2^attempts`
  minutes, `unavailable` after 3, in the transaction that finishes the run. Register `app.state.match_reasons =
  ReasonService()` in `src/main.py` (at import, shut down in lifespan) like `skill_analysis` (after T008–T011)
- [X] T013 [US1] (sol) Implement `GET /api/student/matches` in `src/matching/router.py` and `schemas.py` (`MatchesOut`)
  per the contract: `state` `matched|no_matches|no_skills`, items with `match`, `reason_text` (AI sentence or T005's skill
  sentence), `reason_source` `ai|skills` and `rev`, `sentences_pending` exactly as the contract (AI on, and an item with
  a skill sentence that is claimed by an unfinished run or needs a sentence with quota left); admits a run without
  waiting; guard
  `require_student_profile` (401, 403 `wrong_role`, 403 `student_profile_required`) with the resolved profile id passed
  to every query; include the router in `src/main.py`
- [X] T014 [P] [US1] (sol) API tests in `tests/matching/test_matches_api.py`: order and ties, ≤ 10, threshold 25,
  closed / past-deadline / paused / draft / no-skills absent (SC-003), `no_skills`, `no_matches`, two students on the
  same opportunities see only their own percents and sentences, 401 / employer 403 / no-profile 403
  `student_profile_required` (FR-019), AI off → every `reason_source: skills`, `sentences_pending` false and no run
  (SC-005), a ready sentence with old markers is not shown
- [X] T015 [P] [US1] (sol) Worker tests in `tests/matching/test_reasons.py` with a stand-in transport and a controllable
  clock: one run under two concurrent reads, 12-per-24 h bound (the 12th run's pairs still report `sentences_pending`
  while it runs), capacity full → no run and still pending, a profile edit or a closed opportunity between claim and
  payload is not sent and is released without an attempt, a profile edit during the call releases the pair, a late
  answer after the sweep writes nothing, a task delayed past the sweep never calls the provider, no pairs left → no
  call, restart sweep counts one attempt per claimed pair, backoff and `unavailable`
  after 3, a pair in backoff past the window is not pending, the first claim after an edit of an exhausted pair resets
  attempts, ungrounded → `unavailable`
- [X] T016 [P] [US1] (sol) Privacy tests in `tests/matching/test_privacy.py`: an invented student with name, phone,
  email, Telegram handle and GitHub link inside About, a project description, the university and a skill name, and the
  student's name and phone inside an opportunity description → none in the request body; a unique marker string present only in the student's stored CV is not in it; contact fields are
  never serialized (FR-015)
- [X] T017 [P] [US1] Performance test `tests/matching/test_performance.py` on `novio_test`: 200 active invented
  opportunities, a student with 20 skills, AI off → `GET /api/student/matches` p95 < 300 ms over 30 calls; the catalogue
  list makes at most one more query than before (count with an SQLAlchemy event listener) (SC-002)

### Page (frontend)

- [X] T018 [US1] (ui-builder) Wire S1 Matches (ui-spec §2 S1, approved view
  `frontend/src/features/matches/views/MatchesView.tsx`): `frontend/src/features/matches/api.ts`, `hooks.ts` (`useMatches`
  per the contract's client rule and research R8: on entry wait for a fresh network answer, not the warm cache
  (`refetchOnMount: "always"`, snapshot only from a response fetched after mount); the current account's frozen snapshot
  of rows and order; while `sentences_pending`, quiet re-read every 10 s for at most 3 min, swapping in an AI sentence
  only for a row with the same id and `rev` that still shows a skill sentence; failed re-reads ignored; snapshot keyed by
  the account and dropped, with pending reads cancelled, on sign-out or account switch), `model.ts` (API → `MatchItem`
  with `rev`; drop `work`/`facts`, ui-spec §5) and `MatchesPage.tsx` (`?selected=` in the address, `restoreFocus` on
  return, the first row if the selected id left the set, Try again)
- [X] T019 [US1] (ui-builder) Route `/app/matches` (student) in `frontend/src/app/router.tsx`; add "Matches" (icon
  `match`) before "Opportunities" to `STUDENT_NAV` in `frontend/src/app/layouts/layouts.tsx`; in
  `frontend/src/features/opportunities/OpportunityPage.tsx` build the back link "← Matches" to
  `/app/matches?selected=<id>` when opened from Matches and keep "Matches" current; remove the prototype-only
  `StudentNavContext` override and update `frontend/src/prototypes/010-opportunity-matching.tsx` in the same change
  (FR-011d, FR-011e)
- [X] T020 [US1] (ui-builder) e2e `frontend/e2e/matching.spec.ts` (mocked API, ui-spec §2 S1 test hooks): ten rows by
  percent with bars, pane content and `match-why`, keyboard selection, Open opportunity → Back restores selection and
  focus, Back when the selected row left the set focuses the first row, sentence swaps in place (`data-source` skills →
  ai) while rows and order stay, a re-read with a removed row / a changed `rev` / a new row changes nothing else, a
  failed re-read is ignored, re-entry within 30 s shows the fresh answer not the cached one, < 1024 dialog, loading, no
  matches, no skills, error + Try again, axe on each state

**Checkpoint**: US1 works alone (catalogue and details may still lack the new match UI).

---

## Phase 4: User Story 2 — Match percent in the catalogue and the details (P1)

**Goal**: the same percent on cards and in details, with the skills summary on cards and the full split, caption and
"Why it fits" in details.

**Independent Test**: one opportunity shows the same percent in Matches, catalogue and details; details counts "x of y"
including "0 of N" (quickstart 1 and 5).

- [X] T021 [US2] (sol) `GET /api/student/opportunities/{id}` sends `match.reason` (current ready sentence only, never
  admits a run, FR-012a) in `src/opportunities/repository.py`, scoped to the caller's profile id (after T007, T009)
- [X] T022 [US2] (sol) API tests in `tests/opportunities/test_list.py` and `tests/opportunities/test_detail.py`: `match`
  on every item and on details, `not_enough_data`, `no_skills` (wins over `not_enough_data`), list `reason` always null,
  details `reason` only when current, two students on the same opportunity get their own percent and sentence, the same
  percent as `/api/student/matches` for the same pair (SC-004); existing sorts, filters and paging unchanged (after T013,
  T021)
- [X] T023 [US2] (ui-builder) Map `match` in `frontend/src/features/opportunities/api.ts` and `model.ts` to the
  `OpportunityMatch` view type (make `fieldMatch` `boolean | null`, null for `no_skills`), then wire S2 and S3 (ui-spec §2 S2–S3, approved views
  `frontend/src/features/opportunities/views/OpportunitiesListView.tsx` and `OpportunityDetailsView.tsx`): card percent +
  summary line + "Not enough data to match" note; details tray (percent, caption, "Why it fits" only when `reason`,
  `MatchBreakdown`, field line, no-skills note with "Add skills" to `/app/profile/skills`); mobile summary + "See match
  breakdown"
- [X] T024 [US2] (ui-builder) Extend `frontend/e2e/opportunities.spec.ts` (mocked API): card percent and summary,
  not-enough-data note, no-skills (no percents), details breakdown with "0 of 2", "Why it fits" present / absent, mobile
  390 order, axe

---

## Phase 5: Polish & cross-cutting

- [X] T025 Wire-format checkpoint (research R4), main session: one live call on one invented student and three invented
  opportunities; `json_object` answer parses and validates against the schema; record answering provider, tokens and cost. If not, stop and ask the owner
- [X] T025a Seed script `src/scripts/matching_seed.py` (refuses to run when `ENVIRONMENT=production`): `--quickstart`
  creates quickstart.md's employer, opportunities A–E (E inserted directly as legacy data with no skills) and two
  students; `--live-set` creates the SC set: 10 invented students and 20 invented opportunities such that every student
  has at least 10 opportunities at 25 % or more, with each student's best fit labelled in
  `specs/010-opportunity-matching/reference/matching-set.json` before any run; `--cold` creates 10 more invented
  students of the same shape that nobody has opened Matches for (used only by T026's SC-006 timing, never by T025b)
- [X] T025b Prompt-critic round (main session, `prompt-critic` agent) on the system prompt, schema and the live outputs of
  a first run on the live set, before any prompt change and again after each prompt round (CLAUDE.md); fixes go into the
  prompt and schema
- [ ] T026 (script done; live run skipped by the owner for 0.10.0, 2026-12-07) Live check script `src/scripts/matching_check.py` (after T025, T025a): on the live set reports SC-001 (best fit
  in the first three rows for ≥ 8/10), SC-007 (≥ 80 % of matches get a shown AI sentence; all shown sentences listed for
  the hand review) and tokens and cost per run; SC-006 by a Playwright script against the running app: 10 cold opens
  (the `--cold` students, quota and slots free, AI on); in each, the script records for each of the ten row ids the
  moment its sentence turns AI (selecting each row in turn and reading `match-reason[data-source]`, or the re-read
  responses in the page's network log for those ids); a run passes when all ten ids are AI within 60 s of navigation; a
  timeout or an id never seen as AI fails the run; pass when ≥ 9/10 runs pass. Run by the main session only; never in CI
- [X] T027 [P] (ui-builder) Styleguide: `MatchBars` section and the Split view reference
  (`frontend/src/pages/styleguide/templates/split.tsx`) match the approved page and `design-system/templates.md` (Split
  view, round 7 B) and `patterns.md` §18
- [X] T028 [P] Version 0.x minor bump for the feature: `CHANGELOG.md`, README version table and badge, `pyproject.toml`,
  `uv.lock`, `frontend/package.json`, `frontend/package-lock.json` (docs-sync)
- [X] T029 Full check run (verifier): build, oxlint, lint:css, pytest on `novio_test`, Playwright; then walk
  `quickstart.md` (quickstart-runner); then `/speckit-design-qa`

---

## Dependencies & Execution Order

- Setup (T001–T002) → Foundational: T003 → T004 passes, T005; T006; T007 (after T003).
- US1 backend: T008 → T009 → T012 → T013; T010 and T011 in parallel with T009; T012 needs T006, T008–T011; T014–T016
  after T013; T017 after T013.
- US1 frontend: T018 → T019 → T020; they use a mocked API and may start once the contract is fixed.
- US2: T021 after T007 and T009; T022 after T013 and T021; T023 after T007; T024 after T023.
- Polish after both stories: T025 and T025a → T025b → T026; T027, T028 in parallel; T029 last.

## Parallel examples

- Foundational: T003 with T006; then T004, T005 and T007.
- US1: T010 and T011 alongside T009; T014, T015, T016, T017 together once T012–T013 are in; T018 (ui-builder) alongside
  the backend.
- US2: T022 and T023 together.

## Implementation Strategy

1. MVP = Phase 1–3 (US1): Matches works with skill sentences even with the AI off; then the AI sentences.
2. Add US2 (percent in catalogue and details).
3. Polish: wire-format checkpoint, seed, prompt-critic, live check on invented data, version bump, full checks,
   quickstart walk, design QA.
