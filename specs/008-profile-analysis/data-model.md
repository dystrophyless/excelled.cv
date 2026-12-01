# Data model: Profile Analysis

Both tables reference `student_profiles.id` with `ON DELETE CASCADE` (FR-017). Created by `create_tables`; nothing existing
changes. Lock order: the `student_profiles` row first, then these tables (research R7), as in 007. On an already upgraded 0.8.0 database
the schema change is additive (two tables, one enum, their indexes); `create_tables` still reruns its earlier idempotent
upgrades.

## `profile_analyses`
The latest successful analysis; at most one per profile (FR-012).

| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK |
| `made_at` | timestamptz | not null; when the run finished |
| `fingerprint` | char(64) | not null; SHA-256 hex of the analysed student data (research R3) |
| `notes` | jsonb | not null; 0..3 of `{"field": VacancyField, "shown": str \| null, "missing": str \| null}` (each ≤ 80 for new results), in the order of the fields looked for at the time |
| `strengths` | jsonb | not null; 1..5 of `{"title" ≤ 60, "evidence" ≤ 160}` |
| `improvements` | jsonb | not null; 1..5 of `{"id", "kind": "skill" \| "profile", "section": AnalysisSection \| null, "skill": str ≤ 40 \| null, "priority": "high" \| "medium" \| "low", "title" ≤ 60, "evidence": str ≤ 160 \| null, "issue" ≤ 160, "reason" ≤ 160, "action" ≤ 200, "example": str ≤ 240 \| null}` |
| `hidden` | jsonb | not null, default `[]`; ids from `improvements` the student hid (research R11) |

`AnalysisSection` = `about | projects | languages | studies | looking_for`. `id` is `s1`…`s5` (research R6).
Checks: `jsonb_array_length(strengths) BETWEEN 1 AND 5`, same for `improvements`, `jsonb_array_length(notes) <= 3`,
`jsonb_array_length(hidden) <= 5`. Element rules are enforced by the application (research R6). No input data, no summary and
no raw answer are stored. New steps are stored in descending priority order. Legacy rows are projected on read
without rewriting stored JSON (research R6).

## `profile_analysis_runs`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid | PK, application |
| `profile_id` | integer | indexed |
| `started_at` | timestamptz | not null |
| `deadline_at` | timestamptz | not null, `started_at + 60 s` |
| `sent_at` | timestamptz | null until the claim; cleared only on a confirmed no-send (research R7) |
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
- `complete` = at least 5 rows in `student_skills` and at least 1 row in `student_projects` for the profile.
- `has_saved` = a `profile_analyses` row exists (reported when `complete` is false and the analysis is withheld).
