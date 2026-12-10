---
description: "Tasks for 014 non-IT fields"
---

# Tasks: Non-IT fields for opportunities and profiles

**Input**: `specs/014-non-it-fields/` вЂ” spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md,
ui-spec.md (**Approved 2026-12-10**)

**Tests**: required by the project (CLAUDE.md, constitution IV). Tests must catch bugs no other test catches; feature
e2e specs run desktop only. pytest runs on `novio_test` in schema `w014` (`PGOPTIONS='-c search_path=w014'`, plus
`TEST_DB_SCHEMA=w014`). Do not run the full pytest or full e2e suite inside a task; T030 runs it once.

**Organization**: by user story. US1 = employer posts a non-IT opportunity, US2 = student Looking for, catalogue
filter and matching, US3 = career directions show opportunities, US4 = demo data.

## Novio UI rules for tasks

- UI tasks (**(ui-builder)**) start only because `ui-spec.md` is Approved. Each names the ui-spec screen (S1вЂ“S5) and the
  approved views. The designer has **already edited the views** in `frontend/src/features/*/views/`, the `Combobox`
  kit extension, `frontend/src/lib/field-groups.ts` and the mocks. Wire and test them; do not redesign them.
- Every UI user story gets e2e coverage (happy path, error/empty where the screen has it, axe), see
  `design-system/quality.md`.
- Final task: `/speckit-design-qa`.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 Create the test schema `w014` in `novio_test` and confirm that a narrow existing run works there with
  `PGOPTIONS='-c search_path=w014'` and `TEST_DB_SCHEMA=w014`: `uv run pytest tests/career/test_catalogue.py`. The
  recipe is the same as w010/w013 (memory "010 test DB"). Record the exact command in
  `specs/014-non-it-fields/quickstart.md` В§ Automated checks.

---

## Phase 2: Foundational (blocks every story)

- [X] T002 Extend the field list in `src/catalog/enums.py`:
  - **Enum**: add the 13 `VacancyField` members `finance, marketing, sales, hr, logistics, project_management,
    engineering, education, healthcare, law, media, graphic_design, translation`.
  - **`ACCEPTED_FIELDS` order**: the 11 IT fields in their current order, then these 13 in exactly the order above,
    then `other` last.
  - **`FIELD_LABELS`**, a NEW map `dict[VacancyField, str]` (Title Case, unique across fields). Field labels must
    NOT live in the shared `LABELS` dict: `VacancyField.finance/education/healthcare/media` are `StrEnum`s equal to
    `Industry.finance/education/healthcare/media`, so they would be the same dict key and overwrite the industry
    labels. Move the existing field entries (incl. retired `data`) from `LABELS` to `FIELD_LABELS` and switch every
    field-label lookup to it вЂ” at least `src/catalog/enums.py field_options()`, `src/career/inputs.py:128` (only the
    fields key; position types keep `LABELS`), `src/career/openings.py`, `src/profile_analysis/advisor.py`,
    `inputs.py`, `openrouter.py`, `repository.py`; grep `LABELS[` and `LABELS.get` for any other field use. Industry
    labels stay exactly as they are. New labels: "Finance and Accounting", "Marketing", "Sales and Business
    Development", "HR and Recruiting", "Logistics and Supply Chain", "Project Management", "Engineering", "Education
    and Teaching", "Medicine and Healthcare", "Law", "Media and Journalism", "Graphic Design", "Translation and
    Languages".
  - **`FIELD_DESCRIPTIONS`**: verbatim from data-model.md В§1 (the final copy approved in ui-spec В§4). Other becomes
    "Any role not listed above".
  - **`FIELD_GROUPS`**: a new map. The 11 IT fields are `"it"`, the 13 new fields `"non_it"` and `other` is `"other"`.
  - **`field_options()`**: each option gets `"group"`.

  The retired `data` stays an enum member and is still not accepted.
- [X] T003 Add `add_non_it_fields()` to `src/scripts/create_tables.py` and call it from `create_tables()` after
  `refine_vacancy_fields()`. It runs `ALTER TYPE vacancy_field ADD VALUE IF NOT EXISTS '<value>'` for the 13 values on
  an AUTOCOMMIT connection (pattern of `refine_vacancy_fields`). It is idempotent and updates no rows. **(sol)** This
  is a database upgrade, so it goes to `implementer-sol`.
