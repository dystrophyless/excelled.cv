---
description: "Tasks for 015 work experience"
---

# Tasks: Work experience in the student profile

**Input**: `specs/015-work-experience/` — spec.md, plan.md, research.md (incl. R10 spec-review fixes), data-model.md,
contracts/, quickstart.md, ui-spec.md (**Approved 2026-12-10**)

**Tests**: required by the project (CLAUDE.md, constitution IV). A test must catch a bug no other test catches; logic in
pytest, e2e = one path per story + UI states, axe once per new screen/state, feature specs `--project=desktop` only.
pytest runs on `novio_test` in schema `w015` (T001). Do not run the full pytest or the full e2e suite inside a task;
T028 runs them once.

**Organization**: by user story. US1 = student adds experience (P1), US2 = employer sees it (P1), US3 = Profile
Analysis coaches it (P2), US4 = career recommendations and the student's 010 match reasons cite it (P3). Candidate
matching (011) shows employers no AI reason and does not change.

## Novio rules for these tasks

- **(ui-builder)** tasks start only because `ui-spec.md` is Approved. The designer has **already built the views**:
  `frontend/src/features/profiles/experience.ts`, `experience-mocks.ts`, `views/parts.tsx` (`ExperienceRows`,
  `MonthField`), `views/profile-parts.tsx` (`ExperienceList`, `ExperienceEmpty`), the profile/edit views, the 008
  view/parts, `candidates/views/CandidateView.tsx`, and `prototypes/015-work-experience.tsx`. Wire them to the API and
  test them; do not redesign them. Keep the prototype route working.
- **(sol)** tasks go to `implementer-sol`. **(sol-prompt)** tasks are prompt/schema rounds by Sol: each round is
  preceded by a `prompt-critic` run and re-checked after; every paid live call (and every repeat round) is approved
  by the owner first with the call count and a cost estimate. Invented profiles only.
- Every other task goes to `implementer`.
- Canonical order everywhere (research R2): `end_month IS NULL DESC, end_month DESC, start_month DESC, position ASC`;
  `position` = index in the list as last saved.
- **DB safety**: `create_tables`, seed scripts and the rollback check bypass pytest's conftest. Every such run sets
  `DATABASE_URL` itself to the target test database (never the dev database `novio`) and prints `current_database()`
  and `current_schema()` before any DDL or write.
- Final UI task: `/speckit-design-qa`.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Create schema `w015` in `novio_test`. Write a PowerShell wrapper
  `C:\Users\roman\AppData\Local\Temp\claude\s\270626514858\scratchpad\pytest-w015.ps1` that reads DATABASE_URL from
  `D:\Program\python\Novio-015\.env` (never print it), swaps the database name to `novio_test`, sets
  `TEST_DATABASE_URL`, `PGOPTIONS=-c search_path=w015`, `TEST_DB_SCHEMA=w015` and runs
  `uv run pytest <args> --basetemp=<scratchpad>\pytest-w015 -p no:cacheprovider` from `D:\Program\python\Novio-015`.
  Agents run pytest only through it (bash inside their PowerShell is WSL). Confirm with
  `tests/profiles/test_student_profile.py`. Record the command in `specs/015-work-experience/quickstart.md`
  § Automated checks (new section above "0."). Never run two pytest processes on w015 at once.

---

## Phase 2: Foundational (blocks every story)

- [X] T002 [P] In `src/catalog/enums.py` add `class ExperienceKind(enum.StrEnum)`: `job, internship, part_time,
  volunteering, freelance`; `experience_kind_enum` (Postgres enum name `experience_kind`, same pattern as the other
  `*_enum`s); and a NEW map `EXPERIENCE_KIND_LABELS: dict[ExperienceKind, str]` = Job, Internship, Part-time job,
  Volunteering, Freelance. Do **not** put these in `LABELS`: `ExperienceKind.part_time == VacancyType.part_time` as a
  `StrEnum` key and would overwrite the "Part-time" vacancy type label. No constant test (CLAUDE.md "Writing tests");
  existing tests that render the vacancy type label must stay green.
