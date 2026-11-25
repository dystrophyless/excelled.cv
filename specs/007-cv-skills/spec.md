# Feature Specification: CV Skills

**Feature Branch**: `007-cv-skills`

**Created**: 2026-11-25

**Status**: Draft

**Input**: User description: "007 CV skills: extract skills from the CV and let the student review them (US-17, US-18)."

## Clarifications

### Session 2026-11-25

Decided by the owner:

- Q: How are skills found? → A: By an AI model through OpenRouter.
- Q: Which model? → A: `scaledown/extract`, an extraction model that returns passages of the given text.

Proposed to the owner; no objection was raised, confirmed when this spec is approved:

- Q: When does analysis run? → A: When the student asks for it, never automatically after an upload.
- Q: Scans and protected files? → A: No text recognition from images. The student is told the reason; the CV stays.
- Q: Replacing or removing the CV? → A: Confirmed skills stay; suggestions not reviewed yet are deleted.
- Q: Where do skills live? → A: A Skills section on the profile page, and one page `/app/profile/skills` for review and
  editing, separate from the profile form.
- Q: Can skills be added by hand? → A: Yes, also without a CV; at most 30 skills of at most 40 characters, no levels.

Proposed because AI was chosen; awaiting the owner:

- Q: What may leave the platform? → A: Only the CV's text, never the file, after the student's full name, email
  addresses, phone numbers and web addresses are removed as far as they can be recognised. Only AI providers that do
  not keep the data and do not train on it. The student agrees before every analysis.
- Q: How is cost limited? → A: 5 analyses per student in 24 hours, one at a time; the owner also sets a spending limit on
  the OpenRouter key.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Find skills in the CV (Priority: P1)

A student with an uploaded CV asks the platform to find the skills in it and sees suggestions to review.

**Why this priority**: It saves the student from typing skills, and everything in review depends on it.

**Independent Test**: Upload a readable CV, agree to the analysis, see suggestions, and check that the profile still has
no new skills. Repeat with an unreadable CV and with the AI service unavailable.

**Acceptance Scenarios**:

1. **Given** a student with a readable CV, **When** they choose to find skills, **Then** they are told that the CV's text
   goes to an external AI service and what is removed from it first, and can agree or cancel.
2. **Given** that notice, **When** they cancel, **Then** nothing is sent and nothing changes.
3. **Given** that notice, **When** they agree, **Then** progress is shown and then the skills found, without duplicates,
   ready for review; none of them is in the profile yet.
4. **Given** no CV, **When** the student views their skills, **Then** analysis is not offered, and uploading a CV or adding
   skills by hand is.
5. **Given** a CV in which no skills are found, **When** analysis ends, **Then** the student is told so and can add skills
   by hand; this is not shown as an error.
6. **Given** a CV that is a scan, is password-protected, is damaged or has too much content, **When** analysis is tried,
   **Then** the specific reason and next step are shown, nothing is sent, and the CV and skills are unchanged.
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

- A PDF that opens without a password but restricts printing or editing is analysed normally.
- A CV in English, Russian or Kazakh is analysed; well-known technology names are suggested in their usual form.
- Text in the CV that tries to instruct the AI affects nothing but the suggestions; it cannot cause any other action.
- A skill the AI names without support in the CV's text is not suggested.
- Spoken languages are not suggested as skills: the profile has a Languages section.
- More than 30 skills are found, or too few places are left: the student chooses which to keep and sees the limit.
- The analysis is started twice, or in two tabs: one analysis runs, and it counts once.
- The daily limit is reached: the student is told when analysis is available again; adding by hand still works.
- The AI service is not configured or out of funds: analysis says it is unavailable, without technical details.
- The page is closed during analysis: a finished result waits for review; an unfinished one leaves no trace.
- Skills cannot be loaded: the rest of the profile is usable, with a retry, without claiming there are none.
- The session ends: the student is led to sign in; saved data is unchanged.

## Requirements *(mandatory)*

### Functional Requirements

**Analysis**

- **FR-001**: A signed-in student with a profile and a CV MUST be able to start an analysis; it MUST NOT start by itself.
- **FR-002**: Before every analysis the student MUST be told what is sent and to what kind of service, and MUST agree.
- **FR-003**: Only the CV's text MAY be sent. The student's full name as in the profile, and email addresses, phone numbers
  and web addresses recognised in the text MUST be removed first. The file, its name and account data MUST NOT be sent.
- **FR-004**: Text MUST be sent only to providers that neither retain nor train on it. If none is available, the
  analysis MUST fail rather than use another.
- **FR-005**: The CV's text and the AI's raw answer MUST NOT be stored or logged.
- **FR-006**: Reading MUST be bounded in time, memory and text length, so that a malicious file cannot harm the service.
- **FR-007**: Suggestions MUST be 1 to 40 characters, unique regardless of letter case and spacing, supported by the CV's
  text, not already in the profile, and at most 50. Names of skills the platform knows MUST be used in their known form.
- **FR-008**: Each unreadable case (no text, password, damaged, too much content) MUST have its own message and MUST send nothing.
- **FR-009**: An analysis MUST end within 60 seconds, as a success or an error; a failed one MUST change nothing.
- **FR-010**: A student MUST be able to start at most 5 analyses in any 24 hours, one at a time. Analyses that were never
  sent to the AI service MUST NOT count.
- **FR-011**: A result MUST be kept only if the CV that was analysed is still the current one.

**Skills and suggestions**

- **FR-012**: A suggestion MUST become a profile skill only when the student saves it.
- **FR-013**: A new successful analysis MUST replace the earlier suggestions. Replacing or removing the CV MUST delete them.
- **FR-014**: Skills MUST stay when the CV is replaced or removed.
- **FR-015**: A student MUST be able to add and remove skills by hand, with suggestions of known skills or their own value.
- **FR-016**: A profile MUST have at most 30 skills of 1 to 40 characters, unique regardless of letter case and spacing,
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
- **SC-003**: 100% of unreadable files in the test set give the right reason and send nothing.
- **SC-004**: No full name, email address, phone number or web address from the invented CVs is found in the text sent.
- **SC-005**: In 100% of failed analyses and saves the profile's skills are unchanged.
- **SC-006**: 100% of access attempts by anyone but the owner are refused.
- **SC-007**: Every acceptance scenario above passes.

## Assumptions

- No `User Story 17/18` or QA sheets exist in the backlog on 2026-11-25; the scenarios above take their place.
- Removing personal data is best effort: a CV is free text, and details such as employers or universities remain. The
  notice to the student says so.
- The owner provides the OpenRouter key in the server's `.env`; it never reaches the browser, the repository or the logs.
- Automated tests use a stand-in for the AI service. SC-002 is measured separately with the owner's key and invented CVs.
- The chosen model has one provider and no published list of languages: while the provider is down, analysis is
  unavailable, and quality in Russian and Kazakh is checked on invented CVs before the plan is approved.
- Employer access, matching, profile analysis, skill levels, onboarding steps and text recognition from images are out of scope.
