---
description: "Task list for 008-profile-analysis: Profile Analysis"
---

# Tasks: Profile Analysis

**Input**: Design documents from `/specs/008-profile-analysis/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/profile-analysis-api.md, quickstart.md, ui-spec.md
(**Approved 2026-11-30**), ux-rationale.md (§ 13–17 final)

**Tests**: REQUIRED (constitution IV, V): API tests on `novio_test` (`TEST_DATABASE_URL`) with an injected
`httpx.MockTransport` and a controllable clock, never the network; Playwright + axe with a mocked API per story, one suite at
a time in the foreground.

## Novio UI rules for tasks

- Views are wired, not redesigned. Approved views: `frontend/src/features/profile-analysis/views/`
  (`ProfileAnalysisView.tsx`, `AnalysisLink.tsx`, `parts.tsx`, `analysis.module.css`), `frontend/src/features/profile-analysis/model.ts`
  (types, copy, `SECTION_TARGET`, `shownSteps`, `canAutoStart`, `entryStarts`), `StudentProfileView` (`analysis` prop),
  `StudentProfileEditView` (`backLabel`), `SkillsView` (`backLabel`, approved aside density). Screens: ui-spec S1 (entry on My
  profile), S2 (analysis page), plus Edit profile and Skills opened from a step. States, copy, focus and test hooks are in
  ui-spec.md §2; the prototype `/prototypes/008-profile-analysis/{analysis,profile}?state=…` is the reference. Behaviour
  fixed after approval (no visual change): research R12–R14, ui-spec revision 12. Tasks marked **(ui-builder)** go to the
  `ui-builder` agent; tasks marked **(sol)** go to `implementer-sol`; the rest to `implementer`.
- Invented data only. The real AI service is never called by tests or agents.
- Rules that apply to every task: only FR-005 data leaves the server, masked (research R3); lock order profile row first
  (R7); `Cache-Control: no-store` on every `/api/student/profile-analysis` response, errors and unexpected 500s included; no
  key, input or answer in logs (R2); AI text is shown as plain text only; every client `State` is checked by account and age
  (R10).

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Move the bounded reader and client construction of `src/student_skills/scaledown.py` (1 MB raw or decoded,
  gzip/deflate only; `verify=True, follow_redirects=False, trust_env=False`; injectable transport) to `src/scaledown_http.py`;
  `src/student_skills/scaledown.py` imports it; behaviour unchanged — the existing `tests/student_skills/` pass unmodified
  (research R1)

## Phase 2: Foundational

- [X] T002 (sol) Models in `src/profile_analysis/models.py`, registered in `src/models.py`, `src/scripts/create_tables.py`,
  `tests/conftest.py`, exactly per data-model.md: `profile_analyses` (`profile_id` integer PK FK `student_profiles.id` `ON DELETE
  CASCADE`; `made_at` timestamptz not null; `fingerprint` char(64) not null; `notes` jsonb not null "0..3 of `{field, shown:
  str | null, missing: str | null}` (each ≤ 80)"; `strengths` jsonb not null "1..5 of `{title ≤ 60, reason ≤ 160}`";
  `improvements` jsonb not null "1..5 of `{id, kind: skill | profile, title ≤ 60, reason ≤ 160, section: AnalysisSection |
  null, skill: str ≤ 40 | null}`"; `hidden` jsonb not null default `[]`; checks `jsonb_array_length(strengths) BETWEEN 1 AND
  5`, same for `improvements`, `jsonb_array_length(notes) <= 3`, `jsonb_array_length(hidden) <= 5`);
  `profile_analysis_runs` (`id` uuid PK from the application; `profile_id` indexed, FK cascade; `started_at`, `deadline_at`
  timestamptz not null; `sent_at`, `finished_at` nullable; `outcome` enum `profile_analysis_outcome` (`done`, `incomplete`,
  `unavailable`, `failed`) nullable; check `(finished_at IS NULL) = (outcome IS NULL)`; partial unique index on `profile_id`
  where `finished_at IS NULL`). Upgrade test `tests/profile_analysis/test_upgrade.py` on `novio_test`, separate from
  `create_all`: build a populated 0.8.0 schema (profile, skills, suggestions, a CV row, a `cv_analyses` row), run the
  `create_tables` upgrade twice; existing rows byte-identical, the enum, both tables, checks and the partial index exist,
  deleting the profile cascades to both new tables
- [X] T003 [P] `src/profile_analysis/inputs.py` with tests `tests/profile_analysis/test_inputs.py` (DB-backed on `novio_test`)
  per research R3: the input object from one read (serialization rules of R3: labels, `gpa` "3.67", list orders); masking
  of `[email]`, `[phone]`, `[link]` in About and project title/description with regex constants and positive/negative cases
  ("Python 3.13", "2025", "3.67", "C#", "Node.js", "ASP.NET" untouched; `a.b@x.kz`, `+7 (701) 123-45-67`, `https://…`,
  `www.…`, `github.com/user`, `@handle` masked); demand reusing `src/opportunities/repository.py` `_active(now)` with a fixed
  `now` (counted once per vacancy and skill, top 10 by count then name) — tests: vacancy of an employer without a company
  profile, closed, expired, other field, a research opportunity, a duplicate skill within one vacancy; fingerprint per R3
  (unmasked, `skills` and `languages` sorted, without demand). Tests: a profile with name, phone, email, links, city and a
  CV, and the same private values written inside About and a project, produces an object with none of them (SC-003);
  changing phone or city keeps the fingerprint; changing major, a field, a skill, a project, a language, About, or a
  contact inside About changes it; reordering skills alone does not; a new vacancy changes demand only
