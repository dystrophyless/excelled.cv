# Feature Specification: CV Skills

**Feature Branch**: `007-cv-skills`

**Created**: 2026-11-25

**Status**: Approved

**Input**: User description: "007 CV skills: extract skills from the CV and let the student review them (US-17, US-18)."

## Clarifications

### Session 2026-11-25

Decided by the owner:

- Q: How are skills found? → A: By an AI model of ScaleDown, called directly. (First OpenRouter; changed because it requires
  a paid balance for files.)
- Q: Which model? → A: ScaleDown Extract, an extraction model.
- Q: What is sent to the AI? → A: The CV file itself, as the student uploaded it, with the personal data in it. (The
  owner chose this over sending cleaned text.) Novio keeps the CV only as that file and never stores its text.
- Q: How does the student agree? → A: A notice beside the button says what is sent; pressing the button is agreement.
  There is no separate dialog and no stored consent.
- Q: ScaleDown publishes no terms on keeping data; what then? → A: The owner accepts the risk. (No privacy policy or terms
  were found on 2026-11-25.)
- Q: What does the notice say? → A: "Your CV will be sent to an external AI service to find your skills. By selecting Find
  skills, you agree." It does not name the service or mention retention.
- Q: Which CV formats? → A: Only PDF. New uploads and replacements accept PDF only; this changes 006.
- Q: DOCX files stored before this version? → A: Deleted by the database upgrade of this version, permanently.

Proposed and approved with this spec:

- Q: When does analysis run? → A: When the student asks for it, never automatically after an upload.
- Q: Replacing or removing the CV? → A: Confirmed skills stay; suggestions not reviewed yet are deleted.
- Q: Where do skills live? → A: A Skills section on the profile page, and one page `/app/profile/skills` for review and
  editing, separate from the profile form.
- Q: Can skills be added by hand? → A: Yes, also without a CV; at most 100 skills of at most 40 characters, no levels.
- Q: How is cost limited? → A: 5 analyses per student in 24 hours, one at a time; the owner also sets a spending limit on
  the ScaleDown key, if ScaleDown offers one.

Check on 2026-11-25 (10 invented PDFs sent to the service; not a proof for real CVs): English 13 of 13, Russian 14 of 14,
Kazakh 12 of 13 and a Russian scan 14 of 14 expected skills; skills on page 3 and 47 of 47 skills on 10 pages were found; a
blank page gave none; a 4.9 MB file took 13 s, the others 2 to 9 s; a PDF restricted for printing was read; a
password-protected one was refused with its own error.

Decided after the check:

- Q: The service returns skills without the text it read; how are unsupported skills kept out? → A: By the student's review:
  suggestions start unselected, and only the selected ones are saved. They are not compared with the CV's text.
- Q: How long may a CV be for analysis? → A: At most 10 pages.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find skills in the CV (Priority: P1)

A student with an uploaded CV asks the platform to find the skills in it and sees suggestions to review.

**Why this priority**: It saves the student from typing skills, and everything in review depends on it.

**Independent Test**: Upload a readable CV, start the analysis, see suggestions, and check that the profile still has
no new skills. Repeat with an unreadable CV and with the AI service unavailable.

**Acceptance Scenarios**:

1. **Given** a student with a CV, **When** they view the action to find skills, **Then** a notice beside it says that the CV
   will be sent to an external AI service and that starting means agreeing.
2. **Given** that notice, **When** the student does not start, **Then** nothing is sent.
3. **Given** a student with a readable CV, **When** they start the analysis, **Then** progress is shown and then the skills
   found, without duplicates, ready for review; none of them is in the profile yet.
4. **Given** no CV, **When** the student views their skills, **Then** analysis is not offered, and uploading a CV or adding
   skills by hand is.
5. **Given** a CV in which no skills are found, **When** analysis ends, **Then** the student is told so and can add skills
   by hand; this is not shown as an error.
6. **Given** a CV that cannot be read (no readable text, password-protected, damaged or over 10 pages), **When** analysis is tried,
   **Then** the reason, as far as it is known, and the next step are shown, and the CV and skills are unchanged.
7. **Given** a readable CV, **When** analysis fails or takes too long, **Then** an error with retry is shown, and skills and
   earlier suggestions are unchanged.
8. **Given** skills already in the profile, **When** analysis is run again, **Then** they are neither lost nor suggested again.
9. **Given** an analysis in progress, **When** the CV is replaced or removed, **Then** the result is discarded and the
   student is told why.

---

### User Story 2 - Review the suggestions (Priority: P1)

