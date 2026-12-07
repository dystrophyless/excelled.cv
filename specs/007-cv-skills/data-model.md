# Data model: CV Skills

All foreign keys point to `student_profiles.id` with `ON DELETE CASCADE`. Keys are `varchar(80)`: lower-casing can lengthen text.
Lock order and versions: research R5.

## `student_skills`
| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK part |
| `key` | varchar(80) | PK part, `skill_key(name)` |
| `name` | varchar(40) | not null, 1..40 code points after `normalize` (R8) |
| `position` | smallint | not null, 0..29 |

## `student_skill_suggestions`
Same columns; `position` 0..49; plus `cv_id` uuid, the CV it came from. Read only when `cv_id` is the current CV.

## `student_skill_states`
| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK |
| `skills_version` | integer | not null, default 1; bumped by save |
| `suggestions_version` | integer | not null, default 1; bumped when suggestions change: analysis finish, save (when it clears them), dismiss, CV replace or remove |

No row means both versions are 1 with no skills; it is created on the first write.

## `cv_analyses`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid | PK, application |
| `profile_id` | integer | indexed |
| `cv_id` | uuid | the analysed CV; no foreign key |
| `started_at` | timestamptz | not null |
| `deadline_at` | timestamptz | not null, `started_at + 180 s` (raised from 60 s on 2026-12-04: ScaleDown latency) |
| `sent_at` | timestamptz | null until the dispatch claim; cleared only when the request definitely did not leave (R6) |
| `finished_at` | timestamptz | null while running |
| `outcome` | enum `cv_analysis_outcome` | null while running |

Outcomes: `found`, `nothing_found`, `protected`, `unreadable`, `too_long`, `cv_changed`, `unavailable`, `failed`.
Partial unique index on `profile_id` where `finished_at IS NULL`. Check: `finished_at IS NULL` = `outcome IS NULL`.

```text
start -> check -> (protected | unreadable | too_long)                     not sent, not counted
              -> claim (sent_at) -> found | nothing_found | unreadable | cv_changed | unavailable | failed
              -> claim refused -> cv_changed | failed                    not sent, not counted
deadline_at passed while unfinished -> failed (counted only if sent_at is set)
```

## `student_cvs` (changed)
Check `ck_student_cvs_pdf`: `format = 'pdf'`, also declared on the ORM model. The upgrade deletes rows with `format = 'docx'`
in the same transaction (research R10).