- [X] T003 **(sol)** (after T002) In `src/profiles/models.py` add `StudentExperience` (table `student_experiences`): `id`
  PK, `profile_id` FK `student_profiles.id` ON DELETE CASCADE indexed, `position` SmallInteger, `role` String(80),
  `organisation` String(120), `kind` `experience_kind_enum`, `start_month` Date, `end_month` Date nullable,
  `description` String(1500) nullable; CHECKs `ck_student_experiences_period` (`end_month IS NULL OR end_month >=
  start_month`) and `ck_student_experiences_first_day` (`EXTRACT(DAY FROM start_month) = 1 AND (end_month IS NULL OR
  EXTRACT(DAY FROM end_month) = 1)`). Add `experience_order()` (SQL clauses) and `experience_sort_key(entry)` (Python),
  both the canonical order; `StudentProfile.experiences` relationship ordered by it, `cascade="all, delete-orphan"`,
  `lazy="selectin"`. Upgrade check (DB safety rule): restore a copy of a 0.14.1-shaped schema with rows, run
  `create_tables` twice; the second run is a no-op; compare row counts and a checksum of existing tables before/after
  (nothing altered). Tests in `tests/profiles/test_experience.py`: the two CHECKs reject bad rows; deleting a profile
  deletes its entries.
- [X] T004 (after T003) In `src/profiles/schemas.py`:
  - `ExperienceIn`: `role: Required(2, 80)`, `organisation: Required(2, 120)`, `kind: ExperienceKind`,
    `start: str` and `end: str | None` (**required key**, null = present) as `"YYYY-MM"`, validated in field
    validators as a real month from 1950-01 (regex `^\d{4}-(0[1-9]|1[0-2])$` alone is not enough: `0000-01` must give
    a field error, never a 500), `description: Optional(1500) = None`. `start` not after the current month computed
    in UTC+14; `end` not after that month and not before `start` → error on `end`. Messages per ui-spec S2 copy.
  - `ExperienceOut` (same keys, `start`/`end` as `"YYYY-MM"`).
  - `_StudentProfileFields.experiences: list[ExperienceIn] | None = Field(default=None, max_length=10)`.
  - `StudentProfileOut.experiences: list[ExperienceOut]` (always present).
  - Tests: each 422 `loc` of `contracts/profile-api.md`, 10 accepted / 11 refused, missing `end` key refused,
    `0000-01` → 422 on the field, 1-character role refused, trimming, empty description → null, start = end accepted,
    current month accepted and next month refused at the UTC+14 boundary (freeze the clock).

**Checkpoint**: storage and wire shapes exist.

---

## Phase 3: User Story 1 — A student adds work experience (P1) 🎯 MVP

**Goal**: add / edit / remove entries in Edit profile, see them on My profile in canonical order.
**Independent test**: quickstart §0–§3.

- [X] T005 [US1] In `src/profiles/repository.py`: build `StudentExperience` rows from `data.experiences`
  (`position` = index in the list; `start_month`/`end_month` = first day of the month). Create: `None` → no rows.
  Update: `None` (key absent) → keep stored rows untouched; a list (incl. `[]`) → replace all rows, in the same
  transaction and version check as the rest of the profile. `to_out` returns entries via `experience_sort_key`.
  Tests in `tests/profiles/test_experience.py`: canonical order with present / ended / equal ends (start, then
  position); a re-PUT where two different dates become equal orders them by their position in that PUT; PUT without
  the key keeps entries; PUT with `[]` removes them; stale version → 409 and entries unchanged.
- [X] T006 [US1] **(ui-builder)** S1 + S2 — wire the approved views to the real API: `frontend/src/features/profiles/
  model.ts`, `api.ts`, `form.ts`, `edit.ts` (values ↔ `ExperienceIn`, month/year selects ↔ `"YYYY-MM"`,
  `current` ↔ `end: null`), `StudentProfilePage.tsx`, `StudentProfileEditPage.tsx`. Rules (research R3/R10):
  - PUT sends `experiences` only when the loaded profile (GET or the 409 "Load latest" reload) carried the key; keep
    "not loaded" apart from "loaded empty" in the model (today `model.ts` turns a missing list into `[]`).
  - Split serialisation: the onboarding POST (`toStudentIn` in `api.ts` is shared today) must not send `experiences`.
  - A saved month outside the picker's 15-year list still loads and shows (add it as an option) without redesign.
  - Map 422 `["body","experiences",i,part]` to field errors + summary (`Experience n`); `["body","experiences"]` to a
    section-level message.
  - "Add work experience" on My profile opens `/app/profile/edit#experience`. Onboarding UI unchanged.
