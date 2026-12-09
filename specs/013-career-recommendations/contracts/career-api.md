# Contract: career directions API

**Base path**: `/api/student/career`.

**Access**: a session cookie, the role `student`, and a student profile. Without a profile the server returns the
standard 403 `student_profile_required` (from `profiles.dependencies.require_student_profile`), which the page shows as
"Create your profile to get career directions".

**Errors**: `{"detail": {"code", "message", ...}}`, except for the type and shape validation errors below.

**Caching**: every response under this base has `Cache-Control: no-store`.

```text
State = {
  "account_id": int,
  "kinds": [{"id": str, "label": str, "description": str, "icon": str}],   # the 12 tiles, catalogue order
  "answers": {"kinds": [str], "not_sure": bool, "saved_at": datetime, "revision": int} | null,
  "prefill": [str],                    # kind ids from looking-for; [] when > 3 or nothing maps
  "result": {
    "made_at": datetime,               # identifies the result; sent back as expected_made_at
    "stale": ["answers" | "profile"],  # [] when current (FR-016); the status line names what is old
    "empty": bool,                     # no direction survived (FR-011)
    "not_sure": bool,                  # the answers this result was made with; picks the empty-state title
    "directions": [Direction]          # 0–3, in the AI's order
  } | null,
  "run": {
    "available": bool,                 # the provider key is configured
    "running": {"id": uuid, "started_at": datetime} | null,
    "last": {"id": uuid, "outcome": Outcome, "finished_at": datetime} | null,
    "remaining": int,
    "resets_at": datetime | null
  },
  "limits": {"daily_runs": 5},
  "now": datetime
}

Direction = {
  "id": str,                           # catalogue slug, e.g. "frontend-react" or the group "frontend"
  "name": str,                         # "Frontend developer · React"
  "summary": str,                      # catalogue one-liner
  "is_group": bool,                    # any-stack group direction
  "group": str | null,                 # for a stack direction, its any-stack group id; null otherwise
  "worth_exploring": bool,             # no done item shown (FR-024)
  "why": str | null,                   # the surviving clauses joined; null when none survive (FR-010, FR-017)
  "evidence": [{
    "source": "answers" | "project" | "studies" | "skill" | "about",
    "label": str,                      # "You picked", "Campus events app", "Studies", "Skill", "About you"
    "quote": str,
    "kind": "picked" | "done" | "related"
  }],                                  # 0–3 in the order picked, done, related; stale items omitted (FR-017)
  "openings": {
    "state": "listed" | "none_now" | "no_field",
    "field": {"value": VacancyField, "label": str} | null,   # null for no_field
    "all_link": bool,                  # false for no_field and for the Other field
    "items": [{                        # 0–3, by percent desc, ties newest (FR-013)
      "id": int, "title": str, "company": str, "type": VacancyType,
      "work_format": WorkFormat, "city": City | null,
      "percent": int | null            # null: student has no skills, or the score is under 25
    }]
  }
}
Outcome = "done" | "unavailable" | "failed"
```

**How the state is built**:
- The whole state is read in one `REPEATABLE READ, READ ONLY` transaction. `stale` compares both stored fingerprints
  with the current answers, the unmasked FR-007 profile values and the catalogue version (research R3).
- `openings` are computed on every GET from current opportunities (FR-014). They never change `result`.
- The GET never writes. A run past its deadline is projected as `running: null` and `last.outcome: "failed"` with
  `finished_at = deadline_at`. It does not count toward the limit and does not block PUT or POST; the next write
  retires it physically under the lock.
- The page shows `last.outcome` only when it finished after `result.made_at`, or when there is no result.

| Method | Path | Body | Success |
|---|---|---|---|
| GET | `` (no trailing slash) | — | 200 `State` |
| PUT | `/answers` | `{"account_id": int, "kinds": [str], "not_sure": bool, "expected_revision": int \| null}` (≤ 1 KiB) | 200 `State` |
| POST | `/runs` | `{"account_id": int, "expected_made_at": datetime \| null, "answers_revision": int}` (≤ 1 KiB) | 202 `State` with `run.running` |

PUT `/answers` errors:

| Status | code | When |
|---|---|---|
| 409 | `account_changed` | `account_id` is not the signed-in account |
| 409 | `answers_changed` | `expected_revision` does not match the current revision (or the presence of saved answers); includes `state` and makes no write |
| 409 | `career_running` | a run is in progress (answers cannot change under a run) |
| 422 | `malformed` | unknown or duplicate kind id, more than 3 kinds, both or neither of kinds and `not_sure`, or a body too large or unreadable |
| 422 | — (detail list) | invalid JSON, field type or shape, including a missing or extra field |

- PUT is allowed at the daily limit: it saves the answers, and the result becomes `stale: ["answers"]`.
- PUT requires `expected_revision`: send the revision the editor loaded, or explicit `null` only when no answers
  existed. PUT checks it under the same profile-row lock as POST. On a mismatch, the returned `state` lets the editor
  review the current answers before trying again.
- A successful PUT increments `revision` (the first save starts at 1). Its response carries the revision this PUT
  wrote (from `RETURNING`, in the same transaction), never one re-read after the commit. POST checks `answers_revision`
  under that lock, so a run always uses the answers the page just saved.

POST `/runs` errors:

| Status | code | When | Extra |
|---|---|---|---|
| 409 | `account_changed` | `account_id` is not the signed-in account | — |
| 409 | `answers_required` | no answers saved | `state` |
| 409 | `answers_changed` | `answers_revision` ≠ the saved revision (another tab saved answers) | `state` |
| 409 | `career_running` | a run is in progress | `state` |
| 409 | `career_changed` | `expected_made_at` ≠ the stored result's `made_at` (another tab updated) | `state` |
| 422 | `malformed` | body too large or unreadable | — |
| 422 | — (detail list) | invalid JSON, field type or shape, including a missing or extra field | — |
| 429 | `career_limit` | 5 counted runs in 24 h | `state`, `resets_at` |
| 503 | `career_unavailable` | no provider key | — |
| 503 | `career_busy` | the server's run capacity is full | — |

The page sends "Get my directions" and "Update my directions" as a PUT followed by a POST. Update from the status tray
is a POST alone.

**422 validation responses** (PUT and POST):

- Invalid JSON, types and shapes return FastAPI's sanitised `detail` list. Entries contain `loc`, `msg` and `type`;
  they omit submitted values and unknown field names. For example:

```json
{"detail": [{"loc": ["body", "account_id"], "msg": "Input should be a valid integer", "type": "int_type"}]}
```

- Size/receive errors and business validation return a `detail` object with `code: "malformed"` and a human-readable
  `message`. For example:

```json
{"detail": {"code": "malformed", "message": "Invalid career request body."}}
```

Employers get 403 `wrong_role` and signed-out visitors get 401, as on every student route. Request bodies and SQL
parameters are never logged.
