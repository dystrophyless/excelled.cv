# Contract: profile analysis API

> **2026-12-04:** the section "Revision 2026-12-04" at the end is current. Where earlier text differs (NeuralDeep or
> ScaleDown for analysis, fallback, 60 s, capacity 4, demand and position types, the old result fields, comparison
> endpoints, the old 503 text, old manual rows and commands), it is historical.

Base `/api/student/profile-analysis`. Session cookie, role `student`, profile required. Errors: `{"detail": {"code",
"message", ...}}`. Every response under this base, including errors raised before the route, has `Cache-Control: no-store`
(as in 007).

```text
State = {
  "account_id": int,
  "complete": bool,                    # at least `limits.min_skills` saved skills and `limits.min_projects` projects
  "skills_count": int,
  "projects_count": int,
  "has_saved": bool,                   # an analysis is stored (it is withheld while `complete` is false)
  "fields": [VacancyField],            # the fields the student looks for now
  "analysis": {
    "made_at": datetime,               # identifies the analysis; not displayed
    "out_of_date": bool,
    "notes": [{"field": VacancyField, "assessment": str | null, "shown": str | null, "missing": str | null}],
    "strengths": [{"title": str, "evidence": str}],
    "improvements": [{"id": str, "kind": "skill" | "profile", "section": Section | null, "skill": str | null,
                      "priority": Priority | null, "title": str, "evidence": str | null, "issue": str | null,
                      "reason": str, "action": str | null, "example": str | null}],
    "hidden": [str]                    # ids from `improvements`
  } | null,                            # always null when `complete` is false
  "run": {
    "available": bool,                 # the active provider key is configured
    "running": {"id": uuid, "started_at": datetime, "sent_at": datetime | null} | null,
    "last": {"id": uuid, "outcome": Outcome, "finished_at": datetime} | null,
    "remaining": int,
    "resets_at": datetime | null
  },
  "limits": {"min_skills": 5, "min_projects": 1, "daily_analyses": 5},
  "now": datetime
}
Outcome = "done" | "incomplete" | "unavailable" | "failed"
Priority = "high" | "medium" | "low"
Section = "about" | "projects" | "languages" | "studies" | "looking_for"
```

- One snapshot in one `REPEATABLE READ, READ ONLY` transaction; `out_of_date` compares the stored fingerprint with the current
  data read in it (research R3).
- `running` is null once `deadline_at` has passed; such a run is reported in `last` as `failed`.
- `last` is the latest finished run; the page shows its outcome only when it finished after `analysis.made_at` (or there is no
  analysis).
- `notes` may name a field the student no longer looks for; the page shows them as they were (the analysis is then out of
  date anyway). Limits and filtering of every list: research R6.

- New notes use `assessment` (at most 280 characters); `shown` and `missing` are null. Legacy notes retain
  `shown` and `missing` (at most 120 characters each), with null `assessment`. Titles ≤ 80, evidence/issue/reason ≤ 220, action ≤ 260, example ≤ 360,
  skill ≤ 40. New steps are sorted by priority and always have priority, issue and action; evidence/example may be null.
  For legacy analyses, priority/evidence/issue/action/example are null on steps; show their `reason` as the original
  explanation. Legacy strengths expose their old `reason` as `evidence`. No change to step IDs or hidden state. Early T031 results with 100-character notes remain readable.

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/` (no trailing slash) | — | 200 `State` |
| POST | `/runs` | `{"account_id": int, "expected_made_at": datetime \| null, "auto": bool}` | 202 `State` with `running` set |
| PUT | `/hidden` | `{"account_id": int, "made_at": datetime, "ids": [str]}` (at most 5 ids, body ≤ 4 KB) | 200 `State`; replaces the hidden set (last write wins, research R11) |

| Status | Code | When |
|---|---|---|
| 401 / 403 | as in the CV API | no session / wrong role / no profile / foreign origin |
| 409 | `account_changed` | `account_id` is not the signed-in account; nothing changed |
| 409 | `profile_incomplete` | fewer than 5 saved skills or no project; "Save at least five skills and one project before analyzing your profile."; `state` |
| 409 | `analysis_running` | one runs; `state` (the page adopts it and polls) |
| 409 | `analysis_changed` | POST: `expected_made_at` is not the stored analysis's `made_at` (null = none stored), or `auto` is true and a run failed or was unavailable after it (research R13); PUT: no analysis, or `made_at` is not the stored one; `state`; nothing changed or counted |
| 422 | `malformed` | body not as above (wrong types, extra size, non-strict booleans), or PUT names an id that is not a step of the analysis; the body is `{"detail": {"code": "malformed", "message"}}` only, never FastAPI's default echo of the input |
| 429 | `analysis_limit` | 5 counted analyses in 24 hours; `resets_at`; `state` |
| 503 | `analysis_unavailable` | neither NeuralDeep nor ScaleDown has a key configured for profile analysis |
| 503 | `analysis_busy` | too many analyses running on the server; not counted |

POST checks in this order: access, account, key, completeness, running (after retiring an expired one), `expected_made_at`, limit,
admission. Request bodies are read with a size cap (POST 1 KB, PUT 4 KB) after the session check.
PUT checks: access, account, completeness (409 `profile_incomplete`), analysis, ids. It never calls the AI service and is
not counted. Every 409 (except `account_changed`) and 429 body carries the current `state`.

Polling: every 1.5 s while `running` is set, also in a background tab; refetch on focus and visibility; refetch once at
`resets_at` (as in 007).

## Change to the skills API (007)

`PUT /api/student/skills` gains an optional body field `"keep_suggestions": bool` (default `false`). With `true` the save deletes
only the waiting CV suggestions equal to a saved skill and keeps all others, as 007 already does for a stale
`suggestions_version` (research R12); with `false` or absent the behaviour of 0.8.0 is unchanged. It must be a JSON boolean. The Skills page sends `true` only when it was opened from an analysis step (`?add=`).

## Client routes

| Route | Meaning |
|---|---|
| `/app/profile/analysis?start=1` | from the My profile entry; starts the first analysis on load (research R13) |
| `/app/profile/edit?back=<path>#<section>` | from a profile step; Save returns to `<path>?edited=<section>` |
| `/app/profile/skills?add=<skill>&back=<path>` | from a skill step; the skill is in the draft, unsaved; Save returns to `<path>` |