A student checks the suggestions, corrects them, and saves the skills that are right.

**Why this priority**: Without review the profile could contain false information.

**Independent Test**: With suggestions waiting, drop one, correct one, add one, save and reload; then test cancel, a failed
save and a conflicting tab.

**Acceptance Scenarios**:

1. **Given** suggestions, **When** the student keeps some and saves, **Then** the profile has exactly those and the skills
   that were already there, also after a reload, and no suggestions wait any more.
2. **Given** suggestions, **When** the student drops one and saves, **Then** it is not added to the profile.
3. **Given** a wrong suggestion, **When** the student replaces it with the right skill and saves, **Then** only the right one
   is in the profile.
4. **Given** suggestions, **When** the student adds another skill and saves, **Then** it is saved with the rest.
5. **Given** suggestions, **When** the student leaves and returns, **Then** they still wait, until they are reviewed or
   dismissed, or the CV is replaced or removed.
6. **Given** unsaved changes, **When** the student cancels or leaves, **Then** they are warned, and leaving changes nothing.
7. **Given** changes, **When** saving fails, **Then** an error is shown, the profile is unchanged, and the choices stay for
   another attempt.
8. **Given** the skills or suggestions were changed elsewhere, **When** the student saves, **Then** nothing is overwritten
   silently; the current state is shown with an explanation.
9. **Given** suggestions, **When** the student dismisses all of them and confirms, **Then** they are deleted and the profile
   is unchanged.

---

### User Story 3 - Manage skills by hand (Priority: P2)

A student sees, adds and removes skills in the profile, with or without a CV.

**Why this priority**: Analysis can miss skills or be unavailable; the profile must not depend on it.

**Independent Test**: Without a CV, add and remove skills, save, reload; try invalid values.

**Acceptance Scenarios**:

1. **Given** a profile without skills, **When** the student opens it, **Then** the Skills section says so and offers to add them.
2. **Given** the skills page, **When** the student adds known or own skills and saves, **Then** they appear in the profile.
3. **Given** saved skills, **When** the student removes some and saves, **Then** they are gone, also after a reload.
4. **Given** the skills page, **When** a value is empty, a duplicate or too long, or the limit is reached, **Then** it is
   not added, a message says why, and everything entered stays.

### Edge Cases

- A PDF that opens without a password but restricts printing or editing is analysed normally
  if the service can read it.
- A DOCX file is chosen for upload or replacement: refused with a message that asks for a PDF; a stored CV is unchanged.
- A student whose DOCX was deleted by the upgrade sees that no CV is uploaded and can upload a PDF; the profile is unchanged.
- A CV in English, Russian or Kazakh is analysed; well-known technology names are suggested in their usual form.
- Text in the CV that tries to instruct the AI affects nothing but the suggestions; it cannot cause any other action.
- A skill the AI names without support in the CV may be suggested; it starts unselected and is not saved unless selected.
- Spoken languages are not suggested as skills: the profile has a Languages section.
- More than 100 skills are found, or too few places are left: the student chooses which to keep and sees the limit.
- The analysis is started twice, or in two tabs: one analysis runs, and it counts once.
- The daily limit is reached: the student is told when analysis is available again; adding by hand still works.
- The AI service is not configured or out of funds: analysis says it is unavailable, without technical details.
- The page is closed during analysis: a finished result waits for review; an unfinished one ends as failed by the 180-second limit (raised from 60 s on 2026-12-04: ScaleDown latency)
  and changes nothing.
- Skills cannot be loaded: the rest of the profile is usable, with a retry, without claiming there are none.
- The session ends: the student is led to sign in; saved data is unchanged.

## Requirements *(mandatory)*

### Functional Requirements

**Analysis**

- **FR-001**: A signed-in student with a profile and a CV MUST be able to start an analysis; it MUST NOT start by itself.
- **FR-002**: Beside the action, before it is used, the student MUST be told that the CV is sent to an external AI service and
  that starting the analysis means agreeing. The notice MUST NOT be hidden.
- **FR-003**: Only the CV file MAY be sent. Its original name, the student's account data and other profile data MUST NOT be.
- **FR-004**: The file MUST be sent only to the one configured AI service, over an encrypted connection. No text may claim that
  the file is not shared, not kept or not used by the service.
- **FR-005**: The CV MUST be kept only as the uploaded file. Text read from it and the AI's raw answer MUST NOT be stored
  or logged.
- **FR-006**: Local handling of the file and of the AI's answer MUST be bounded in time and memory, so that a malicious file
  or answer cannot harm the service.
