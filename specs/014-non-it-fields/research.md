# Research: Non-IT fields for opportunities and profiles

All decisions below resolve the plan's Technical Context; nothing is left open.

## R1 — Extend the one field list; no second taxonomy

- **Decision**: add 13 members to `VacancyField` (`src/catalog/enums.py`) and to `ACCEPTED_FIELDS`. The enum stays the
  single source for vacancy `field`, profile `looking_for_fields`, the catalogue filter, matching and career openings.
- **Rationale**: every consumer already reads this list: forms, filter, `score()`, candidates, applicants, career
  openings and profile-analysis target fields. One list keeps the FR-006 rule "a non-IT field counts like an IT one"
  automatic and needs no code change in matching.
- **Alternatives**:
  - A two-level taxonomy (area → field): a bigger UI and data change for 25 items, and rejected by the owner's choice
    of 13 flat fields.
  - A separate non-IT table: two sources of truth, and every consumer would change.

## R2 — Values, labels, groups and order

- **Decision**: the values, labels and descriptions are in [data-model.md](./data-model.md) §1.
  - **Labels**: Title Case like the existing ones ("Data Analytics", "UI/UX Design").
    They live in a new `FIELD_LABELS` map, not in the shared `LABELS` dict: `finance`, `education`, `healthcare` and
    `media` equal `Industry` values as `StrEnum`s, so the same dict key would overwrite the industry labels.
  - **Groups**: a new `FIELD_GROUPS` map gives each accepted field a group — `it`, `non_it` or `other`.
  - **Order**: `ACCEPTED_FIELDS` keeps the IT fields in their current order, then the 13 non-IT fields in the FR-001
    order, then Other.
  - **Other**: its description becomes "Any role not listed above" (FR-002).
- **Rationale**: profile analysis (008) maps target labels back to fields by label (`openrouter.prepare_request`,
  `repository`), so labels must stay unique. The new ones do not collide: "Graphic Design" ≠ "UI/UX Design", and
  "Project Management" ≠ "Product". Grouping by an explicit attribute, not by position, lets any picker group without
  knowing the list.
- **Alternatives**:
  - Group by position: fragile.
  - Sentence-case labels: inconsistent with the 12 existing labels.

## R3 — Database upgrade

- **Decision**: a new `create_tables` step, `add_non_it_fields()`, runs `ALTER TYPE vacancy_field ADD VALUE IF NOT
  EXISTS '<label>'` for the 13 values, on an AUTOCOMMIT connection like `refine_vacancy_fields()`. It is idempotent, adds
  labels only, and updates no rows (FR-012). Fresh databases get the labels from `create_all`, through the enum type.
- **Rationale**: it is the established 003/004 pattern. `ADD VALUE` cannot run in a transaction block.
- **"No row changes"** means the 014 step. The older `refine_vacancy_fields()` still runs its `data` → `data_analytics`
  update, a no-op on a database already at 0.13.1.
- **Rollout order**: backup → `create_tables` from the new image before it takes traffic → switch traffic. A new label
  cannot be used before its commit, so the new API must not serve before the DDL.
- **Rollback** (changed after code review): 0.13.1 cannot read the new values. They live in `vacancies.field`,
  `student_profiles.looking_for_fields` and `profile_analyses.notes[].field` (JSONB, which 0.13.1 validates as
  `VacancyField`). A rollback therefore runs a count query over the three places:
  - zero: deploy the older image;
  - above zero: stop writes, restore the pre-release backup, then deploy the older image.

  Hand-editing rows was dropped, because it missed the JSONB notes. `deploy/pull-release.sh` rolls back by itself
  when smoke fails (pre-existing), so the release notes ask for the same query after such a rollback. The window is
  the few seconds of the smoke check.
- **Alternatives**: a text column with a check constraint — a schema migration of two columns for no gain.

## R4 — Career directions get fields; the catalogue version stays 2

- **Decision**:
  - Each of the 18 non-IT directions gets its field (data-model §3).
  - `Direction.field` becomes required (`VacancyField`, not `| None`), so FR-008 is enforced at import.
  - The `no_field` openings state and its line are removed from the API, the UI and the tests.
  - Two non-IT fields are shared: Finance and Accounting (accountant-auditor, financial-analyst, economist) and
    Engineering (mechanical, civil, oil-gas, electrical). Each of their directions gets markers. The 013 import rule
    "two non-group directions share a field ⇒ both need markers" applies unchanged.
  - The openings rule is unchanged: a direction with markers lists open opportunities in its field whose **required**
    skills contain a marker, at most 3, ranked by the 010 percent.
  - `looking_for_map` gains the 13 fields (data-model §3).
  - `catalogue.version` stays **2**.