- [X] T004 [P] `src/profile_analysis/answer.py` with unit tests `tests/profile_analysis/test_answer.py` per research R5, R6:
  malformed envelope → failed (not JSON, not an object, a list missing or not an array); item rules (wrong-typed member,
  empty, over limit dropped; exactly 60 / 160 / 40 / 80 kept, 61 / 161 / 41 / 81 dropped or null); step filtering (no
  target, listed skill by `skill_key`, `looking_for` with no fields, duplicates by section / skill key / title
  case-insensitive with the first winning, past 5); strengths dedupe; notes matching (unknown field dropped, repeated field
  first wins, missing field `{null, null}`); ids `s1`…; usable only with ≥ 1 strength **and** ≥ 1 step — strengths-only and
  steps-only answers fail
- [X] T005 [P] `src/profile_analysis/client.py` with unit tests `tests/profile_analysis/test_client.py` (research R1, R2, R4):
  the request exactly as R1 (constant URL, `x-api-key`, model `toolcall`, the system message with the copy rule, its good/bad
  examples and the masked-placeholder rule, tool `submit_analysis` with the R4 schema, forced `tool_choice`, no
  `response_format`, no `stream`); whole call inside `asyncio.timeout`; outcome mapping exactly as the R2 table, distinguishing
  a confirmed no-send (`ConnectError` / `ConnectTimeout`) from unknown delivery (R7); a transport-level test decodes the sent
  body and checks it equals the T003 object and contains none of the seeded private values; failures logged by type only
- [X] T006 [P] SC-002 tooling: `tests/profile_analysis/fixtures/sc002_profiles.json` with 6 invented profiles (reuse the
  2026-11-29 invented profiles if available, otherwise invent: backend-no-docker, data-analyst, designer-no-projects,
  mobile-junior, graduate-with-gpa, no-fields) and `src/scripts/profile_analysis_check.py` that runs them through
  `inputs` → `client` → `answer` with the real key from `.env` and prints every line per profile (never run by tests or
  agents; quickstart SC-002)

## Phase 3: User Story 1 - See the analysis (P1) 🎯 MVP

**Independent test**: with 5+ skills open the analysis from My profile, it runs at once, shows notes, steps and strengths;
reload shows the same; a step leads to Edit profile or Skills and back; hide a step; a failure offers Try again.

- [X] T007 [US1] (sol) Service `src/profile_analysis/service.py` + `src/profile_analysis/repository.py` exactly per research
  R7–R9, mirroring `src/student_skills/analysis.py` (90–135, 155–193) and `repository.py` (50–61): admission slot reserved
  before the insert and released when the task ends; `expected_made_at` compared under the profile lock; 202 snapshot read
  before scheduling; claim (unclaimed, ≥ 10 s left, ≥ 5 skills, limit rechecked, then `sent_at`); call; conditional finish
  that discards when the profile is gone; logical expiry and retirement on the next POST; limit and pruning by
  `coalesce(sent_at, started_at)`; tasks on `app.state` cancelled and awaited in the lifespan of `src/main.py` before the
  engine is disposed; the `State` snapshot in one `REPEATABLE READ, READ ONLY` transaction with every contract field
  (`has_saved`, `out_of_date` by fingerprint, analysis withheld when incomplete, `running`, `last`, `remaining`, `resets_at`,
  `now`)
