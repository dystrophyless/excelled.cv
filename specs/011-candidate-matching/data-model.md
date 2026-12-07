# Data Model: Recommended Candidates

Existing data used, unchanged: `student_profiles` (education, About, `looking_for_fields`, `position_types`, contacts,
`updated_at`), `student_projects`, `student_languages`, `student_skills` (`key`, `name`, `position`), `student_cvs`,
`users.email`, `vacancies` (`employer_id`, status rules), `vacancy_skills` (`kind`), `skills.key`. 010's
`match_reasons` / `match_runs` are not read.

## `student_profiles` (changed)

| Column | Type | Rules |
|---|---|---|
| `visible_to_employers` | boolean NOT NULL DEFAULT true | FR-013; existing rows become `true` |
| `visibility_changed_at` | timestamptz, nullable | set when the value changes through the visibility endpoint; null = never changed |
| `visibility_told_at` | timestamptz, nullable | when the student was told (FR-015a): set at profile creation when the onboarding step reports the line was shown (`visibility_line_shown`), by the notice's OK, or by the first visibility PUT; existing rows NULL until then |

Changing the setting does not bump `version` or `updated_at` (research R4). The notice shows while `visibility_told_at`
is NULL.

## Candidate (computed, not stored)

| Field | Meaning |
|---|---|
| `profile_id` | the student profile id (the candidate's id in addresses) |
| `match` | 010's match object for this pair (`status = scored`, `percent ≥ 25`, `required`, `nice`, `field_match`, `reason = null`) |
| rank key | `(percent desc, updated_at desc, profile_id desc)` — research R2 |

A student is a candidate for a vacancy when: the vacancy is the employer's, passes `visible_in_search(now)` and lists ≥ 1
skill; the profile is visible, `visibility_told_at` is not NULL, has ≥ 1 saved skill and scores ≥ 25 (FR-001, FR-002).

## Candidate profile (read model, `CandidateOut`)

Explicit fields only (research R8): `profile_id`, `full_name`, `university`, `degree`, `major`, `study_year`,
`graduated`, `gpa`, `city`, `about`, `looking_for_fields`, `position_types`, `projects[] {title, description, url}`,
`languages[] {language, level}`, `skills[] {name}` (saved order), `email`, `contacts {phone, whatsapp, telegram,
linkedin_url, github_url, website_url}`, `cv {file_name, size_bytes, uploaded_at} | null`, `match`, and the vacancy's
`{id, title}`.

## Upgrade

`create_tables`: `ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS visible_to_employers boolean NOT NULL DEFAULT
true, ADD COLUMN IF NOT EXISTS visibility_changed_at timestamptz, ADD COLUMN IF NOT EXISTS visibility_told_at
timestamptz` — existing students stay untold (not candidates) until they answer the notice; idempotent, a second run is
a no-op (checked on `novio_test`). Rollback: drop the three columns.
