# Quickstart: validating CV skills

## Upgrade order (research R10)

1. Stop the old backend.
2. Back up the database and check that the backup opens (`pg_restore --list` on it).
3. Run `uv run python -m src.scripts.create_tables` — adds four tables and **deletes stored DOCX CVs**; prints how many.
4. Uncomment `SCALEDOWN_API_KEY` in `.env` (it was commented out because 0.7.0 refuses unknown settings).
5. Start the backend (`uv run uvicorn src.main:app --reload`) and the frontend (`cd frontend && npm run dev`).

Use invented CVs only.

## Automated checks (from the repository root, one at a time)

```bash
uv run pytest                                            # TEST_DATABASE_URL → novio_test; never calls the AI service
npm --prefix frontend run build
npm --prefix frontend run lint
npm --prefix frontend run lint:css
cd frontend; npx playwright test e2e/skills.spec.ts --workers=2; cd ..   # then each other e2e file, one at a time
```

## Manual scenarios

| # | Steps | Expected |
|---|---|---|
| 1 | Profile without skills and CV | Skills section offers to add skills; no analysis; nothing says "Coming soon" |
| 2 | Choose a DOCX as CV | Refused, asks for a PDF |
| 3 | Upload an English PDF; open Skills | Notice beside the button, nothing sent yet |
| 4 | Find skills; reload while it runs | The timer continues; suggestions wait; the profile has none |
| 5 | Drop one, correct one, add one, save, reload | Exactly the chosen skills |
| 6 | Find skills again | Saved skills neither lost nor suggested |
| 7 | Russian, Kazakh and scanned PDF | Skills suggested |
| 8 | Password-protected, damaged and 11-page PDF | Own message for each, Replace CV in the foot; nothing counted |
| 8a | Blank one-page PDF | "No skills found in your CV" (not an error); counted |
| 9 | Comment out `SCALEDOWN_API_KEY`, restart; afterwards uncomment it and restart | Analysis unavailable; adding by hand works; then available again |
| 10 | Sixth analysis in 24 hours | Told when it is available again |
| 11 | Replace the CV while an analysis runs | Result discarded, explained |
| 12 | Two tabs: save in A, then in B | B is refused, shows the current list and "changed in another tab"; B's edits are gone, nothing overwritten |
| 12a | Add a skill while an analysis runs; save after it finished | Saved; the new suggestions still wait |
| 13 | Leave with unsaved changes; cancel | Warning; nothing changed |
| 14 | Edit profile in one tab, save skills in another, save the profile | No conflict |
| 15 | Empty (spaces only), duplicate, 41-character and 31st skill | Not added; empty is ignored silently, the others show their reason |
| 16 | Remove the CV | Skills stay, suggestions gone, the profile nudge gone |
| 17 | Guest / employer / other student call the API | 401 / 403 / never this data |
| 18 | Run `create_tables` twice on a copy with a DOCX CV | First run reports 1 deleted, second 0; PDF CVs and profiles unchanged |
| 19 | Session expires on the Skills page (sign out in another tab), then add a skill | "Your session ended"; no leave prompt; signing in as another student shows only their data |

## SC-002 (owner, with the key)

Three invented one-page PDFs, as in the 2026-11-25 check, each listing its skills in plain sentences:
English — Python, FastAPI, PostgreSQL, Docker, Git, unit testing, REST APIs, CI/CD, GitHub Actions, Excel, Power BI, team
leadership, public speaking; Russian — Python, SQL, Pandas, Power BI, статистика, машинное обучение, визуализация данных,
A/B-тестирование, Excel, ведение переговоров, работа в команде, управление проектами, 1С:Бухгалтерия, Figma; Kazakh — Java,
Spring Boot, MySQL, Git, Linux, деректерді талдау, машиналық оқыту, веб-дизайн, Android, Kotlin, командада жұмыс істеу,
жобаларды басқару, көпшілік алдында сөйлеу. Names are compared after `normalize` and lower-casing; a found name counts when it
contains the expected one. For each: run Find skills, count expected skills found
(denominator 40) and suggestions that are skills in the file (denominator = suggestions shown). Pass: ≥ 80% found and ≥ 90%
correct. Record the numbers in the PR.
