# Quickstart: validating CV skills

Prerequisites: PostgreSQL, `.env` with `SCALEDOWN_API_KEY`, a backup if the database holds real CVs, then
`uv run python -m src.scripts.create_tables` (adds four tables, **deletes stored DOCX files**), backend and frontend running.
Use invented CVs only.

## Automated checks

```bash
uv run pytest                                   # TEST_DATABASE_URL → novio_test; never calls the AI service
cd frontend && npm run build && npm run lint && npm run lint:css
cd frontend && npx playwright test e2e/skills.spec.ts --workers=2   # then the other suites, one at a time
```

## Manual scenarios

| # | Steps | Expected |
|---|---|---|
| 1 | Profile without skills and CV | Skills section offers to add skills; no analysis; nothing says "Coming soon" |
| 2 | Choose a DOCX as CV | Refused, asks for a PDF |
| 3 | Upload an English PDF; open Skills | Notice beside the button, nothing sent yet |
| 4 | Find skills; reload while it runs | Progress continues; suggestions wait; profile has none |
| 5 | Drop one, correct one, add one, save, reload | Exactly the chosen skills |
| 6 | Find skills again | Saved skills neither lost nor suggested |
| 7 | Russian, Kazakh and scanned PDF | Skills suggested |
| 8 | Password-protected, damaged, 11-page and blank PDF | Own message for each; blank = nothing found; skills unchanged |
| 9 | Remove `SCALEDOWN_API_KEY`, restart | Analysis unavailable; adding by hand works |
| 10 | Sixth analysis in 24 hours | Told when it is available again |
| 11 | Replace the CV while an analysis runs | Result discarded, explained |
| 12 | Two tabs: save in A, then in B | B refused, sees the current state, keeps its choices |
| 13 | Leave with unsaved changes; cancel | Warning; nothing changed |
| 14 | Edit profile in one tab, save skills in another, save the profile | No conflict |
| 15 | Empty, duplicate, 41-character and 31st skill | Not added, reason shown |
| 16 | Remove the CV | Skills stay, suggestions gone |
| 17 | Guest / employer / other student call the API | 401 / 403 / never this data |
| 18 | Run `create_tables` twice on a copy with a DOCX CV | First run reports 1 deleted, second 0; PDF CVs unchanged |