- [X] T007 [US1] **(ui-builder)** e2e in `frontend/e2e/profiles.spec.ts` (only states the server tests do not cover):
  empty section text + action; add two entries (one current) → save → My profile shows them current-first with the
  period text; remove one → save → gone; 10-entry limit (no Add, limit line); 409 → "Load latest version" keeps the
  other tab's entry; axe on S1 filled, S1 empty, S2 validation. Desktop only.

**Checkpoint**: US1 works end to end.

---

## Phase 4: User Story 2 — Employers see experience (P1)

**Goal**: experience in Candidate and Applicant detail, hidden when none. **Independent test**: quickstart §4.

- [X] T008 [US2] **(sol)** `src/candidates/profile_fields.py` `profile_detail_fields()` adds
  `experiences=[ExperienceOut...]` in canonical order; add `experiences: list[ExperienceOut]` to the candidate detail
  schema (`src/candidates/schemas.py`) and the applicant detail schema (`src/applications/schemas.py`), exactly where
  `projects` is returned. Access rules untouched (research R8). Tests in `tests/candidates/` and `tests/applications/`:
  a visible matched candidate returns entries in canonical order; a hidden / non-matching / other-company candidate
  → the existing 404 and no experience; an active applicant of the employer's own vacancy returns entries (also when
  hidden from Candidates); a withdrawn applicant's short object has neither projects nor experience; another
  company → existing refusal; candidate and applicant **lists** carry no experience; the candidate list/detail still
  carry no AI reason (011 unchanged).
- [X] T009 [US2] **(ui-builder)** S5 — map `experiences` in `frontend/src/features/candidates/api.ts` and
  `frontend/src/features/applicants/api.ts` to the approved `CandidateProfileCard` section (required field); left out
  entirely when empty.
- [X] T010 [US2] **(ui-builder)** e2e: in `frontend/e2e/candidates.spec.ts` a candidate with entries shows the section
  in order; in `frontend/e2e/applicants.spec.ts` an applicant with entries shows it and one without shows no section.
  axe once on S5 with the section.

---

## Phase 5: User Story 3 — Profile Analysis coaches experience (P2)

**Goal**: analysis reads experience as equal evidence, targets experience descriptions, never asks for experience.
**Independent test**: quickstart §5 + `ai-check.md`.

- [X] T011 [US3] `src/profile_analysis/inputs.py`: `ExperienceInput` TypedDict `{role, organisation, kind, period,
  description}`; `read_inputs` selects entries in canonical order; `build_inputs` masks role, organisation and
  description with the same full-name/private pattern as projects, `kind` = `EXPERIENCE_KIND_LABELS`, `period` per
  data-model ("Jun 2026 – Aug 2026", "Sep 2025 – present", same month "Jun 2026"). `profile_snapshot()` adds
  `experience` to `student_data.profile` **only when non-empty**. Tests in `tests/profile_analysis/test_inputs.py`:
  (a) a fixed profile without experience gives the **same `student_data` and fingerprint as at 514a265** (compute them
  once from the 0.14.1 code and pin the values); (b) with experience the payload holds masked entries in canonical
  order and the fingerprint changes; (c) an invented phone, email and the student's name in role, organisation and
  description are masked.
- [X] T012 [US3] Readiness = `skills >= MIN_SKILLS and projects + experiences >= MIN_PROJECTS` at **all three** call
  sites: `src/profile_analysis/repository.py` `read_state` (payload counts) and `is_complete` (SQL counts; used by
  start/claim/hidden in `service.py`), and `src/profile_analysis/refinement.py` admission (line ~140). State gains
  `experiences_count` (`schemas.py`). Tests: 5 skills + 0 projects + 1 entry → GET ready, start accepted, refinement
  admitted; deleting the only entry → `complete=false`, saved analysis not returned (existing priority); a profile that
  stays ready and changes an entry → `out_of_date=true`.
- [X] T013 [US3] `src/profile_analysis/advisor.py` and `schemas.py`: `_SECTIONS['experience'] = 'experience'` (section is
  derived by `_step` from the path); `ImprovementOut.section` Literal gains `'experience'`; the append/prepend regex in
  `_bind_editor` also accepts `/student_data/profile/experience/<i>/description` (never role or organisation).
  `refinement.py` resolves an experience description like a project description; guided steps write nothing (copy +
  open editor, research R10). Tests in `tests/profile_analysis/test_advisor.py` and `test_refinement.py`: a card on
  `experience/0/description` binds with section `experience`; any edit on `experience/0/role` or `/organisation` is
  dropped; a refinement on an experience description works; after the entry is removed or rewritten the analysis is
  out of date and the refinement is refused.
