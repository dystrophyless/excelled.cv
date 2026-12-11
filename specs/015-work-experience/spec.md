# Feature Specification: Work experience in the student profile

**Feature Branch**: `015-work-experience`

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "Work experience section in the student profile. Today the profile has only projects. The
'AI Writing Coach' backlog item is the existing Profile Analysis (008): it must see the new section. The analysis prompt
currently forbids asking about work experience (e37eecb); revisit it: experience becomes part of the profile, but a
student without experience must never be penalised for it or pushed towards it."

## Clarifications

### Session 2026-12-10

- Q: Which fields does an experience entry have? → A: Role, organisation, kind (job / internship / part-time job /
  volunteering / freelance), start month and year, end month and year or "present", description up to 1500
  characters. Up to 10 entries.
- Q: How are entries ordered? → A: Automatically by dates, as on a CV: current entries first, then by end date, newest
  first. The student never sorts them by hand.
- Q: Is experience part of student onboarding? → A: No. Onboarding is unchanged; the section lives on My profile and in
  profile editing, like projects, languages and contacts.
- Q: Which AI features see experience? → A: Profile Analysis (008), career recommendations (013) and the match reasons
  of opportunity matching and candidate matching (010/011). Spec review found that 011 shows employers no AI reason
  (by design, the 010 reason is the student's private text), so only the 010 student reasons change; 011 is unchanged.

## Context

Novio's student profile has studies, skills, About and projects. Work a student did for an employer (an internship, a
part-time job, volunteering, freelance work) can today only be squeezed into a project or into About, and employers
cannot see it as experience. This feature adds a separate "Work experience" section. It is optional and many students
will leave it empty: Novio is for students and graduates looking for their first internship or junior job, so an empty
section is a normal state, never a weakness.

The AI features already read projects as evidence of what a student can do. They will read experience the same way.
Profile Analysis (008) is Novio's writing coach: it will also coach the wording of experience descriptions. Its current
rule "never require or request work experience" stays in spirit: Novio still never asks a student to get experience,
never treats its absence as a gap, and weighs coursework and personal projects equally with paid work.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - A student adds their work experience to the profile (Priority: P1)

A third-year student did a summer internship as a QA intern at a software company and works part-time as a tutor. On
My profile they see a "Work experience" section that invites them to add it if they have any. In profile editing they
add two entries: "QA intern, Brightline Soft, internship, June 2026 – August 2026" with a short description, and "Math tutor,
self-employed, part-time job, September 2025 – present". After saving, My profile shows the tutoring entry first (it is
current) and the internship second, each with role, organisation, kind, period and description.

**Why this priority**: Nothing else in this feature works without stored experience. It is useful on its own: the
student's profile finally holds their experience in a form readers recognise.

**Independent Test**: Add, edit and remove entries in profile editing, save, and check My profile, including the empty
section and the order.

**Acceptance Scenarios**:

1. **Given** a student with no experience entries, **When** they open My profile, **Then** the "Work experience"
   section shows a short, neutral empty state with a way to add experience; nothing on the page suggests the profile is
   incomplete or weaker without it.
2. **Given** a student in profile editing, **When** they add an entry with role, organisation, kind, start month and
   year, end month and year (or "present") and an optional description, and save, **Then** My profile shows the entry
   with its period written out (for example "Jun 2026 – Aug 2026" or "Sep 2025 – present").
3. **Given** several entries, **When** the profile is shown anywhere, **Then** entries marked "present" come first,
   then the others by end date, newest first; entries with the same end keep a stable order (by start date, newest
   first, then the order they had in the list as last saved).
4. **Given** an entry whose end is before its start, or whose start or end is in the future, or without a role,
   organisation, kind or start, **When** the student tries to save, **Then** saving is refused with a message next to
   the field at fault, and nothing else in the profile is lost.
5. **Given** a student with 10 entries, **When** they look for a way to add another, **Then** none is offered and the
   limit is explained.
