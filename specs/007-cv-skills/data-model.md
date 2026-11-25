# Data model: CV Skills

All foreign keys point to `student_profiles.id` with `ON DELETE CASCADE`. Keys are `varchar(80)`: lower-casing can lengthen text.

## `student_skills`
| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK part |
| `key` | varchar(80) | PK part, `skill_key(name)` |
| `name` | varchar(40) | not null, not empty |
| `position` | smallint | not null, 0..29 |

## `student_skill_suggestions`
Same columns; `position` 0..49; plus `cv_id` uuid, the CV it came from. Read only when `cv_id` is the current CV.

## `student_skill_states`
| Column | Type | Rules |
|---|---|---|
| `profile_id` | integer | PK |
| `version` | integer | not null, default 1; bumped by save, dismiss, a successful analysis, and CV replace / remove when suggestions are deleted |

No row means version 1 with no skills; it is created on first write.

## `cv_analyses`
| Column | Type | Rules |
|---|---|---|
| `id` | uuid | PK, application |
| `profile_id` | integer | indexed |
| `cv_id` | uuid | the analysed CV; no foreign key |
| `started_at` | timestamptz | not null |
| `sent_at` | timestamptz | null until sent |
| `finished_at` | timestamptz | null while running |
| `outcome` | enum `cv_analysis_outcome` | null while running |

Outcomes: `found`, `nothing_found`, `protected`, `unreadable`, `too_long`, `cv_changed`, `unavailable`, `failed`.
Partial unique index on `profile_id` where `finished_at IS NULL`.

```text
start -> checking -> (protected | unreadable | too_long)            not sent, not counted
                  -> sent -> found | nothing_found | unreadable | cv_changed | unavailable | failed
unfinished after 75 s -> failed
```

## `student_cvs` (changed)
Rows with `format = 'docx'` are deleted; check `ck_student_cvs_pdf`: `format = 'pdf'` (research R10).