- [X] T004 Upgrade test in `tests/scripts/test_non_it_fields_upgrade.py` (same style as
  `tests/scripts/test_career_upgrade.py`). Start from an enum `vacancy_field` without the 13 labels, holding one
  vacancy in `other` and one profile with `looking_for_fields = {backend}`. The normal fixture already creates the
  new enum (`tests/conftest.py`), so build the old type explicitly in an isolated schema (create `vacancy_field` with
  only the pre-014 labels and the two columns using it). Run the upgrade twice and check:
  - the labels exist;
  - the second run is a no-op;
  - both rows are unchanged (FR-012, SC-003);
  - a new value round-trips in both columns after the upgrade (`vacancies.field = 'finance'`,
    `looking_for_fields = {finance, law}`).

  **(sol)** вЂ” together with T003.
- [X] T005 Catalog API test in `tests/vacancies/test_catalog_skills.py`: `GET /api/catalog` `fields` has 25 entries,
  each with `value, label, description, group`, in the order all `it`, then all `non_it`, then exactly one `other`, last.
  Labels are unique, and `data` is absent (contracts/catalog-api.md). Assert the exact labels of the four colliding
  values (fields `finance` в†’ "Finance and Accounting", `education` в†’ "Education and Teaching", `healthcare` в†’
  "Medicine and Healthcare", `media` в†’ "Media and Journalism") AND that `industries` still has its pre-014 labels for
  `finance`, `education`, `healthcare`, `media` вЂ” uniqueness alone does not catch the collision.

**Checkpoint**: the backend accepts and lists the new fields; every story can start.

---

## Phase 3: User Story 1 вЂ” Employer publishes a non-IT opportunity (P1) рџЋЇ MVP

**Goal**: an employer picks a non-IT field in the vacancy form and publishes; the label shows everywhere.

**Independent Test**: create and publish a vacancy in "Logistics and Supply Chain", view it as employer and student,
then edit it from Other to "HR and Recruiting".

- [X] T006 [P] [US1] API test in `tests/vacancies/test_create_edit_draft.py`: create, publish and edit a vacancy with a
  non-IT field. A vacancy saved as `other` is edited to `hr` and returned as `hr`. An unknown value (`"accounting"`) is
  a 422. Add only what the existing field tests do not already cover.
- [X] T007 [US1] **(ui-builder)** S3 вЂ” wire the approved grouped `Combobox` Field in `NewVacancyPage` and
  `EditVacancyPage` (`frontend/src/features/company-vacancies/`). The shared `views/parts.tsx` (used by both forms) is
  already changed by the designer, and `model.ts` `CatalogOption` has `description?` and `group?`. The vacancy
  catalog adapter already passes options through unprojected, so this is an integration check.
  - Check that the real catalog from `GET /api/catalog` (now with `group`) reaches the views.
  - Check that the chosen value round-trips on save and edit, and that long labels render in the employer list, the
    page and the preview rows.
- [X] T008 [US1] **(ui-builder)** e2e in `frontend/e2e/company-vacancies.spec.ts`.
  - Update the field helper (line ~50 drives the old select): Field is now a `Combobox` text input with a list, test id
    `vacancy-field`, `getByRole("combobox", { name: "Field" })`.
  - Add one test: type "logis", pick "Logistics and Supply Chain", publish, and see the label on the vacancy page. Run
    axe on the open list.
  - Edit an `other` vacancy to "HR and Recruiting".
  - Keep the existing tests green, desktop only.

**Checkpoint**: US1 works on its own.

---

## Phase 4: User Story 2 вЂ” Student Looking for, catalogue filter, matching (P1)

**Goal**: a student picks any mix of up to 3 fields, filters the catalogue by non-IT fields, and gets the field bonus.

**Independent Test**: onboarding with a non-IT field; edit Looking for; filter by Marketing + Sales; check the match
field bonus.

