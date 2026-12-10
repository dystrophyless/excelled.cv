# Implementation Plan: Non-IT fields for opportunities and profiles

**Branch**: `014-non-it-fields` | **Date**: 2026-12-10 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/014-non-it-fields/spec.md`

## Summary

One fixed field list, `VacancyField`, is shared by vacancies and the student's Looking for. It grows from 11 IT
fields + Other to 11 IT + 13 non-IT + Other. Every consumer already reads that list, so the change is mostly data:

- **Backend list**: 13 new enum members, each with a label, a one-line description and a group (`it` or `non_it`;
  Other is `other`). They are offered in display order with Other last. The existing Postgres enum `vacancy_field` gets
  13 labels through an idempotent `create_tables` step (AUTOCOMMIT, as 003 did for the data split). No row changes.
- **Catalog API**: each `fields` option gains `group`, so every picker can group IT and non-IT fields.
- **Career (013)**: every non-IT direction gets a field. The two shared non-IT fields get direction markers, so each
  direction lists its own openings (the 013 rule, unchanged): Finance and Accounting has 3 directions, Engineering
  has 4. `looking_for_map` covers the new fields. A direction without a field becomes invalid at import, so the
  `no_field` openings state and its "no opportunities yet" line are removed. The AI request is unchanged, because
  non-group directions never carried `field` or markers. So **the catalogue version stays 2** and saved results stay
  fresh (FR-011, SC-005). The openings object gains `field.group` and `shared` (true when the direction has markers),
  so the field link can say "…, any specialty" (approved design).
- **Labels**: field labels move to their own `FIELD_LABELS` map. Four new values (`finance`, `education`,
  `healthcare`, `media`) equal `Industry` values as `StrEnum`s and would overwrite industry labels in the shared
  `LABELS` dict (spec review).
- **Frontend** (approved design): a grouped searchable `Combobox` in onboarding, the Looking for section editor and the
  vacancy Field (replacing the select); two `FilterMenu` groups in the catalogue Field filter. The profile and
  opportunity catalog adapters must pass `group` through. Career drops the `no_field` branch. Mocks gain the new fields.
- **Data**: a new idempotent seed of invented non-IT employers, opportunities and students for the quickstart.
- **Profile analysis (008)**: no code change; one live check on an invented non-IT profile, with the owner's consent.

Matching needs no change, because it compares field values: the 010 percent, 011 candidates and the 012 applicant
match.

Decisions are in [research.md](./research.md); the list and catalogue content are in [data-model.md](./data-model.md).

## Technical Context

**Language/Version**: Python 3.13; TypeScript strict, React 19

**Primary Dependencies**: FastAPI, SQLAlchemy 2 async; TanStack Query 5, Novio UI kit. Nothing new.

**Storage**: PostgreSQL. 13 new labels go on the existing enum type `vacancy_field`, which `vacancies.field` and
`student_profiles.looking_for_fields` use. No new tables or columns. The career catalogue is a code asset.

**Testing**: pytest on `novio_test` (own schema for the worktree, `TEST_DB_SCHEMA` via `PGOPTIONS`). Playwright + axe,
desktop only, for the changed pickers and the career openings. One full regression before the PR.

**Target Platform**: Linux server (one uvicorn process), Windows for development; browsers at 1440 and 390

**Project Type**: Web application

**Performance Goals**: unchanged. The catalog response grows by 13 small rows; career openings still query at most
3 fields.

**Constraints**:
- No existing row changes (FR-012, SC-003).
- No paid AI call is needed for saved career results (SC-005).
- English UI.
- Postgres can add enum labels but never remove them, so the new values are final once released.

**Scale/Scope**: 13 enum values, 1 catalog attribute, 18 career directions given a field, 4 pickers, 1 seed module

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Status |
|---|---|
| I. Spec-driven delivery | ✅ The spec is clarified (the owner chose the FR-001 list); the design step follows this plan. No `ia.md` scope decision is touched. |
| II. One design system | ✅ Pickers stay kit components (ChoiceCardGroup, Combobox/SelectField, FilterMenu). If a kit component cannot show option groups, the designer records it and escalates instead of improvising. |
| III. Owner approves design | ✅ The after-plan hook runs `/speckit-design`; tasks are gated on an Approved ui-spec. |
| IV. Every state designed, e2e-ready | ✅ The changed pickers keep their states. E2e covers picking a non-IT field in each picker and the non-IT career openings (listed, none now). |
| V. Verify, then claim | ✅ build, lint, lint:css, e2e, pytest and design QA, with real output. |

Post-design re-check: ✅ no violations. No new archetype. New API surface: `fields[].group` in the catalog, and
`openings.field.group` + `openings.shared` in career. The approved `Combobox` extension (`option.group`, `tall`) is
the only kit change and is documented in the styleguide.

## UI Surface

| Screen | Route | Role | Archetype (proposed) | API it needs |
|--------|-------|------|----------------------|--------------|
| Student onboarding, Looking for step (field cards, grouped) | `/onboarding` | Student | existing wizard (003) | `GET /api/catalog` (`fields[].group`) |
| Student profile, Looking for section editor (grouped picker) and profile view | `/app/profile`, `/app/profile/edit` | Student | existing (003) | `GET /api/catalog`; profile update unchanged |
| New / edit vacancy, Field select (grouped) | `/company/vacancies/new`, the vacancy edit route | Employer | existing form (002) | `GET /api/catalog` |
| Opportunities catalogue, Field filter (grouped) | `/app/opportunities` | Student | existing list (004) | `GET /api/opportunities?field=…` (unchanged) |
| Career trays, openings footer of non-IT directions (`no_field` line removed) | `/app/career` | Student | existing (013) | `GET /api/student/career` (state enum narrowed; `field.group`, `shared` added) |

Labels shown elsewhere come from the catalog and need no design: cards, details, employer lists, candidates and
applicants. They only need a check that long labels such as "Sales and Business Development" do not break rows.

## Project Structure

### Documentation (this feature)

```text
specs/014-non-it-fields/
├── plan.md              # This file
├── research.md          # Phase 0 decisions
├── data-model.md        # Field list, enum upgrade, career catalogue changes
├── quickstart.md        # Validation walk
├── contracts/
│   ├── catalog-api.md   # GET /api/catalog fields[].group
│   └── career-api.md    # openings.state without no_field
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/
├── catalog/enums.py             # members, ACCEPTED_FIELDS order, FIELD_LABELS (new, out of LABELS), FIELD_DESCRIPTIONS, FIELD_GROUPS, field_options()
├── scripts/create_tables.py     # add the 13 labels to vacancy_field (idempotent, AUTOCOMMIT)
├── scripts/non_it_seed.py       # NEW: invented non-IT employers, opportunities, students (idempotent)
├── career/assets/catalogue.json # fields and markers for non-IT directions, looking_for_map; version stays 2
├── career/catalogue.py          # Direction.field required; shared-field rule unchanged
├── career/openings.py           # drop the no_field branch
└── career/schemas.py            # Openings.state: listed | none_now; field non-null with group; shared

frontend/src/
├── features/company-vacancies/model.ts          # CatalogOption gains optional group (and description)
├── features/company-vacancies/views/parts.tsx   # grouped Field select
├── features/profiles/views/…                    # grouped field cards and section editor picker (approved design)
├── features/opportunities/views/OpportunitiesListView.tsx  # grouped Field filter
├── features/career/{api,model}.ts, views/parts.tsx         # no_field removed
└── features/*/mocks.ts                          # new fields in catalog mocks

tests/
├── vacancies/, opportunities/, profiles/        # non-IT field accepted, filtered, shown
├── career/                                      # every direction has a field; shared-field split; saved result not stale
└── the create_tables upgrade                    # adds the labels to an old enum, idempotent
frontend/e2e/                                    # a non-IT field in each picker; career non-IT openings
```

**Structure Decision**: the existing web-application layout (`src/` FastAPI, `frontend/` SPA). The only new module is
the seed script.

## Complexity Tracking

No violations.
