# Feature Specification: Opportunity Matching

**Feature Branch**: `010-opportunity-matching`

**Created**: 2026-12-04

**Status**: Ready for planning (rewritten after the approved design, ui-spec round 7 B, 2026-12-05)

**Input**: User description: "Iteration 7, part 1 (US-20 Receive AI-Matched Opportunities + US-21 View Match Score)."

## Clarifications

### Session 2026-12-04

Decided by the owner:

- Q: How is iteration 7 split? → A: Three features: 010 = US-20 + US-21 (this one, the student side), 011 = US-23
  (recommended candidates for HR, using the same match), 012 = US-22 (career directions).
- Q: How is the match worked out? → A: Hybrid. A fixed formula scores every pair of student and active opportunity, at
  once and at no cost. An AI model writes, in the background, one grounded sentence on why each of the student's matches
  fits; it is stored and redone when the profile, the skills or the opportunity change.
- Q: Branch? → A: From `main`, independent of the unfinished 008 work.
- Q: How does the student agree to their profile (without name, contacts and CV) being sent to the AI? → A: No separate
  consent; the platform's general terms cover it, and the interface shows no notice.

### Session 2026-12-04/05, design rounds 1–7

- Q: Where do the matches live? → A: Not inside the catalogue (round 1 "For you" tab and round 2 "Start with these" block
  were rejected as copies of the catalogue). A dedicated page **Matches** (`/app/matches`), first in the student nav
  ("Matches · Opportunities"): a ranked index on the left and a reading pane on the right (direction B, round 3).
- Q: How many matches and in what order? → A: At most 10, by percent, highest first; ties go to the newest. No paging.
- Q: What does the AI decide? → A: Only the "Why it matches" sentence. It shows no level, never reorders and never hides
  an opportunity. Until its sentence is ready, a sentence built from the skills is shown.
- Q: Is there a "Best match" sort or picks in the catalogue? → A: No. The catalogue keeps its sorts; it only gains the
  percent and a one-line skills summary on each card.
- Q: How do newer matches appear? → A: The list (which opportunities, in which order) never changes while the page is
  open. An AI sentence that becomes ready while the page is open quietly takes the place of the skill sentence for that
  row. A reload or a new visit always loads the current set. No "New matches ready" button (owner, after the spec
  review).
- Q: Free text sent to the AI (About, project descriptions) may contain contacts the student typed. → A: The server
  removes emails, phone numbers, links, @handles and the student's own name from it before sending (FR-015).
- Q: Must sentences be ready a fixed time after a profile change? → A: No. Sentences are written when the student opens
  Matches and appear within about a minute; nothing runs after a profile save.
- Q: Cost of the AI? → A: Accepted: one call per student run for up to 10 matches, stored and reused (~$0.0005 a run by
  price estimate, to be measured on the first live call).

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See my best matches on their own page (Priority: P1)

A student with a profile and saved skills opens Matches and sees up to ten active opportunities ranked by match percent.
Choosing one shows, beside the list, what it is, how well it matches, which skills they have and lack, and one sentence
saying why it fits; "Open opportunity" opens the full details.

**Why this priority**: It is the core of US-20: the student starts with a short ranked list made for them instead of
scanning the whole catalogue.

**Independent Test**: With a student who has saved skills and twelve active opportunities of different fit, plus one
closed opportunity that would fit best, open Matches: ten rows, highest percent first, the closed one absent; choosing a
row shows its pane with a reason that names a fact from the profile or the opportunity.

**Acceptance Scenarios**:

1. **Given** a student with saved skills and active opportunities at 25 % or more, **When** they open Matches, **Then**
   they see at most ten rows ordered by percent (ties newest first), each with the percent, title and company, and the
   first row selected.
2. **Given** a selected row, **When** the student looks at the pane, **Then** they see the company, title, type · place
   · salary, the percent, the skills "On your profile" and "Not on your profile", "Why it matches" with one sentence, the
   deadline and "Open opportunity".
3. **Given** an opportunity that would match is closed, unpublished or past its deadline, **When** the student opens
   Matches, **Then** it is not listed.
4. **Given** no active opportunity reaches 25 %, **When** the student opens Matches, **Then** they see "No matches from
   your skills right now" with "Review your skills" and "Browse all opportunities".
5. **Given** the student has no saved skills, **When** they open Matches, **Then** they see "Add your skills to see your
   matches" with "Add skills" and "Browse all opportunities".
6. **Given** the matches cannot be loaded, **When** the student opens Matches, **Then** they see "Couldn't load your
   matches" with "Try again".
7. **Given** the AI sentence for a match is not ready, **When** the student views it, **Then** "Why it matches" shows a
   sentence built from the skills (for example "Python and SQL are on your profile; Docker is not.").
8. **Given** the page is open and an AI sentence becomes ready, **When** the student stays on the page, **Then** that
   row's "Why it matches" sentence changes in place and nothing else moves; **Given** opportunities were closed or added
   meanwhile, **When** the student reloads or comes back, **Then** they see the current set.
