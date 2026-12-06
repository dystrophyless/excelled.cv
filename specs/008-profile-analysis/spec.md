# Feature Specification: Profile Analysis

**Feature Branch**: `008-profile-analysis`

**Created**: 2026-11-29

**Status**: Approved (design 2026-11-30)

**Input**: User description: "008 Profile analysis: an AI analysis of the student's academic profile and confirmed skills that
shows strengths and areas for improvement (US-19)."

## Clarifications

### Session 2026-11-29

Decided by the owner:

- Q: How is the analysis made? → A: By AI, not by fixed rules.
- Q: Which AI? → A: ScaleDown, with the key already used for CV skills (007). Its tool-call model writes the analysis in a
  fixed structure. (Superseded for profile analysis on 2026-12-01; see research R15. Its Decisions model for scores was dropped on 2026-11-30.)
- Q: When does it run? → A: When the student asks for it. The result is kept. After the profile or the skills change, it is
  shown as out of date and the student can update it. A daily limit applies, as for CV skills.

- Q: What is sent? → A: Studies (university, degree, major, year of study or graduated, GPA), the fields and position types
  the student is looking for, confirmed skills, project titles and descriptions, spoken languages with levels, the About
  text, and the skills that published opportunities in the student's fields ask for most often. Never sent: name, contacts,
  links, city, the CV, account data, or anything about employers. The About text is sent as the student wrote it, except
  contacts and links inside it, which are replaced (review session below).
- Q: Which scores? → A: Superseded on 2026-11-30: no scores (see below).
- Q: The limit? → A: 5 analyses per student in 24 hours, one at a time, counted apart from CV skills.
- Q: Where is it shown? → A: Superseded on 2026-11-30: its own page, reached by a button beside Edit profile.
- Q: What makes the data complete enough? → A: A student profile (its study fields are required) and at least 5 confirmed
  skills. A confirmed skill is one saved in the profile's Skills section (007); suggestions not reviewed yet do not count.

Check on 2026-11-29 (6 invented profiles, not a proof for real ones): every analysis came back in the requested structure
in 2.5 to 4 s; no strength was invented and no missing skill was one the student had; vague project and About texts were
named as weak; text in a project that told the AI to give a perfect score was ignored and reported as unprofessional.
Readiness scores took 0.3 s and ranked the profiles sensibly (71, 65, 58, 58, 47). Weak points to handle in the prompt: a
profile gap once labelled as a skill, A2 English once called a strength, and blunt wording about a low GPA.

### Session 2026-11-30 (design, after a critique by a second model)

Decided by the owner:

- Q: How is readiness per field shown? → A: As evidence, not a grade: for each field looked for, one line of what the profile
  already shows and one line of what it does not show yet, in plain words (each at most 80 characters, either may be absent;
  both absent → "Not enough information."; superseded by the manual-check session below). No number, no stages; the Decisions call is dropped.
