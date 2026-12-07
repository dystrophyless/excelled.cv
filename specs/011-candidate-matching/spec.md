# Feature Specification: Recommended Candidates

**Feature Branch**: `011-candidate-matching`

**Created**: 2026-12-07

**Status**: Ready for tasks (design approved 2026-12-07; early spec review applied)

**Input**: User description: "Iteration 7, part 2 (US-23 Recommended Candidates): As an HR representative, I want to see
students whose skills and academic profiles match my opportunity so that I can find suitable candidates."

## Clarifications

### Session 2026-12-04 (iteration 7 planning, recorded in 010)

- Q: How is the match worked out for HR? → A: The same formula as 010 (Required 70 / Nice to have 20 / field 10, a
  missing skill group's points go to the other, threshold 25), computed per request. The student and the employer see
  the same number for the same pair.
- Q: What does HR see? → A: The full profile, the contacts and the CV of matching students.
- Q: Is the student told? Can they opt out? → A: The student is told that employers see their profile and can hide
  themselves. Visible by default.

### Session 2026-12-07

- Q: Is AI part of 011? → A: No, unless the specification finds a real need (owner). None was found: the percent and
  the skill split explain the match; 010's AI sentence is written to the student ("you", "your") and is not shown to HR.
- Q: Which contacts does HR see? → A: The contacts on the student's profile (phone, WhatsApp, Telegram, LinkedIn, GitHub,
  website) **and** the email the student signs in with, so every candidate can be reached. The student's notice says
  that the email is visible too.
- Q: How many candidates per opportunity? → A: All students at 25 % or more, best first, 20 at a time with "Show more".
- Q: For which opportunities? → A: Only open ones (published, not paused, closed or past the deadline). Drafts and paused
  opportunities show no candidates, so an employer cannot browse students without a public opportunity.

### Session 2026-12-07, after the early spec review and the design

- Q: An employer signs up without verification and can publish an opportunity with one common Required skill, which
  gives 90 % to most students; that allows collecting many profiles, emails and CVs. What do we do? → A: Deferred by the
  owner ("позже уточним"). 011 adds no verification or rate limit; the risk is recorded here and revisited before a
  public launch.
- Q: Students who registered before this feature were never told. When do they become visible? → A: Only after a
  one-time notice: on their next visit after sign-in they see what employers see, with "OK" and "Hide from
  employers"; either answer records that they saw it. Until then they are not candidates. New students are visible
  from the start because onboarding tells them before the profile is created.
- Design (approved 2026-12-07): on the opportunity page "Applicants" stays above "Candidates" — people who applied
  matter more than students who only match.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See the students who match my opportunity (Priority: P1)

An employer opens one of their open opportunities and sees the students who match it, ranked by match percent, with
enough on each row (name, studies, city, percent, required skills covered) to decide whom to open.

**Why this priority**: It is the core of US-23: the employer finds suitable candidates without searching.

**Independent Test**: With one open opportunity and invented students of different fit (one hidden, one who has not
seen the notice yet, one without saved skills, one at 24 %), the employer opens the opportunity's candidates: only
visible students with saved skills at 25 % or more are listed, highest percent first, each percent equal to what that
student sees for this opportunity in the catalogue and the details.

**Acceptance Scenarios**:

1. **Given** an open opportunity with skills and students who match it at 25 % or more, **When** the employer opens its
   candidates, **Then** they see up to 20 students ordered by percent, highest first, each with name, studies (degree,
   major, university, year of study or "Graduated"), city when given, the percent and "x of y required skills".
2. **Given** more than 20 matching students, **When** the employer chooses "Show more", **Then** the next 20 are added
   below and no student appears twice.
3. **Given** an opportunity with no matching student, **When** the employer opens its candidates, **Then** they see "No
   matching students yet" with a hint that candidates follow the skills listed on the opportunity and "Edit
   opportunity".
4. **Given** a draft or paused opportunity, **When** the employer looks at it, **Then** no candidates are shown and a note
   says candidates appear once the opportunity is open.
5. **Given** a closed opportunity (by the employer or past its deadline), **When** the employer looks at it, **Then** no
   candidates are shown and a note says candidates are shown only for open opportunities.
