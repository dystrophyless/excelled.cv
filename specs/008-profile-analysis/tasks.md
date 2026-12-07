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
- Invented data only. The real AI service is never called by tests; agents call it only in the live-check tasks the owner
  allowed (T040, T056), on invented profiles.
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
- [X] T039 (sol) Contract and AI instructions for `suggested_template` as parts, on the OpenRouter path:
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
- [X] T040 (sol) Live check of T039 on invented look-alikes of the two owner profiles (fullstack student with three
  projects; full-stack/AI student with five projects) on `deepseek` and `glm`: raw `suggested_template` before/after,
  `from_profile` set honestly, joins read naturally; fix in the prompt/schema, not with filters. Report to the main session
- [X] T041 (ui-builder) e2e for S2 revision 15 (`ui-spec.md` S2 part 5b, test hooks `analysis-template`,
  `analysis-example`): default chips show hints; hover and keyboard focus reveal all examples and the "example" marker;
  tap toggles on mobile; a legacy string renders as plain text; a rewrite still wins over a template; axe clean
- [X] T042 Full check run (`verifier`: pytest on `novio_test`, build, lint, lint:css, the analysis e2e file), `code-reviewer`
  on the change, design QA of revision 15 (`/speckit-design-qa`)

### AI questions flow (owner, 2026-12-04; ui-spec revision 16, S3)

- [X] T043 (ui-designer → design-architect) ui-spec revision 16 S3, `frontend/src/features/profile-analysis/views/RefinementDialog.tsx`
  + `refinementDialog.module.css`, flow state `refinementFlow.ts`, kit `Modal` (pinned header and footer, scrolling body,
  `100dvh` cap, `footerInset`), mocks and prototype `/prototypes/008-profile-analysis/refine` (22 states), screenshots
  `design/screens/rev16_*`, rationale `design/ux-rationale-s3.md`; approved by the owner 2026-12-04

### Production on OpenRouter (owner, 2026-12-04; spec Session 2026-12-04, US4, FR-022–026; research R16–R19)

Owner decisions: one model `deepseek/deepseek-v4.1-flash-1017` via OpenRouter (ZDR; see routing update below);
the advisor analysis runs inside `/runs`; picker, SQLite history and NeuralDeep/ScaleDown analysis code are removed;
analysis deadline 330 s, wording 120 s; capacity 8 analyses and, separately, 8 wording requests per process; wording limit
20 per 24 h, the dialog warns on open at 0; no wording on an out-of-date analysis; a step without a section is shown with
"Edit profile"; skill steps keep the filled-in skill; old-format dev analyses are deleted; assets in git under `src/`.
Sol may run live checks on invented profiles (owner, 2026-12-04). Server checks are structural only; semantic grounding
is the prompt's job, measured live (SC-002, SC-008).

Owner decision 2026-12-05 after Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR and data collection denied. Use `order` and identical `only`, $0.10/$0.40 per million prompt/completion caps, and no out-of-list fallback.

Reasoning effort high, owner 2026-12-05, from `reference/advisor-eval/reasoning-2026-12-05.md`.

- [X] T044 (sol) Advisor assets in git: move `system-prompt.txt`, `response-schema.json`, `refinement-response-schema.json`
  from `output/novio-profile-advisor-prompt-sol/` and the `deepseek` row of `output/novio-profile-benchmark-review/routes.json`
  (as `openrouter-route.json`: model, provider order, `zdr`, `max_price`) into `src/profile_analysis/assets/` (no `.bak`
  files). New `src/profile_analysis/assets.py` loads them once at import and validates the JSON. Name the prompt's
  ANALYSIS and REFINEMENT sections. Tests `tests/profile_analysis/test_assets.py`: every asset is tracked (`git ls-files`)
  and loads; route is `deepseek/deepseek-v4.1-flash-1017`, ordered endpoint allowlist, `zdr: true`; a clean `git
  archive` of `src/` contains them (what the Dockerfile copies)