- Q: How much text? → A: Only text that changes what the student does. No summary, no AI caveat line (the label "AI feedback
  on your profile" is the only AI marker), no date on screen, no source labels.
- Q: What is a finding? → A: An area to improve is a step with a target: a profile section to edit (About, projects,
  languages, studies, fields) or a skill to review in Skills. A step without a target is not shown. Strengths are what
  already works. The server drops duplicates and skills the student already lists; 1 to 5 of each are enough, nothing is padded.
- Q: A wrong suggestion? → A: The student can hide a step; it stays hidden for that analysis and costs no run.
- Q: Adding a skill from a step? → A: It opens Skills with the skill filled in but not saved; saving keeps waiting CV
  suggestions and returns to the analysis at that step. Editing a profile section returns there the same way.
- Q: Should the student have to press "Analyze profile" on the page? → A: No for the first analysis: it starts when the
  student opens the page from the entry on My profile. An out-of-date analysis is
  updated with the Update button only, so several edits in a row do not use up the limit.
- Q: Consent notice? → A: None. (A notice beside every sending action was designed in rounds 4–9; the owner removed it.)

The design rationale is in [ux-rationale.md](./ux-rationale.md); screens and copy rules in [ui-spec.md](./ui-spec.md).

### Session 2026-11-30 (review of spec, plan and tasks)

- Q: The student may write an email, phone number or link inside About or a project. Is it sent? → A: No. Before sending,
  email addresses, phone numbers, links and @handles inside the student's texts are replaced with `[email]`, `[phone]`,
  `[link]`; the rest of the text is sent as written.
- Q: After filtering, only strengths or only steps are left. → A: The analysis fails ("Analysis failed." with Try again): a
  result needs at least one strength and at least one step.

### Session 2026-12-01 (owner's second manual check)

- Q: The feedback is raw: plus lines just list the stack, steps are generic ("learn Kubernetes, Terraform, GraphQL,
  Next.js"), a minus line contradicts a strength, and nothing teaches how to present the work. → A: Rewrite the AI
  instructions after the owner's requirements (achievement-based writing, XYZ, result first, technical specificity,
  ownership, evidence, relevance): each step has a priority, the evidence it is based on (a quote from the profile), the
  issue, why it matters for the student's fields, a concrete action and, where it helps, an example rewrite in the
  student's language. Skills are suggested only when tied to the student's fields and existing stack; missing evidence,
  missing skill and weak presentation are told apart; a line never contradicts another. The step layout changes to show
  this (ui-spec revision 14, owner's approval).
- Q: Text limits? → A: Project description up to 1500 characters, About up to 2000; line breaks are kept and shown.
- Q: Advice is cut mid-sentence. → A: Raise the analysis text limits: note line 120, step title 80, evidence/issue/reason
  220, action 260, example 360 characters (owner, 2026-12-01); these replace the limits in FR-009.

### Session 2026-11-30 (owner's manual check)

- Q: A profile with skills but no project gives the AI almost nothing to say. → A: An analysis needs at least 5 confirmed
  skills **and at least one project**; otherwise the page says what is missing with a way to add it.
- Q: A field line reads "Not enough information." → A: Never a dead end: an empty field shows a short hint of what to add
  and a button to the projects section (wording after a design review: it claims nothing about the profile). Field lines and other AI lines that are a little too long are shortened at a word,
  not dropped, and a field is matched whatever its letter case.

### Session 2026-12-04 (owner: production on OpenRouter, AI questions)

These answers supersede earlier ones where they differ (provider, deadline, sent data, result shape, coaching scope).

- Q: Which analysis ships? → A: The advisor analysis built on the local comparison page (quotes from the profile, steps
  with priority, templates as parts, suggested rewrites, AI questions) becomes the analysis, run through the existing
  analysis lifecycle (one saved analysis, 5 per 24 h, out of date, hide). The model picker, the local comparison history
  and the NeuralDeep/ScaleDown analysis path are removed.
- Q: Which model? One: `deepseek/deepseek-v4.1-flash-1017` through OpenRouter. Owner decision 2026-12-05 after Sail Research returned 429 (`ttft_deadline_guard`): OpenRouter tries only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR and data collection denied.
  This endpoint allowlist is not a US-only residency guarantee.
- Q: Deadline? → A: DeepSeek took 75–291 s in local runs. An analysis ends within 330 seconds; a "Get wording" request
  within 120 seconds. At most 8 analyses run at once per server.
- Q: AI questions in 008? → A: Yes (ui-spec S3 revision 16): the student answers the AI's questions one at a time
  (ready-made options, "I didn't measure this", own text) and gets suggested wording. Coaching beyond this stays in 009.
- Q: Limit for "Get wording"? → A: 20 per student in any 24 hours, counted apart from analyses; a failed request does not
  count, and reusing a result for identical answers sends nothing. When none are left, the dialog says so as soon as it
  opens, with when it is possible again.
- Q: AI questions on an out-of-date analysis? → A: No; the student updates the analysis first. No copy of the profile is
  stored for this.
- Q: A step without a profile section? → A: Shown, with "Edit profile".
- Q: Earlier saved analyses in the old format? → A: Deleted by the upgrade (0.9.0 is unreleased); run records and limits
  are kept.
- Q: Prompt and schemas? → A: Kept in the repository under `src/`, loaded at startup.
- Q: Skill steps? → A: Kept: the AI names the skill in its own answer field, the step opens Skills with it filled in but
  not saved (FR-020); a step for a skill the student already lists is dropped.
- Q: Quotes? → A: A step about existing text quotes it verbatim; a step about an empty section (e.g. no About) has no quote.
  Steps are ordered by the AI's priority.
- Q: Capacity for wording requests? → A: Separate from analyses: at most 8 wording requests at once per server.
- Q: What does the server guarantee about wording? → A: Structure only: the original text matches the current profile and
  evidence pointers are valid. Semantic grounding (ranges kept, nothing invented) is set by the instructions and measured
  live (SC-008); no content filters.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See the analysis (Priority: P1)

A student with a complete profile and confirmed skills asks for an analysis and sees their strengths and what to improve.

**Why this priority**: It is the story itself: without it the student learns nothing about their profile.

**Independent Test**: With a complete profile and 5 or more skills, start an analysis, see the result, reload, and see the
same result without a new analysis. Repeat with the AI service unavailable.

**Acceptance Scenarios**:

1. **Given** a student with complete data and no analysis, **When** they open the analysis from its entry on My profile,
   **Then** it starts at once.
2. **Given** that student, **When** they do not open it, or reach the page another way, **Then** nothing is sent until they
   choose Analyze profile.
3. **Given** complete data, **When** the student starts an analysis, **Then** progress is shown and then, under the label
   "AI feedback on your profile", what the profile shows and lacks for each field looked for, the first open profile step
   in "Start here" when available, the other steps (profile edits before skill cards), and what already works. Skill cards
   are not eligible for "Start here" (owner, 2026-12-05).
4. **Given** a finished analysis, **When** the student reloads or returns later, **Then** the same analysis is shown and
   nothing is sent again.
5. **Given** a step, **When** the student follows it, **Then** they reach the profile section to edit, or Skills with the
   skill filled in but not saved; after saving they return to the analysis at that step, which shows as done.
6. **Given** a step the student thinks is wrong, **When** they hide it, **Then** it is no longer shown for this analysis, it
   can be shown again, and no run is used.
7. **Given** complete data, **When** the analysis fails or takes too long, **Then** an error with retry is shown and an
   earlier analysis, if any, stays.

---

### User Story 2 - Keep the analysis current (Priority: P1)

After the student changes their studies or skills, the analysis says it is out of date and can be updated.

**Why this priority**: An analysis of old data misleads; US-19 requires it to follow the profile.

**Independent Test**: With an analysis, change the major, see "out of date", update, and see a new analysis; change only a
phone number and see that it stays current.

**Acceptance Scenarios**:

1. **Given** an analysis, **When** the student changes data that is analysed (studies, fields, position types, skills,
   projects, languages, About), **Then** the analysis is shown as out of date, still readable, with an action to update it.
2. **Given** an analysis, **When** the student changes only data that is not analysed (name, contacts, links, city, the CV
   file), **Then** it stays current.
3. **Given** an out-of-date analysis, **When** the student updates it, **Then** the new analysis replaces the old one and
   reflects the current data.
4. **Given** an out-of-date analysis, **When** the update fails, **Then** the old analysis stays, still marked out of date.
5. **Given** the daily limit is reached, **When** the student wants to update, **Then** they are told when it is possible
   again, and the current analysis stays readable.

---

### User Story 3 - Incomplete data (Priority: P2)

A student whose skills are too few or who has no project is told what to complete instead of getting an analysis.

**Why this priority**: The QA sheet requires a clear message instead of an analysis or an error.

**Independent Test**: With fewer than 5 skills or no project, open the analysis and see the message and the way to add what
is missing; add it and see that the analysis can start.

**Acceptance Scenarios**:

1. **Given** a student with fewer than 5 confirmed skills, **When** they view the analysis, **Then** no analysis is shown or
   offered, and a message says what is missing with a link to add skills.
2. **Given** an earlier analysis and the skills since reduced below 5 or every project removed, **When** the student views
   it, **Then** the message is shown instead of the analysis and updating is not offered.
3. **Given** a student without fields they are looking for, **When** an analysis is made, **Then** it has no per-field
   lines and offers to choose fields; the rest is shown.
4. **Given** a student with 5 or more skills and no project, **When** they view the analysis, **Then** no analysis is shown
   or offered, and a message says a project is needed with a button that opens the projects section of Edit profile.

### User Story 4 - Answer AI questions to get wording (Priority: P2)

A step whose text lacks facts (numbers, users, outcome) offers AI questions. The student answers them one at a time in a
dialog and gets wording that uses only what they answered, to copy into their profile.

**Why this priority**: it turns "add a result" into a ready sentence, but the analysis is useful without it.

**Independent Test**: on a current analysis with a step that has questions, answer with an option, "I didn't measure
this" and own text, get wording, copy it; check the limit, the out-of-date case and a failure.

**Acceptance Scenarios**:

1. **Given** a step with AI questions, **When** the student opens them, **Then** one question is shown at a time with up
   to 3 ready-made answers, "I didn't measure this" on measurement questions, and "Write your own" (ui-spec S3).
2. **Given** answers that include a range such as "10–30", **When** wording is made, **Then** it keeps the range and adds
   no number, organisation, frequency or result the student did not give; a neutral or negative answer adds no claim.
3. **Given** every question skipped or only "I didn't measure this", **When** the student finishes, **Then** nothing is
   sent and the student is told their wording stays as it is.
4. **Given** the same answers as the shown result, **When** the student asks again, **Then** the result is reused without
   a request.
5. **Given** a failed request, **When** the dialog returns, **Then** the answers are kept and the student can try again;
   the request is not counted.
6. **Given** 20 requests in the last 24 hours, **When** the student opens the questions, **Then** the dialog says when
   wording is possible again, and nothing is sent.
7. **Given** an out-of-date analysis, **When** the student tries to get wording, **Then** it is refused as no longer
   available, and the page offers an update.

### Edge Cases

- A student without a profile is led to create one; the analysis is not offered.
- Text in About, projects or skills that tries to instruct the AI affects nothing but the analysis text; it cannot cause any other
  action, and the analysis is shown as plain text.
- The AI answer is malformed (not the expected structure): the analysis fails and changes nothing; nothing partial is kept.
- Single items that are too long, without a target, duplicated, or suggest a skill the student already lists are dropped; if
  no strength or no step is left, the analysis fails. A strength the student does not have cannot be detected by the server;
  its share is measured by SC-002.
- The analysis is started twice or in two tabs: one runs and it counts once.
- The data changes while an analysis runs: the result is kept but shown as out of date at once.
- The AI service is not configured or out of funds: analysis says it is unavailable, without technical details; an earlier
  analysis stays readable.
- The page is closed during an analysis: a finished result is shown later; an unfinished one ends as failed by the
  330-second limit and changes nothing.
- The analysis cannot be loaded: the rest of the profile is usable, with a retry.
- The session ends: the student is led to sign in; the saved analysis is unchanged.
- Two tabs request wording at the 20th use: exactly one is sent, the other is refused with the reset time.
- The analysis is replaced while a wording request runs: the late result is not shown for the new analysis.
- The AI service is slow: the analysis waits up to 330 seconds, a wording request up to 120; then it fails, changes
  nothing and does not count (a wording request) or counts as sent (an analysis whose delivery is unknown).

## Requirements *(mandatory)*

### Functional Requirements

**Starting and limits**

- **FR-001**: A signed-in student with a profile, at least 5 confirmed skills and at least one project MUST be able to start
  an analysis. The first
  one MUST start when the student opens the analysis from its entry on My profile; later ones (an update) MUST start only
  from the update action. Nothing MUST start by itself otherwise (a reload, a direct link, a failed run).
- **FR-002**: No consent notice is shown (owner's decision, 2026-11-30). The tray label "AI feedback on your profile" says
  that AI is involved; nothing is sent before the student opens the analysis from its entry or selects an action that sends.
- **FR-003**: At most 5 analyses per student MUST be sent in any 24 hours, one at a time, counted apart from CV skill
  analyses. Analyses never sent MUST NOT count; one whose delivery is unknown counts. At most 8 analyses MAY run at once
  per server, and at most 8 wording requests apart from them; more are refused as busy and not counted.
- **FR-004**: An analysis MUST end within 330 seconds from its start, as a success or an error, also when the server restarts
  meanwhile; a failed one MUST change nothing.

**What is sent**

- **FR-005**: Only these MAY be sent: university, degree, major, year of study or graduated, GPA, the fields looked for,
  confirmed skills, project titles and descriptions and whether each project has a link (not the link), spoken languages
  with levels, and the About text; for a wording request also the step's questions, options and the student's answers.
  Position types and opportunity demand are no longer sent (2026-12-04).
- **FR-006**: Name, contacts, links, city, the CV, account data, and any employer or opportunity identity
  MUST NOT be sent. Email addresses, phone numbers, links and @handles written inside sent texts MUST be replaced before
  sending.
- **FR-007**: Each feature MUST send data only to one configured AI service over an encrypted connection: OpenRouter
  model `deepseek/deepseek-v4.1-flash-1017` for profile analysis and wording; ScaleDown for CV skill extraction.
  OpenRouter may try only `deepinfra/fp8`, `pareto-inference/fp8`, `tenstorrent/fp8`, in order, with ZDR, denied data collection, and $0.10/M prompt
  and $0.40/M completion caps. The app MUST NOT retry or switch models. Raw answers MUST NOT be stored or logged
  in production; logs contain only operational metadata such as IDs, outcome, status, duration, provider and error type.
- **FR-008**: Handling of the AI's answer MUST be bounded in time and size.

**The result**

- **FR-009** (revised 2026-12-04): A successful analysis MUST have, for each field looked for, a "shows" and a "missing"
  line; 1 to 5 strengths; and 1 to 5 steps, each with a priority, a title, a quote from the profile it is based on (verbatim),
  the reason, an action, and at most one of: a suggested rewrite or a template (text parts and blanks). A step's target is a
  profile section or one skill; a step without one is shown with "Edit profile". A step about existing text quotes it
  verbatim; a step about an empty section has no quote. When two fields conflict and neither value is confirmed, one manual
  step names both places and values, asks which is right and gives the fix for either outcome. Its button opens the field
  that restates the other, from which it takes its sole quote. It has no rewrite, template or AI questions. Steps are
  ordered by priority. Length targets are set in the AI instructions and the response schema; the server checks structure only (types, counts, lengths, quotes found in the profile) and applies no
  content filters: an over-length required part drops the item, an over-length optional part is left out. An answer
  without at least one strength and one step left MUST fail the analysis. A field with neither line MUST show a hint of
  what to add and a button to the matching profile section, never only "Not enough information".
- **FR-010**: Every line MUST be a plain, concrete statement about the student's profile (copy rule in the ui-spec); a missing
  skill is "not listed", never "you don't know it".
- **FR-011**: The analysis MUST be labelled as AI feedback and shown as plain text only.
- **FR-020**: A step MUST lead to its target and back: a profile section opens in Edit profile; a skill opens Skills with it
  filled in but not saved, and saving MUST keep waiting CV suggestions. After saving, the student returns to the step.
- **FR-021**: The student MUST be able to hide and show again a step of the current analysis without starting a run; a new
  analysis starts with none hidden.
- **FR-012**: A student MUST have at most one saved analysis; a new successful one replaces it.

**Staying current**

- **FR-013**: An analysis MUST be shown as out of date when any data in FR-005 that belongs to the student differs from the
  data it was made from. Changes of opportunities on the platform MUST NOT make it out of date.
- **FR-014**: An out-of-date analysis MUST stay readable and offer an update, within the limit.
- **FR-015**: With fewer than 5 confirmed skills, no analysis MUST be shown or offered; a message MUST say what is missing
  and link to the skills page.

**Access and lifecycle**

- **FR-016**: Only the owner MUST be able to see their analysis or start one. Guests, employers, other students, and students
  without a profile MUST be refused.
- **FR-017**: Deleting an account or profile MUST delete its analysis and analysis records.
- **FR-018**: All actions, progress, results and errors MUST be usable by keyboard and announced to screen readers.
- **FR-019**: Without the AI service key (`OPENROUTER_API_KEY`), analysis and wording MUST say they are unavailable;
  everything else MUST keep working.

**AI questions and wording (US4)**

- **FR-022**: A step MAY carry 1 or more AI questions, each with a kind of fact and 0 to 3 ready-made answers written by
  the AI: short, neutral (the question does not presuppose the answer), mutually exclusive, covering the negative side
  where it exists. "I didn't measure this" (measurement questions: scale and quantification) and "Write your own" are added
  by the page, not the AI.
- **FR-023**: Wording MUST use only the student's answers and profile: a chosen range stays a range, a category never
  becomes a named organisation or a frequency, a neutral or negative answer adds no claim. This is set in the AI
  instructions and checked live (SC-008); the server checks structure only.
- **FR-024**: At most 20 wording requests per student MUST be sent in any 24 hours, counted apart from analyses, also with
  two tabs. A failed request (error, invalid answer, time limit) MUST NOT count. A result reused for identical answers and a
  finish with nothing to send MUST send nothing.
- **FR-025**: A wording request MUST be refused (and not counted) for an analysis that is out of date, replaced, or has no questions for that
  step, and when the limit is reached (with when it is possible again). It MUST end within 120 seconds.
- **FR-026**: Answers, questions and options sent MUST have contacts replaced as in FR-006; answers MUST NOT be stored or
  logged.

### Key Entities

- **Profile analysis**: the student's latest analysis: per-field lines, steps with their targets, strengths, hidden steps,
  when it was made, and a fingerprint of the data it was made from.
- **Analysis record**: when an analysis was started, sent and finished, and its outcome; enforces the limit and holds no
  profile data.
- **Wording request record**: when a wording request was started and finished; enforces its limit and holds no profile
  data or answers.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A student with complete data gets an analysis with one action and without typing anything.
- **SC-002**: On 6 invented profiles, 100% of strengths and "shows" lines refer to something in the profile, 100% of skill
  steps name a skill the profile does not list (after filtering), and 90% of steps are judged useful and plainly worded.
- **SC-003**: In 100% of checked requests to the AI service, nothing in FR-006 is sent, also when it is written inside About
  or a project.
- **SC-004**: 100% of edits to analysed data make the analysis out of date, and 100% of edits to other data do not.
- **SC-005**: 100% of students with incomplete data see the message, not an analysis or an error.
- **SC-006**: 100% of access attempts by anyone but the owner are refused.
- **SC-007**: Every acceptance scenario above passes.
- **SC-008**: On invented profiles, 100% of wording results keep chosen ranges as ranges and add no number, organisation,
  frequency or result the student did not give; 100% of questions with options have neutral, non-overlapping options.

## Assumptions

- The academic part of a profile is always present, because a student profile cannot be saved without university, degree
  and major; "incomplete" therefore means fewer than 5 confirmed skills or no project.
- The analysis is in English, like the rest of the platform.
- The AI runs on OpenRouter in the United States with Zero Data Retention (owner, 2026-12-04; supersedes the NeuralDeep
  rule of research R15).
- AI questions with suggested wording for a step are part of 008 (US4). Further coaching (a Work experience section, a
  writing coach) is feature 009.
- The owner provides the key in the server's `.env`; it never reaches the browser, the repository or the logs.
- Automated tests use a stand-in for the AI service. SC-002 is measured separately with the owner's key and invented profiles.
- Cohort benchmarks, labour-market charts, matching (US-20, US-21) and career recommendations (US-22) are out of scope.
