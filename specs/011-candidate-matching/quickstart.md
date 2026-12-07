# Quickstart: Recommended Candidates

Validation guide for 011. Contracts: [contracts/candidates-api.md](./contracts/candidates-api.md); data:
[data-model.md](./data-model.md).

## Prerequisites

- Backend on 8000 and frontend on 5173. Point the backend and the commands below at the same isolated loopback
  database, such as `novio_qs011`. Do not use `novio` or `novio_test` for manual runs.
- `uv run python -m src.scripts.create_tables` (adds the three visibility columns; a second run changes nothing).
- With `ENVIRONMENT=development`, run `uv run python -m src.scripts.matching_seed --candidates` (research R12).
  The invented fixture has two employers, ten open opportunities with tasks plus paused, draft, closed and legacy
  opportunities; 26+ students matching "Junior Data Analyst" with About, projects, languages, skills, contacts and
  invented PDF CVs; a hidden student, two untold (pre-011) students, one without saved skills, one without a CV,
  one at exactly 24 % and one at 25 %. Accounts and passwords are printed by the script. No AI key is needed.

## Scenarios

1. **Ranked list** — sign in as the employer, open "Junior Data Analyst" → Candidates: 20 rows, highest percent first,
   each with name, studies, city, percent and "x of y required skills"; the hidden, untold, no-skills and 24 % students are
   absent. "Show more" adds the rest, no name repeats.
2. **Same percent** — pick a candidate; sign in as that student: the catalogue card, the details (and Matches, if in their top ten) of "Junior
   Data Analyst" show the same percent (SC-001).
3. **Candidate page** — open a candidate: profile (education, GPA, About, projects with links, languages, skills),
   the match split with counts and the field line, email and filled contacts as links, Download CV gives the PDF with
   its original name. A student without a CV shows "No CV uploaded".
4. **Back** — go back: the list returns with the same rows loaded and the opened row in view.
5. **Not open** — the paused, draft and closed opportunities show their note and no candidates.
6. **Hide** — as a listed student open the profile: the "Visible to employers" block explains what employers see; hide.
   As the employer reload: the student is gone; their candidate page and CV address answer "This candidate is not
   available". Make visible again: they are back (SC-006).
7. **Access** — as a second employer, open the first employer's candidate address: "not available" (same as an
   invented id). As a student, the employer candidate API answers 403 (SC-003).
8. **Close while viewing** — close the open opportunity in another tab; "Show more" or opening a candidate shows the
   closed note / "not available".
9. **Onboarding** — create a new student: the last onboarding step has the one visibility line above "Save"; the
   new student never sees the notice. Save skills matching "Junior Data Analyst" (Python, SQL): the student appears in
   the employer's list.
10. **Notice** — sign in as the first untold student: the notice opens. Press Esc: it closes; reload: it is back, and
    the employer still does not see this student. Press "OK": the student appears in the employer's list; the notice
    never returns. Sign in as the second untold student and press "Hide from employers": hidden, notice gone, still
    absent for the employer.

## Automated checks

- `uv run pytest tests/candidates tests/profiles` on `novio_test` (SC-002, SC-003, SC-004 in `test_performance.py`).
- `npx playwright test e2e/candidates.spec.ts e2e/profiles.spec.ts` (mocked API, axe).