6. **Given** an open opportunity that lists no skills, **When** the employer opens its candidates, **Then** they see "Not
   enough data to match — add skills to this opportunity" with "Edit opportunity".
7. **Given** the candidates cannot be loaded, **When** the employer opens them, **Then** they see "Couldn't load
   candidates" with "Try again".

---

### User Story 2 - Open a candidate's full profile, contacts and CV (Priority: P1)

From the list the employer opens a candidate and sees the whole profile, how the candidate matches this opportunity, the
contacts (including the email) and the CV, so they can reach the student outside Novio.

**Why this priority**: The list alone does not let the employer act; the profile and the contacts complete US-23.

**Independent Test**: Open a matching student from the candidates of an open opportunity: the page shows their profile,
the same percent with the Required and Nice to have split, their contacts and email, and downloads their CV. The same
address opened by another employer, or after the student hides themselves, shows "This candidate is not available".

**Acceptance Scenarios**:

1. **Given** a candidate in the list, **When** the employer opens them, **Then** they see the name, studies (and GPA
   when given), city, About, projects with their links, languages, saved skills, the opportunity's title with the
   percent, and the Required and Nice to have skills split into "On the candidate's profile" and "Not on the
   candidate's profile" with counts, plus whether the opportunity's field is one the student is looking for.
2. **Given** the candidate page, **When** the employer looks for contacts, **Then** they see the email and every contact
   the student filled in (phone, WhatsApp, Telegram, LinkedIn, GitHub, website) as usable links; contacts the student
   left empty are not shown.
3. **Given** the student has a CV, **When** the employer chooses "Download CV", **Then** the student's current CV file
   downloads with its original name; **Given** no CV, **Then** "No CV uploaded" is shown instead.
4. **Given** the student is hidden, no longer matches at 25 %, or the opportunity is no longer open, **When** the employer
   opens the candidate page or the CV address, **Then** they see "This candidate is not available" (CV: nothing
   downloads), the same as for an address that never existed.
5. **Given** the employer opened a candidate from the list, **When** they go back, **Then** the list shows again at the
   same place, with the same students loaded.

---

### User Story 3 - Know that employers see me, and hide myself (Priority: P1)

A student is told on their profile that employers whose open opportunities they match see their profile, contacts,
email and CV, and can turn this off and on at any time.

**Why this priority**: The owner made visibility by default conditional on telling the student and letting them opt out;
US-1 and US-2 must not ship without it.

**Independent Test**: A visible matching student appears in an employer's candidates. The student turns visibility off:
on the employer's next load the student is gone from the list and their candidate page and CV are not available; the
student's own Matches and percents are unchanged. Turning it on brings them back.

**Acceptance Scenarios**:

1. **Given** a student with a profile, **When** they open their profile, **Then** they see that their profile is
   visible to employers, what employers see ("your profile, contacts, sign-in email and CV, when you match one of their
   open opportunities") and a control to hide it.
2. **Given** a student who created their profile after this feature and never changed the setting, **When** an
   employer's open opportunity matches them, **Then** they are listed (visible by default).
3. **Given** a visible student, **When** they hide their profile, **Then** the change is saved at once, the profile says
   "Hidden from employers", and from the employer's next request they are absent from every candidate list and their
   candidate page and CV are not available.
4. **Given** a hidden student, **When** they make their profile visible again, **Then** employers see them again from the
   next request.
5. **Given** a new student on the last onboarding step, **When** they look at it before creating their profile,
   **Then** one line tells them that matching employers will see their profile, contacts, email and CV, and that they
   can hide it on their profile.
6. **Given** a hidden student, **When** they use Matches, the catalogue or the details, **Then** their percents and
   matches are the same as when visible.
7. **Given** a student whose profile existed before this feature, **When** they next open any student page after
   sign-in, **Then** a notice says once what employers see, with "OK" and "Hide from employers"; until they choose one
   they are not a candidate anywhere. Closing the notice without choosing shows it again on the next visit.

### Edge Cases

- The employer closes or pauses the opportunity while its candidates are open: the next request (including "Show more"
  and opening a candidate) shows the closed / paused note or "This candidate is not available".
- A student removes skills, changes their fields or the employer edits the opportunity's skills: the percent and the
  list change on the next request; a student who drops below 25 % is no longer listed or available from it.
- A student who matches two open opportunities of the same employer appears in both lists, each with its own percent;
  the candidate page is always opened from one opportunity and shows the match for that one.
- Students tied on percent are ordered by the most recent edit of the student profile first (skill, CV and visibility
  changes do not count), then a fixed order, so "Show more" continues the same order.
- Data changes between two "Show more" requests: a student is never shown twice in one list; one whose percent moved
  may be skipped until the list is reloaded. A "Show more" that finds nothing more ends the list quietly.
- A student without saved skills, or without a finished profile, is never a candidate.
- The student deletes their CV or uploads a new one: the candidate page shows the current state on its next load.
- An employer without a company profile (onboarding not finished) cannot see candidates.
- A long name, university or About text, or many skills, must not break the list or the page.

## Requirements *(mandatory)*

### Functional Requirements

**Who is a candidate**

- **FR-001**: A student MUST be a candidate for an opportunity only when all hold: the student has a profile, at least
  one saved skill, is visible to employers, has been told (onboarding line or the one-time notice, FR-015a), and
  matches the opportunity at 25 % or more.
- **FR-002**: Candidates MUST be shown only for the employer's own opportunities that are open (published, not paused,
  not closed, not past the deadline) and list at least one skill.
- **FR-003**: The percent MUST be 010's formula (FR-004 of 010) for the same pair, so the student and the employer see
  the same number for the same profile, skills and opportunity.

**Candidates list (US1)**

- **FR-004**: The list MUST be ordered by percent, highest first; ties by the most recent profile edit, then a fixed
  order. It MUST load 20 candidates at a time with "Show more" while more remain, and never show a student twice.
- **FR-005**: Each row MUST show the student's name, studies (degree, major, university, year of study or "Graduated"),
  city when given, the percent with the shared three-bar signal and "x of y required skills" (or "No required skills
  listed · x of y nice to have" for an opportunity without Required skills).
- **FR-006**: The candidates MUST have distinct states: loading, candidates, no candidates, not enough data (no skills on
  the opportunity), not open (draft / paused / closed, with the note for each), error with "Try again".
- **FR-007**: Returning from a candidate page MUST restore the list with the candidates already loaded and the opened
  row in view.

**Candidate page (US2)**

- **FR-008**: The candidate page MUST show the profile the student filled in: name, studies, GPA when given, city, About,
  projects (title, description, link), languages with levels, saved skills, and the fields and position types they are
  looking for.
- **FR-009**: It MUST show the match for the opportunity it was opened from: the percent, the Required and Nice to have
  skills split into on / not on the candidate's profile with counts (also "0 of N"), in words and not by colour alone,
  and whether the opportunity's field is one the student looks for. It MUST explain the percent as based on the
  student's saved skills and fields, not a judgement of the student.
- **FR-010**: It MUST show the student's sign-in email and every filled-in profile contact (phone, WhatsApp, Telegram,
  LinkedIn, GitHub, website) as usable links, and nothing for empty ones.
- **FR-011**: It MUST offer the student's current CV for download with its original file name, or "No CV uploaded".
- **FR-012**: It MUST NOT show the student's profile analysis (008), CV skill suggestions (007), 010's AI sentences, the
  student's Matches, or any account data other than the email.

**Visibility (US3)**

- **FR-013**: Every student MUST have a visibility setting, visible by default, including students created before this
  feature (who still need the notice, FR-015a, before they are candidates).
- **FR-014**: The student's profile MUST state that employers whose open opportunities they match see their profile,
  contacts, sign-in email and CV, show the current setting, and let them change it in one action; the change is saved
  at once.
- **FR-015**: Onboarding MUST tell a new student the same in one line, with where to change it, on the step that
  creates the profile, before it is submitted.
