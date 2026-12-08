# Data Model: Applications

Existing data used: `student_profiles` (+ projects, languages, skills, contacts), `student_cvs`, `users.email`,
`vacancies` (`employer_id`, status rules), `vacancy_skills`, `company_profiles` (name).

## `applications` (new)

| Column | Type | Rules |
|---|---|---|
| `id` | integer PK | |
| `profile_id` | integer NOT NULL, FK `student_profiles.id` ON DELETE CASCADE | |
| `vacancy_id` | integer NOT NULL, FK `vacancies.id` ON DELETE RESTRICT, constraint `fk_applications_vacancy` | a vacancy with any application cannot be deleted (FR-020); the database refuses it even in a race |
| `stage` | enum `application_stage` (`new`, `shortlisted`, `interview`, `offer`, `hired`, `rejected`, `withdrawn`) NOT NULL | default `new` |
| `note` | text NULL | trimmed, ≤ 500 characters, no NUL |
| `applied_at` | timestamptz NOT NULL | |
| `stage_changed_at` | timestamptz NOT NULL | set on every stage change |
| `withdrawn_at` | timestamptz NULL | set when withdrawn, cleared by Undo |
| `withdrawn_from` | `application_stage` NULL | the stage before withdrawal, for Undo |
| `interview_at` | timestamptz NULL | required when `stage = interview` |
| `interview_location` | varchar(300) NULL | trimmed, non-blank; a place as plain text or an `http(s)` URL (no other schemes); required with `interview_at` |
| `interview_note` | varchar(500) NULL | optional |
| `version` | integer NOT NULL DEFAULT 1 | +1 on every change (research R3) |

- Unique partial index `uq_applications_live` on `(profile_id, vacancy_id) WHERE stage <> 'withdrawn'` (R1).
- Indexes `(vacancy_id, stage, applied_at DESC, id DESC)` and `(profile_id, applied_at DESC, id DESC)`.
- Check: `stage <> 'interview' OR (interview_at IS NOT NULL AND interview_location IS NOT NULL)`.
- Interview fields are kept when the stage later moves on (history for the student's row is not required; the student
  sees interview details only while the stage is `interview`).

## `application_cvs` (new)

| Column | Type | Rules |
|---|---|---|
| `application_id` | PK, FK `applications.id` ON DELETE CASCADE | |
| `file_name` | varchar(150) | copied from `student_cvs` |
| `format` | `cv_format` | PDF |
| `size_bytes` | integer | |
| `content` | bytea, deferred | copied in the same transaction (R2) |
| `copied_at` | timestamptz | |

## `application_emails` (new, outbox — research R6)

| Column | Type | Rules |
|---|---|---|
| `id` | bigint PK | order of the changes |
| `application_id` | integer NOT NULL, FK `applications.id` ON DELETE CASCADE | |
| `version` | integer NOT NULL | the application version this email describes |
| `kind` | varchar(20) NOT NULL | `interview`, `interview_updated`, `offer`, `hired`, `rejected` |
| `recipient` | varchar(320) NULL | cleared after sending |
| `content` | jsonb NULL | immutable snapshot: title, company, interview `at`, employer offset minutes, location, note; cleared after sending |
| `created_at` | timestamptz NOT NULL | |
| `attempts` | integer NOT NULL DEFAULT 0 | |
| `next_attempt_at` | timestamptz NOT NULL | |
| `locked_until` | timestamptz NULL | claim lease |
| `claim_token` | uuid NULL | set on each claim; finalize requires it |
| `sent_at`, `failed_at` | timestamptz NULL | |

- Unique `(application_id, version)` (one email per change). Index `(application_id, id) WHERE sent_at IS NULL AND
  failed_at IS NULL`; index `(next_attempt_at) WHERE sent_at IS NULL AND failed_at IS NULL`. Only sent or failed rows
  older than 30 days are deleted; open rows never expire.

## Stage transitions

| Actor | From | To |
|---|---|---|
| Student (apply) | — | `new` |
| Employer | any except `withdrawn` | any other except `withdrawn` (`interview` needs date/time + location) |
| Employer (edit interview) | `interview` | `interview` (fields change, version +1, email) |
| Student (withdraw) | `new`, `shortlisted`, `interview`, `offer` | `withdrawn` (`withdrawn_from` kept) |
| Student (Undo, ≤ 10 s, same version) | `withdrawn` | `withdrawn_from` |

Student-facing names: `new` → Applied, `rejected` → Not selected.

## Upgrade

`create_tables`: creates the enum and the three tables with `IF NOT EXISTS` semantics (idempotent; checked on
`novio_test`). Rollback: drop `application_emails`, `application_cvs`, `applications`, `application_stage`.