- [X] T014 [US3] **(sol-prompt)** `src/profile_analysis/assets/response-schema.json`: every text edit address
  (`text_path` and the text editor paths for replace_field/append/prepend/replace_span/create) adds only
  `experience/(0|[1-9][0-9]*)/description`; the `manual` editor path adds `/student_data/profile/experience` and
  `/student_data/profile/experience/<i>`. One `tests/profile_analysis/test_assets.py` case per new pattern, incl. a
  refused role path.
- [X] T015 [US3] **(sol-prompt)** `src/profile_analysis/assets/system-prompt.txt` (and the refinement wording prompt if
  the critic finds a need): replace the "There is no Experience section … Never require or request work experience …"
  rule per research R5: optional Experience section; equal evidence with projects and coursework; absence is normal
  and never mentioned, never a gap or a suggestion; never ask to name a confidential employer or client; an entry and
  a project describing the same work are one piece of work, no invented conflict; role and organisation are facts, not
  rewrite targets; generalise "project description" rules that apply to both. Add one worked example with an
  experience entry. `prompt-critic` before the round, re-check after.
- [X] T016 [US3] Live check (owner approves count + cost first, also for repeats). Named invented fixtures written into
  `specs/015-work-experience/ai-check.md` before the run: 4 with experience (2 IT, 2 non-IT; ≥2 vague descriptions such
  as "Tested the app"; one entry duplicating a project; one vague organisation "a small company"), 4 without (2 IT, 2
  non-IT). Run with `src/scripts/profile_analysis_check.py` (extend it for experience). Rubric per output: grounded /
  no invented facts / no reference to missing experience / no request to name an employer / duplicate treated as one
  piece of work. SC-002 thresholds; an invalid or empty answer is a failure. Also one guided step on an experience
  description end to end (refinement call). Record raw outputs and verdicts.
- [X] T017 [US3] **(ui-builder)** (after T012, T013, T006) S3 — wire `experiencesCount` from the state API into the
  readiness row and "Add work experience" (`/app/profile/edit#experience` with the existing `returnTo`/focus-return
  pattern), and the `experience` entry of the existing `SECTION_TARGET` ("Edit work experience" → `#experience`, back
  with `?edited=experience`) in `frontend/src/features/profile-analysis/` (`api.ts`, `model.ts`,
  `ProfileAnalysisPage.tsx`, `StepRefinement.tsx` `placementTarget`: "your experience description").
- [X] T018 [US3] **(ui-builder)** (after T017) e2e in `frontend/e2e/profile-analysis.spec.ts` (mocked API as the
  existing spec does): readiness row with skills + one experience and no project is met; an `experience` card's button
  opens Edit profile at Work experience and returns with "Work experience edited"; axe on the incomplete tray with both
  buttons.

---

## Phase 6: User Story 4 — Career recommendations and 010 match reasons cite experience (P3)

**Goal**: experience as citable records. **Independent test**: quickstart §6 + `ai-check.md`.

- [X] T019 [P] [US4] Career: `src/career/inputs.py` — `Source` gains `"experience"`; `CareerInputs.experiences` read in
  canonical order; `_evidence_records` appends `("experience", {...})` after projects only for existing entries;
  `build_records` masks role, organisation, description, adds `kind_label` and `period`; label `"<role>,
  <organisation>"` from the masked values. `src/career/schemas.py` `EvidenceSource` gains `"experience"` (else
  `Evidence.model_validate` in `repository.py` drops it). `src/career/grounding.py` `_FIELDS['experience'] = {'role',
  'description'}`, and `done` may cite `experience` like `project`/`about`. Tests in `tests/career/`: `profile_fp`
  without experience equals the value pinned at 514a265; a grounded experience quote passes for `done` and `related`
  and survives to the API response; a quote from `organisation` is rejected; invented PII in role/organisation/
  description is masked in the records.
- [X] T020 [P] [US4] Matching 010: `src/matching/facts.py` — `build_ai_input` reads entries in canonical order in the
  same repeatable-read transaction (with `row_private_values`), `build_ai_payload` adds one `experience` student record
  per entry after projects (`role`, `organisation`, `period`, `description`, masked). `src/matching/grounding.py`:
  `_STUDENT_KINDS` and the field map gain `experience` → `{role, description}`. Tests in `tests/matching/`: payload with
  experience (PII masked); grounding accepts a cited experience description; a profile without experience builds the
  same payload as at 514a265; a profile PUT still invalidates stored reasons via `profile_version` (no new marker).
