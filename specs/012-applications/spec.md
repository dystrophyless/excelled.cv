# Feature Specification: Applications

**Feature Branch**: `012-applications`

**Created**: 2026-12-08

**Status**: Draft

**Input**: User description: "Students apply to an open opportunity with their CV and an optional note; they see My
applications and can withdraw. Employers see the applicants of each of their vacancies (Applicants section above
Candidates on the vacancy page) and move them through New → Shortlisted → Interview → Offer → Hired / Rejected; the
student is told of status changes." Sources: `specs/backlog.md` (applications entry, decisions from the student-side
prototype on `prototype/apply-flow`), `design-system/ia.md` (vacancy lifecycle, flows 2 and 4, no in-app messaging).

## Clarifications

### Session 2026-12-07 (recorded in the backlog, from the prototype review)

- Q: How does the student look at the CV they are about to send? → A: "View" opens their own CV in a new tab (the
  existing owner download); no viewer inside the app.
- Q: Where does the application status show on a catalogue card? → A: A status tag in the card's footer corner.
- Q: Navigation? → A: The student nav gains "Applications" when this feature ships.
- Q: What does an Interview look like to the student? → A: The row shows the date, time and link the employer gave.

### Session 2026-12-08

- Q: Order of work? → A: Applications are 012; career recommendations move after it (owner).
- Q: A student who hid themselves from employers (011) applies. What does that employer see? → A: Everything — profile,
  contacts with the sign-in email, and the CV. Applying is consent to be seen by that employer for that opportunity; the
  011 setting only governs recommended candidates.
- Q: Which CV does the employer get if the student later replaces or removes theirs? → A: The CV as it was when they
  applied: a copy is kept with the application; changes to the profile CV do not touch it.
- Q: What happens when a student withdraws? → A: The employer keeps a "Withdrawn" row (name, dates) without contacts,
  CV or note. While the opportunity is open the student may apply again; that is a new application.
- Q: Which status changes send an email? → A: Interview, Offer, Hired and Not selected (rejected). Shortlisted shows only
  in the app. The app always shows every status.
- Q: Employers sometimes publish a vacancy by mistake. Can they delete it? → A: Yes — any vacancy (Draft, Open, Paused,
  Closed) that has no applications; a vacancy with applications can only be closed, so students'
  applications never vanish. Part of 012 (owner).
- Q: How reliable must status emails be? → A: Guaranteed delivery to the email service: the email is queued with the
  change and sent by a background sender with retries, in order per application (owner, after review).
- Q: A student who applied deletes their account, so the vacancy has no applications left. Can it be deleted? → A: Yes:
  the rule is "no applications now", not "never applied" (owner).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Apply to an opportunity (Priority: P1)

A student finds an opportunity in the catalogue (or in Matches), opens its details, presses **Apply**, checks the CV
that will be sent (with a link to view it), optionally writes a short note to the employer, and sends. The details page
and the catalogue card then show "Applied" with the date, and the application appears in **Applications**.

**Why this priority**: Without it there is nothing for either side to track; it is the core action of a job platform.

**Independent Test**: As a student with a profile and a CV, apply to an open opportunity with and without a note;
check the details page, the card tag and My applications; check the employer can see the application (US3) or, before
US3 exists, that it is stored with a copy of the CV.

**Acceptance Scenarios**:

1. **Given** a student with a profile and an uploaded CV on an open opportunity they have not applied to, **When** they
   press Apply, **Then** a dialog shows the CV file name, size and upload date with "View" (opens their CV in a new tab),
   an optional note field (up to 500 characters, with a counter) and "Send application" / "Cancel".
2. **Given** the dialog, **When** they send, **Then** the application is stored with a copy of the CV as it is now and
   the note, the dialog closes, a confirmation appears, the details show "Applied on <date>" instead of Apply, and the
   catalogue card shows the status tag in its footer corner.
