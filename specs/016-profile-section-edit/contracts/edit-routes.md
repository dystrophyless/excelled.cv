# Contract: edit addresses and returning (016)

Base: `/app/profile/edit`. All routes are for a signed-in student with a profile, with today's redirects otherwise.

| Address | Shows |
|---|---|
| `/` (base) | no page of its own: redirects to `/app/profile` (old section hashes: see below) |
| `/about-you`, `/studies`, `/looking-for`, `/languages`, `/contacts` | section form; a field hash (`#city`, `#about`, `#gpa`) sets the focus |
| `/projects`, `/experience` | list |
| `/projects/new`, `/experience/new` | empty entry form; with 10 entries → the list |
| `/projects/:entryId`, `/experience/:entryId` | entry form; unknown or malformed id → the list with "not found" |
| any other section name or deeper path | redirects to `/app/profile` (its own route: the app's `*` goes to `/`) |

## Old links (redirect with `replace`, `?back=` kept)

| Old hash on the base | New address |
|---|---|
| `#about-you` | `/about-you` |
| `#city`, `#about` | `/about-you#city`, `/about-you#about` |
| `#studies`, `#gpa` | `/studies`, `/studies#gpa` |
| `#looking-for`, `#experience`, `#projects`, `#languages`, `#contacts` | the section of the same name |
| anything else, or no hash | `/app/profile` |

## Who links where

| From | To |
|---|---|
| My profile, Edit in a section | Name and city: `/about-you`; About: `/about-you#about`; Education: `/studies`; Looking for: `/looking-for`; Work experience: `/experience`; Projects: `/projects`; Languages: `/languages`; Contacts: `/contacts`; no `back` |
| Setup progress in the profile menu, "Continue" | `/app/profile` |
| My profile, "Add" | `/about-you#city`, `/about-you#about`, `/studies#gpa`, `/projects/new`, `/experience/new`, `/languages`, `/contacts`, with `back=/app/profile` |
| Analysis step, requirement or note | the section, with today's `back` (step or focus) |
| Analysis step without a section | `/app/profile` |
| Career, "Add a project" | `/projects` with `back=/app/career` |

## Where each action goes

`back` = the accepted return path; everything below keeps it in the address while the student stays in editing.

| On | Save with changes | Remove | Save without changes | Cancel |
|---|---|---|---|---|
| section, with `back` | `back` (+ `edited`) | — | `back` | `back` |
| section, no `back` | My profile | — | My profile | My profile |
| entry, with `back` | `back` (+ `edited`) | `back` (+ `edited`) | `back` | list; `back` when the section has no entries |
| entry, no `back` | list | list | list | list; My profile when the section has no entries |
| entry "gone" | "Save as new": as Save with changes | — | — | "Back to projects / work experience": always the list |
| list: its back link | `back`, otherwise My profile | | | |

`edited=<section>` is added only for a Profile Analysis return with a `step`, only after a stored change. Its value is the analysis's own
name: `about-you` → `about`, `looking-for` → `looking_for`, the others as they are; `contacts` has none. An `edited` already present
in an incoming `back` is removed. "Stored change" = the values sent differ from the base after the same trimming and
normalisation the request applies (an added `https://`, outer spaces), not just the raw text. Accepted `back` paths:
`/app/profile/analysis` and `/app/career` with their query, and exactly `/app/profile`; same origin only.

## Focus on arrival

| Address | Focus |
|---|---|
| `/about-you#city`, `/about-you#about`, `/studies#gpa` | that field |
| `/languages` from an "Add" | the first row's language; with no rows, "Add language" |
| `/contacts` from an "Add" | Phone |
| `/projects/new`, `/experience/new` | Title; Role |
| any other | the page heading, as on other pages |

"From an Add" = `back=/app/profile`. The focused field is clear of the sticky header. A hash survives signing in on the way.
