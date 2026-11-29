# Data model: Profile Analysis

Both tables reference `student_profiles.id` with `ON DELETE CASCADE` (FR-017). Created by `create_tables`; nothing existing
changes. Lock order: the `student_profiles` row first, then these tables (research R7), as in 007.

## `profile_analyses`
The latest successful analysis; at most one per profile (FR-012).

| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK |
| `made_at` | timestamptz | not null; when the run finished |
| `fingerprint` | char(64) | not null; SHA-256 hex of the analysed student data (research R3) |
| `summary` | varchar(600) | not null, 1..600 after cleaning |
| `strengths` | jsonb | not null; 3..5 of `{"title", "reason"}` |
| `improvements` | jsonb | not null; 3..5 of `{"kind": "skill" \| "profile", "title", "reason"}` |
| `scores` | jsonb | not null; 0..3 of `{"field": VacancyField, "score": 0..100}`, in the order of the fields looked for at the time |

Checks: `jsonb_array_length(strengths) BETWEEN 3 AND 5`, same for `improvements`, `jsonb_array_length(scores) <= 3`. Element
rules are enforced by the application (research R6). No input data and no raw answer are stored.

## `profile_analysis_runs`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid | PK, application |
| `profile_id` | integer | indexed |
| `started_at` | timestamptz | not null |
| `deadline_at` | timestamptz | not null, `started_at + 60 s` |
| `sent_at` | timestamptz | null until the claim; cleared only when neither request left (research R8) |
| `finished_at` | timestamptz | null while running |
| `outcome` | enum `profile_analysis_outcome` | null while running |

Outcomes: `done`, `incomplete`, `unavailable`, `failed`.
Partial unique index on `profile_id` where `finished_at IS NULL`. Check: `finished_at IS NULL` = `outcome IS NULL`.

```text
start -> claim refused -> incomplete | failed (deadline)        not sent, not counted
      -> claim (sent_at) -> done | unavailable | failed
deadline_at passed while unfinished -> failed (counted only if sent_at is set)
```

## Derived on read (not stored)
- `out_of_date` = the fingerprint of the current data ≠ `profile_analyses.fingerprint`.
- `complete` = at least 5 rows in `student_skills` for the profile.
