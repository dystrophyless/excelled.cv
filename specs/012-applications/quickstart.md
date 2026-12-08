# Quickstart: Applications

Validation guide for 012. Contracts: [contracts/applications-api.md](./contracts/applications-api.md); data:
[data-model.md](./data-model.md).

## Prerequisites

- Backend and frontend against an isolated local database (`novio_qs012`), never production. Email goes to the local
  capture sender (`EMAIL_CAPTURE_DIR` set: the outbox sender writes each email as a file there and nothing leaves the
  machine); without it the backend refuses to start the sender in a non-production database.
- `uv run python -m src.scripts.create_tables` (creates `applications`, `application_cvs`, `application_emails`; a
  second run changes nothing).
- `uv run python -m src.scripts.matching_seed --candidates --applications` (`--applications` only together with
  `--candidates`; rerunning resets the fixture rows and keeps other data). Accounts, the shared invented password and
  the fixture names used below (employer, "Junior Data Analyst", the deletable vacancy, the students per scenario) are
  printed. Scenarios 1, 3, 6 and 8–13 change data and each uses its own seeded student or vacancy; rerun the seed before a
  second walk. The seed also prints the 500-applicant vacancy ("Load test: Data Intern") used for timing.

## Scenarios

1. **Apply** — as the seeded "apply" student (CV, no applications), open the seeded open opportunity → Apply: the dialog shows the CV with View, a note
   field with a counter; send with a note. The details show "Applied on …", the catalogue card shows the tag, and
   Applications → Active lists it. Time from the click on Apply to the "Application sent" toast (target under 30 s
   with a short note, SC-001).
2. **No CV** — as the student without a CV, Apply explains a CV is needed and links to My profile.
3. **Double send** — as the seeded "double-send" student, on another open opportunity: double-click Send / send from two tabs: one application.
4. **Not accepting** — paused and closed opportunities show no Apply; a direct send is refused with their message.
5. **Employer pipeline** — as the employer open "Junior Data Analyst": Applicants above Candidates with stage counts;
   New lists the first 5 newest first with percent, Show more adds the rest; the applicant is no longer among
   Candidates. On "Load test: Data Intern" time the vacancy page (navigation → first applicant row shown) and an
   applicant page (navigation → name and Download CV shown), five times each; target under 1 s (SC-005).
6. **Applicant page** — open the applicant: profile, match, note, email and contacts, Download CV gives the sent file.
   As the student replace the CV; as the employer download again: still the sent file.
7. **Hidden student applies** — the seeded student who hid themselves (011) but applied is fully visible as an
   applicant.
8. **Stages and emails** — move to Shortlisted (no email), Interview with date, time and link (email), edit the
   interview (email), Offer, Hired, and another to Not selected after its confirmation (emails). Each email file appears
   in the capture folder within 10 seconds, in change order, describing its own change. The student's Applications shows each, with
   interview details and "Not selected" in neutral styling.
9. **Stale change** — move the same applicant from two employer tabs: the second is refused with the reload message.
10. **Withdraw** — as the seeded interview student (not the one moved in 8) withdraw their Interview application, press Undo: restored; withdraw again and wait: the
    employer sees a Withdrawn row without contacts or CV; Apply is offered again on the open opportunity.
11. **Access** — a second employer gets "not available" for the applicant page and CV, and an invented id looks the
    same; a student gets the usual employer-only refusal.
12. **Paused / closed** — the seeded "Paused · Fulfillment Analyst" starts paused (Resume, then Pause it to walk the change): the employer still works the pipeline; the student's row says "Not
    accepting applications right now" and opening it shows the details with the same line and no Apply.
13. **Delete** — delete an open vacancy without applications: gone from the employer list, student search, details and
    Matches. A vacancy with only a withdrawn application offers Close, not Delete; a direct delete is refused.

## Automated checks

- `uv run pytest tests/applications tests/vacancies tests/candidates tests/opportunities tests/matching tests/scripts`
  on `novio_test`, schema `w012` (SC-003 … SC-007).
- `npx playwright test e2e/applications.spec.ts e2e/applicants.spec.ts e2e/company-vacancies.spec.ts e2e/opportunities.spec.ts` (mocked API,
  axe).
