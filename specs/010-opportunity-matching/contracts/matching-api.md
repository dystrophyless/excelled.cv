# Contract: Opportunity Matching API

All routes need a signed-in student with a profile (the existing `require_student_profile`; employers get 403, a
student without a profile gets 403 `student_profile_required`, as in 004). The profile id the guard resolves is passed
to every personalised query; data is the caller's own only (FR-019).

## The `match` object

Added to every item of `GET /api/student/opportunities`, to `GET /api/student/opportunities/{id}` and to every item of
`GET /api/student/matches`.

```json
{
  "status": "scored",
  "percent": 57,
  "field_match": true,
  "required": { "have": ["Python", "SQL"], "lack": ["Docker"] },
  "nice": { "have": [], "lack": ["Redis"] },
  "reason": "Your Library API project uses Python and SQL, which this role requires."
}
```

57 = 70 × 2/3 Required + 20 × 0/1 Nice + 10 field, rounded.
- `status`: `scored` | `not_enough_data` (the opportunity lists no skills; `percent`, `required`, `nice` are null) |
  `no_skills` (the student has no saved skills; everything else null). When both hold, `no_skills` wins.
- `field_match`: boolean when `scored` or `not_enough_data`; null when `no_skills`.
- `percent`: integer 0–100 when `scored`.
- `required` / `nice`: skill names as shown on the opportunity, split into those the student has and lacks.
- `reason`: the stored AI sentence (≤ 200 chars) when one is ready, grounded and current for this pair; otherwise null.
  The catalogue list always sends null (it is not read there).

There are no levels, ratings or per-item AI statuses in any response.

## GET /api/student/matches

No query parameters.

200:

```json
{
  "state": "matched",
  "items": [
    {
      "...OpportunityItem fields as in 004...": "",
      "match": { },
      "reason_text": "Python and SQL are on your profile; Docker is not.",
      "reason_source": "skills",
      "rev": "4c1e…"
    }
  ],
  "sentences_pending": true
}
```

- `state`: `matched` (1–10 items) | `no_matches` (no active opportunity reaches 25 %, items empty) | `no_skills` (the
  student has no saved skills, items empty).
- `items`: at most 10, ordered by percent descending, ties by `published_at` descending, then id descending (FR-009).
  Only opportunities passing 004's `visible_in_search` (open, not past `closes_at`) and listing skills appear (FR-002,
  FR-007).
- `reason_text`: always present — `match.reason` when not null (`reason_source: "ai"`), otherwise the sentence built from
  the skills (`reason_source: "skills"`), built on the server so every client says the same.
- `rev`: an opaque revision of the row's inputs (opportunity version, profile and skills versions); equal `rev` means
  the same percent, skills split and facts. The server reads each row's facts, split, versions and stored sentence in one
  consistent snapshot (one repeatable-read transaction), so a `rev` never labels data from another version.
- `sentences_pending`: true when the AI is on and any returned item has `reason_source: "skills"` and either is claimed by
  an unfinished run, or needs a sentence (data-model) and the student has runs left in the 24 h quota. A pair in backoff
  whose `retry_at` is later does not count; it is retried on a later read of Matches.

**Client rule (FR-011b)**: on entry the page waits for a fresh answer from the network for the current account (no
cached answer is shown as the first one) and keeps its rows and order for the page's lifetime. While
`sentences_pending` is true it re-reads this route quietly every 10 s for at most 3 minutes; for each shown row whose id
and `rev` both match an item in the re-read and whose shown `reason_source` is `skills`, it takes `reason_text` with
`reason_source: "ai"` in place. Nothing else changes: no rows added, removed or reordered; an AI sentence is never
replaced; a row that left the set or changed `rev` keeps what it shows until the next visit; a failed re-read is
ignored. A reload or a new visit renders the current answer. Signing out or switching account drops the snapshot and
cancels pending reads.

Reading this route may admit a background run; the answer never waits for it. A failure of the AI never changes this
response's status code.

Errors: 401; 403 `wrong_role`, 403 `student_profile_required`.

## Changed: GET /api/student/opportunities

Each item gains `match` (with `reason: null`). Filters, search, sorts and paging are unchanged.

## Changed: GET /api/student/opportunities/{id}

Gains `match` (with `reason` when ready). 404 `opportunity_unavailable` unchanged. Reading the details admits no run.

## AI call (server to OpenRouter, not public)

Request: one system prompt (`src/matching/assets/system-prompt.txt`), one user message with the student facts (research
R10) and up to 10 opportunities, `response_format` strict json_schema (`assets/response-schema.json`):

```json
{ "reasons": [ { "id": 12, "reason": "…", "evidence": ["Library API", "Python"] } ] }
```

Route and price cap from `assets/openrouter-route.json`. Deadline 120 s.
