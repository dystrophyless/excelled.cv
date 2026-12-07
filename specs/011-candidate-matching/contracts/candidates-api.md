# Contract: Recommended Candidates API

## Employer routes

All need a signed-in employer with a company profile and run the deadline sweep first — 002's `vacancy_db` guard
(students get 403, an employer without a company profile 403 `company_profile_required`). Each request then reads the
access decision and the data in one read-only snapshot (research R5). Every response, errors included (401, 403, 404,
422, 500), carries `Cache-Control: no-store` from the private-route middleware in `src/main.py` (FR-019). No route sends data to an outside service (FR-020).

### GET /api/company/vacancies/{vacancy_id}/candidates

Query: `cursor` (optional, opaque and signed, from `next_cursor`, valid only for this vacancy); `limit` (optional,
1–20, default 20; the vacancy page asks for 3).

- Someone else's or an unknown vacancy: 404 `vacancy_not_found` (002's body).
- Malformed, forged or other-vacancy `cursor`, or `limit` out of range: 422 `invalid_cursor` / 422 validation error.

200:

```json
{
  "state": "candidates",
  "vacancy": { "id": 12, "title": "Junior Data Analyst", "status": "open", "closed_by": null },
  "total": 27,
  "items": [
    {
      "profile_id": 341,
      "full_name": "Aru Example",
      "degree": "bachelor",
      "major": "Information Systems",
      "university": "Example University",
      "study_year": 3,
      "graduated": false,
      "city": "almaty",
      "match": {
        "status": "scored", "percent": 83, "field_match": true,
        "required": { "have": ["Python", "SQL", "Power BI"], "lack": ["Airflow"] },
        "nice": { "have": ["Excel"], "lack": [] },
        "reason": null
      }
    }
  ],
  "next_cursor": "eyJwIjo4NCwi..."
}
```

- `state`:
  - `candidates` — the first page has 1–`limit` items and `total` ≥ 1; a page fetched with a cursor may have 0 items
    (and `total` may then be 0) — the list ends there.
  - `no_candidates` — the vacancy is open with skills and no one reaches 25 %; items empty, `total` 0.
  - `not_enough_data` — the vacancy is open and lists no skills; items empty.
  - `not_open` — the vacancy is draft, paused or closed (`vacancy.status`, `closed_by` say which); items empty, no
    candidate data computed.
- `items`: ordered by percent desc, profile `updated_at` (last profile edit) desc, `profile_id` desc (FR-004); `limit` per
  page. Only students who are visible and told (`visibility_told_at` set) are included.
- `total`: candidates in the whole ranked list at the time of this request (null unless `state` is `candidates` or
  `no_candidates`).
- `next_cursor`: null on the last page. A page fetched with a cursor holds only rows strictly after the cursor's key;
  because ranks can move between requests the client still drops `profile_id`s it already shows (research R3). A
  cursor page may come back empty (`items: []`, `next_cursor: null`): the list simply ends. If the vacancy stopped being
  open between pages, the answer is `not_open`.
- `match`: 010's object (contracts/matching-api.md of 010), `reason` always null.

### GET /api/company/vacancies/{vacancy_id}/candidates/{profile_id}

200 `CandidateOut` (data-model): the profile fields, `skills`, `email`, `contacts`, `cv` (`{file_name, size_bytes,
uploaded_at}` or null), `match`, `vacancy {id, title}`.

```json
{
  "profile_id": 341,
  "vacancy": { "id": 12, "title": "Junior Data Analyst" },
  "match": { "status": "scored", "percent": 83, "...": "as above" },
  "full_name": "Aru Example",
  "university": "Example University", "degree": "bachelor", "major": "Information Systems",
  "study_year": 3, "graduated": false, "gpa": "3.62", "city": "almaty",
  "about": "…",
  "looking_for_fields": ["data_analytics"], "position_types": ["internship"],
  "projects": [{ "title": "Bike-share demand dashboard", "description": "…", "url": "https://example.org/bikes" }],
  "languages": [{ "language": "English", "level": "fluent" }],
  "skills": [{ "name": "Python" }, { "name": "SQL" }, { "name": "Power BI" }, { "name": "Excel" }],
  "email": "aru@example.test",
  "contacts": { "phone": "+7 700 000 00 00", "whatsapp": null, "telegram": "aru_example",
                "linkedin_url": null, "github_url": "https://github.com/example", "website_url": null },
  "cv": { "file_name": "Aru_Example_CV.pdf", "size_bytes": 182344, "uploaded_at": "2026-12-01T09:12:00Z" }
}
```

- 404 `candidate_not_available` ("This candidate is not available.") whenever the access rule fails (research R5):
  another employer's or unknown vacancy, vacancy not open, unknown profile, hidden student, untold student, no saved
  skills, percent < 25. One body for every case (FR-017, SC-003).
- No other profile, account, analysis, suggestion or AI field is present (FR-012).

### GET /api/company/vacancies/{vacancy_id}/candidates/{profile_id}/cv

200: the PDF as a plain response with 006's download headers (`Content-Disposition: attachment` with the stored
cleaned file name, `nosniff`, `sandbox` CSP, `Cache-Control: no-store`), read in the same snapshot as the rule. Same 404 `candidate_not_available` as the page when the rule fails
or the student has no CV.

## Student routes

### GET /api/student/profile (changed)

`StudentProfileOut` gains `visible_to_employers: boolean`, `visibility_changed_at: datetime | null` and
`visibility_notice: boolean` (true while the student has not been told — the client shows the one-time notice). The
same object is returned by the profile `GET`, `POST`, `PUT` and the `PUT` 409 conflict payload.

### POST /api/student/profile (changed)

The body gains optional `visibility_line_shown: boolean` (default false). The current onboarding step sends `true`
(the S5 line is shown above its submit); then the profile is created told. Without it the profile is created untold
and the student gets the notice. `PUT /api/student/profile` does not accept any visibility field.

### PUT /api/student/profile/visibility

Body `{ "visible": false }`. Needs a student with a profile (403 `student_profile_required` otherwise). Used by the
profile toggle and by "Hide from employers" in the notice. Idempotent; marks the student as told; does not change
`version` or `updated_at` (research R4).

200: `{ "visible_to_employers": false, "visibility_changed_at": "2026-12-07T10:00:00Z", "visibility_notice": false }`
(`visibility_changed_at` changes only when the value changes). The client merges this into its cached profile.

### POST /api/student/profile/visibility/notice

No body. "OK" in the notice. Marks the student as told and changes nothing else (a newer hide stays). Idempotent. Same
403 and 200 shape as the PUT.

Both visibility routes answer with `Cache-Control: no-store`.