- [X] T008 [US1] (sol) Router `src/profile_analysis/router.py` + `schemas.py`, registered in `src/main.py` under
  `/api/student/profile-analysis`: `GET` (no trailing slash), `POST /runs`, `PUT /hidden` exactly per
  contracts/profile-analysis-api.md (order of checks; size-capped body read after the session check; strict types;
  sanitized `422 malformed`; every 409 except `account_changed` and 429 with `state`; `analysis_changed` for POST and PUT;
  PUT never calls the AI and is not counted); `no-store` on every response under the base, also errors from the origin
  middleware, the session dependency, validation and an unexpected 500
- [X] T009 [US1] API tests `tests/profile_analysis/test_runs.py`, `test_lifecycle.py`, `test_hidden.py`, `test_access.py`:
  every POST and PUT status and code; outcome mapping; filtered answer stored; unusable answer fails and keeps the old
  analysis; claim refused (skills below 5, < 10 s left, limit) is not sent and not counted; connect failure not counted,
  read timeout counted; late finish after the deadline discarded; profile deleted before the claim and during the call → no
  row resurrected; expired run reported `failed` by GET and retired by POST; restart (run left unfinished, service rebuilt)
  reads correctly; shutdown cancels and awaits; two simultaneous starts → one run; five simultaneous starts from different
  profiles with capacity 4 → one 503, no orphan row; delayed dispatch across the pruning cutoff is still counted;
  `expected_made_at` stale (first-run tab after another tab finished; update over a replaced analysis) → 409, not counted;
  hide, unhide, stale `made_at`, unknown id, oversize body, last write wins, a new analysis resets `hidden`; stale
  `account_id` on POST and PUT → 409 `account_changed`; guest 401, employer 403, no profile 403, other student sees only
  their own, foreign origin 403 with no-store; profile and account deletion remove both tables' rows
- [X] T010 [US1] (sol) `keep_suggestions` in `src/student_skills/{schemas,router}.py` per research R12 and the contract
  section "Change to the skills API": strict JSON boolean, default `false`; `true` always takes the existing
  "delete only saved keys" branch of `router.py` 165–169. Tests in `tests/student_skills/test_save.py`: absent and `false`
  behave exactly as 0.8.0 (all existing save tests unchanged); `true` with an overlapping suggestion deletes only that one
  and bumps the version, without overlap keeps all and does not bump; new suggestions arriving while editing are kept;
  `"true"` string → 422; `skills_changed` and the 30-skill limit unchanged
- [X] T011 [US1] (ui-builder) `frontend/src/features/profile-analysis/{api,hooks}.ts` and `ProfileAnalysisPage.tsx`, route
  `/app/profile/analysis` under the student layout and profile guard in `frontend/src/app/router.tsx`: wire ui-spec S2 (load,
  load error, session ended, running with both loader phases and the 15 s line, also when a run is already active at mount;
  polling every 1.5 s while running also in a background tab; refetch on focus and once at `resets_at`; result, failed,
  busy, limit, unavailable) with the tray precedence of research R14; client rules of R10 (account and age check on every
  `State` including error bodies, as `frontend/src/features/skills/hooks.ts` 21–32; 401 hides content and stops polling;
  409 `analysis_running` adoption; a lost POST response reconciled by GET, never retried); first run of R13 (`start=1`
  **and** router state `fromEntry`, consumed synchronously with a ref guard, `expected_made_at` on every POST); Hide / Undo /
  Show again per R11 (serialized full-set PUTs, optimistic overlay until settled, rollback to server `state`, Undo bound to
  `made_at` + id); notes always from the stored analysis; focus and live region per ui-spec; snake_case mapped to `model.ts`
- [X] T012 [US1] (ui-builder) S1 in `frontend/src/features/profiles/StudentProfilePage.tsx`: pass `analysis` to
  `StudentProfileView` (button beside Edit profile; navigates with `?start=1` and router state `{fromEntry: true}` only when
  `entryStarts`; an analysis load error leaves the rest of My profile usable); default analysis mocks in
  `frontend/e2e/support/profiles-api.ts` so `profiles.spec.ts`, `cv.spec.ts`, `skills.spec.ts` and `opportunities.spec.ts`
  keep working