6. **Given** a student who removes an entry and saves, **When** they reopen My profile, **Then** the entry is gone.
7. **Given** a student who never touches the section, **When** they edit any other part of the profile, **Then**
   saving works exactly as before.

---

### User Story 2 - An employer sees a candidate's or applicant's experience (Priority: P1)

An employer opens the profile of a matched candidate (011) or of an applicant to their vacancy (012). Below the study
facts they see the candidate's work experience in the same order and format as on the student's My profile. A candidate
without experience shows no empty experience block to the employer at all.

**Why this priority**: Experience matters most to the person deciding whom to invite. Without this the section would
help only the AI.

**Independent Test**: As an employer, open a candidate with experience and one without, from Candidates and from
Applicants.

**Acceptance Scenarios**:

1. **Given** a visible student with two entries, **When** a matching employer opens their candidate profile, **Then**
   both entries are shown with role, organisation, kind, period and description, current first.
2. **Given** a student with no entries, **When** an employer opens their profile, **Then** no experience section and no
   "no experience" wording appears.
3. **Given** a student with experience who applied to a vacancy, **When** that vacancy's employer opens the applicant,
   **Then** the experience is shown next to the projects, under the existing 012 rules (an active applicant is shown
   even if hidden from Candidates; a withdrawn application shows neither projects nor experience).
4. **Given** a student the employer cannot open today (hidden from Candidates and not an applicant, not matching, or a
   vacancy of another company), **When** the employer tries to reach the profile, **Then** they get the same refusal
   as today and see no experience.

---

### User Story 3 - Profile Analysis coaches the wording of experience (Priority: P2)

A student with an internship entry whose description says "Tested the app" runs Profile Analysis. The analysis reads
experience together with projects and studies. It may suggest a clearer wording for that description or ask what was
tested and what the student personally did, through the same guided steps it already uses for project descriptions,
and the accepted wording lands in that experience description. A student without experience gets an analysis that
never mentions missing experience, never suggests getting a job or internship and never rates them lower for it.

**Why this priority**: This is the "AI Writing Coach" of the backlog. It builds on stored experience (Story 1) and is
where the AI part of the feature brings the most value.

**Independent Test**: Run the analysis live on invented profiles with and without experience and read the outputs
against the acceptance scenarios.

**Acceptance Scenarios**:

1. **Given** a profile with experience, **When** the analysis runs, **Then** its field notes and strengths may draw on
   experience as evidence of practical work, alongside projects, and its recommendations may target an experience
   description (rewrite, prepend or a localized edit, as for project descriptions).
2. **Given** a recommendation with guided questions about an experience entry, **When** the student answers, **Then**
   the dialog gives the new wording to copy and "Edit work experience" opens profile editing at Work experience, as
   the existing flow does for projects; the student pastes and saves it themself. Nothing is written automatically.
3. **Given** a profile with no experience, **When** the analysis runs, **Then** no field note, strength,
   recommendation, question or About suggestion mentions the absence of work experience, asks the student to get
   experience, or treats projects and coursework as weaker evidence than paid work.
4. **Given** an experience entry whose organisation name is vague (for example "a small company"), **When** the
   analysis runs, **Then** it may suggest describing what the organisation does, but never asks the student to reveal a
   confidential employer or client.
5. **Given** an entry that duplicates a project (the student described the same work in both), **When** the analysis
   runs, **Then** it treats them as one piece of work and does not invent a conflict or count it twice.
6. **Given** a saved analysis made before the student added experience, **When** they add an entry, **Then** the
   analysis is shown as out of date, as after any other profile change.

---

### User Story 4 - Career recommendations and match reasons cite experience (Priority: P3)

A student who worked as a part-time sales assistant gets career recommendations (013) and their own match reasons for openings
(010) that may cite that experience as something they did, the same way projects are cited
today.

**Why this priority**: These features already work without experience; experience makes their evidence richer but is
not needed for them to be useful.

**Independent Test**: Run career recommendations and match reasons live on invented profiles with experience and check
that experience is cited where relevant and never invented where absent.

**Acceptance Scenarios**:

