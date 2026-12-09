# Quickstart: Career Recommendations (013)

Validation guide. Contracts: [contracts/career-api.md](./contracts/career-api.md); data: [data-model.md](./data-model.md).

## Prerequisites

- Worktree `D:\Program\python\Novio-013`; `uv sync`; `frontend/` `npm ci`.
- A local database for manual checks (separate from `novio_test`, e.g. `novio_qs013`), tables via
  `uv run python -m src.scripts.create_tables`.
- `OPENROUTER_API_KEY` in `.env`, only for live steps; every live step needs the owner's consent (calls and cost).
- Backend on 8000, frontend on 5173 (started by the main session in background shells).

## Automated checks

```text
PGOPTIONS='-c search_path=w013' uv run pytest tests/career --basetemp=<scratchpad>/pytest-w013 -p no:cacheprovider
cd frontend && npx playwright test e2e/career.spec.ts --project=desktop
npm run build && npm run lint && npm run lint:css
```

## Manual scenarios (invented data only)

1. **No profile (US4)**: a student without a profile opens `/app/career` and sees "Create your profile…" with Create
   profile. After saving, they return to the question.
2. **The question (US1)**:
   - A profile with looking-for Backend opens the question with "Write code" prefilled.
   - Get with nothing picked shows the error. At 3 picks the other tiles are disabled and the swap hint is announced.
   - "Not sure yet" clears the tiles.
3. **First result (US1)**: an invented student (Computer Science; skills Python, Git, SQL; project "Telegram bot" with
   "Built a Telegram bot on aiogram with PostgreSQL") picks "Write code" and gets their directions.
   - Within 60 s there are up to three trays, including "Backend developer · Python" with "You picked" and the
     "Telegram bot" item marked done.
   - The why claims only what the evidence shows, and there are no bars or scores.
4. **Thin profile**: Information Systems, no skills or projects, picks "Work with data".
   - Every direction is marked "Worth exploring", with picked and studies evidence only.
   - Rows have no percent, and the prompt "Add a project or skills…" follows the trays.
5. **Openings (US2)**: seed three open opportunities: Backend Python (Python required), Backend Java (Java, SQL, Git
   required) and Frontend Vue (Vue required, React nice to have).
   - Backend · Python lists only the first, and a React direction does not list the Vue one.
   - Close the Python opportunity and reload: "No open opportunities in this direction right now", with no update.
   - "See all Backend opportunities" opens the catalogue filtered by Backend.
   - Open a row, then go back: focus returns to that row.
6. **Non-IT**: Accounting and Audit, skills Excel, 1C, IFRS, picks "Count and manage money". The result is an
   Accountant direction with "Novio has no opportunities in this direction yet" and no field link.
7. **Out of date (US3)**:
   - Change the major: "Based on your previous profile" with Update.
   - Change only the phone: nothing changes.
   - Delete the quoted project: its evidence item and any "you built" clause disappear.
   - Change answers: a run starts. At the limit the answers are saved and the status says "previous answers".
8. **Limit and failures**:
   - After 5 successful runs in 24 h, the page says when the next run is possible.
   - With the key removed, the page shows not available.
   - A failed run does not count, and the answers stay.
9. **Two tabs**: start in both. Only one run starts, and the other tab shows it in progress.

## Release gate (SC-002), live, with consent

`uv run python -m src.scripts.career_round --out <scratchpad>/career-gate --profiles gate` makes 8 calls, about
$0.01. The expected outcome of each case is written in `src/scripts/career_profiles.py` before the run, and
`prompt-critic` judges the outputs against it.

Live release gate passed 8/8 cases (`specs/013-career-recommendations/ai-gate.md`).

Pass: every case meets its expected outcome written before the run, the positive ones included (the expected
directions, their order, the evidence kinds and the openings on the seeded fixture opportunities). Both the raw AI
answer and the shown result are judged. Across all cases: zero unsupported claims and zero "did" clauses without a done
item. The teammate case gets no done item for the teammate's work, and "Not sure yet" with only the required studies
gets the empty state, not a generic list. SC-001 timings come from a separate run through the API (POST to the first
GET with the result; failures count as misses).
