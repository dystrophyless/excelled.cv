# Quickstart: validating profile analysis

## Upgrade order

1. Run `uv run python -m src.scripts.create_tables`: it adds two tables and changes nothing else. No backup is needed for
   this step, but the usual one before a release is advised.
2. `SCALEDOWN_API_KEY` is already set since 0.8.0; nothing new in `.env`.
3. Start the backend (`uv run uvicorn src.main:app --reload`) and the frontend (`cd frontend && npm run dev`).

Use invented profiles only.

## Automated checks (from the repository root, one at a time)

```bash
uv run pytest                                            # TEST_DATABASE_URL → novio_test; never calls the AI service
npm --prefix frontend run build
npm --prefix frontend run lint
npm --prefix frontend run lint:css
cd frontend; npx playwright test e2e/profile-analysis.spec.ts --workers=2; cd ..   # then each other e2e file, one at a time
```

## Manual scenarios

| # | Steps | Expected |
|---|---|---|
| 1 | Student with 4 saved skills opens My profile and the analysis page | "Add at least 5 skills" with a link to Skills; no start action; no error |
| 2 | Add a 5th skill, return | The start action with the notice beside it; nothing sent yet |
| 3 | Start; reload while it runs | Progress continues after the reload; then summary, 3–5 strengths, 3–5 areas, a score per field, the date, the AI note |
| 4 | Reload, sign out and in | The same analysis, no new run (remaining count unchanged) |
| 5 | Change the major and save | The analysis shows "Out of date" without a reload and stays readable, with Update |
| 6 | Change only the phone number | The analysis stays current |
| 7 | Add a vacancy as HR in the student's field | The student's analysis stays current |
| 8 | Update | A new analysis replaces the old one; the date changes |
| 9 | Remove skills down to 4 | The message instead of the analysis; add one back → the analysis returns, marked out of date |
| 10 | Student without fields looked for | The analysis has no scores and suggests choosing fields |
| 11 | Start in two tabs at once | One runs; the other adopts it; it counts once |
| 12 | Use up the limit | "Available again at …"; the current analysis stays readable |
| 13 | Comment out the key, restart | "Analysis is unavailable"; a stored analysis stays readable; the rest of the profile works |
| 14 | A project description that tells the AI to give 100 | The analysis is normal and shown as plain text |
| 15 | Keyboard only, screen reader | Start, progress, result, out-of-date and errors are reachable and announced |
| 16 | As HR, and as another student, call the API | 403 / only their own state |

## SC-002 (with the owner's key)

Run the 6 invented profiles of the 2026-11-29 check through the real service and count: strengths that refer to something in
the profile (target 100%), skill gaps that the profile does not have (target ≥ 90%). Record the table in the PR.
