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
| 1 | Student with 4 saved skills opens My profile and the analysis page | "4 of 5 saved skills. Add 1 you can demonstrate." with Add skills; no start action; no error |
| 2 | Add a 5th skill, return to My profile | "Profile analysis" button beside Edit profile; nothing sent yet |
| 3 | Select "Profile analysis" | The page opens and runs at once; `start` is gone from the URL; reload mid-run → progress continues, no second run |
| 4 | Wait for the result | Per field a "shows" and a "missing" line (or "Not enough information."); 1–5 steps each with an action; 1–5 strengths; no date, summary or score |
| 5 | Open `/app/profile/analysis?start=1` again, then reload, sign out and in | The same analysis, no new run (remaining count unchanged) |
| 6 | On a skill step, select "Review Docker in Skills" | Skills with Docker in the list, unsaved, CV suggestions still there, back link "Profile analysis" |
| 7 | Save there | Back at the step, focused, toast "Saved", row "Docker added to Skills", analysis "Out of date"; CV suggestions still waiting |
| 8 | On a profile step, select "Edit projects", change a project, Save | Back at the step with "Projects edited"; out of date |
| 9 | Change only the phone number | The analysis stays current |
| 10 | Add a vacancy as HR in the student's field | The student's analysis stays current |
| 11 | Hide a step, reload | Toast "Suggestion hidden" with Undo; "1 hidden" with Show again; still hidden after the reload; remaining count unchanged |
| 12 | Update analysis | A new analysis replaces the old one; nothing hidden; My profile tag "Profile changed" is gone |
| 13 | Remove skills down to 4 | The message instead of the analysis, plus "Your earlier analysis comes back then."; add one back → it returns, out of date |
| 14 | Student without fields looked for | "No fields chosen." with Choose fields; steps and strengths still shown |
| 15 | Update in two tabs at once | One runs; the other adopts it; it counts once |
| 16 | Use up the limit | "You can update again …"; the current analysis stays readable |
| 17 | Comment out the key, restart | "Analysis isn't available right now."; a stored analysis stays readable; the rest of the profile works |
| 18 | A project description that tells the AI to praise it | The analysis is normal and shown as plain text |
| 19 | Skills opened with `?back=https://example.com` | The back link goes to My profile, not off-site |
| 20 | Keyboard only, screen reader | Start, progress, result, steps, Hide, out-of-date and errors are reachable and announced |
| 21 | As HR, and as another student, call the API (GET, POST, PUT hidden) | 403 / only their own state |

## SC-002 (with the owner's key)

Run the 6 invented profiles of the 2026-11-29 check through the real service and count: strengths and "shows" lines that
refer to something in the profile (target 100%), skill steps naming a skill the profile does not list after filtering
(target 100%), steps judged useful and plainly worded by the copy rule (target ≥ 90%). Record the table in the PR.
