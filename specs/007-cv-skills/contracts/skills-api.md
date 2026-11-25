# Contract: student skills API

Base `/api/student/skills`. Session cookie, role `student`, profile required. Errors: `{"detail": {"code", "message", ...}}`.
Every response has `Cache-Control: no-store`.

```text
State = {
  "version": int,
  "skills": [str],
  "suggestions": [str],
  "cv": {"id": uuid, "file_name": str} | null,
  "analysis": {
    "available": bool,
    "running": {"started_at": datetime, "sent_at": datetime | null} | null,
    "last": {"id": uuid, "cv_id": uuid, "outcome": Outcome, "finished_at": datetime} | null,
    "remaining": int, "resets_at": datetime | null
  },
  "limits": {"max_skills": 30, "max_length": 40, "max_pages": 10}
}
```

`sent_at` is null while the file is checked. The response also has `"now": datetime`, the server time, so that elapsed time
does not depend on the student's clock. `last` is null when it belongs to a CV that is no longer current, except `cv_changed`. `resets_at` is set when `remaining` is 0.

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/` (no trailing slash) | — | 200 `State` |
| PUT | same | `{"version": int, "skills": [str]}` | 200 `State`; the list replaces the skills, suggestions are cleared |
| DELETE | `/suggestions?version=int` | — | 200 `State` |
| POST | `/analysis` | `{"cv_id": uuid}` | 202 `State` with `running` set |

| Status | Code | When |
|---|---|---|
| 401 / 403 | as in the CV API | no session / wrong role / no profile / foreign origin |
| 409 | `skills_changed` | PUT, DELETE: `version` is not current; `state` |
| 409 | `cv_changed` | POST: `cv_id` is not the current CV, or there is none; `state` |
| 409 | `analysis_running` | POST while one runs; `state` |
| 422 | `skills_invalid` | empty, over 40 characters or duplicate name, over 30 skills; `reason`: `empty`, `too_long`, `duplicate`, `too_many`; `name` if any |
| 429 | `analysis_limit` | 5 sent, or 20 started, in 24 hours; `resets_at` |
| 503 | `analysis_unavailable` | no key configured |

POST checks in this order: access, key, current CV, running, limits. Names are trimmed and inner whitespace is collapsed first.

## CV API (changes 006)
`Cv.format` is always `"pdf"`; `limits.formats` is `["pdf"]`; `cv_format_unsupported` says "Upload a PDF file. The file must match
its extension." PUT and DELETE of a CV also delete its suggestions.
