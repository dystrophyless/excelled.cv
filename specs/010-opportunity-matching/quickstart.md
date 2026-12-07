# Quickstart: Opportunity Matching

## Prerequisites

- Database upgraded: `uv run python -m src.scripts.create_tables` (adds `match_reasons`, `match_runs`).
- `.env`: `OPENROUTER_API_KEY` set for AI sentences; leave it empty to check the AI-off path.
- Backend on 8000 and frontend on 5173 (started by the main session in background shells). Use the same isolated
  loopback database for the backend, the upgrade and all seed commands, such as `novio_qs010`; do not use `novio`.
- Invented data only: an employer with a company profile and these opportunities, and one student. A–D are published
  through the employer UI; E (no skills) cannot be published today (Required skills are mandatory), so it is inserted
  as legacy data by `uv run python -m src.scripts.matching_seed --quickstart` (creates the whole set below; never on
  production).

| Opportunity | Required | Nice to have | Field |
|---|---|---|---|
| A Backend intern | Python, SQL | Docker | Backend |
| B Data analyst | SQL, Excel | Python | Data Analytics |
| C Designer | Figma | — | Design |
| D Backend junior (closed in step 2) | Python, SQL | — | Backend |
| E Office assistant (seed) | — | — | Other |

Student: skills Python, SQL, Git; looking for Backend; one project "Library API" describing a REST service in FastAPI
with PostgreSQL; About contains an invented phone number,
which must not reach the AI (checked by `tests/matching/test_privacy.py`).

## Scenarios

1. **Percents everywhere (US-21)**: open `/app/opportunities`. A shows **80 % match** (Required 2/2 → 70, Nice 0/1 → 0,
   field Backend → 10) with "2 of 2 required skills on your profile", B **55 %** (Required 1/2 → 35, Nice 1/1 → 20, field Data
   Analytics not looked for → 0), C **0 %** (only Required, so it carries 90: 0/1 → 0; field no), E "Not enough data to match — the
   employer listed no skills". Open A's details: 80 %, Required 2 of 2 (Python, SQL on your profile), Nice to have 0 of 1
   (Docker not on your profile), "In a field you are looking for".
2. **Matches (US-20)**: the nav shows "Matches · Opportunities"; open `/app/matches`: rows D **100 %** (only Required,
   2/2 → 90, field → 10; 3 bars), A 80 % (3 bars), B 55 % (2 bars); C and E absent. D is selected; its pane shows type ·
   place · salary, 100 %, the skill lines, "Why it matches" with a sentence, the deadline and "Open opportunity". Close D as
   the employer and open Matches again: A is first and D is gone.
3. **Selection and Back**: choose B (click, or Arrow Down), press "Open opportunity", then "← Matches": B is selected and
   focused. At 390 px a row opens the pane as a dialog.
4. **AI sentence**: sign in as a second invented student with the same skills who has never opened Matches (step 2
   already started sentences for the first one). The first visit shows skill sentences ("Python and SQL are on
   your profile; Docker is not."). Stay on the page: within about a minute each "Why it matches" changes in place to an
   AI sentence; rows and order do not move. The sentences mention only facts from the profile or the opportunity. The
   details of A show the same sentence under "Why it fits".
5. **Change**: remove SQL from the student's skills; open Matches: A **45 %** (Required 1/2 → 35, field → 10), D (if
   still open) **55 %** (only Required, 1/2 of 90 → 45, field → 10); B drops to 20 % and leaves Matches. Old sentences
   are not shown (skill sentences instead) until the new ones arrive.
6. **No skills**: a student with no saved skills sees "Add your skills to see your matches" on Matches and no percents in
   the catalogue.
7. **No matches**: a student whose only skill is "Cooking" sees "No matches from your skills right now" with the links.
8. **Failure**: stop the backend while Matches is open and reload: "Couldn't load your matches" with Try again; with the
   backend up and `OPENROUTER_API_KEY` empty, Matches shows every row with a skill sentence and no errors.

## Checks

- `uv run pytest tests/matching tests/opportunities` (on `novio_test`).
- `cd frontend && npx playwright test e2e/matching.spec.ts`.
- Live (main session only, with the owner's consent: real, billable OpenRouter calls; development database on this
  machine; `ENVIRONMENT=development` and `OPENROUTER_API_KEY` in `.env`). Never in CI.
  1. Seed: `uv run python -m src.scripts.matching_seed --live-set`, then `uv run python -m src.scripts.matching_seed --cold`
     (idempotent; `--cold` needs the live set).
  2. Dry run (no network, no database; prints the number of calls and a cost ceiling):
     `uv run python -m src.scripts.matching_check --dry-run`
  3. SC-001 and SC-007 plus tokens and cost: `uv run python -m src.scripts.matching_check --out <dir> [--max-calls 12]`.
     One reason call per live student, so 10 calls for a full check (12 is the default hard cap; a student whose
     sentences already exist makes no call). Writes `check.json` and `check.md` (every shown sentence with its evidence
     quotes, for the SC-007 hand review). Exit code 0 only when SC-001 (>= 8/10) and SC-007 (>= 80 %) both pass.
  4. SC-006 (backend on 8000 and frontend dev server on 5173 running, cold students seeded and never opened):
     `cd frontend && node e2e-live/matching-sc006.mjs --out <dir>` (headless Chrome, 10 cold opens of `/app/matches`, one
     real reason call each, so 10 more calls). Each cold student works once; to repeat, delete the `cold-student-*`
     users and seed `--cold` again. Not part of `npx playwright test` (the script lives outside `frontend/e2e`).
  Expected real OpenRouter calls for the full check: 10 (steps 3) + 10 (step 4) = 20.
