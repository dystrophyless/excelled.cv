# Contract: profile sections API (016)

All operations: signed-in student, own profile only; same session and Origin checks as `PUT /api/student/profile`. Every
success answers with the whole updated `StudentProfileOut`. Field types, limits and messages are those of `StudentProfileIn`.

## Changes to `StudentProfileOut`

`projects[]` and `experiences[]` gain `id: int` (in `GET`, `POST`, `PUT` and in the profile inside a 409). The existing
`POST` and `PUT /api/student/profile` ignore an `id` in an entry, as they ignore any unknown key; the new operations refuse it. Candidate and applicant answers are unchanged and carry no `id`.

## Account and version

Every operation below also requires `version: int` and `account_id: int` (the account the form was opened for, as Career does):
in the body, for `DELETE` in the query.

## Sections

Every listed key is required.

| Operation | Body |
|---|---|
| `PUT /api/student/profile/sections/about-you` | full_name, city (or null), about (or null) |
| `PUT /api/student/profile/sections/studies` | university, degree, major, graduated, study_year (or null), gpa (or null) |
| `PUT /api/student/profile/sections/looking-for` | position_types, looking_for_fields |
| `PUT /api/student/profile/sections/languages` | languages (whole list, `[]` clears) |
| `PUT /api/student/profile/sections/contacts` | phone, whatsapp, telegram, linkedin_url, github_url, website_url (each or null) |

`200`. A key that belongs to another section is refused with 422 (extra keys are forbidden), so a wrong body is never half-used.

## Entries

| Operation | Body / query | Success |
|---|---|---|
| `POST /api/student/profile/projects` | title, description, url | `201`, the new project is last |
| `PUT /api/student/profile/projects/{id}` | title, description, url | `200` |
| `DELETE /api/student/profile/projects/{id}?version=&account_id=` | — | `200` with the profile |
| `POST /api/student/profile/experiences` | role, organisation, kind, start, end, description | `201` |
| `PUT /api/student/profile/experiences/{id}` | the same | `200` |
| `DELETE /api/student/profile/experiences/{id}?version=&account_id=` | — | `200` with the profile |

Every key is required; `null` clears an optional one. `end: null` means present.

## Refusals, in the order they are checked

| Status | `detail.code` | When |
|---|---|---|
| 401 / 403 | as today | no session / not a student |
| 422 | FastAPI list | `loc`: `["body", "<field>"]`; `["body", "languages"]` (whole list: too many, repeated); `["body", "languages", i, "<field>"]`; `["query", "version"]`, `["query", "account_id"]` or `["path", "<id>"]`. Rules that join two fields answer on one field: `study_year`, `end` |
| 409 | `account_changed` | `account_id` is not the signed-in account; no profile in the answer |
| 404 | `profile_not_found` | the student has no profile |
| 409 | `version_conflict` | `version` is not the stored one; `detail.profile` = current profile |
| 404 | `entry_not_found` | version is current, but the id is unknown or belongs to another student (same answer) |
| 409 | `entries_limit` | adding an 11th entry |

A refused request stores nothing and leaves `version` as it was. Unparseable JSON may be answered 422 before the session check, as
on `PUT /api/student/profile` today.

## `PUT /api/student/profile`

Kept for pages opened before 0.16.0, same body and answers. One change: a list (projects, experiences) that is equal to the stored one
keeps its rows and ids, so an old page that changes a phone number does not make open entry forms report "removed elsewhere".
A list that differs is replaced as today and gets new ids.