1. **Given** a student with relevant experience, **When** career recommendations are made, **Then** a direction may
   list that experience as evidence of something the student did, with its role and organisation recognisable.
2. **Given** a student with relevant experience, **When** the student's match reasons for openings (010) are
   written, **Then** they may cite that experience, as they cite projects.
3. **Given** a student without experience, **When** any of these run, **Then** no output mentions missing experience.
4. **Given** a saved career result or match reason made before the student changed their experience, **When** the
   experience changes, **Then** the result is treated as out of date by the same rules as a project change.

---

### Edge Cases

- A student who has never had a job: the section stays empty, everywhere it appears on their own pages it reads as
  optional, employers see nothing, and every AI output is as before.
- An entry still ongoing ("present") alongside a finished one with a later start: the ongoing one is first.
- Two current entries: both first, the one that started later on top.
- Start and end in the same month: allowed (a one-month internship).
- An entry that started this month and is current: allowed.
- A description with line breaks or bullet lines: kept as written and shown with its line breaks, like project
  descriptions.
- An organisation that is the student themself (freelance, self-employed): allowed as free text.
- Personal data typed into a description (phone, email, the student's own name): masked before any AI call, as in
  project descriptions today.
- The student edits the profile in two tabs: the existing conflict protection of profile saving covers experience too;
  one save wins and the other is told to reload.
- An existing saved analysis, career result or match reason of a student who adds no experience: it does not become out
  of date only because the feature shipped.
- An analysis recommendation that targets an experience entry the student has since removed or rewritten: the
  analysis is out of date and its guided questions are refused, as for a removed or rewritten project today.
- A student whose only entry towards readiness is removed: the analysis is no longer shown (existing readiness rule
  wins over "out of date").

## Requirements *(mandatory)*

### Functional Requirements

**Data and editing**

- **FR-001**: A student profile MUST hold 0 to 10 work experience entries. Each entry has: role (required, 2–80
  characters), organisation (required, 2–120 characters), kind (required: job, internship, part-time job,
  volunteering, freelance), start month and year (required), end month and year or "present" (one of the two
  required; "present" is stated explicitly), description (optional, up to 1500 characters).
- **FR-002**: An entry's start MUST NOT be later than its end, and neither MUST be later than the current month.
  Leading and trailing spaces MUST be trimmed; a role or organisation that is empty after trimming is refused; an empty
  description is stored as no description.
- **FR-003**: Entries MUST always be shown and handed to every consumer in one order: "present" entries first, then by
  end date newest first; ties by start date newest first, then by the order in the list as last saved. Students do not reorder entries
  by hand.
- **FR-004**: Students MUST be able to add, edit and remove entries in profile editing, saved together with the rest of
  the profile, under the same conflict protection and the same error reporting per field as other profile sections.
- **FR-005**: Student onboarding MUST NOT change.
- **FR-006**: My profile MUST show a "Work experience" section: the entries, or when there are none, a short neutral
  invitation to add experience if the student has any. The empty state MUST NOT count against any profile completeness
  shown to the student, and MUST NOT imply that experience is expected.

**Employers**

- **FR-007**: An employer MUST see a student's experience wherever and whenever they can see that student's projects
  today (candidate detail in Candidates, applicant detail in Applicants), in the order of FR-003, and nowhere else.
  The existing access rules of each place apply unchanged (they differ: Candidates needs visibility and a match,
  Applicants needs an active application to the employer's vacancy).
- **FR-008**: When a student has no entries, employer views MUST show no experience section.

**Profile Analysis (008)**

- **FR-009**: The analysis MUST receive the student's experience entries (role, organisation, kind, period,
  description) with the same masking of personal data as projects, and MUST treat experience as one more source of
  evidence of practical work, equal in weight to projects, coursework and other work.
- **FR-009a**: A work experience entry MUST count like a project towards what the analysis needs before it can run
  (today: at least one project), so a student with an internship and no side projects can use it.
- **FR-010**: The analysis rules MUST keep, in a form that fits a profile with an experience section: never require,
  request or recommend getting work experience, a commercial role or a job title; never present missing experience as
  a gap, a limitation or lower evidence; never ask for the identity of a confidential employer or client.
- **FR-011**: Field notes, strengths, recommendations and About suggestions MAY draw on experience. Recommendations and
  guided questions MAY target an experience description (never its role or organisation) with the same edit kinds and
  the same copy-then-edit flow as project descriptions; the student's own save in profile editing is the only write.
- **FR-012**: Adding, changing or removing experience MUST mark a saved analysis out of date (unless the profile no
  longer meets readiness, then the analysis is not shown, as today). Freshness is judged on the masked analysis input,
  as for every other section today. For a student with no experience, the user data sent to the analysis and its
  fingerprint MUST stay identical, so shipping the feature alone MUST NOT mark a saved analysis out of date.

**Career recommendations (013) and match reasons (010)**

- **FR-013**: Career recommendations MUST receive experience as records of work the student did, and MAY cite an entry
  as "did" evidence; they MUST NOT mention missing experience.
- **FR-014**: The student's match reasons for openings (010) MUST receive experience as student records, as they
  receive projects, and MAY cite them; they MUST NOT mention missing experience. Match scores that do not use the AI
  MUST NOT change. Candidate matching (011) shows employers no AI reason today and stays so: the student's private 010
  reason is never shown to employers.
- **FR-015**: Changes to experience MUST make saved career results and match reasons out of date by the same rules as a
  change to projects. For a student with no experience, shipping the feature alone MUST NOT make them out of date.

**AI quality process**

- **FR-016**: Every change to an AI prompt or schema in this feature MUST be preceded by an adversarial critique round
  and verified live on invented profiles (with and without experience, IT and non-IT) before it is accepted; no real
  profile data is used.

**Release**

- **FR-017**: The release MUST add the new storage without changing existing data, and MUST document the rollout order
  and a rollback in the changelog.

### Key Entities

- **Work experience entry**: One piece of work a student did for an organisation. Belongs to one student profile
  (removed with it). Role, organisation, kind, start month and year, end month and year or "present", optional
  description. A profile has 0–10 entries; their order is derived from the dates (FR-003).
- **Experience kind**: Fixed list: job, internship, part-time job, volunteering, freelance. Shown by its name.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student can add one experience entry with a description and see it on My profile in under 2 minutes.
- **SC-002**: On a live run of Profile Analysis over invented profiles (at least 4 with experience and 4 without,
  covering IT and non-IT students), 100% of outputs for profiles without experience contain no request for, criticism
  of, or reference to missing experience, and at least half of the profiles whose experience descriptions are vague get
  a grounded recommendation on an experience description.
- **SC-003**: On the same kind of live run (at least 3 profiles with relevant experience, one non-IT, and 2 without),
  career recommendations cite the experience in at least one direction for at least 2 of the 3, and the match reasons
  cite it for at least 2 of the 3 profiles' relevant openings; no output cites experience a profile does not have or
  mentions missing experience. An invalid or empty AI answer counts as a failure, not as a skip.
- **SC-004**: 100% of existing profiles keep their data and work as before after the release; no saved analysis,
  career result or match reason of a student without experience becomes out of date because of the release.
- **SC-005**: Employers see the same experience entries, in the same order, as the student sees on My profile, in
  every place they can see the student's projects.

## Assumptions

- Experience is the student's own claim; Novio does not verify employers or dates.
- Month and year are precise enough for periods; no days.
- The organisation is free text; there is no company catalogue and no link to Novio company profiles.
- No link field on an entry (projects keep the link field; work is often not public).
- Experience does not take part in profile skill extraction (007) or in the uploaded CV (006); the CV stays a file the
  student uploads.
- Non-AI matching scores (010/011) do not use experience in this feature.
- AI prompts and schemas are changed by the designated prompt engineer (Sol), with a prompt critique before each round;
  every paid AI call is approved by the owner beforehand with the number of calls and an estimated cost.
- The UI follows the design system and gets its own ui-spec and prototype approved by the owner before implementation.
