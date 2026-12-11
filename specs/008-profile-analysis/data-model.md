# Data model: Profile Analysis

> **2026-12-04:** the section "Revision 2026-12-04" at the end is current. Where earlier text differs (NeuralDeep or
> ScaleDown for analysis, fallback, 60 s, capacity 4, demand and position types, the old result fields, comparison
> endpoints, the old 503 text, old manual rows and commands), it is historical.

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
| `notes` | jsonb | not null; 0..3 of `{"field": VacancyField, "assessment": str \| null}` (≤ 280), in field order; legacy notes retain `shown` and `missing` (each ≤ 120) |
| `strengths` | jsonb | not null; 0..5 of `{"title" ≤ 80, "evidence" ≤ 220}` (015: an empty list is valid) |
| `improvements` | jsonb | not null; 1..5 of `{"id", "kind": "skill" \| "profile", "section": AnalysisSection \| null, "skill": str ≤ 40 \| null, "priority": "high" \| "medium" \| "low", "title" ≤ 80, "evidence": str ≤ 220 \| null, "issue" ≤ 220, "reason" ≤ 220, "action" ≤ 260, "example": str ≤ 360 \| null}` |
| `hidden` | jsonb | not null, default `[]`; ids from `improvements` the student hid (research R11) |

`AnalysisSection` = `about | projects | languages | studies | looking_for`. `id` is `s1`…`s5` (research R6).
Checks: `jsonb_array_length(strengths) <= 5` (015; was `BETWEEN 1 AND 5`), `jsonb_array_length(improvements) BETWEEN 1 AND 5`, `jsonb_array_length(notes) <= 3`,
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

## Revision 2026-12-04 (production advisor format)

### `profile_analyses` changes

- New column `format smallint NOT NULL`, check `format = 2`. Set by the finish step.
- `notes`: `[{field: VacancyField, assessment: str | null}]`, one per target field (labels matched case-insensitively); `shown` and `missing` occur only in legacy stored notes.
- `strengths`: `[{title, evidence}]` (0..5).
- `improvements` (1..5), each:
  `{id ("r1"..), kind, section | null, skill | null (named by the AI; a listed skill drops the step), priority, category | null, title, reason, rationale, action,
  evidence (quote) | null, example (suggested rewrite) | null, template: {parts: [{text} | {hint, example, from_profile}]} | null,
  source_field | null, edit_target {kind, path, original_text} | null, evidence_items [{source_field, excerpt}],
  evidence_status, refinement: {topic | null, questions (1..5): [{question, dimension, options: [string 1..48] (0..3, unique)}]} | null}`.
  Text edit kinds include `replace_field`, `replace_span`, `append`, `prepend`, and `create`. Append and prepend bind to existing nonempty About or project title/description text and display no evidence quote. A rewrite wins over a template (never both). Server-only keys (`rationale`, `source_field`, `edit_target`,
  `evidence_items`, `evidence_status`) are never sent to the browser.
- Existing checks stay: strengths 0..5 (015), improvements 1..5, notes ≤ 3, hidden ≤ 5.

### New table `profile_refinement_calls`

| Column | Type | Rules |
|---|---|---|
| `id` | uuid | primary key |
| `profile_id` | integer | FK `student_profiles` ON DELETE CASCADE, indexed |
| `started_at` | timestamptz | not null |
| `finished_at` | timestamptz | null while pending |

Counted (successes plus live reservations): `started_at > now − 24 h AND (finished_at IS NOT NULL OR started_at > now −
120 s − 30 s)`. A failed, timed-out or cancelled call deletes its row. Holds no profile data or answers.

### Upgrade (`src/scripts/create_tables.py`, `upgrade_profile_analysis_v2()`, idempotent)

If `profile_analyses.format` is missing: delete all rows of `profile_analyses` (old format, dev only), add `format` with
its check. `create_all` creates `profile_refinement_calls`. `profile_analysis_runs` is kept, so the 5/day limit stays
correct. Back up the database first.

### Derived on read

`refinements: {remaining, resets_at}` from `profile_refinement_calls`; out of date from the fingerprint of research R17.
