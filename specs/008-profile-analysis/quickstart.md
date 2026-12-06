# Quickstart: validating profile analysis

> **2026-12-04:** the section "Revision 2026-12-04" at the end is current. Where earlier text differs (NeuralDeep or
> ScaleDown for analysis, fallback, 60 s, capacity 4, demand and position types, the old result fields, comparison
> endpoints, the old 503 text, old manual rows and commands), it is historical.

## Upgrade order

1. Back up the database, then run `uv run python -m src.scripts.create_tables`. On a database already at 0.8.0 the 008
   change is additive (two tables, one enum, their indexes); the command also reruns its earlier idempotent upgrades, which
   change nothing on such a database. An older database gets those upgrades too (see the 0.8.0 notes).
2. Optionally set `NEURALDEEP_API_KEY` in `.env` to use NeuralDeep for profile analysis (`NEURALDEEP_MODEL` defaults to `qwen3.6-fp8-noreason`; `NEURALDEEP_BASE_URL` defaults to `https://api.neuraldeep.tech/v1`). Use only allowlisted NeuralDeep models hosted in Russia on its own GPUs. Without the key, profile analysis uses ScaleDown when `SCALEDOWN_API_KEY` is set. CV skill extraction always uses ScaleDown; its prompt specifies what counts as a skill.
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
| 1 | Student with 4 saved skills and at least 1 project opens My profile and the analysis page | A checklist headed "To get feedback, your profile needs:" with "At least 5 saved skills" and statuses; Add skills; no start action; no error |
| 2 | Student with 5 saved skills and no projects opens the analysis page | The same checklist shows "At least 1 project" as unmet, with Add a project; no start action; no error |
| 3 | Add a 5th skill and a project, return to My profile | "Profile analysis" button beside Edit profile; nothing sent yet |
| 4 | Select "Profile analysis" | The page opens and runs at once; `start` is gone from the URL; reload mid-run → progress continues, no second run |
| 5 | Wait for the result | Per field a "shows" line, a "missing" line, either or both; an empty note says "No feedback for this field yet. If you've done a project in this area, describe what you built." and offers Edit projects (one shared action for 2+ blank fields); 1–5 step cards with an exact sentence of evidence from the student's own text, issue, reason and action; profile steps also include an example rewrite with placeholders; 1–5 strengths with evidence; no date, summary or score |
| 6 | Open `/app/profile/analysis?start=1` again, then reload, sign out and in | The same analysis, no new run (remaining count unchanged) |
| 7 | On a skill step, select "Review Docker in Skills" | Skills with Docker in the list, unsaved, CV suggestions still there, back link "Profile analysis" |
| 8 | Save there | Back at the step, focused, toast "Saved", row "Docker added to Skills", analysis "Out of date"; CV suggestions still waiting |
| 9 | On a profile step, select "Edit projects", change a project, Save | Back at the step with "Projects edited"; out of date |
| 10 | Change only the phone number | The analysis stays current |
| 11 | Add a vacancy as HR in the student's field | The student's analysis stays current |
| 12 | Hide a step, reload | Toast "Suggestion hidden" with Undo; "1 hidden" with Show again; still hidden after the reload; remaining count unchanged |
| 12 | Update analysis | A new analysis replaces the old one; nothing hidden; My profile tag "Profile changed" is gone |
| 13 | Remove skills down to 4, then restore 5 and remove the last project | The incomplete checklist replaces the analysis; the earlier analysis remains hidden until both requirements are met again |
| 14 | Student without fields looked for | "No fields chosen." with Choose fields; steps and strengths still shown |
| 15 | Update in two tabs at once | One runs; the other adopts it; it counts once |
| 16 | Use up the limit | "You can update again …"; the current analysis stays readable |
| 17 | Comment out the key, restart | "Analysis isn't available right now."; a stored analysis stays readable; the rest of the profile works |
| 18 | A project description that tells the AI to praise it | The analysis is normal and shown as plain text |
| 19 | Skills opened with `?back=https://example.com` | The back link goes to My profile, not off-site |
| 20 | Keyboard only, screen reader | Start, progress, result, steps, Hide, out-of-date and errors are reachable and announced |
| 21 | As HR, and as another student, call the API (GET, POST, PUT hidden) | 403 / only their own state |
| 22 | Copy `/app/profile/analysis?start=1` from row 3 into a new tab before any analysis exists | The ready state with Analyze profile; nothing sent |
| 23 | Put an email, a phone number, a GitHub link and a bare domain in About, update | The request log of the stand-in (or the SC-003 test) shows `[email]`, `[phone]`, `[link]` placeholders for all contacts; the analysis does not call them gaps. Contact-like demanded skill labels are dropped |
| 24 | Open the analysis in two tabs; update in tab A; then select Update in stale tab B | Tab B shows the new analysis; no second run |
| 25 | Use maximum-length analysis text and save About (2,000 characters) and a project description (1,500 characters) with paragraphs, line breaks, a `- ` list and a project link | Analysis limits: notes 120, titles 80, evidence/issue/reason 220, action 260, example 360; profile text saves at the stated limits, formatting is shown, and the project link appears as host + path on its own line |
| 26 | Press Enter in an unchanged profile edit form | Nothing is submitted |

Rows 6–8 need a step of that kind; the invented profile "backend-no-docker" in the SC-002 fixtures reliably produces a skill
step (Docker) and a projects step. If a run produces neither, update once more or use another fixture.

## SC-002 (with the owner's key)

Run the owner-only check with the default provider, or select a provider and model explicitly:

```bash
uv run python -m src.scripts.profile_analysis_check --provider neuraldeep --model qwen3.6-fp8-noreason
uv run python -m src.scripts.profile_analysis_check --provider scaledown --model toolcall
```

These commands call the real services, once per checked-in invented profile in
`tests/profile_analysis/fixtures/sc002_profiles.json`, and print parsed feedback and run outcomes. NeuralDeep
fixture calls are spaced to stay within the Free request rate when no other requests are using the key. Count and record
the table in the PR:

| Measure | Numerator / denominator | Target |
|---|---|---|
| Grounded | strengths + non-null "shows" lines that name something present in the profile / all of them | 100% |
| Skill steps | skill steps naming a skill the profile does not list (after filtering) / all skill steps | 100% |
| Useful and plain | steps that pass the ui-spec copy rule and suggest a concrete change / all steps | ≥ 90% |
| Failed runs | runs ending `failed` / 6 | 0 |

A profile that produces zero items in a measure adds nothing to its numerator or denominator; a failed run counts as a miss
for every measure.

## Revision 2026-12-04 (production on OpenRouter)

Upgrade order: back up the database → `uv run python -m src.scripts.create_tables` (deletes old-format analyses, adds
`format` and `profile_refinement_calls`) → set `OPENROUTER_API_KEY` in `.env` (production: SSM parameter
`/novio/production/openrouter-api-key`) → restart the backend.

Manual rows (AI questions, ui-spec S3):

- A step with AI questions: answer with an option, "I didn't measure this" and own text → wording keeps the range,
  adds nothing invented; Copy wording.
- Same answers again → the result is reused, no request (network panel).
- Skip every question → "Keep your wording", no request.
- Provider failure (no key or offline) → answers kept, Try again.
- After 20 requests in 24 h → the dialog says when it is possible again as soon as it opens.
- Edit the profile → the analysis is out of date → AI questions are no longer available until Update analysis.

Owner decision 2026-12-05 after Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR and data collection denied. The app sends one request per call.

SC-002 and SC-008: `uv run python -m src.scripts.profile_analysis_check` on the invented profiles (OpenRouter, deepseek).
