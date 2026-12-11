# Data model: Work experience (015)

## New enum `experience_kind`

| Value | Label |
|---|---|
| `job` | Job |
| `internship` | Internship |
| `part_time` | Part-time job |
| `volunteering` | Volunteering |
| `freelance` | Freelance |

Python: `ExperienceKind(enum.StrEnum)` in `src/catalog/enums.py`, labels in `LABELS` (keys must not collide with
existing `LABELS` keys: `part_time` already exists as a `VacancyType` key — use a separate `EXPERIENCE_KIND_LABELS` map,
the same lesson as `FIELD_LABELS` in 014).

## New table `student_experiences`

| Column | Type | Rules |
|---|---|---|
| `id` | int PK | |
| `profile_id` | int FK `student_profiles.id` ON DELETE CASCADE, indexed | |
| `position` | smallint | order of entry in the last saved list; last tie-break only |
| `role` | varchar(80) | trimmed, 2–80 |
| `organisation` | varchar(120) | trimmed, 2–120 |
| `kind` | `experience_kind` | |
| `start_month` | date | first day of a month |
| `end_month` | date NULL | first day of a month; NULL = present |
| `description` | varchar(1500) NULL | trimmed; empty → NULL |

Checks: `ck_student_experiences_period` (`end_month IS NULL OR end_month >= start_month`),
`ck_student_experiences_first_day` (both dates on day 1). At most 10 rows per profile (API rule, like projects).

Relationship: `StudentProfile.experiences`, ordered by the canonical order (research R2), cascade delete-orphan,
`selectin`.

## Canonical order

`end_month IS NULL DESC, end_month DESC, start_month DESC, position ASC` — used by every reader.

## Wire shapes

`ExperienceIn` / `ExperienceOut`: `{ role, organisation, kind, start: "YYYY-MM", end: "YYYY-MM" | null, description:
string | null }`. Out lists are in canonical order.

## AI inputs

| Consumer | Shape | Present when |
|---|---|---|
| Profile Analysis payload `student_data.profile.experience[]` | `{role, organisation, kind: label, period, description}` masked | list non-empty (fingerprint unchanged otherwise) |
| Career records | `{source_id, kind: "experience", role, organisation, kind_label, period, description}` masked; citable: role, description | per entry |
| Match reasons student records | `{source_id, kind: "experience", role, organisation, period, description}` masked; citable: role, description | per entry |

`period` text: `"Jun 2026 – Aug 2026"`, `"Sep 2025 – present"`; same month → `"Jun 2026"`.