- [X] T044a (sol) Wire-format checkpoint (research R16): with invented data, call the original ZDR route with
  `response_format: json_schema` strict for BOTH schemas (analysis and refinement) and record status, `finish_reason`,
  schema conformance and duration in `specs/008-profile-analysis/reference/live-2026-12-04.md`. If the route refuses or
  ignores the schema, STOP and report to the main session (the owner decides; no silent fallback to `json_object`)
  Result (owner, 2026-12-04, `reference/live-2026-12-04.md`): strict `json_schema` works on the route; the analysis
  schema on the wire is derived from the full one without `allOf` and `contains` (provider cannot compile them); the
  refinement schema goes unchanged. The full schema stays the contract in tests; `normalize` (T046) enforces the dropped
  rules and drops an item that breaks them, except rewrite + template, where the rewrite wins (data-model).
  **Superseded (owner, 2026-12-04, A/B in `reference/live-2026-12-04.md`):** strict `json_schema` on this route returns
  schema-valid placeholders ("I", empty lists) in 3 of 3 runs; `json_object` with the full schema appended to the system
  prompt returned real advice in 3 of 3. Production uses `json_object` + full schema in the prompt for both operations, no
  wire schema; the server validates against the full schema and `normalize` as before; no fallback to a different wire format.
- [X] T045 (sol) Answer contract in the assets (ui-spec S3 "Contract change" items 0–3; FR-009, FR-022, FR-023):
  `refinement_questions` 1–5 per step, each `options` 0–3 strings, 1–48 characters, unique, `additionalProperties: false`
  kept; a `skill` field (string or null) for skill steps; `recommendations` and `strengths` `maxItems: 5`; prompt: the
  question never presupposes the answer, options are mutually exclusive categories or ranges incl. the negative and unknown
  side, no options when such a set cannot be grounded, "I didn't measure this"/"Write your own" never in the list; a step
  about existing text quotes it verbatim, a step about an empty section has no quote; a skill step names one skill not
  already listed; target lengths. REFINEMENT section: a chosen option keeps its precision (range stays a range, a category
  never becomes a named organisation or a frequency, a neutral or negative answer adds no claim, nothing invented).
  Pydantic `RefinementQuestion.options` (default `[]`; an invalid set — too many, too long, blank, duplicate, wrong type —
  is dropped to `[]`, the question kept). Tests: each invalid case; a valid set survives
- [X] T046 (sol) `src/profile_analysis/advisor.py` from `comparison.py`: Pydantic models (keep `priority`), pointer
  helpers, quote completion, safe targets, refinement questions (+ options), `_project_already_linked`; `normalize(content,
  snapshot, fields)` returns the format-2 storage dicts of data-model "Revision 2026-12-04": notes mapped to `VacancyField`
  case-insensitively; kind/section from `edit_target.path` or `source_field`, `section: null` allowed; `skill` kept unless
  the student lists it (case-insensitive), then the step is dropped; quote null for an empty section; `information_needed`
  → `refinement.topic`; `refinement.original_text` from `edit_target.original_text`; rewrite wins over template; ids
  unique; sorted by priority (stable); at most 5 each; an over-length required part drops the item, an optional one becomes
  null; at least 1 strength and 1 step or invalid. Structural checks only, no content filters. The frontend mapping in
  `views/ModelComparison.tsx:63-104` moves here. Tests `tests/profile_analysis/test_advisor.py` (port
  `test_comparison.py:44-307`; plus priority order, skill kept/dropped, empty-section step without quote)
- [X] T047 (sol) Sent data and fingerprint (research R17, FR-005, FR-013): `src/profile_analysis/inputs.py` always reads
  project `has_link`, drops the demand query and position types, fingerprints exactly the masked sent snapshot;
  `repository.read_state`, the claim and refinement use the same reader. Tests in `test_inputs.py` and `test_staleness.py`:
  adding/removing a project URL → out of date; changing a present URL to another URL → not; position types and vacancies →
  not; an edit that only changes masked contact text → not; contacts masked in every sent text (exact request body)