- **FR-015a**: A student whose profile existed before this feature MUST see a one-time notice on their next visit after
  sign-in, with "OK" (stay visible) and "Hide from employers". Either choice records that they were told; dismissing
  without a choice does not. Until it is recorded they are not candidates. Changing visibility on the profile also
  records it. Once recorded the notice never shows again; new students never see it.
- **FR-016**: A hidden student MUST be absent from every candidate list and their candidate page and CV MUST NOT be
  available to employers from the next request after the change. Hiding is about employers only: it MUST NOT change
  the student's own matching nor 010's AI sentences. Pages or files an employer already saw or downloaded cannot be
  taken back.

**Access and privacy**

- **FR-017**: An employer MUST see a candidate's page and CV only through one of their own open opportunities that the
  student currently matches as a candidate (FR-001). Every other case (another employer's opportunity, a hidden or
  non-matching student, a closed opportunity, an unknown student) MUST give the same "not available" answer, so it
  reveals nothing about whether the student exists.
- **FR-018**: Students MUST NOT see other students as candidates, and employers MUST NOT reach students by any other
  path (no search, no cross-opportunity candidates view — constitution, `design-system/ia.md`).
- **FR-019**: Candidate lists, pages and CVs MUST NOT be stored or cached on the server, and every answer (errors
  included) MUST tell browsers and proxies not to store it, so hiding, skill changes and closing apply on the next
  request. In the employer's browser loaded candidates live only in memory for the signed-in account and are dropped
  on sign-out, on account switch, and when the opportunity or the candidate stops being available. Views are not
  recorded; the server's ordinary access log keeps request paths only.
- **FR-020**: This feature MUST make no AI call and send no candidate data to an outside service. Contact links open
  only when the employer clicks them and do not pass the candidate page address on.

### Key Entities

- **Visibility setting**: per student; visible or hidden; default visible; when last changed; when the student was
  told (null for students from before this feature until they answer the notice).
- **Candidate**: derived, not stored — a student who is a candidate for one open opportunity (FR-001), with the 010
  match (percent, Required / Nice to have split, field match).
- **Candidate profile**: the student's profile, saved skills, contacts, sign-in email and current CV, as seen by the
  employer through one opportunity.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 100 % of tests on unchanged data, every student in a candidate list sees the same percent for that
  opportunity in the catalogue and the details, and in Matches when the opportunity is in their current top ten.
- **SC-002**: In 100 % of tests, hidden students, students not yet told (FR-015a), students without saved skills,
  students at 24 % and below, and every
  candidate of a draft, paused, closed or past-deadline opportunity are absent from candidate lists and not available as
  candidate pages or CVs.
- **SC-003**: In 100 % of access tests, another employer, a student and an anonymous visitor cannot read a candidate
  list, page or CV, and the "not available" answer is the same for unknown, hidden and non-matching students.
- **SC-004**: With 500 invented eligible students and an opportunity with 6 skills, the first page of candidates and a
  candidate page load in under 300 ms at the 95th percentile on the development machine.
- **SC-005**: On a fixed invented set of 10 opportunities (with tasks) and realistic student profiles (About,
  projects), with the best-fit student for each opportunity written down by a reviewer before the run, that student is
  in the first three rows for at least 8 of the 10 opportunities.
- **SC-006**: From their profile page a student hides themselves in one action, the setting visible without scrolling on
  desktop; after hiding they are absent from the employer's next load in 100 % of tests.

## Assumptions

- Matching, the threshold and the weights are 010's and change only there.
- "Academic profile" in US-23 is the education part of the student profile (003); "skills" are the saved skills (007).
- The employer reaches the student outside Novio (email, phone, messengers); there are no applications, statuses,
  shortlists, notes or messages in this feature (applications pipeline is a later feature, `design-system/ia.md`).
- The student is not notified when an employer views them, and views are not recorded.
- No filters or search inside the candidates list; no candidate counts on the vacancies list. The opportunity page shows
  the top three candidates and the count, for open opportunities only, below Applicants (approved design).
- Employer verification and limits against collecting student data are not in 011 (owner, 2026-12-07; see
  Clarifications).
- A student's CV is the single current CV from 006.
- Test data is realistic and invented: opportunities with tasks and requirements, student profiles with About,
  projects and education — no one-line records.
