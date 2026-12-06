# Contract: student skills API

Base `/api/student/skills`. Session cookie, role `student`, profile required. Errors: `{"detail": {"code", "message", ...}}`.
Every response under this base, including errors raised before the route (origin, session, validation), has
`Cache-Control: no-store`.

```text
State = {
  "account_id": int,
  "skills_version": int,
  "suggestions_version": int,
  "skills": [str],
  "suggestions": [str],
  "cv": {"id": uuid, "file_name": str, "size_bytes": int, "uploaded_at": datetime} | null,
  "analysis": {
    "available": bool,
    "running": {"id": uuid, "started_at": datetime, "sent_at": datetime | null} | null,
    "last": {"id": uuid, "cv_id": uuid, "outcome": Outcome, "finished_at": datetime} | null,
    "remaining": int,
    "resets_at": datetime | null
  },
  "limits": {"max_skills": 100, "max_length": 40, "max_pages": 10, "daily_analyses": 5},
  "now": datetime
}
```

- `account_id` is the signed-in account the state belongs to; the client drops any state whose id is not the current
  account (research R11).
- The state is one snapshot (research R5). `now` is the server time; elapsed time counts against it.
- `running` is null once `deadline_at` has passed; such an analysis is reported in `last` as `failed`.
- `last` is the latest finished analysis of the profile, shown only when its `cv_id` is the current CV, or when it is
  `cv_changed` and finished at or after the current CV's `uploaded_at` (or there is no CV), so a removal or replacement during
  an analysis is explained and an older one is not.
- `remaining` counts analyses still allowed in the rolling 24 hours; `resets_at` is set when it is 0.

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/` (no trailing slash) | — | 200 `State` |
| PUT | same | `{"account_id": int, "skills_version": int, "suggestions_version": int, "skills": [str]}` (at most 16 KB) | 200 `State`; the list replaces the skills; suggestions are cleared unless newer ones arrived (R5) |
| DELETE | `/suggestions?suggestions_version=int&account_id=int` | — | 200 `State` |
| POST | `/analysis` | `{"account_id": int, "cv_id": uuid}` | 202 `State` with `running` set |

| Status | Code | When |
|---|---|---|
| 401 / 403 | as in the CV API | no session / wrong role / no profile / foreign origin |
| 409 | `account_changed` | PUT / DELETE / POST: `account_id` is not the signed-in account; no `state`, nothing changed |
| 409 | `skills_changed` | PUT: `skills_version` is not current; `state` |
| 409 | `suggestions_changed` | DELETE: `suggestions_version` is not current; `state` |
| 409 | `cv_changed` | POST: `cv_id` is not the current CV, or there is none; `state` |
| 409 | `analysis_running` | POST while one runs; `state` (the page adopts it and polls) |
| 422 | `skills_invalid` | `reason`: `empty`, `too_long`, `duplicate`, `too_many`, or `malformed` (body not as above, over 16 KB, or more than 100 names, or a name over 200 characters before cleaning); `name` when it is one name |
| 429 | `analysis_limit` | 5 counted analyses in 24 hours; `resets_at`; `state` |
| 503 | `analysis_unavailable` | no key configured |
| 503 | `analysis_busy` | too many analyses running on the server; not counted |

POST checks in this order: access, account, key, current CV, running (after retiring an expired one), limit, admission. PUT and DELETE check the account right after access. PUT reads its body only after releasing the database connection, with
a 16 KB cap and a timeout. PUT cleans names
with `normalize` (research R8) before checking them. Every 409 / 429 body carries the current `state`.

Client mapping (ui-spec §4): `skills_version` / `suggestions_version` / `analysis.running.id` stay in the controller;
409 `skills_changed` → `notice: "changed"`, current state replaces draft and picks; 409 `suggestions_changed` → current state, picks
dropped; 409 `analysis_running` → adopt `running` and poll; 409 `cv_changed` → current state; 429 → `remaining: 0` + `resets_at`;
503 `analysis_unavailable` → `available: false`; 503 `analysis_busy` → the "Couldn't reach the AI service" outcome copy; a network error or 5xx on POST → refetch the state (the
start may have happened), no invented outcome; 409 `account_changed` → refetch the account, nothing written;
422 `malformed` and network errors → save failed.

## CV API (changes 006)
`Cv.format` is always `"pdf"`; `limits.formats` is `["pdf"]`; `cv_format_unsupported` says "Upload a PDF file. The file must match
its extension." POST, PUT and DELETE of a CV follow the lock order of research R5; PUT and DELETE delete the CV's suggestions
and bump `suggestions_version`.