- **Why the version stays**: the AI request carries `{id, summary, group?, markers?, catch_all?}`, and only rows with
  `group` carry markers (`service.Claim.payload`). Non-IT directions have no group, so neither their new `field` nor
  their markers reach the AI, and the request is byte-identical. `catalogue.version` feeds `profile_fp`. Bumping it
  would mark every saved result out of date and push students to a paid re-run for nothing, against FR-011 and SC-005.
  The rule from now on: bump the version only when what the AI sees changes. That means ids, summaries, groups, group
  markers, catch_all or kinds. A test pins the payload's catalogue part, so a future change that alters it fails
  until the version moves.
- **What does change for a student**: Looking for values go into `profile_fp` and, as labels, into the AI context.
  A student who later picks a new field gets the normal "profile changed" status — correct. Unchanged profiles keep
  their fingerprints because existing labels and values do not change (field labels move to `FIELD_LABELS` unchanged).
- **`shared`** in the openings response means "openings filtered by markers" (the direction has markers), not "the
  field has several directions".
- **`looking_for_map`** decides which kind tiles are prefilled from Looking for. It does not reach the AI, so the
  version still stays. A kind can now be prefilled for a non-IT student where none was before. That changes only the
  prefill of an unanswered question; saved answers and `answers_fp` are untouched.
- **Known limit**: in Finance and Engineering, an opening whose required skills name no marker of any direction in
  the field (for example only "Excel, English") fits no direction. It is still reachable through the direction's
  field link. This is the 013 behaviour for IT stacks. Broad marker lists keep it rare, and the seed covers it.
- **Alternatives**:
  - Bump the version: forces paid re-runs (FR-011).
  - A catch_all direction in each shared field: `catch_all` is sent to the AI, so the payload would change.
  - "Unclaimed openings go to every direction of the field": it changes 013 behaviour for QA and Other, and needs a
    special case for groups.

## R5 — Catalog API and pickers

- **Decision**: `GET /api/catalog` returns `fields: [{value, label, description, group}]` ([contracts/catalog-api.md](./contracts/catalog-api.md)).
  The frontend `CatalogOption` gains optional `description` and `group`. The four pickers group by `group`, with IT
  first, non-IT next and Other last. The visual form of grouping (headings, sections, optgroups, filter sections) is
  decided in `/speckit-design` within the kit.
- **Rationale**: one attribute makes grouping data-driven. The pickers already take `catalog.fields`.
- **Alternatives**: hardcode the groups in the frontend — a second copy of the list.

## R6 — Matching unchanged

- **Decision**: no change to `score()`, Matches, candidates or applicants. One parametrized test checks the field
  bonus for a non-IT pair (SC-004).
- **Rationale**: `field_match = opportunity_field in looking_for_fields` compares values only.

## R7 — Demo and quickstart data

- **Decision**: a new idempotent `src/scripts/non_it_seed.py` with invented data, using the `.test` email domain:
  - 3 employers: finance, marketing and an engineering firm.
  - About 9 open opportunities in Finance and Accounting, Marketing, Sales and Business Development, and Engineering.
    Their required skills hit the direction markers, and one Engineering opening is unclaimed (R4 known limit).
  - 3 students: Accounting, Marketing and Mechanical Engineering majors, with skills and Looking for in those fields.

  It is run by the main session for the quickstart, never in CI. It does not touch the 010 live reference set or the
  011 candidate fixture.
- **Rationale**: the existing seeds hold fixed reference data for paid AI rounds (010/011). Changing them would
  invalidate their references.

## R8 — Profile analysis on a non-IT target

- **Decision**: no prompt or schema change. The prompt is field-neutral: "Use target_fields only to rank relevant
  existing evidence… Do not infer vacancies…". Before release, the main session runs the existing live check once on
  an invented Accounting profile with target "Finance and Accounting", **only after the owner agrees to the count and
  cost**. If the advice judges the student against an imagined job or reads as IT advice, the fix goes to Sol through
  `prompt-critic` (memory: fix AI at the source).
- **Alternatives**: skip the check. FR-014 requires it.

## R9 — Existing data and versioning

- **Decision**:
  - Opportunities filed under Other stay there; nothing is reclassified (FR-012).
  - Version 0.14.0, a feature: CHANGELOG, README table and badge, `pyproject.toml`, `uv.lock`,
    `frontend/package.json`, `package-lock.json`.
  - Prod rollout: DB backup, deploy, `create_tables` (adds the 13 labels). No new secret.