- [X] T009 [P] [US2] API test in `tests/profiles/test_student_profile.py`. `looking_for_fields` accepts a mix such as
  `["finance", "law", "backend"]`; a 4th value is rejected ("up to 3 accepted values, no duplicates, across all
  groups"); the Looking for section update accepts a non-IT field.
- [X] T010 [P] [US2] API test in `tests/opportunities/test_application_field.py` (or the existing filter test file):
  `GET /api/student/opportunities?field=marketing&field=sales`, combined with a city filter, lists only matching
  opportunities in those two fields. Existing behaviour is kept on both levels: the browser drops unknown `field`
  values before the request (covered by `frontend/e2e/opportunities.spec.ts` ~line 939), and the API answers 422 to an
  unknown enum value вЂ” no new test for either.
- [X] T011 [P] [US2] Unit test in `tests/matching/test_score.py`: a parametrized case where a non-IT pair (`finance`
  looked for, `finance` opportunity) gives the same percent and `field_match=True` as an IT pair with the same skills
  overlap (SC-004).
- [X] T012 [P] [US2] One API test in `tests/candidates/test_candidates_api.py`: for a `finance` vacancy, a student
  looking for `finance` with overlapping skills is listed with `field_match` true (US2 scenario 5).
- [X] T013 [US2] **(ui-builder)** S1 + S2 вЂ” wire the approved grouped multiple `Combobox` in `StudentOnboardingPage` and
  `StudentProfileEditPage`, plus the profile view (`frontend/src/features/profiles/`; views `StudentOnboardingView.tsx`
  and `views/parts.tsx` and `model.ts` are already changed).
  - The real catalog `group` and `description` must drive the list: `toProfileCatalog` in
    `frontend/src/features/profiles/api.ts` (~lines 68вЂ“74, 140вЂ“146) drops `group` today вЂ” pass it through.
  - Verify the headings through the real page containers with a network fixture response, not the prototype.
  - The limit of 3 applies across groups; "I'm not sure yet" is unchanged.
  - Use the copy of ui-spec S1 exactly: "Pick up to 3 of 25 fields, each explained", "Pick up to 3 fields", "Type or
    choose a field", "{n} of 3 chosen".
- [X] T014 [US2] **(ui-builder)** S4 вЂ” wire the two `FilterMenu` groups "IT fields" and "Non-IT fields" (Other last in
  Non-IT) in the real `OpportunitiesPage` (`frontend/src/features/opportunities/`; view `OpportunitiesListView.tsx`
  already changed). The URL stays `?field=a&field=b`, and a group opens when it holds a pick.
  - `toOpportunityCatalog` in `frontend/src/features/opportunities/OpportunitiesPage.tsx` (~lines 19вЂ“28) keeps only
    `value` and `label` вЂ” pass `group` through.
  - `FilterMenu` reads `defaultOpen` only on mount, and the menu renders before the catalog loads
    (`OpportunitiesListView.tsx` ~134вЂ“155, `filter-menu.tsx` ~57вЂ“59). Make the group holding a pick open after a direct
    visit or reload with `?field=finance` (e.g. mount the field groups once the catalog is loaded, or key them on it).
  - Check that `frontend/e2e/support/opportunities-api.ts` mocks carry the 25 fields with `group`.
- [X] T015 [US2] **(ui-builder)** e2e in `frontend/e2e/profiles.spec.ts` and `frontend/e2e/opportunities.spec.ts`.
  - **Onboarding**: open the list, type "fin", pick "Finance and Accounting", then "Law" and "Backend". At 3 picks the
    list closes and the input is read-only (approved Combobox behaviour); removing a chip makes picking possible
    again. Save, and the profile shows the three. Run axe on the open list.
  - **Section editor**: replace "Law" with "Marketing".
  - **Catalogue**: open the "Non-IT fields" group and tick Marketing and Sales and Business Development. The URL has
    both values, the list is filtered, and after a reload both are kept and the "Non-IT fields" group is open.
  - Update the existing tests that click the old field cards (`field-choices` is now the Combobox).

**Checkpoint**: US1 + US2 = the MVP.

---

## Phase 5: User Story 3 вЂ” Non-IT career directions show opportunities (P1)

**Goal**: every non-IT direction has a field and lists fitting opportunities; saved results are not marked stale.

**Independent Test**: with open finance opportunities, a student's saved result with `accountant-auditor` and
`financial-analyst` shows its own openings for each; closing them shows "none right now" with the field link.

- [X] T016 [US3] Edit `src/career/assets/catalogue.json` per data-model.md В§3. Keep `"version": 2`.
  - **Fields**: give each of the 18 non-IT directions its field.
  - **Markers** (`{name, aliases}`), verbatim from В§3:
    - accountant-auditor: Accounting (Bookkeeping), IFRS, 1C (1РЎ, 1C:Enterprise), Tax Accounting, Financial
      Reporting, Audit.
    - financial-analyst: Financial Modeling, Financial Analysis, Corporate Finance, Valuation, Budgeting.
    - economist: Econometrics, Macroeconomics, Microeconomics, Stata, EViews.
    - mechanical: SolidWorks, Autodesk Inventor, CATIA, Technical Drawing, Manufacturing Processes, AutoCAD.
    - civil: Revit, ArchiCAD, Civil 3D, Structural Analysis, Construction Estimating, AutoCAD.
    - oil-gas: Petroleum Engineering, Reservoir Engineering, Drilling, Petrel.
    - electrical: Electrical Engineering, AutoCAD Electrical, Power Systems, PLC.

    The second 1РЎ alias uses a Cyrillic "РЎ".
  - **`looking_for_map`**: add `financeв†’money`, `marketingв†’customers`, `salesв†’customers`, `hrв†’people`,
    `educationв†’people`, `logisticsв†’engineering`, `engineeringв†’engineering`, `project_managementв†’product`,
    `healthcareв†’health`, `lawв†’words`, `mediaв†’words`, `translationв†’words`, `graphic_designв†’design`.
  - IT directions stay unchanged.
- [X] T017 [US3] In `src/career/catalogue.py`:
  - **Required field**: `Direction.field: VacancyField` is no longer optional.
  - **New import checks**: every direction has a field, and every accepted field except `other` is a key of
    `looking_for_map`.
  - **Kept rules**: all existing checks stay, including "two non-group directions share a field в‡’ both need markers",
    with `qa-manual` as the only catch_all.
- [X] T018 [US3] In `src/career/openings.py` and `src/career/schemas.py`:
  - Remove the `no_field` state: `Openings.state` becomes `Literal['listed', 'none_now']`, and `field` is non-null.
  - Add `OpeningField.group`, taken from `FIELD_GROUPS`.
  - Add `Openings.shared: bool` = the direction's openings are filtered by its markers, i.e. it has markers вЂ” not
    "the field has several directions" (contracts/career-api.md).
  - The openings rule is unchanged.
- [X] T019 [US3] Tests in `tests/career/test_catalogue.py`, `tests/career/test_openings.py` and
  `tests/career/test_assets.py`.
  - **Replace the `no_field` assertion** (test_openings.py ~line 73). Instead, `accountant-auditor` lists finance
    openings that require "1C" or "IFRS", and `financial-analyst` does not list them. `financial-analyst` lists one
    that requires "Financial Modeling".
  - **No marker**: a finance opening whose required skills hit no marker appears under neither direction.
  - **Response shape**: `field.group == "non_it"`; `shared` is true for accountant-auditor and false for
    digital-marketer and qa-manual.
  - **Pre-014 compatibility, with fixtures taken from 0.13.1** (check out `origin/main` 709c4ab in a temporary
    worktree, never in this one): for one representative invented non-IT profile + answers, record (a) the full
    `Claim.payload()` (catalogue, student, answers with kinds) as a checked-in JSON snapshot and (b) the literal
    `profile_fp` and `answers_fp` strings. With 014 code the payload equals the snapshot byte for byte and both
    fingerprints equal the literals. Do not generate the "old" fingerprint with the current function.
  - **Old result, one scenario**: a `CareerResult` with those literal fingerprints and directions
    `accountant-auditor`, `financial-analyst` в†’ GET `/api/student/career` returns `stale == []`, finance openings, and
    the AI transport is never called (FR-011, SC-005).
  - **Prefill (FR-010)**: a profile looking for `finance` gets the kind `money` prefilled; `law` в†’ `words`.
  - **Import validation**: a catalogue with a null field, or a missing looking_for_map entry, is rejected.
- [X] T020 [US3] **(ui-builder)** S5 вЂ” wire the career footer to the real API in `frontend/src/features/career/`. The
  designer already removed `no_field` from `api.ts`, `model.ts`, `views/parts.tsx` and the mocks, and added the
  optional `field.group` and `shared`.
  - Map `shared` and `field.group` from the real response.
  - Link texts, one rule: a direction with an any-stack `group` в†’ the existing "any stack" text (unchanged); else
    `shared && field.group === "non_it"` в†’ "All {Field} opportunities, any specialty"; else "See all {Field}
    opportunities". The designer's `model.ts` currently uses `d.group !== null || shared` for the stack wording вЂ”
    that would give QA automation "any stack"; fix it to the rule above.
  - Check three cases: Finance accountant (any specialty), QA automation (See all QAвЂ¦), Backend В· Python (any
    stack).
- [X] T021 [US3] **(ui-builder)** e2e in `frontend/e2e/career.spec.ts`.
  - Update `frontend/e2e/support/career-api.ts` (~lines 17, 91: the `no_field` fixture) to the new shape.
  - Replace the `no_field` expectation ("Novio has no opportunities in this direction yet") with a non-IT direction in
    the listed state (rows + "вЂ¦, any specialty" link) and in the none-now state.
  - Assert that the old line appears nowhere. Run axe.

**Checkpoint**: US3 works; 013's non-IT directions show opportunities.

---

## Phase 6: User Story 4 вЂ” Demo data (P3)

**Goal**: an idempotent seed so Career, Matches and candidates work for non-IT students.

- [X] T022 [US4] Create `src/scripts/non_it_seed.py`, runnable as `uv run python -m src.scripts.non_it_seed`. It must
  be idempotent: skip rows whose emails exist. Use invented data, `.test` emails, and the password hashing of the
  existing seeds. It contains:
  - **Employers**: 3, with company profiles вЂ” a finance firm, a marketing agency and an engineering company.
  - **Opportunities**: about 9 open ones in `finance`, `marketing`, `sales` and `engineering`.
    - Finance: required skills hit accountant markers in 2 openings and financial-analyst markers in 1.
    - Engineering: 1 hits mechanical, 1 civil, and 1 is unclaimed (no marker).
  - **Students**: 3 visible students вЂ” Accounting (skills 1C, IFRS, Excel; Looking for `finance`), Marketing (SMM,
    Google Ads; `marketing`) and Mechanical Engineering (SolidWorks, AutoCAD; `engineering`), each with a short
    project.
  - **Career without a paid call**: deterministic `CareerAnswers` (kind `money`) and a `CareerResult` for the
    Accounting student with directions `accountant-auditor` and `financial-analyst`, fingerprints computed by the
    current `profile_fp`/`answers_fp` from the seeded data, and evidence that quotes the seeded profile; likewise
    `mechanical` + `civil` for the Mechanical student. `made_at` = seed time.
  - **Do not touch**: the 010/011 reference sets in `matching_seed.py`, `candidates_seed_data.py` or
    `career_profiles.py`.
    (T018 already updated the derived `openings_state` expectations in `career_profiles.py` from `no_field` to
    the state the dry-run now produces; the reference profiles themselves stay unchanged.)
- [X] T023 [US4] Smoke test `tests/scripts/test_non_it_seed.py`: run the seed twice on the test schema. Counts do not
  grow on the second run. In one run, check:
  - the Accounting student's Matches include a finance opportunity with `field_match` true;
  - GET career for the Accounting student: `stale == []`, `accountant-auditor` is `listed` with `shared` true;
  - the seeded finance employer's recommended candidates include the Accounting student.

---

## Phase 7: Polish & release

- [X] T024 [P] Update the frontend catalog mocks still lacking `group` and the e2e support mocks
  (`frontend/e2e/support/*.ts`) so that every mock catalog carries the 25 fields in API order. **(ui-builder)** вЂ”
  batch with T015 if convenient.
- [X] T025 Live profile-analysis check (FR-014, research R8). This is a **main-session task**, run only after the
  owner agrees to the count and cost.
  - Run one live analysis on an invented Accounting profile with target "Finance and Accounting".
  - Judge the output: the advice stays on the student's own texts, does not judge them against an imagined job, and
    gives no IT advice.
  - Record the result in `specs/014-non-it-fields/ai-check.md`. If it fails, the fix goes through `prompt-critic` в†’
    Sol.
- [X] T026 Version 0.14.0, through `docs-sync` with the facts. Update:
  - `CHANGELOG.md`, the README version table and badge;
  - `pyproject.toml`, `uv.lock`;
  - `frontend/package.json`, `frontend/package-lock.json`;
  - `specs/backlog.md`: the 2026-12-09 non-IT note is done in 014.
- [X] T027 Release notes for the prod rollout in `CHANGELOG.md`:
  - **Steps, in this order**: DB backup в†’ run `create_tables` with the NEW image before it takes traffic (adds 13
    `vacancy_field` labels; no 014 row changes) в†’ switch traffic to the new API and SPA. No new secret.
  - **Rollback** (revised after T029): run a count query over `vacancies.field`, `student_profiles.looking_for_fields`
    and `profile_analyses.notes[].field`. If it is 0, deploy the older image. If it is above 0, stop writes and restore
    the backup. The same check applies after `pull-release.sh` rolls back by itself (research R3).
- [X] T028 Walk `specs/014-non-it-fields/quickstart.md` manual scenarios 1вЂ“8 and 10 on `novio_qs014` with the seed
  (`quickstart-runner`). Career uses the seeded results (no paid call). Scenario 7 needs the pre-014 copy prepared
  BEFORE the upgrade. Scenario 10 includes the SC-002 timing at 1440 and 390.
- [X] T029 `code-reviewer` on the full diff; fix findings as a class.
- [X] T030 One full regression via `verifier`: full pytest on w014, all desktop e2e, `npm run build`, `npm run lint`,
  `npm run lint:css`.
- [X] T031 `/speckit-design-qa` for S1вЂ“S5; the report goes to `specs/014-non-it-fields/design/qa-report.md`.

---

## Dependencies & Execution Order

- **T001 в†’ T002 в†’ (T003+T004, T005)**: these block all stories. T003/T004 are one `implementer-sol` run.
- **US1**: T006 в€Ґ T007 в†’ T008.
- **US2**: T009вЂ“T012 in parallel (different files); T013 в†’ T014 в†’ T015 (one ui-builder run with T024).
- **US3**: T016 в†’ T017 в†’ T018 в†’ T019; then T020 в†’ T021 (one ui-builder run).
- **US4**: T022 в†’ T023. It needs T002вЂ“T003 and T016 for the seeded career check.
- **Polish**: T024 goes with the UI runs. Then T025 (consent) and T026вЂ“T027. Then T028 в†’ T029 в†’ T030 в†’ T031.

The stories are independent once Phase 2 is done; US3 needs no UI from US1/US2.

## Agent batches

| Batch | Agent | Tasks |
|---|---|---|
| 1 | implementer | T002, T005 |
| 2 | implementer-sol | T003, T004 |
| 3 | implementer | T006, T009, T010, T011, T012 |
| 4 | implementer | T016, T017, T018, T019 |
| 5 | implementer | T022, T023 |
| 6 | ui-builder | T007, T008 (US1) |
| 7 | ui-builder | T013, T014, T015, T024 (US2) |
| 8 | ui-builder | T020, T021 (US3) |
| вЂ” | main session | T001, T025, T028 (via quickstart-runner), T029вЂ“T031 via their agents |

## Parallel Example: User Story 2

```text
implementer: T009 tests/profiles/вЂ¦  в€Ґ  T010 tests/opportunities/вЂ¦  в€Ґ  T011 tests/matching/test_score.py  в€Ґ  T012 tests/candidates/вЂ¦
```

(One heavy run at a time on this machine: parallel means one agent run covering several files, not parallel processes.)

## Implementation Strategy

1. Phase 2, then US1 + US2 is the MVP: non-IT fields usable for posting, picking, filtering and matching.
2. US3 is the reason for the feature: career directions show opportunities.
3. US4 seeds demo data; then polish, checks, design QA, PR.
