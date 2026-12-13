# Data model: Edit the student profile by section

No table, column, index or enum changes. Fields and limits are those of 003 and 015.

## Sections

| Section id | Fields | Rules checked together |
|---|---|---|
| `about-you` | full_name, city, about | — |
| `studies` | university, degree, major, graduated, study_year, gpa | study year fits the degree, or graduated without a year |
| `looking-for` | position_types (1–4), looking_for_fields (0–3) | distinct values; only fields offered today |
| `languages` | languages (0–10), each language + level | each language once, ignoring case |
| `contacts` | phone, whatsapp, telegram, linkedin_url, github_url, website_url | — |
| `projects` | entries (0–10) | one entry per write |
| `experience` | entries (0–10) | one entry per write; end not before start, no future month |

Skills, CV and visibility are not sections and are never touched by a section write.

## Entries

- `id`: existing primary key; shown only to the owner; always looked up together with the owner's `profile_id`.
- `position`: a new entry gets the highest position + 1 (0 for the first). An edit keeps it. A removal leaves a gap; only the
  order matters to readers.
- Work experience keeps the 015 order: current first, latest end, latest start, then `position`.

## Version

| Event | `version` |
|---|---|
| section or entry write, with the current version | + 1, once |
| stale version, missing entry, limit reached, invalid body | unchanged, nothing stored |
| visibility change or notice | unchanged (as today) |
| Save with nothing changed | no request |

`updated_at` moves with `version`, as today.

## Out-of-date rules (unchanged)

- Match reasons: compare the profile `version`.
- Profile Analysis and Career: compare a fingerprint of the content they read.
