# Data Model: Opportunity Matching

Existing data used, unchanged: `student_profiles` (`version`, `looking_for_fields`, education, About, projects), `student_skills` (`key`, `name`), `student_skill_states.skills_version`, `vacancies` (`version`, `field`,
status rules), `vacancy_skills` (`kind`), `skills.key`.

## Match score (computed, not stored)

| Field | Meaning |
|---|---|
| `percent` | 0–100 integer (research R2), or absent when the opportunity lists no skills |
| `status` | `scored` \| `not_enough_data` \| `no_skills` (student has no saved skills) |
| `required` | `{have: [names], lack: [names]}` |
| `nice` | `{have: [names], lack: [names]}` |
| `field_match` | boolean; null when `no_skills` |

## `match_reasons` (new)

One row per student profile and vacancy.

| Column | Type | Rules |
|---|---|---|
| `profile_id` | int FK `student_profiles.id` ON DELETE CASCADE | PK part |
| `vacancy_id` | int FK `vacancies.id` ON DELETE CASCADE | PK part, indexed |
| `status` | enum `match_reason_status`: `running`, `ready`, `failed`, `unavailable`, `none` | `none` is a successful terminal no-sentence result for current markers |
| `run_id` | uuid FK `match_runs.id`, nullable | set while a run has claimed the pair (research R7); runs are deleted only with the profile |
| `reason` | varchar(200), nullable | NOT NULL iff `status = ready` |
| `evidence` | jsonb object, nullable | `{student: Support, opportunity: Support}`; field-addressed supports that passed R6, never exposed by the API |
| `profile_version` | int | `student_profiles.version` the sentence was written from |
| `skills_version` | int | `student_skill_states.skills_version` (1 when no state row) |
| `vacancy_version` | int | `vacancies.version` |
| `attempts` | smallint default 0 | failed attempts since the last marker change; 0–3 |
| `retry_at` | timestamptz, nullable | set when `status = failed` |
| `written_at` | timestamptz | last write |

A `Support` is `{source_id, field}` for a structured value or `{source_id, field, quote}` for a free-text span;
all support leaves are strings. `ck_match_reasons_bridge_evidence` enforces the non-NULL JSON shape. R6 checks
allowed record kinds, field addresses and quotes against the request before storing any bridge. For model `bridge: null`,
the worker writes `none` with no reason, evidence or retry time and does not increment `attempts`.

The atomic `create_tables` upgrade adds `none` to the enum, drops superseded evidence checks and removes rows with
old-shape evidence (quote arrays, source/quote objects, and Round 2 evidence with a basis). Deleted pairs can be
regenerated as cache misses; runs and SQL NULL evidence rows are preserved. Subsequent runs do not rewrite rows or
recreate the bridge check.

What the API shows: `match.reason` = `reason` only for a `ready` row whose three markers equal the current ones; anything
else (no row, old markers, `failed`, `unavailable`, `none`) gives `reason: null` and the skill sentence. A pair counts as
"needs a sentence" (for admission and `sentences_pending`) when it has no row, old markers, or `failed` with
`attempts < 3` and `retry_at <= now`, and it is not `running`. A pair is "pending" for the client per the contract's
`sentences_pending` (claimed by an unfinished run, or needing a sentence with quota left). Each item's `rev` = hash of
`vacancy_version`, `profile_version`, `skills_version`.

Checks: `ck_match_reasons_ready` (`(status = 'ready') = (reason IS NOT NULL)`), `ck_match_reasons_attempts`
(`attempts BETWEEN 0 AND 3`), `ck_match_reasons_running` (`(status = 'running') = (run_id IS NOT NULL)`).

## `match_runs` (new)

| Column | Type | Rules |
|---|---|---|
| `id` | uuid PK | |
| `profile_id` | int FK `student_profiles.id` ON DELETE CASCADE | indexed |
| `started_at` | timestamptz | |
| `deadline_at` | timestamptz | `started_at + 150 s` |
| `finished_at` | timestamptz, nullable | |
| `outcome` | enum `match_run_outcome`: `written`, `failed`, `timed_out`, nullable | NOT NULL iff finished |
| `pairs` | jsonb array of 1–10 `{vacancy_id, profile_version, skills_version, vacancy_version}` | the claimed pairs and the markers read at claim time |

Index `ux_match_runs_running` unique on `profile_id` where `finished_at IS NULL` (one run per student). The 24 h count
(≤ 12) uses `(profile_id, started_at)`.

## Upgrade

`create_tables` creates both tables and enums; no change to existing rows. Rollback: drop both tables and the two enums. A second `create_tables` run on an existing
schema is a no-op (checked on `novio_test`)..
