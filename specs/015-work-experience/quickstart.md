# Quickstart: Work experience (015)

Validation walk for the running app. Invented data only.

## Prerequisites

- Worktree `D:\Program\python\Novio-015`, `.env` copied from the main checkout.
- A quickstart database (`novio_qs015`) with `uv run python -m src.scripts.create_tables` applied; backend on 8000,
  frontend on 5173 (started by Claude in background shells).
- Every `create_tables`/seed run sets `DATABASE_URL` to `novio_qs015` itself and prints the current database first.
- Demo data: `uv run python -m src.scripts.matching_seed --candidates` (database name checked by the script) now gives
  three invented students work experience: Aruzhan Imer (one internship, two-line description), Amina Barys (non-IT:
  current part-time survey interviewer plus a one-month volunteering entry with no description; her projects are about
  data work, a different kind of work), Askar Kulen (a finished part-time barista job; projects are spreadsheets).
  Organisations are invented ("Demo Corner Cafe", "Example Field Research Studio"). Passwords as in the seed output.
- AI keys: any process started for this walk gets a dummy string for every AI key; live runs need the owner's approval.

## Rollout and upgrade (research R9)

Order on a real release: database backup, then `deploy/pull-release.sh`, which runs `create_tables` with the new image
**before** switching traffic and smoke-checks afterwards (a failed smoke puts the previous image back by itself).
`create_tables` is the whole upgrade. It:

- creates enum `experience_kind` and table `student_experiences`; no backfill and no column changes;
- replaces `ck_profile_analyses_strengths_length` with `jsonb_array_length(strengths) <= 5` (an analysis with no
  strengths is valid; the old check was 1..5). The step is idempotent and compares the stored definition first.

Check on `novio_qs015`: run `create_tables` twice; the second run changes nothing and prints "CV PDF upgrade: deleted 0
DOCX rows". Then `\d student_experiences` shows the period and first-day checks, and the strengths check reads `<= 5`.

Manual rollback to 0.14.1 (verified in T024 on a dedicated database; never on `novio`): profiles keep working and the
entries stay in the table; a saved analysis with an `experience` card makes the analysis state fail (500) for that
student until, after a backup, the following runs:

```sql
SELECT count(*) FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';  -- note the number
DELETE FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';
SELECT count(*) FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';  -- expect 0
```

The relaxed strengths check (`<= 5`) stays in place after rollback; 0.14.1 serves an analysis with no strengths
normally (200) and can store new ones (verified in T024b), so nothing is deleted for it.

Runs, quotas, career and match tables keep their rows; the student runs a new analysis. Career keeps the direction but
drops the experience evidence and shows as out of date; a stored match reason citing experience stays visible to its
student. Re-upgrading with `create_tables` brings the entries back. Details: research R9.
- Accounts: student A (no experience, 5 skills, 1 project, a saved analysis), student B (5 skills, no project, applied
  with one experience entry), student D (applied, no experience), employer E with a published vacancy that A matches;
  B and D applied to it.

## Automated checks

pytest runs on `novio_test` in schema `w015` (never the dev database, never `public`), only through the wrapper
(PowerShell; one pytest process at a time on w015):

```powershell
& 'C:\Users\roman\AppData\Local\Temp\claude\s\270626514858\scratchpad\pytest-w015.ps1' tests/profiles/test_student_profile.py -q
```

The wrapper reads `DATABASE_URL` from `.env`, swaps the database name to `novio_test`, sets `TEST_DATABASE_URL`,
`PGOPTIONS=-c search_path=w015` and `TEST_DB_SCHEMA=w015`, and runs `uv run pytest <args> --basetemp=... -p no:cacheprovider`
from `D:\Program\python\Novio-015`. Confirmed: `tests/profiles/test_student_profile.py` 37 passed.

## 0. SC-001 timing

A new student with no experience: from My profile, add one entry with a two-line description and save; stopwatch
under 2 minutes.

## 1. Empty section (Story 1, FR-006)

As A open `/app/profile`. Expect a "Work experience" section with a neutral empty state and an add action; no
completeness warning mentions experience.

## 2. Add, order, validate (Story 1)

In `/app/profile/edit` add: "Math tutor · Self-employed · Part-time job · Sep 2025 – present" and
"QA intern · Brightline Soft · Internship · Jun 2026 – Aug 2026" with a 2-line description. Save.
Expect on My profile: tutor first, intern second, periods "Sep 2025 – present" and "Jun 2026 – Aug 2026", line
breaks kept.
Try an end before start, a future month (pickers offer none), an empty role: each refused next to its field, nothing
else lost. Add up to 10 entries: no add action after 10.

## 3. Old client does not delete (research R3)

`PUT /api/student/profile` with the current body minus `experiences` → 200, entries unchanged.

## 4. Employer views (Story 2)

As E open A in Candidates (after step 2) and B and D in Applicants: A and B show their entries in the same order as on
My profile; D shows no experience section. After B withdraws, B's applicant view shows neither projects nor
experience.

## 5. Profile Analysis (Story 3)

Before step 2, A had a saved analysis: after the release it is **not** out of date; after step 2 it is out of date.
Student B (5 skills, no projects, one internship) can start an analysis and open a guided step on the experience
description; deleting B's only entry hides the analysis (readiness wins). Live runs: only with the owner's approval of
call count and cost; check outputs against spec Story 3 scenarios and SC-002 (`ai-check.md` records the run).
An analysis with no strengths is accepted and shown without that block (owner decision). A card whose ready wording
is dropped by the checks is dropped whole, never shown without its copy. The step's `done` state for experience comes
only from the descriptions: adding an entry without a description does not complete it; writing the description does.
On an experience step, the dialog offers the wording to copy and "Edit work experience" opens Edit profile at Work
experience; nothing is written until the student saves.

## 6. Career and match reasons (Story 4)

With the owner's approval, refresh career recommendations and match reasons for a profile with relevant experience:
experience may be cited with "<role>, <organisation>"; a profile without experience never mentions it.

## 7. Demo data

After the seed: as the employer of the analytics vacancy open Candidates; Aruzhan Imer, Amina Barys and Askar Kulen show
their entries in the canonical order (Amina: the current job first); the other candidates show no experience section.
Log in as a seeded student with entries: My profile shows the same list.

## 8. Rollback check

Done in T024 (see "Rollout and upgrade" above and research R9): on a copy, 0.14.1 serves profiles; a saved analysis
with an `experience` card fails until the delete step runs, then the state loads; career and match reasons behave as
recorded there. A saved analysis with `strengths: []` loads on 0.14.1 without a step (T024b).