- **FR-007**: Suggestions MUST be 1 to 40 characters, unique regardless of letter case and spacing, not already in the profile,
  at most 50, and unselected at first. Names of skills the platform knows MUST be used in their known form. The extraction
  request MUST instruct the provider to return only named skills as written in the CV, not contact or profile links,
  achievement statements, paraphrases, or inferred skills.
- **FR-008**: A file that cannot be opened (password, damaged) or is too long MUST have its own message, different from a
  service failure, and MUST change nothing; when this is known before sending, it MUST NOT be sent. A file the service reads
  without finding skills (for example a blank page) is "nothing found", not an error. A scan is not refused for lacking text.
- **FR-024**: Uploading and replacing a CV MUST accept only PDF, checked as in 006 with the same size limit; every text that
  names the accepted formats MUST say PDF only.
- **FR-025**: The database upgrade of this version MUST permanently delete stored DOCX files and nothing else, report how
  many, and be safe to run again. The release notes MUST announce the deletion.
- **FR-009**: An analysis MUST end within 180 seconds from its start (raised from 60 s on 2026-12-04: ScaleDown latency), as a success or an error, also when the server restarts
  meanwhile; a failed one MUST change nothing.
- **FR-010**: A student MUST be able to have at most 5 analyses sent in any 24 hours, one at a time. Analyses that were never
  sent to the AI service MUST NOT count; one whose delivery is unknown counts.
- **FR-011**: A result MUST be kept only if the CV that was analysed is still the current one; the file MUST NOT be sent after
  the CV was replaced or removed or the profile deleted.

**Skills and suggestions**

- **FR-012**: A suggestion MUST become a profile skill only when the student saves it.
- **FR-013**: A new successful analysis MUST replace the earlier suggestions. Replacing or removing the CV MUST delete them.
- **FR-014**: Skills MUST stay when the CV is replaced or removed.
- **FR-015**: A student MUST be able to add and remove skills by hand, with suggestions of known skills or their own value.
- **FR-016**: A profile MUST have at most 100 skills of 1 to 40 characters, unique regardless of letter case and spacing,
  in the order the student sees, without levels. Both the form and the server MUST check this.
- **FR-017**: Saving MUST be all-or-nothing and MUST be refused when based on an outdated view.
- **FR-018**: Changing skills MUST NOT conflict with an open profile form, and the reverse.
- **FR-019**: A skill that exists only in student data MUST NOT be offered to other accounts as a known skill.
- **FR-020**: Only the owner MUST be able to see or change their skills and suggestions, or start an analysis. Guests,
  employers, other students, and students without a profile MUST be refused.
- **FR-021**: Deleting an account or profile MUST delete its skills, suggestions and analysis records.
- **FR-022**: The profile page MUST no longer announce Skills as "Coming soon" and MUST NOT promise matching or employer access.
- **FR-023**: All actions, progress, results and errors MUST be usable by keyboard and announced to screen readers.

### Key Entities

- **Profile skill**: a skill the student confirmed or added, with its place in the list.
- **Skill suggestion**: a skill found in the current CV and not reviewed yet.
- **Analysis record**: when a student's analysis was started; enforces the limit and holds no CV content.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student gets from an uploaded readable CV to saved skills without typing any of them.
- **SC-002**: On a set of invented CVs in English, Russian and Kazakh, at least 80% of the skills listed in them are found
  and at least 90% of suggestions are skills in the CV.
- **SC-003**: 100% of unreadable files in the test set give the right message and change nothing.
- **SC-004**: In 100% of checked requests nothing but the CV file identifies the student.
- **SC-005**: In 100% of failed analyses and saves the profile's skills are unchanged.
- **SC-006**: 100% of access attempts by anyone but the owner are refused.
- **SC-007**: Every acceptance scenario above passes.

## Assumptions

- No `User Story 17/18` or QA sheets exist in the backlog on 2026-11-25; the scenarios above take their place.
- The file contains whatever the student put in it: name, contacts, photo. Nothing is removed before sending. The wording of
  the notice should be reviewed by a lawyer before the platform has real users.
- The owner provides the ScaleDown key in the server's `.env`; it never reaches the browser, the repository or the logs.
- Automated tests use a stand-in for the AI service. SC-002 is measured separately with the owner's key and invented CVs.
- The chosen model has one provider: while it is down, analysis is unavailable. The check of 2026-11-25 with invented PDFs is
  recorded in Clarifications.
- Employer access, matching, profile analysis, skill levels, onboarding steps and
  text recognition of our own are out of scope.