- [X] T048 (sol) Storage upgrade: `src/profile_analysis/models.py` `format smallint NOT NULL CHECK (format = 2)` and
  `ProfileRefinementCall` (`id` uuid PK, `profile_id` FK `student_profiles` ON DELETE CASCADE indexed, `started_at`
  timestamptz not null, `finished_at` timestamptz null); `src/scripts/create_tables.py` `upgrade_profile_analysis_v2()` after
  `widen_student_project_description`: if `format` is missing, delete all `profile_analyses` rows, add the column and check;
  runs kept. Tests in `test_upgrade.py`: 0.8.0 → v2, dev v1 rows deleted with runs kept, repeat is a no-op, cascade on
  profile delete
- [X] T049 (sol) Run path on OpenRouter (research R16): new `src/profile_analysis/openrouter.py` (request body with the
  endpoint `order` and identical `only`, `allow_fallbacks: false`, `zdr`, `data_collection: "deny"`, `max_price`,
  `response_format: {"type": "json_object"}` with the full schema appended to the system prompt, no wire schema or app retry;
  request byte cap above prompt + schema; bounded read; `asyncio.timeout`; outcome map of R16); `service.py`
  deadline setting `profile_analysis_deadline_s` = 330 in `src/config.py`, analysis capacity 8, NeuralDeep capacity branch
  removed, `_finish` stores `format = 2` via `advisor.normalize`; `schemas.py` format-2 `ImprovementOut` (`template`,
  `category`, `skill`, `refinement` with `original_text`; server-only keys never exposed) and `StateOut.refinements` /
  `limits.daily_refinements`; router `available` = key set. Delete `client.py`, `answer.py`; fix their importers
  (`tests/profile_analysis/test_inputs.py:11`, `conftest.py:19`, `tests/test_config.py:33-47`). Rewrite `conftest.py`
  helpers (OpenRouter envelope, MockTransport) and `test_runs`, `test_lifecycle`, `test_hidden`, `test_access`,
  `test_incomplete`; delete `test_client.py`, `test_answer.py`. New cases: exact request body; 402/404 → unavailable; 200
  with `error` or `finish_reason: "length"` → failed; a stalled transport fails at the deadline; connect error refunds
  `sent_at`; 9th concurrent run → 503 busy, not counted; no key, input or output in logs (caplog); the stored row holds no
  raw model response
- [X] T050 (sol) Production wording requests (research R19, contract `POST /refinements`, FR-024–026): `refinement.py` on
  the stored analysis and the current masked snapshot; endpoint with the contract's check order; outbound allowlist of R19
  through the profile-aware redactor; reservation semantics of R19 (clock from insert, release on success/expiry,
  delete on failure, timeout or client disconnect); wording capacity 8 separate from analyses; body cap 128 KB, strict;
  deadline `refinement_deadline_s` = 120; `refinements.remaining/resets_at` in the response and the state. Tests
  `tests/profile_analysis/test_refinement.py`: foreign / account mismatch 409; no profile 403; incomplete 409; stale
  `made_at` 409 + state; out of date, unknown id, no questions 404; `not_measured` on `scale` OK, on `impact` 422; only
  `not_measured` 422; duplicate and out-of-range index 422; extra field / oversize body rejected; 21st call 429 +
  `resets_at`, resets after 24 h; failed / invalid / timed-out / cancelled 502 or disconnect, not counted, row deleted;
  9th concurrent request 503 busy with no row; two concurrent calls at 19 → exactly one 429; an expired reservation stops
  counting and is never resurrected; no key 503; exact outbound body (allowlist only, contacts masked in answers, questions
  and options); answers never logged or stored; profile delete removes the rows
- [X] T051 (implementer) Deletions and config: remove `comparison.py`, `comparison_history.py`, the router comparison
  endpoints and helpers, `config.py` `profile_analysis_compare` and `neuraldeep_*` (keep `scaledown_api_key`, CV skills),
  `.env.example` NeuralDeep lines (add `OPENROUTER_API_KEY`), `VITE_PROFILE_ANALYSIS_COMPARE` from frontend env examples,
  `tests/profile_analysis/test_comparison.py`; rewrite `src/scripts/profile_analysis_check.py` on `openrouter.py` (no
  `--provider`; also runs the fixed wording cases of T056). KEEP the `/output/...` lines in `.gitignore` (the local SQLite
  history holds account-linked data); deleting local experiment files is the owner's separate decision. Acceptance:
  `rg -n "neuraldeep|NEURALDEEP|comparison|PROFILE_ANALYSIS_COMPARE|novio-profile-advisor|benchmark-review" src tests frontend/src frontend/.env* .env.example`
  is empty (ui-spec history aside); pytest green on `novio_test`
  Done 2026-12-04: backend clean (913 passed); the remaining hits are ordinary words ("comparison" in the prompt and
  skills code) and frontend views that T054 removes. T056 needs raw provider output, which the check script does not keep yet.
