# Applications API

All routes are private (`Cache-Control: no-store`, including errors). Errors use the existing FastAPI envelope
`{"detail": {"code", "message", …}}`; 422 validation errors use FastAPI's standard `{"detail": [ {loc, msg, type} ]}` list without the `input` values (one shape everywhere;
there is no `validation_error` code). Role
guards answer as today (401 signed out, 403 wrong role / `origin_not_allowed`); the uniform 404s below apply within the
right role. Ids outside 1..2147483647 get the route's normal 404.

## Student

### `POST /api/student/opportunities/{opportunity_id}/application`

Body `{ "note": "string ≤ 500, no NUL" | null, "cv_id": "uuid of the CV the dialog showed" }`. 201 → `ApplicationOut`.

| Status | Code | When |
|---|---|---|
| 404 | `opportunity_not_found` | unknown, deleted or a draft |
| 409 | `vacancy_not_accepting` + `status` (`paused` / `closed`) | not open or past its deadline |
| 409 | `cv_required` | no CV on the profile |
| 409 | `cv_changed` + `cv {id, file_name, size_bytes, uploaded_at}` | the profile CV is not the one the dialog showed |
| 409 | `already_applied` + `application` (brief or `null`) | a live (not withdrawn) application exists, incl. rejected |
| 422 | (FastAPI list) | note too long or contains NUL |
| 403 | `student_profile_required` | no student profile (existing guard and code) |

### `GET /api/student/applications`

200 → `{ items: ApplicationOut[] }`, newest first (`applied_at DESC, id DESC`).

`ApplicationOut`:

```json
{
  "id": 41, "version": 3,
  "stage": "interview",            // new | shortlisted | interview | offer | hired | rejected | withdrawn
  "applied_at": "2026-12-08T09:12:00Z", "stage_changed_at": "…", "withdrawn_at": null,
  "note": "I built the depot report…",
  "cv": { "file_name": "Aruzhan_Imer_CV.pdf", "size_bytes": 182344 },
  "interview": { "at": "2026-12-10T10:00:00Z", "location": "https://meet.example/abc", "note": null } | null,
  "opportunity": { "id": 7, "title": "Junior Data Analyst", "company": "Aspan Routeworks",
                   "state": "accepting" }  // accepting | paused | closed
}
```

`interview` is present only while `stage = interview`.

### `POST /api/student/applications/{id}/withdraw` · body `{version}`

200 → `ApplicationOut` (stage `withdrawn`). 409 `application_changed` (stale version) · 409 `not_withdrawable`
(hired / rejected / withdrawn) · 404 `application_not_found` (unknown or another student's, one body).

### `POST /api/student/applications/{id}/undo-withdraw` · body `{version}`

Allowed within 10 s of `withdrawn_at` (database clock) and only with the version the withdrawal returned. 200 →
`ApplicationOut` (stage restored). 409 `undo_expired` · 409 `application_changed` (not withdrawn, or another version) ·
409 `already_applied` (the student has a newer live application to the same vacancy; a newer one that is itself
withdrawn does not block) · 404 `application_not_found` (unknown or another student's).

### Catalogue and details (changed)

`GET /api/student/opportunities` items, `GET /api/student/matches` items and `GET /api/student/opportunities/{id}` gain
`"application": { "id": 41, "stage": "new", "applied_at": "…" } | null` — the caller's live application.

Details also gain `"state": "accepting" | "paused" | "closed"` and answer for a paused, closed or past-deadline
vacancy **when the caller has an application to it in any stage** (research R14); drafts, deleted vacancies and
inactive vacancies without the caller's history keep the existing 404 `opportunity_unavailable`. The catalogue and
Matches list active vacancies only (unchanged): after a delete they answer 200 without the item; details answer 404.

## Employer — under 002's vacancy guard

### `GET /api/company/vacancies/{id}/applicants/summary`

200 → `{ "counts": { "new": 4, "shortlisted": 2, "interview": 1, "offer": 0, "hired": 0, "rejected": 3,
"withdrawn": 1 }, "total": 11 }`. Unknown / other employer's vacancy → 404 `vacancy_not_found` (existing).

### `GET /api/company/vacancies/{id}/applicants?stage=new&cursor=&limit=20`

200 → `{ items: ApplicantItem[], next_cursor: string | null }`, newest first. `limit` 1–20. Bad cursor → 422
`invalid_cursor`.

`ApplicantItem`: `{ id, version, stage, full_name, university, degree, major, study_year, graduated, city, applied_at,
stage_changed_at, interview_at (interview stage only, else null), match: MatchOut | null }` — `match` is 010's
`MatchOut` shape, `null` when the vacancy lists no skills. For `withdrawn`: only `{ id, stage, full_name, applied_at,
withdrawn_at }`. Pages are consistent snapshots; an applicant moved between requests may be missed or repeated, the
client dedupes by id.

### `GET /api/company/vacancies/{id}/applicants/{application_id}`

200 → `ApplicantOut`: 011 `CandidateOut` profile fields (profile, projects, languages, skills, `email`, `contacts`,
`match` as above) **without** 011's CV metadata, plus `{ id, version, stage, applied_at, stage_changed_at, note,
interview, cv: {file_name, size_bytes, copied_at} }` (the sent copy). Read application-first: no 011 eligibility rule.
Withdrawn → the reduced shape above. Anything not allowed → 404 `applicant_not_available` (one body).

### `GET /api/company/vacancies/{id}/applicants/{application_id}/cv`

The sent copy: `application/pdf`, `Content-Disposition: attachment; filename*=…` (original name), `nosniff`, sandbox
CSP, no-store. Withdrawn or not allowed → 404 `applicant_not_available`.

### `PUT /api/company/vacancies/{id}/applicants/{application_id}/stage`

Body `{ "version": 3, "stage": "interview", "interview": { "at": "ISO with an explicit offset", "location": "trimmed,
non-blank, ≤ 300, a place or an http(s) URL", "note": "≤ 500" | null } }` (`interview` required for `interview`,
ignored otherwise; no NUL in any text).

Order of checks for a well-formed body: access (404 `applicant_not_available`), then withdrawn (409
`application_changed`), then version (409 `application_changed` when stale — even if the payload
equals the current data), then no-op (same stage and, for interview, identical `at`, location and note → 200, nothing
written, no email, a past `at` allowed here), then validation of a real change (422: missing interview fields,
`withdrawn` as target, `at` not in the future, missing offset, blank location, a URL with another scheme). 200 →
`ApplicantOut`.

Emails (queued in the same transaction, research R6): to `interview`, interview fields changed (`interview_updated`),
`offer`, `hired`, `rejected`. The email states the time with the UTC offset taken from the validated incoming `at`
(before it is normalised to UTC); there is no separate offset field.

## Vacancy delete (changed, 002)

`DELETE /api/company/vacancies/{id}?version=` — any status. 204 · 409 `has_applications` "Students have applied to this
vacancy. Close it instead." (applications exist now, any stage) · 409 version conflict (existing) · 404
`vacancy_not_found` (missing or another employer's). Every vacancy projection (list item, detail, write answers,
conflict payload) gains `has_applications: bool`. `applicants` counts applications whose stage is not `withdrawn`, and `new_applicants` counts applications in stage `new`.