- [X] T013 [US1] (ui-builder) Round trip per research R12: the analysis page builds `/app/profile/analysis?step=&made=` with
  URL APIs; `StudentProfileEditPage.tsx` accepts `back` (exact-path validation), back label "Profile analysis", scrolls to
  `#section`, successful Save → return path + `edited=<section>`, Back/Cancel → return path only; `SkillsPage.tsx` /
  `useSkillsPage.ts` accept `?add=&back=` (seed the skill once after the signed-in account's state loaded; already saved →
  nothing; full list → 007 message; send `keep_suggestions: true` in `frontend/src/features/skills/api.ts` and both e2e mock
  handlers; successful Save uses the existing leave-blocker bypass and returns; Discard/Back returns without saving); the
  analysis page derives "added" from the skills query and "edited" from sessionStorage keyed by account + `made_at`, focuses
  `li#step-{id}` only when `made` matches, else the tray heading; one toast "Saved"; Choose fields and Add skills carry
  `back` without `step`
- [X] T014 [US1] (ui-builder) The approved 007 Skills aside density in the real page (no CV file line, compact waiting, one
  action row with the count, Search again in the footer) and the 7 broken assertions in `frontend/e2e/skills.spec.ts` (lines
  93, 94, 110, 111, 239, 298, 1154: `skills-file`, "Found in your CV", "Not saved") rewritten to the approved design, not
  deleted
- [X] T015 [US1] (ui-builder) `frontend/e2e/profile-analysis.spec.ts` + `frontend/e2e/support/profile-analysis-api.ts`: entry →
  auto-start → running (both phases; reload continues, no second POST; StrictMode posts once) → result; copied `?start=1`
  without router state does not send; run already active at mount; done, failed, busy, unavailable (key and provider),
  limit, limit after a failed fifth run (reset time shown); lost POST response → GET, no retry; step → Skills (skill
  unsaved, suggestions kept, already-saved skill, full list) → Save → back at the step with "added"; step → Edit profile
  `#projects` → Save → back with "edited"; Back without saving → no marker; stale `made` → tray focus; foreign `back`
  ignored; hide, rapid hide/hide/undo, show again, reload; a polled snapshot during a pending hide does not undo it; a
  `State` of another account is dropped; session ends during a run; long texts at their limits; keyboard only; axe; desktop
  and mobile

## Phase 4: User Story 2 - Keep the analysis current (P1)

**Independent test**: with an analysis, change the major → out of date without a reload; change only the phone → current;
update replaces it; a failed update keeps the old one; the limit says when.

- [X] T016 [US2] Tests `tests/profile_analysis/test_staleness.py`: every FR-005 change through the real profile and skills
  endpoints makes `out_of_date` true, changes to name, contacts, links, city, CV and vacancies do not (SC-004); data changed
  between claim and finish → stored and stale at once; a failed update keeps the old analysis and its hidden set; limit
  window edges and `resets_at`
- [X] T017 [US2] (ui-builder) Out of date on S1 and S2: profile save (003) and skills save (007) invalidate the analysis
  query; "Profile changed" tag on My profile; "Out of date" tag and Update analysis on the page; updating over the old
  result; update failed keeps the old result; limit with analysis ("You can update again …"); an out-of-date analysis never
  updates by itself. e2e in `frontend/e2e/profile-analysis.spec.ts`: edit the profile → out of date without a reload; the
  round trip of T015 then shows out of date; update → new analysis, nothing hidden, markers cleared; update failed; stale
  tab B selects Update after tab A updated → 409 adopted, no second run; limit; axe

## Phase 5: User Story 3 - Incomplete data (P2)

**Independent test**: with 4 skills see the message and Add skills, no start; with a stored analysis see that it comes back;
without fields see "No fields chosen."

- [X] T018 [US3] Tests `tests/profile_analysis/test_incomplete.py`: GET with 4 skills → `complete: false`, `analysis: null`,
  `has_saved` true/false; POST → 409 `profile_incomplete`, nothing stored or counted; back to 5 → the stored analysis
  returns, stale if data changed; no fields looked for → `notes` empty, a `looking_for` step dropped, run succeeds when
  another step and a strength remain; no student profile → 403