- [X] T052 (sol) Deploy and rollout of the key: `deploy/compose.yaml` `OPENROUTER_API_KEY: ${OPENROUTER_API_KEY:-}`;
  `deploy/aws.yaml` SSM `/novio/production/openrouter-api-key` read permission and runtime env (same pattern as the Resend
  key); for the EXISTING stack (files in `/opt/novio` come from UserData; `deploy/pull-release.sh` only updates the image):
  documented and scripted steps in `deploy/README.md` to refresh the installed compose, IAM policy and `runtime.env`
  without replacing the database volume, plus key rotation and rollback; a secret-free check that the running container
  sees the key (presence only). The proxy in front of the API allows a 120 s request (verify the timeout settings).
  Acceptance: `deploy/smoke.sh` passes; the key never appears in logs or command output
  Done 2026-12-04 (files only, `deploy/refresh-openrouter.sh`). Open for T058: the Vercel external-rewrite timeout is not set
  in the repo; confirm it allows a 120 s wording request before rollout (no load balancer; Caddy and uvicorn set no limit).
- [X] T053 (ui-designer) ui-spec revision 17: S3 limit state (at 0 the dialog says on open "You can get wording again
  {time}", nothing to answer; a 429 mid-flow keeps the answers with the same line); S3 "no longer available" when the
  analysis went out of date or was replaced; S3 text on server guarantees corrected (structural checks on the server;
  grounding by the instructions, measured live — not "validated"); the result's original line uses
  `refinement.original_text` (also for the local "Keep your wording"); S2 running copy for minute-long runs
  (`parts.tsx:156` "Taking longer than usual" at 15 s); S2 skill steps and generic "Edit profile" steps; retire the
  comparison and legacy prototype states; screenshots; owner approval
- [X] T054 (ui-builder) One production data path (ui-spec S2, S3): `api.ts` `toSnapshot` maps `template`, `category`,
  `skill`, `refinement` (`refinementQuestions` with `options`, `original_text`, description "About " + topic or the category
  copy moved from `ModelComparison.tsx:69-75` into `model.ts`) and `refinements`; `model.ts` drops `source`/`exampleLabel`;
  `ProfileAnalysisView` gets `onRefine` instead of `comparison`, the legacy and `isComparison` branches go; a skill step
  opens Skills with the skill filled in (as before), a step without a section shows "Edit profile"; limit and retry logic
  restored; `ProfileAnalysisPage` loses `useModelComparison`, `ComparisonRefinement`, `LOCAL_MODEL_COMPARISON`; delete
  `views/ModelComparison.tsx`, `views/ComparisonRefinement.tsx`, `.comparisonControls/.comparisonDetails` in
  `analysis.module.css`; prototype states reworked. e2e `frontend/e2e/profile-analysis.spec.ts` +
  `e2e/support/profile-analysis-api.ts`: fixtures in the new shape; S2 tests (template interaction kept — hover/focus/tap
  reveal, legacy-free; rewrite wins; skill step round trip; generic Edit profile round trip; long texts); legacy and
  `template-mapped`/`template-runs` tests removed
- [X] T055 (ui-builder) S3 on the real page (`ui-spec.md` S3 revisions 16–17; approved view `views/RefinementDialog.tsx`,
  flow `refinementFlow.ts`): `ProfileAnalysisPage` renders `RefinementDialog`; flow kept per account + `made_at` +
  recommendation id (close/reopen keeps answers and result; a new analysis, account change or session end discards it; a
  late result for a replaced analysis is dropped, never replayed); original line from `refinement.original_text`;
  secondary action = the step's edit label and target (Edit profile when no section), returning to the step with focus;
  404 / 409 `analysis_changed` → adopt state, unavailable; 429 → adopt state, limit; `refinements` refreshed after each
  success and with the state; 503 `analysis_unavailable` → unavailable; 503 busy / 502 / network → failed with answers
  kept. e2e: exact POST body and count (verbatim option text, skipped index omitted, `not_measured` mixed); no POST for
  skip-all, only-not-measured, or reuse; tap advances, keyboard does not, last question never auto-sends; pending advance
  cancelled by key/Back/clear/close; re-tap after Back; reduced motion; Ctrl/Cmd+Enter; 4000-character limit; Write your
  own / Show choices keep the draft; × / Esc / backdrop inert while generating; focus and live announcements per stage;
  limit on open and mid-flow; out of date while open → unavailable; replaced analysis with a late response; close/reopen;
  both result kinds show the right original; Edit → Save and Edit → Cancel return to the step with focus (section and
  generic targets); failure → Try again; copy and clipboard failure; question without options; 320 px; axe; desktop and
  mobile
- [ ] T056 (sol) Live acceptance on the six invented SC-002 profiles (`src/scripts/profile_analysis_check.py` fixtures),
  deepseek only, through the production client: per run duration (confirm 330 s), recommendations ≤ 5, quotes verbatim,
  SC-002 measures; per step with questions: neutral, non-overlapping options. Fixed wording cases on two of the profiles:
  a range option, "About the same", `not_measured` mixed with an answer, a contrary own answer → SC-008 (range kept, no
  claim added, nothing invented) and duration (confirm 120 s). Denominators stated; a failed or invalid run counts as a
  failure. Fix in the prompt/schema only, re-run. Results and raw outputs in
  `specs/008-profile-analysis/reference/live-2026-12-04.md`; report to the main session
- [ ] T057 Full check run after T051–T056: `verifier` (pytest on `novio_test`, build, lint, lint:css, every e2e file one at
  a time, as in quickstart), `code-reviewer` on the change, design QA of revisions 16–17 (`/speckit-design-qa`),
  `quickstart-runner` walks the quickstart in a browser, `docs-sync` (CHANGELOG 0.9.0, README, `specs/backlog.md`,
  quickstart, task checkboxes; old reference handoffs marked historical)
- [ ] T058 (owner, replaces T025) After T057: create the SSM parameter and follow T052's rollout; follow the quickstart
  upgrade order (revision 2026-12-04); check the manual rows incl. AI questions, and one invented wording request through
  the deployed frontend origin; confirm SC-002 and SC-008 from T056. Then T026

- [ ] ~~T025~~ (superseded by T058) The owner follows the quickstart upgrade order, checks manual rows 1–24 with invented profiles and records SC-002
  with `src/scripts/profile_analysis_check.py`
- [ ] T026 After the owner's confirmation: push and open the PR. After the merge and the owner's confirmation: annotated tag
  `v0.9.0` on the merge commit and the GitHub release with the 0.9.0 changelog section

## Dependencies

T001 → T005. T002 → T003, T007. T003, T004, T005 → T006, T007 → T008 → T009. T010 is independent of T007–T009. Frontend: T011
needs the contract (a mocked API is enough) → T012 → T013 (after T010 for `keep_suggestions`) → T014 → T015 → T017 → T019.
T016 after T009; T018 after T009. Revision 15: T038 → T039 → T040 → T041 → T042 (T041 may run alongside T040). Production (2026-12-04): T044 → T044a → T045 → T046 → T048 → T049 → T050 → T051; T047 alongside T044–T046, before
T049; T052 any time; T053 any time, owner approval before the revision-17 parts of T054 and T055; T054 after T049's
contract (mocked API is enough); T055 after T050, T053 and T054; T056 after T050 and T051 (script); T057 after T051–T056;
T058 after T057; T026 after T058. Backend and frontend touch different files and may proceed side by side; heavy checks run
one at a time.

## Parallel examples

- T003, T004, T005: separate files, no shared state; T006 after them.
- T010 alongside T007–T009.
- T020 alongside T022 once the code is final.

## Strategy

US1 is the useful increment (see the analysis and act on it); US2 keeps it honest after edits; US3 handles thin profiles.
Ship together as 0.9.0.