Return path built by the analysis page: `/app/profile/analysis?step=<id>&made=<epoch ms>` from a step, or
`/app/profile/analysis?focus=<target>` from the incomplete checklist or an empty field note (`req-skills`, `req-project`,
`note-<field>`, `notes`); a `focus` return marks nothing as edited, and an unknown or missing target focuses the tray heading. `back` is used only when, parsed
against the app origin, it is same-origin with the exact path `/app/profile/analysis`; otherwise it is ignored (research R12).
`?start=1` starts a run only together with the router state `{fromEntry: true}` set by the My profile entry (research R13).

## Revision 2026-12-04 (production advisor, wording requests)

### Changes to GET `/`, POST `/runs`, PUT `/hidden`

Paths, bodies, codes and check order unchanged. In the state:

- `improvements[]` gains `template: {parts: [{text} | {hint, example, from_profile}]} | null`, `category: string | null`,
  `refinement: {topic: string | null, original_text: string | null, questions (1..5): [{question, dimension, options:
  string[]}]} | null` (`original_text` = the student's current text the wording replaces, used by the dialog for the
  "Replaces:"/"Your wording:" line, also when nothing is sent). `placement: "start" | "end" | null` is `start` for prepend, `end` for append, and null otherwise; append and prepend have null `original_text` and no displayed evidence quote. Their wording request uses empty `original_text` and the masked full existing field as `surrounding_text`; `skill: string | null` (a skill step: opens Skills with it);
  `issue` is null. `section` may be null (shown with "Edit profile"). Improvements are ordered by priority.
- New `refinements: {remaining: int, resets_at: datetime | null}`; `limits.daily_refinements: 20`.
- 503 `analysis_unavailable` means `OPENROUTER_API_KEY` is not set.
- A run ends within 330 s; capacity 8 per process (503 `analysis_busy`, not counted).

### POST `/refinements`

Body (strict, extra fields forbidden, at most 128 KB — room for 5 answers of 4000 characters in any Unicode):
`{account_id, made_at, recommendation_id (1..32 chars), answers: [{index, action: "answer", answer (1..4000)} |
{index, action: "not_measured"}]}` with at most as many answers as questions.

Check order: access (401/403) → account (409 `account_changed`) → key (503 `analysis_unavailable`) → completeness (409
`profile_incomplete` + state) → stored analysis and `made_at` (409 `analysis_changed` + state) → step exists with questions
and the analysis is not out of date (404 `refinement_unavailable`) → answers bind (422 `malformed`: index out of range or
repeated, `not_measured` outside `scale`/`quantification`, no `answer` action) → limit (429 `refinement_limit` with
`resets_at` + state) → wording capacity, 8 per process apart from analyses (503 `analysis_busy`, no reservation, not counted) → pending record, call without a held DB connection.

200: `{action: "generate_rewrite", before, after, explanation}` or `{action: "preserve_original", original_text, guidance}`,
plus `refinements: {remaining, resets_at}`. A rewrite also includes `placement: "start" | "end" | null`,
computed from the bound edit kind as in GET. Before counting a successful call, the server rechecks the analysis version
and current masked fingerprint under the profile lock. A mismatch returns `analysis_changed` or
`refinement_unavailable` as above, removes the reservation and does not count.
Failure of the provider, invalid output, the 120 s deadline (from the reservation) or a client disconnect: 502
`refinement_failed` (or no response), reservation deleted, not counted. 503 `analysis_unavailable` (no key) is not retryable;
503 `analysis_busy` and 502 are.

### Removed

`GET /comparison`, `GET /comparison/history`, `POST /comparison`, `POST /comparison/refinements` and the `comparison_*`
error codes.