- [X] T019 [US3] (ui-builder) Incomplete and incomplete-saved on S1 and S2, no-fields and ready-no-fields states per ui-spec,
  Add skills and Choose fields links per research R12; e2e for each in `frontend/e2e/profile-analysis.spec.ts` (including
  withheld then restored analysis, and an account without a profile sent to onboarding), axe

## Phase 6: Polish

- [X] T020 [P] Documentation (`docs-sync`): `design-system/ia.md` (`/app/profile/analysis`, `?back=`, `?add=`, `?step=`),
  `README.md` (version table, badge, profile analysis), `CHANGELOG.md` 0.9.0 (new tables via `create_tables`, backup first;
  skills PUT `keep_suggestions`; Skills aside changes), `specs/backlog.md` (US-19), quickstart and tasks checkboxes
- [X] T021 Version 0.9.0 in `pyproject.toml`, `uv.lock`, `frontend/package.json`, `frontend/package-lock.json`
- [X] T022 Run the quickstart automated checks one at a time (`verifier`): pytest on `novio_test`, build, lint, lint:css, every
  e2e file
- [X] T023 `code-reviewer` on the branch diff; fix findings as a class
- [X] T023a (sol) Review fixes, server (code review 2026-11-30, items 1, 4, 5, 6, 7): masking of every student-typed string
  sent, with Unicode spaces and bracketed hosts (R3); `auto` on POST and its precondition (R13); request preflight before the
  claim and clearing the run's own `sent_at` on a local pre-dispatch abort (R7); raw strings over 4× limit dropped before
  normalization (R7); `now` taken inside the snapshot transaction with microseconds (R10); tests for each
- [X] T023b (ui-builder) Review fixes, client (items 2, 3, 7, 8, 9, 10): hide private content on account mismatch until `/me`
  confirms, live-account check at every final cache write; `expected_made_at` from the rendered snapshot and `auto`; exact
  `now` comparison; hidden queue scoped to `(account_id, made_at)`; stored notes shown even after all fields are removed
  (R5); Skills step seed merged into the live draft, never replacing student edits; e2e for each
- [X] T024 Design QA (`/speckit-design-qa`) and its fixes
### Changes from the owner's manual check (2026-11-30)

- [X] T027 (ui-designer) ui-spec revision and prototype states: incomplete without a project (message + **Edit projects**),
  incomplete with both missing, and the empty field hint "Nothing in your profile shows {Field} work yet." + **Edit
  projects** replacing "Not enough information." (spec US3 scenario 4, FR-009; research R5); screenshots; owner approval
- [X] T028 (sol) Backend: completeness = 5 skills and 1 project in `read_state`, `_check_complete` and the claim
  (`src/profile_analysis/{repository,service}.py`); `projects_count` and `limits.min_projects` in the state schema;
  409 message "Save at least five skills and one project before analyzing your profile."; note matching by label or key,
  case-insensitive; over-limit title/reason/note shortened at a word boundary with "…" up to 4× (R6), skill names never
  shortened; prompt asks for at least one line per field (`src/profile_analysis/{answer,client,schemas,router}.py`); tests
  in `tests/profile_analysis/` for each (no project → 409 and `complete: false`; removing the last project hides the stored
  analysis; lower-case and key-named notes kept; 81–320 shortened, 321 dropped, skill 41 dropped)
- [X] T029 (ui-builder) Client for T027/T028: `projects_count`, the incomplete panel for each missing part, the empty field
  hint with Edit projects and return to the analysis; e2e in `frontend/e2e/profile-analysis.spec.ts` and the mocks
- [X] T030 Full check run (pytest, build, lints, the e2e suites one at a time), code review of the change, docs sync

### Changes from the owner's second manual check (2026-12-01)

- [X] T031 (sol) AI instructions rewrite: new system prompt and tool schema after the owner's requirements (spec
  Clarifications 2026-12-01): steps with `priority`, `evidence`, `issue`, `reason`, `action`, `example`; notes and strengths
  that cite evidence instead of listing the stack; skill steps tied to the student's fields and stack; no contradictions.
  Live checks on the invented SC-002 profiles, raw output before/after; tests; research R4–R6 updated
