# Contract: student profile and employer views (015)

## `ExperienceIn`

```json
{
  "role": "QA intern",                 // required, trimmed, 2–80 ("Enter at least 2 characters")
  "organisation": "Brightline Soft",   // required, trimmed, 2–120
  "kind": "internship",                // job | internship | part_time | volunteering | freelance
  "start": "2026-06",                  // required, YYYY-MM, a real month from 1950-01, not after the current month (UTC+14)
  "end": "2026-08",                    // required key: YYYY-MM or null (= present); >= start; not after the current month
  "description": "Wrote test cases…"   // optional, trimmed, ≤1500; empty → null
}
```

## `POST /api/student/profile`

Body gains optional `experiences: ExperienceIn[]` (0–10). Absent or `null` → no entries. The onboarding SPA does not send it.

## `PUT /api/student/profile`

Body gains optional `experiences: ExperienceIn[] | null` (0–10).
- key absent or `null` → stored entries unchanged (an older SPA never deletes them; research R3);
- a list (including `[]`) → replaces all entries.
The version check and 409 behaviour are unchanged; any change to experience bumps `version` like any other edit.

422 locations (one per problem, on the field):

| Problem | `loc` |
|---|---|
| more than 10 entries | `["body","experiences"]` (SPA: section-level message) |
| role / organisation missing or out of length | `["body","experiences",i,"role"]` / `"organisation"` |
| unknown kind | `["body","experiences",i,"kind"]` |
| start malformed or in the future | `["body","experiences",i,"start"]` |
| end malformed, in the future, or before start | `["body","experiences",i,"end"]` |
| description over 1500 | `["body","experiences",i,"description"]` |

## `GET /api/student/profile` (and the POST/PUT responses)

`StudentProfileOut` gains `experiences: ExperienceOut[]` — same shape as `ExperienceIn`, in canonical order (research
R2). Always present; `[]` when none.

## Employer views

`GET /api/company/vacancies/{vacancy_id}/candidates/{profile_id}` and the applicant detail under
`/api/company/vacancies/{vacancy_id}/applicants/{application_id}` gain `experiences: ExperienceOut[]` in canonical
order, next to `projects`, exactly where `projects` is returned. Access rules are unchanged and differ per place
(research R8); a withdrawn applicant's short object and all list items carry no experience.