9. **Given** the student opens an opportunity from Matches and goes back, **When** Matches shows again, **Then** the same
   row is selected and focused.
10. **Given** a screen narrower than 1024 px, **When** the student chooses a row, **Then** the pane opens as a dialog with
    the same content and "Open opportunity".

---

### User Story 2 - See the match percent in the catalogue and the details (Priority: P1)

The student sees the same match percent on every opportunity card and in the details, with what it is based on, and in
the details the full split of Required and Nice to have skills.

**Why this priority**: It is US-21: every opportunity, not only the top ten, shows how well it fits.

**Independent Test**: Take one opportunity shown in Matches, in the catalogue and in its details: the percent is the
same in all three. Its details list the Required and Nice to have skills with "x of y" counts.

**Acceptance Scenarios**:

1. **Given** an opportunity with skills, **When** the student views it on a card, in Matches or in its details, **Then**
   the same percent from 0 to 100 is shown.
2. **Given** a card, **When** the student reads it, **Then** below the skills one line says, for example, "3 of 4
   required skills on your profile" (or "No required skills listed · 1 of 2 nice to have on your profile").
3. **Given** an opportunity with no skills listed, **When** the student views it, **Then** instead of a percent they see
   "Not enough data to match — the employer listed no skills".
4. **Given** the student has no saved skills, **When** they view opportunities, **Then** no percents or summaries are
   shown, and the details offer "Add your skills to see how well you match" with "Add skills".
5. **Given** the details of an opportunity, **When** the student looks at the match, **Then** they see the percent with
   "Based on the skills on your profile and the fields you look for. Not a hiring estimate.", "Why it fits" with the AI
   sentence when one is ready (nothing about AI otherwise), Required and Nice to have split into "On your profile" and
   "Not on your profile" with counts (also "0 of N"), and whether the field is one they look for.

### Edge Cases

- An opportunity is closed while Matches is open: the shown set does not change; a reload or the next visit leaves it out.
  Its details show the existing "no longer available" state.
- An employer edits an opportunity's skills: its percent changes on the next load; its AI sentence is redone.
- An opportunity lists only Nice to have skills (only possible for data published before Required skills became
  mandatory): the percent uses them alone (FR-004).