3. **Given** a student without an uploaded CV, **When** they press Apply, **Then** the dialog explains a CV is needed and
   links to My profile to upload it; nothing is sent.
4. **Given** the send fails (network or server), **Then** the dialog stays open with an error and the typed note kept.
5. **Given** the student double-clicks Send or sends from two tabs, **Then** only one application exists.
6. **Given** an opportunity that is paused, closed, a draft, past its deadline or removed, **Then** Apply is not
   offered, and a direct send is refused with a clear message ("Not accepting applications right now" / "This vacancy
   is closed").

---

### User Story 2 - Track and withdraw my applications (Priority: P1)

A student opens **Applications** from the nav and sees every application they sent, newest first, grouped by tabs:
**Active** (Applied, Shortlisted, Interview), **Interviews**, **Offers** (Offer, Hired) and **Closed** (Not selected,
Withdrawn). Each row shows the opportunity, company, applied date, current status and, for an interview, its date,
time and link. They can open the opportunity, view the note they sent, and withdraw an application that is still in
progress.

**Why this priority**: Applying without seeing what happened next is useless; withdrawal is the student's only control.

**Independent Test**: Seed applications in every status; check grouping, order, empty states, interview details,
withdraw with Undo, and a paused/closed opportunity's note.

**Acceptance Scenarios**:

1. **Given** applications in several statuses, **When** the student opens Applications, **Then** each tab lists its
   applications newest first with status, dates and the opportunity's company; a tab with none shows its own empty text.
2. **Given** an application in Interview, **Then** the row shows the interview date, time (in the student's local time)
   and the link or place the employer entered.
3. **Given** an application in Applied, Shortlisted, Interview or Offer, **When** the student withdraws and confirms,
   **Then** it moves to Closed as Withdrawn and a toast offers **Undo** for 10 seconds; Undo restores the previous status
   (it is refused after 10 seconds, or when the student has applied again meanwhile). A withdrawal made on a stale page
   (the employer changed the stage since it loaded) is refused with a reload message.
4. **Given** a withdrawn application on an opportunity that is still open, **Then** the details page offers Apply again
   (a new application).
5. **Given** the opportunity was paused or closed after the student applied, **Then** the application keeps its status;
   an in-progress row (Applied, Shortlisted, Interview, Offer) shows "Not accepting applications right now" or "This
   vacancy is closed", and the student can still open the opportunity's details (they applied to it).
6. **Given** a rejection, **Then** the student sees "Not selected" in neutral styling, never red.
7. **Given** a student with no applications, **Then** Applications shows an empty state with a link to browse
   opportunities.

---

### User Story 3 - Review applicants and move them through the pipeline (Priority: P1)

An employer opens one of their vacancies and sees an **Applicants** section above Candidates: applicants grouped by
stage (New, Shortlisted, Interview, Offer, Hired, Not selected, Withdrawn) with counts, each row showing name, studies,
candidate match percent and applied date. Opening an applicant shows the full profile, the match split for this
vacancy, the note, contacts with the sign-in email and **Download CV** (the copy sent with the application), and the
actions to move them to another stage.

**Why this priority**: It is the employer half of the same loop; applications that nobody can act on have no value.

**Independent Test**: As an employer with applicants in every stage on open, paused and closed vacancies, review,
move, schedule an interview, download the sent CV after the student replaced theirs, and confirm another employer and
students cannot reach any of it.

**Acceptance Scenarios**:

1. **Given** a vacancy with applicants, **When** the employer opens it, **Then** the Applicants section shows stage
   counts and the applicants of the chosen stage (default New), newest first, the first 5 and then 20 more per "Show more".
2. **Given** an applicant, **When** opened, **Then** the employer sees the profile, the match for this vacancy, the
   note, the email and profile contacts as links, and Download CV returns the CV as it was when they applied, under its
   original name — also when the student has hidden themselves from employers (011) or replaced or removed their CV.
3. **Given** an applicant in any stage except Withdrawn, **When** the employer moves them to Shortlisted, Offer, Hired
   or Not selected, **Then** the stage changes at once, the counts update and the student sees it in Applications.
4. **Given** Invite to interview, **Then** the employer must enter a date, a time and a link or place (and may add a
   short note); the student sees these details. Editing them later updates what the student sees.
5. **Given** a Withdrawn applicant, **Then** only the name, the dates and "Withdrawn" are shown; no contacts, CV, note
   or actions.
6. **Given** the vacancy is paused or closed, **Then** the employer still sees and works the pipeline (status changes
   never touch applicants).
7. **Given** another employer, **When** they request any of this employer's applicants or the sent CV, **Then** they
   get the same "not available" answer as for an unknown id; students and signed-out visitors get the usual role or
   sign-in refusal and nothing else.
8. **Given** two employer tabs moving the same applicant, **Then** the second change is refused with "This applicant
   was updated. Reload to see the current stage." rather than silently overwriting.

---

### User Story 4 - Status emails (Priority: P2)

When an employer moves an application to Interview, Offer, Hired or Not selected, the student gets an email naming the
opportunity, the company and the new status; an interview email carries the date, time and link or place. Editing the
interview details sends an updated email. Every email links to Applications.

**Why this priority**: The app already shows every change (US2); email makes sure the student notices in time.

**Independent Test**: Move a seeded application through each stage with email delivery captured; check which stages
send, the content, and that a failed send does not undo the status change.

**Acceptance Scenarios**:

1. **Given** a move to Interview, Offer, Hired or Not selected, **Then** exactly one email is sent to the student's
   sign-in email with the opportunity title, the company and the status (and interview details for Interview).
2. **Given** a move to Shortlisted or a withdrawal by the student, **Then** no email is sent.
3. **Given** the email service fails, **Then** the status change stays saved, the employer is not shown an error, and
   the email is retried until the email service accepts it (a permanent rejection, such as an invalid address, is
   logged without personal content and skipped).
4. **Given** the employer moves an applicant back and forth quickly, **Then** each email describes its own change (the
   stage and interview details as they were at that change) and they are handed to the email service in the order of
   the changes; none is queued for a change that was refused.

---

### User Story 5 - Delete a vacancy published by mistake (Priority: P2)

An employer who published a vacancy by mistake deletes it from the vacancy's "⋯" menu, in any status, as long as it has
no applications. A vacancy that has applications offers only Close.

**Why this priority**: Mistakes happen (owner); the rule protects students' applications.

**Independent Test**: Delete an open, a paused and a closed vacancy without applications; try to delete one with a
withdrawn application; race a delete against an application.

**Acceptance Scenarios**:

1. **Given** a vacancy in any status with no applications now (not even withdrawn ones), **When** the employer chooses
   Delete and confirms, **Then** it disappears from their list, from student search, from students' Matches and from
   opportunity details (a student who had it open sees "This opportunity is no longer available").
2. **Given** a vacancy with at least one application in any stage, **Then** Delete is not offered and a direct delete
   is refused with "Students have applied to this vacancy. Close it instead."
3. **Given** a student applies at the same moment the employer deletes, **Then** exactly one wins: either the vacancy
   is deleted and the application is refused as "no longer available", or the application is kept and the delete is
   refused as in scenario 2.

---

### Edge Cases

- The student replaces their CV in another tab while the Apply dialog is open: sending is refused, and the dialog shows
  the new CV to confirm before sending again.
- The student account is removed after applying and the vacancy has no other applications: the employer may now delete
  it.
- The student deletes their profile CV after applying: the employer still downloads the copy; the student's own
  Applications shows the file name that was sent.
- The student applies, withdraws, and applies again: the employer sees one Withdrawn row and one New application.
- A rejected application: the student cannot apply again to that opportunity (they see "Not selected").
- The deadline passes while the Apply dialog is open: sending is refused with "This vacancy is closed" and the note is
  kept in the dialog until it is closed.
- The opportunity is reopened after closing: earlier applications keep their stages; new applications join as New.
- The student's profile is edited after applying: the employer sees the current profile (only the CV is a copy); the
  match percent is the current one.
- The student account is removed: its applications disappear from the employer's pipeline (no orphan rows).
- A student who applied also matches the vacancy: they appear in Applicants, not in Candidates (011), for that vacancy.
- A vacancy with hundreds of applicants in one stage: "Show more" pages, counts stay correct.
- Sign-out in another tab while the employer downloads a CV: the download is abandoned (same rule as 011).

## Requirements *(mandatory)*

### Functional Requirements

**Applying**

- **FR-001**: A student with a profile and an uploaded CV MUST be able to apply to an opportunity that students can
  currently see in search (open and before its deadline), unless they already have an application to it that is not
  withdrawn (in progress, Hired or Not selected).
- **FR-002**: Applying MUST store the note (optional, up to 500 characters) and a copy of the student's current CV
  (file, original name, size) with the application; later changes to the profile CV MUST NOT change the copy.
- **FR-003**: Applying MUST be refused with a specific message when the student has no CV, the opportunity is not
  accepting applications, or an application already exists; concurrent sends MUST produce at most one application.
- **FR-004**: The opportunity details and catalogue card MUST show the student's application status (tag in the card's
  footer corner; "Applied on <date>" on the details) instead of Apply while an application exists.

**Student tracking**

- **FR-005**: The student nav MUST gain "Applications" (`/app/applications`), listing the student's applications in the
  tabs Active, Interviews, Offers and Closed, newest first, each with opportunity, company, applied date, status and,
  for Interview, the date, time and link or place.
- **FR-006**: A student MUST be able to withdraw an application in Applied, Shortlisted, Interview or Offer, with
  confirmation and a 10-second Undo; after withdrawal they MAY apply again while the opportunity accepts applications.
- **FR-007**: Rejected applications MUST be shown to the student as "Not selected" in neutral styling.
- **FR-008**: An application's status MUST NOT change when the opportunity is paused, closed or reopened; the student's
  in-progress rows MUST show the opportunity's state ("Not accepting applications right now" / "This vacancy is
  closed"), and the student MUST be able to open the details of a paused or closed opportunity they applied to.

**Employer pipeline**

- **FR-009**: The vacancy page MUST show an Applicants section above Candidates with counts per stage (New, Shortlisted,
  Interview, Offer, Hired, Not selected, Withdrawn) and the applicants of the chosen stage (the first 5, then 20 per "Show more"), each with
  name, studies, current candidate match percent and applied date. This works in every vacancy status.
- **FR-010**: The applicant page MUST show the profile, the match split for the vacancy, the note, the sign-in email and
  profile contacts, and Download CV for the sent copy — regardless of the student's 011 visibility setting.
- **FR-011**: The employer MUST be able to move a non-withdrawn applicant to any other stage; Interview MUST require a
  date, a time and a link or place, editable later. A stale change (the applicant changed since the page loaded) MUST
  be refused with a reload message.
- **FR-012**: Withdrawn applicants MUST show only name, dates and "Withdrawn" — no contacts, CV, note or actions.
- **FR-013**: Every applicant read, CV download and stage change MUST be allowed only to the employer who owns the
  vacancy, checked on every request; any other employer MUST get the same "not available" answer as an unknown id
  (students and visitors get the usual role / sign-in refusal).
- **FR-014**: A student who has an application to a vacancy (not withdrawn) MUST NOT be listed among that vacancy's
  recommended candidates (011).

**Deleting vacancies**

- **FR-019**: An employer MUST be able to delete their own vacancy in any status when it has no applications
  (including withdrawn ones), after confirmation; the delete keeps the existing stale-version check.
- **FR-020**: A vacancy with any application MUST NOT be deletable; the refusal MUST say to close it instead. A delete
  racing an application MUST leave either the vacancy with its application or neither — never an application without
  its vacancy or a lost application.
- **FR-021**: After a delete the vacancy MUST be gone for students everywhere (search, details, Matches) without errors.

**Emails**

- **FR-015**: Moving an application to Interview, Offer, Hired or Not selected, and editing interview details, MUST send
  one email to the student's sign-in email with the opportunity, company, status and (for Interview) the details, and a
  link to Applications. Shortlisted and withdrawals MUST NOT send email.
- **FR-016**: The email MUST be queued in the same save as the change, with the change's own content, and sent by a
  background sender with retries, in order per application; a failed send MUST NOT undo or block the change; a send
  that still fails after the retries MUST be logged without personal data.

**Privacy and data**

- **FR-017**: Application data (note, CV copy, contacts) MUST NOT be cached by browsers or proxies and MUST NOT be
  written to logs; it MUST be removed from the browser on sign-out (as in 011).
- **FR-018**: No AI is used in this feature.

### Key Entities

- **Application**: one student's application to one opportunity — student, opportunity, note, applied time, current
  stage, stage changed time, withdrawn time, and the interview details when in Interview. Withdrawing and applying again
  creates a new application.
- **Sent CV**: the copy of the student's CV stored with an application — file, original name, size, time copied.
- **Interview details**: date, time (with time zone), link or place, optional note.
- **Stage**: New (shown to the student as Applied), Shortlisted, Interview, Offer, Hired, Not selected, Withdrawn.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student with a profile and CV can apply from the opportunity details in under 30 seconds and 3 actions
  (Apply, optional note, Send).
- **SC-002**: A stage change by the employer appears in the student's Applications on their next load, every time, and
  the email for an emailing stage is accepted by the email service within 1 minute of the change in 95 % of cases
  while the service is up (measured from the saved change to the service's acceptance).
- **SC-003**: In access tests, 0 of all attempts by another employer, a student, or an unknown id reach an applicant's
  data or CV; within the employer role every refusal looks the same as an unknown id, and students and visitors get only
  the usual role or sign-in refusal.
- **SC-004**: After a student replaces or deletes their CV, the employer downloads the originally sent file in 100 % of
  checks.
- **SC-005**: Opening a vacancy's Applicants section and an applicant page each takes under 1 second with 500
  applicants on the vacancy (server answers p95 < 300 ms in the automated test; the page itself timed in the
  quickstart walk).
- **SC-006**: Concurrent sends and concurrent stage changes never create duplicates or lose a change (stale changes are
  refused, not overwritten) in repeated race tests.
- **SC-007**: In repeated race tests of delete against apply, 0 applications are lost and 0 vacancies with
  applications are deleted.

## Assumptions

- Applying requires a student profile and an uploaded CV (006); there is no apply without a CV.
- The student sees the stage New as "Applied"; the existing "Viewed" status is not used.
- Stages are not a strict sequence: the employer may correct a mistake by moving to any stage; Withdrawn is final for
  that application.
- Undo after a withdrawal restores the previous stage within 10 seconds, unless the student has applied again meanwhile
  (the employer cannot change a withdrawn application).
- Emails use the existing transactional email service (the one used for sign-up codes) and English copy, through a
  queue with retries (owner). Delivery into the inbox and the inbox order are up to the email service.
- Times are stored with their time zone and shown in each viewer's local time.
- There is no in-app messaging, notification bell, employer home dashboard or cross-vacancy applicants list in this
  feature (`design-system/ia.md`).
- The applicant's match percent is computed with the 010 formula at viewing time.
- Deleting a vacancy is permanent (no Undo); the confirmation says so.
- Removing a student account removes their applications and sent CV copies.
- Invented data only for tests and the seed; no real CVs.