- [X] T032 (sol review) Sol High rates T031's live outputs against the owner's requirements; findings fixed in the prompt
- [X] T033 (ui-designer) Step layout for the new fields (ui-spec revision 14), prototype states, screenshots, owner approval
- [X] T034 (ui-builder) Client for T031/T033; e2e
- [X] T035 (sol) Profile texts: project description ≤ 1500 and About ≤ 2000 (schema, DB column upgrade in create_tables,
  frontend counters), line breaks kept end to end and shown; AI request size still bounded; tests
- [X] T036 (sol review → ui-builder) Sol High design review of the project rows on My profile (description and link
  spacing, line breaks); fixes; e2e
- [X] T037 Full check run, code review; docs sync complete (quickstart updated, manual rows added)

### Readable templates (owner, 2026-12-04; brief `design/template-blanks.md`, ui-spec revision 15)

- [X] T038 (ui-designer) ui-spec revision 15, `TemplateBlock` in `frontend/src/features/profile-analysis/views/parts.tsx`,
  `TemplatePart` in `model.ts`, `{parts}` mapping in `views/ModelComparison.tsx`, prototype states `template` and
  `template-legacy`, screenshots `design/screens/template_*`; approved by the owner 2026-12-04
- [ ] T039 (sol) Contract and AI instructions for `suggested_template` as parts, on the OpenRouter path:
  `output/novio-profile-advisor-prompt-sol/response-schema.json` — `suggested_template` is
  `{"parts": [{"text"} | {"hint", "example", "from_profile"}]}` or null, `additionalProperties: false`, at least one blank;
  `system-prompt.txt` — `hint` 1–4 words naming the fact to fill; `example` a short value that reads naturally in the
  sentence; `from_profile: true` only when the value is stated in the supplied profile, otherwise `false` (a plausible
  illustrative value); examples never flow into `suggested_rewrite` or refinement; the existing rules stay (rewrite or
  template at most, never imply an unrecorded result); the text parts and blanks join into one sentence with correct
  spaces and punctuation. `src/profile_analysis/comparison.py` — Pydantic models `TemplateText`, `TemplateBlank`,
  `Template` (structural validation only: types, part shape, lengths, at least one blank; no content filters);
  `Recommendation.suggested_template: Template | str | None` so saved history runs with the old string still load.
  Tests in `tests/profile_analysis/test_comparison.py` (valid parts, a template without blanks rejected, legacy string
  loads), pytest on `novio_test` only
- [ ] T040 (sol) Live check of T039 on invented look-alikes of the two owner profiles (fullstack student with three
  projects; full-stack/AI student with five projects) on `deepseek` and `glm`: raw `suggested_template` before/after,
  `from_profile` set honestly, joins read naturally; fix in the prompt/schema, not with filters. Report to the main session
- [ ] T041 (ui-builder) e2e for S2 revision 15 (`ui-spec.md` S2 part 5b, test hooks `analysis-template`,
  `analysis-example`): default chips show hints; hover and keyboard focus reveal all examples and the "example" marker;
  tap toggles on mobile; a legacy string renders as plain text; a rewrite still wins over a template; axe clean
- [ ] T042 Full check run (`verifier`: pytest on `novio_test`, build, lint, lint:css, the analysis e2e file), `code-reviewer`
  on the change, design QA of revision 15 (`/speckit-design-qa`)

- [ ] T025 The owner follows the quickstart upgrade order, checks manual rows 1–24 with invented profiles and records SC-002
  with `src/scripts/profile_analysis_check.py`
- [ ] T026 After the owner's confirmation: push and open the PR. After the merge and the owner's confirmation: annotated tag
  `v0.9.0` on the merge commit and the GitHub release with the 0.9.0 changelog section

## Dependencies

T001 → T005. T002 → T003, T007. T003, T004, T005 → T006, T007 → T008 → T009. T010 is independent of T007–T009. Frontend: T011
needs the contract (a mocked API is enough) → T012 → T013 (after T010 for `keep_suggestions`) → T014 → T015 → T017 → T019.
T016 after T009; T018 after T009. Revision 15: T038 → T039 → T040 → T041 → T042 (T041 may run alongside T040). Backend and frontend touch different files and may proceed side by side; heavy checks run
one at a time.

## Parallel examples

- T003, T004, T005: separate files, no shared state; T006 after them.
- T010 alongside T007–T009.
- T020 alongside T022 once the code is final.

## Strategy

US1 is the useful increment (see the analysis and act on it); US2 keeps it honest after edits; US3 handles thin profiles.
Ship together as 0.9.0.