- The student has no saved skills and the opportunity lists none: `no_skills` wins (the student's state is shown).
- A student whose relevant work is only in a project, not in their saved skills, may get a low percent; the percent is
  explained as based on saved skills and is not a verdict on the student.
- Fewer than ten opportunities reach 25 %: fewer rows, never filler.
- An AI sentence that fails the mechanical check (FR-013, research R6) is not shown; the skill sentence is. A false
  claim found in the acceptance review (SC-007) is fixed in the prompt and schema.
- The AI service is off (no key): Matches shows skill sentences only; the details show no "Why it fits"; the catalogue
  never shows sentences. The AI service failing: sentences already stored and current stay shown; the rest get skill
  sentences in Matches and nothing in the details.

## Requirements *(mandatory)*

### Functional Requirements

**Eligibility**

- **FR-001**: Matching MUST apply only to a student with a profile and at least one saved (reviewed) skill.
- **FR-002**: Only active opportunities, published and not closed or past their deadline, MUST be scored or listed in
  Matches.

**Match percent (US-21)**

- **FR-003**: The system MUST compute a match percent from 0 to 100 for each pair of an eligible student and an active
  opportunity that lists at least one skill.
- **FR-004**: The percent MUST be: 70 points times the share of the opportunity's Required skills the student has, plus 20
  points times the share of its Nice to have skills the student has, plus 10 points if the opportunity's field is one the
  student is looking for. When the opportunity has no Required or no Nice to have skills, that part's points go to the
  other skill part. The result is rounded to a whole number.
- **FR-005**: Skills MUST be compared by the existing skill key that already matches vacancy and student skills.
- **FR-006**: The same pair with the same profile, skills and opportunity MUST show the same percent in Matches, on cards
  and in details.
- **FR-007**: An opportunity with no skills MUST show "Not enough data to match — the employer listed no skills" instead
  of a percent and MUST NOT be listed in Matches.
- **FR-008**: The details MUST list the opportunity's Required and Nice to have skills split into "On your profile" and
  "Not on your profile", with counts, in words and not by colour alone.
- **FR-008a**: The details MUST explain the percent as based on the skills on the student's profile and the fields they
  look for, not as a chance of being hired.

**Matches page (US-20)**

- **FR-009**: Matches MUST list at most 10 active opportunities with a percent of at least 25, ordered by percent, highest
  first; ties go to the most recently published. No paging.
- **FR-010**: Each row MUST show the percent with a three-bar signal (three bars at 75 % or more, two at 50–74 %, one
  below 50 %), the title and the company. The signal repeats the percent; it adds no level words.
- **FR-011**: The pane MUST show the company, title, type · place · salary, the percent, the skills on and not on the
  profile (Required first, Nice to have lighter), "Why it matches" with one sentence, the deadline and "Open opportunity".
- **FR-011a**: The sentence MUST be the AI sentence when ready and grounded, otherwise a sentence built from the skills.
- **FR-011b**: The shown rows and their order MUST NOT change while the page is open. While sentences are being written,
  the page MAY re-read the matches quietly and MUST then only replace a shown row's skill sentence with its AI sentence.
  A reload or a new visit MUST load the current set.
- **FR-011c**: Matches MUST have distinct states: loading, matches, no matches, no skills, error with "Try again".
- **FR-011d**: The selected row MUST be kept in the address, so Back from the details restores the selection and focus.
  The index is a keyboard-navigable list (arrow keys, Home, End) on wide screens.
- **FR-011e**: The student nav MUST show "Matches" before "Opportunities"; details opened from Matches go back to Matches.
- **FR-011f**: With the AI off, Matches MUST show the skill sentence for every row and the details no "Why it fits"
  (FR-012a); stored sentences are not shown while the key is empty.

**Catalogue and details (US-21)**

- **FR-012**: Catalogue cards MUST keep their existing facts and sorts and add the percent in the footer and a one-line
  skills summary.
- **FR-012a**: The details MUST show the AI sentence under "Why it fits" when one is ready for that opportunity, and
  nothing about AI otherwise (no pending or unavailable notices).

**AI sentence**

- **FR-013**: For each eligible student the system MUST evaluate each current match in the background (at most 10).
  The model MUST return one AI sentence only when it finds a connection between a task in the opportunity description
  and the student's About, project or education; otherwise it MUST return `bridge: null`. Skills in common and
  preferences are not task connections. Each sentence MUST be at most 200 characters and pass the mechanical grounding
  check in research R6 before it is shown. Semantic fidelity is verified by the prompt rules, a prompt-critic pass
  before each prompt round, and the hand review in SC-007.
- **FR-014**: Completed results MUST be stored and reused. A ready sentence or a successful no-sentence result MUST be
  redone only when the student's profile or skills or the opportunity have changed since it was written.
- **FR-015**: The data sent to the AI MUST NOT include the student's name, contacts, CV file or any account data.
  Send only the student's education, About and project text, and the opportunity description with request references.
  Emails, phone numbers, links, @handles and the student's own name MUST be removed from text before sending; the
  name is read on the server only for this and is never sent.
- **FR-016**: Runs MUST start without a separate consent step or notice in the interface (owner's decision).
- **FR-017**: A failed or timed-out run MUST NOT block or slow the percent, Matches, the catalogue or the details; it MUST
  be retried later at most three times.
- **FR-018**: AI use MUST be bounded: at most one run per student at a time, each run covers only matches without a
  current sentence, at most 12 runs per student per 24 h, and the server limits how many runs go at once.

**Access**

- **FR-019**: A student MUST see only their own percents, matches and sentences; employers and other students MUST NOT
  see them in this feature (the employer side is 011).

### Key Entities

- **Match percent**: derived for a student and an active opportunity from their skills and fields; not stored, always
  current.
- **Match sentence**: the stored AI result for a student and an opportunity: sentence, the quotes it rests on, status,
  when written, and the profile, skills and opportunity versions it was written from.
- **Matches**: the student's current ten (or fewer) opportunities with their percents and sentences; computed per
  request, not stored.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: On a set of 10 invented students and 20 invented opportunities, the opportunity a reviewer marked as the
  student's best fit is among the first three rows of Matches for at least 8 of the 10 students.
- **SC-002**: With 200 active invented opportunities and a student with 20 skills, `GET /api/student/matches` answers in
  under 300 ms at the 95th percentile on the development machine, and the catalogue list makes at most one more database
  query than before.
- **SC-003**: 100 % of closed, past-deadline and unpublished opportunities are absent from Matches in tests.
- **SC-004**: The same pair shows the same percent in Matches, on cards and in details in 100 % of tests.
- **SC-005**: With the AI service off, Matches shows every row with a skill sentence and nothing on the page errors.
- **SC-006**: With the AI available and the student's run quota free, all AI sentences for a batch of ten matches
  appear on an open Matches page within 60 s of opening it in at least 9 of 10 live runs.
- **SC-007** (owner decision, 2026-12-06): Among AI sentences shown, zero unsupported facts (hand review on the live
  set); every pair for which the model finds a task connection gets a shown AI sentence; all other pairs show the
  skill sentence.

## Assumptions

- "Reviewed skills" are the student's saved skills from 007; "academic information" is the education part of the profile
  from 003.
- The threshold (25), the weights (70/20/10), ten matches and the bar cut-offs (75/50) are starting values the owner can
  change after seeing the invented set.
- The AI provider is the one chosen in 008 (OpenRouter, pinned provider with zero data retention, `OPENROUTER_API_KEY`);
  until 008 is merged, this feature brings its own minimal client for it.
- No notifications or emails about new matches.
- HR recommended candidates (011), the "hide me from employers" setting (011) and career directions (012) are out of scope.