- [X] T021 [US4] **(sol-prompt)** (after T015, T019, T020; one prompt round at a time)
  `src/career/assets/system-prompt.txt` + `response-schema.json` and `src/matching/assets/system-prompt.txt` +
  `response-schema.json`: add `experience` as a student source (career: `done` and `related` from experience.role /
  experience.description; matching: "from the reader's own about, project, experience or education", citable
  `role`/`description`). Both prompts get an explicit rule: never mention missing or absent work experience and never
  suggest getting it. Do not add a source enum to a provider schema where the source is resolved from `source_id`.
  `prompt-critic` before, re-check after.
- [X] T022 [US4] Live check (owner approves count + cost first, also for repeats): named invented fixtures in
  `ai-check.md` — 3 with relevant experience (one non-IT), 2 without. Career via `src/scripts/career_round.py`, 010
  reasons via `src/scripts/matching_round.py` / `matching_wire_check.py` (extend for experience). Verdict per SC-003
  thresholds; an invalid or empty answer is a failure.
- [X] T023 [US4] **(ui-builder)** S4 — `frontend/src/features/career/` `api.ts`/`model.ts`: `experience` evidence
  source with the label from the API; no view change. One assertion in `frontend/e2e/career.spec.ts` (mocked) that an
  experience evidence row shows its label.

---

## Phase 7: Polish & release

- [X] T024 **(sol)** Rollback check (research R9; DB safety rule): on a copy (a dedicated database, not `novio`) with
  experience entries, a saved analysis whose improvements include `"section": "experience"`, a career result citing
  experience and a stored 010 reason citing it, run the 0.14.1 code (temporary `git worktree` at 514a265) against it:
  `GET /api/student/profile`, analysis state, career, matches, Candidates/Applicants detail. Expected: profile fine;
  analysis state fails for the affected student until the delete step
  (`DELETE FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]'`, counted first) runs, then it
  loads and quotas are intact; record career and match behaviour. Then re-upgrade to 0.15 and check the entries are
  back. Write the result and the exact rollback steps into `research.md` R9 for the CHANGELOG. Remove the temporary
  worktree and database after.
- [X] T025 (after T024) Update `specs/015-work-experience/quickstart.md` with what T001/T024 found; seed helpers
  (`src/scripts/candidates_seed_data.py`, `matching_seed.py`) gain experience for 2–3 invented students so the demo
  shows the section.
- [X] T026 Code review: `code-reviewer` on the whole diff vs `origin/main`; fix findings as a class.
- [X] T027 `/speckit-design-qa` (design-qa, Sol) against ui-spec S1–S5 and the approved screenshots; fixes by
  ui-builder.
- [X] T028 One full run by `verifier`: pytest (all modules except `tests/cv`) on w015, `tests/cv` separately, `npm run
  build`, `npm run lint`, `npm run lint:css`, all e2e `--project=desktop --workers=2`, then the `@mobile` tests of the
  changed screens. Failures → `test-triage`; rerun only the touched tests.
- [X] T029 `docs-sync`: version 0.15.0 in `CHANGELOG.md` (Added; rollout: backup → `pull-release.sh` (DDL before
  traffic, automatic image rollback on failed smoke) → smoke, no new secret; manual rollback per R9/T024), README
  version table and badge, `pyproject.toml`, `uv.lock`, `frontend/package.json`, `frontend/package-lock.json`;
  `specs/backlog.md` (work experience done; "AI Writing Coach" = 008 + this feature); tick tasks.md.

---

## Dependencies

- T001 → everything with tests. T002 → T003 → T004 → T005.
- US1: T005 → T006 → T007. US2: T008 (needs T004) → T009 → T010; US2 can run beside US1's UI.
- US3: T011 → T012, T013 → T014 → T015 → T016; T017 needs T012, T013, T006; T018 after T017.
- US4: T019, T020 [P] after T004; T021 after T015, T019, T020; T022 after T021; T023 after T019.
- Polish: T024 after all stories → T025; T026 → T027 → T028 (once, after fixes) → T029.

## Parallel examples

- T002 with T001. T008 beside T005. T019 with T020.
- ui-builder batches per story: (T006, T007), (T009, T010), (T017, T018), (T023).

## Implementation strategy

MVP = Phases 1–3 (a student can store and show experience). Then US2 (employers), then the AI stories, each with its
own prompt round and live check, then polish and one full verification.
