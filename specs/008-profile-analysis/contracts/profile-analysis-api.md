# Contract: profile analysis API

Base `/api/student/profile-analysis`. Session cookie, role `student`, profile required. Errors: `{"detail": {"code",
"message", ...}}`. Every response under this base, including errors raised before the route, has `Cache-Control: no-store`
(as in 007).

```text
State = {
  "account_id": int,
  "complete": bool,                    # at least `limits.min_skills` saved skills
  "skills_count": int,
  "fields": [VacancyField],            # the fields the student looks for now
  "analysis": {
    "made_at": datetime,
    "out_of_date": bool,
    "summary": str,
    "strengths": [{"title": str, "reason": str}],
    "improvements": [{"kind": "skill" | "profile", "title": str, "reason": str}],
    "scores": [{"field": VacancyField, "score": int}]
  } | null,                            # always null when `complete` is false
  "run": {
    "available": bool,                 # the service key is configured
    "running": {"id": uuid, "started_at": datetime, "sent_at": datetime | null} | null,
    "last": {"id": uuid, "outcome": Outcome, "finished_at": datetime} | null,
    "remaining": int,
    "resets_at": datetime | null
  },
  "limits": {"min_skills": 5, "daily_analyses": 5},
  "now": datetime
}
Outcome = "done" | "incomplete" | "unavailable" | "failed"
```

- One snapshot in one `REPEATABLE READ, READ ONLY` transaction; `out_of_date` compares the stored fingerprint with the current
  data read in it (research R3).
- `running` is null once `deadline_at` has passed; such a run is reported in `last` as `failed`.
- `last` is the latest finished run; the page shows its outcome only when it finished after `analysis.made_at` (or there is no
  analysis).
- `scores` may name a field the student no longer looks for; the page shows them as they were (the analysis is then out of
  date anyway).

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `/` (no trailing slash) | — | 200 `State` |
| POST | `/runs` | `{"account_id": int}` | 202 `State` with `running` set |

| Status | Code | When |
|---|---|---|
| 401 / 403 | as in the CV API | no session / wrong role / no profile / foreign origin |
| 409 | `account_changed` | `account_id` is not the signed-in account; nothing changed |
| 409 | `profile_incomplete` | fewer than 5 saved skills; `state` |
| 409 | `analysis_running` | one runs; `state` (the page adopts it and polls) |
| 422 | `malformed` | body not as above |
| 429 | `analysis_limit` | 5 counted analyses in 24 hours; `resets_at`; `state` |
| 503 | `analysis_unavailable` | no key configured |
| 503 | `analysis_busy` | too many analyses running on the server; not counted |

POST checks in this order: access, account, key, completeness, running (after retiring an expired one), limit, admission.
Every 409 (except `account_changed`) and 429 body carries the current `state`.

Polling: every 1.5 s while `running` is set, also in a background tab; refetch on focus and visibility; refetch once at
`resets_at` (as in 007).
