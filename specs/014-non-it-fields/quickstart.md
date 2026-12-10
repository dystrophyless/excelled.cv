# Quickstart: Non-IT fields (014)

Validation guide. Contracts: [catalog-api.md](./contracts/catalog-api.md), [career-api.md](./contracts/career-api.md);
data: [data-model.md](./data-model.md).

## Prerequisites

- Worktree `D:\Program\python\Novio-014`; `uv sync`; `frontend/` `npm ci`.
- A local database for manual checks, separate from `novio_test` (e.g. `novio_qs014`), restored from a pre-014 copy or
  created by the 0.13.1 code, so that the upgrade step is exercised. Then run
  `uv run python -m src.scripts.create_tables` with the 014 code, and `ENVIRONMENT=development uv run python -m src.scripts.non_it_seed` (the seed refuses to run unless `ENVIRONMENT=development` is set in the shell, like the other seeds; database `novio_qs*`, `novio_dev*` or `novio_test` on localhost).
- Backend on 8000, frontend on 5173 (started by the main session in background shells).
- The live profile-analysis step needs `OPENROUTER_API_KEY` and the owner's consent to the call count and cost.

## Automated checks

Schema `w014` exists in `novio_test`. Every pytest run sets `TEST_DATABASE_URL` (the `.env` DATABASE_URL with the
database name replaced by `novio_test`, never printed), `PGOPTIONS='-c search_path=w014'` and `TEST_DB_SCHEMA=w014`;
never run two pytest processes on w014 at once.

```text
TEST_DB_SCHEMA=w014 PGOPTIONS='-c search_path=w014' uv run pytest tests/vacancies tests/opportunities tests/profiles tests/career tests/matching --basetemp=<scratchpad>/pytest-w014 -p no:cacheprovider
cd frontend && npx playwright test <changed specs> --project=desktop
npm run build && npm run lint && npm run lint:css
```

One full regression (pytest + all desktop e2e) runs once before the PR.

## Manual scenarios (invented data only)

1. **Upgrade (FR-012, SC-003)**:
   - Before `create_tables`, note the field of every vacancy and the Looking for of every profile.
   - Run it twice. The second run is a no-op without errors.
   - Every value is unchanged, and `GET /api/catalog` lists 25 fields in the order IT, non-IT, Other.
2. **Employer (US1)**: open the new-vacancy form.
   - The Field picker shows the IT and non-IT groups and Other last.
   - Pick "Logistics and Supply Chain" and publish. The employer's list and page show the label.
   - Edit an Other vacancy to "HR and Recruiting" and save. The new label shows everywhere.
3. **Student (US2)**: a new student account goes through onboarding.
   - At Looking for, pick "Finance and Accounting", "Law" and "Backend". A 4th pick is blocked.
   - The profile shows the three fields. The Looking for section editor changes "Law" to "Marketing" and saves.
4. **Catalogue (US2)**:
   - Filter by "Marketing" + "Sales and Business Development": only those seeded opportunities are listed.
   - Reload: the filter is kept.
   - Open `/app/opportunities?field=nonsense`: the browser drops the unknown value; the full list, no error.
5. **Matching (US2)**:
   - The seeded Accounting student sees finance opportunities in Matches with percents, and the field counts as matched.
   - The seeded employer opens recommended candidates for a finance opportunity: the Accounting student appears.
6. **Career (US3)**, using the result the seed saved (no AI call):
   - The seeded Accounting student opens Career. The accountant direction lists the seeded finance openings that
     require 1C/IFRS, with the link "All Finance and Accounting opportunities, any specialty". The financial-analyst
     direction lists only its own.
   - A QA automation direction (if shown in another seeded result) keeps "See all QA opportunities"; a Backend ·
     Python direction keeps "any stack".
   - Close those openings and reload: "No open opportunities in this direction right now" with the field link.
   - No direction anywhere says "Novio has no opportunities in this direction yet".
7. **Saved before 014 (FR-011, SC-005)**: BEFORE the upgrade in step 1, save a career result with 0.13.1 for a non-IT
   student in the pre-014 copy (a seeded result row, no AI call).
   - After the upgrade it shows openings, and the status line does not say the profile changed.
   - No AI call is made.
8. **Mechanical student**: the engineering directions show only their own openings. The seeded unclaimed engineering
   opening appears under no direction but is in the "All Engineering opportunities, any specialty" list (research R4
   known limit).
9. **Profile analysis (FR-014)**, live and with the owner's consent: one run on an invented Accounting profile with
   target "Finance and Accounting".
   - The advice stays about the student's own texts.
   - It does not judge them against an imagined job and gives no IT-specific advice.
10. **Layout and SC-002**: at 390 px, every grouped picker is usable, and long labels ("Sales and Business
    Development") do not break cards, rows or chips. Timing at 1440 and 390, from the loaded form to the confirmed
    pick: the employer picks "Logistics and Supply Chain" in the vacancy Field in under 10 s; a student picks
    "Finance and Accounting" at the onboarding Looking for step in under 15 s.
