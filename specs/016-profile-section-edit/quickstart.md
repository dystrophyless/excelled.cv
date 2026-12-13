# Quickstart: Edit the student profile by section (016)

Validation walk for the running app. Invented data only; no AI call is needed.

## Prerequisites

- Worktree `D:\Program\python\Novio-016`. It has no `.env`: the DSN is read from `D:\Program\python\Novio\.env` by the wrapper scripts
  (never printed or copied); nothing else of the main checkout is used.
- Data in schema `qs016` of `novio_test`, made with `create_tables`; print the current database and schema before every seed.
- Backend 8000 and frontend 5173 started from this worktree, with dummy strings for every AI key.
- Student A: full profile with 5 skills (fewer hide the analysis), 3 projects, 2 work experience entries, 2 languages, a saved analysis with
  a Projects step (seeded after the skills, not generated) and a Career result without directions.
  Student B: a new profile with only required fields. Student F: 10 projects and 10 work experience entries.
  Employer E: two vacancies that A matches; A applied to the first only (an applicant is no longer a candidate of the same vacancy).

## Automated checks

pytest only through the wrapper of T001 (`novio_test`, schema `w016`), one process at a time: `pytest-w016.ps1 tests/profiles -q`.

Playwright during work: `npx playwright test e2e/profile-sections.spec.ts --project=desktop`.

## 1. One section (Story 1)

As A, on My profile: every section has an Edit button; there is no Edit profile button. Contacts → Edit, change the phone, Save.
Expect a confirmation and My profile. It shows the new phone; everything else is as before.
Open Studies, change the year, Cancel: expect a question. Open it again, change nothing, Save: My profile, no confirmation, no request.
Repeat a save for About you, Looking for and Languages. No screen has a floating or fixed save bar.

## 2. One entry (Story 2)

Projects → the second project → change the description → Save. Expect the list in the same order, only that project changed.
Add a project: it is last. Remove it: expect a question, then it is gone. Add a finished job: it is placed by its dates.
With 10 projects no add action is offered.

## 3. Arriving and returning (Story 3)

From an analysis step: "Edit projects" → list → project → Cancel, then the back link of the list: the same step, not marked. Repeat with a change and Save: the
same step, marked as edited.
From Career: "Add a project" → the list → "Add project" → save → Career. As B, each "Add" on My profile opens the right field and returns to My profile.
Open `/app/profile/edit#projects` and `/app/profile/edit#gpa`: expect Projects, and Studies with the focus on GPA.
Open `/app/profile/edit`: expect My profile.

## 4. Two tabs (Story 4)

1. Contacts in tab 1, add a project in tab 2. Save tab 1: expect the conflict message. Save again: both changes are stored.
2. The same project in both tabs; remove it in tab 2, save in tab 1. Expect "This project was removed elsewhere" with the text
   kept; "Save as new project" adds it.
3. Two different projects in two tabs: after the conflict and a second save, both changes are stored.

## 5. Employer and upgrade

Do the checks of this section up to the `PUT` before any write.
As E: A's applicant page (vacancy 1) and candidate page (vacancy 2) look as before; their answers carry no entry `id`.
Then: the analysis and match reasons saved before the upgrade are not shown as out of date.
Then a whole-profile `PUT` with the body of 0.15.0 and another phone: 200, the unchanged projects and experiences keep
their ids. The same `PUT` with one changed project stores it; that whole list gets new ids.
