# Feature Specification: Career Recommendations

**Feature Branch**: `013-career-recommendations`

**Created**: 2026-12-09

**Status**: Draft, design approved (v2)

**Input**: User description: "US-22 Receive Career Recommendations: As a student, I want to receive personalized career
recommendations based on my skills and academic profile so that I can understand suitable career directions."

## Clarifications

### Session 2026-12-09

These decisions were made by the owner after two rounds of adversarial review of the idea (`archive/proposal-r1.md`,
`archive/proposal-r2.md`).

- Q: Where do the directions come from? → A: From a fixed catalogue of career directions that Novio keeps. The AI only
  picks from it and explains the pick from the student's own data. It never invents a direction.
- Q: Only IT? → A: No. Novio is not only for IT students, so the catalogue covers all majors. IT is split by stack where
  the stack really splits the job market. A student sees at most three directions.
- Q: Without AI? → A: No. The student's strongest evidence is free text (projects, About, major), and rules cannot read
  it.
- Q: Where is it shown? → A: On its own page, "Career" in the student nav.
- Q: How is it refreshed? → A: The same way as profile analysis (008). The result is kept. After the data it was made
  from changes, it is shown as based on the previous data, with an Update action under a daily limit. Opportunities
  under a direction are always current.
- Q: What does a direction show? → A: What the work is, why it was suggested, and evidence from the student's own
  data, keeping what the student has done apart from what is only related.
  - Below that, as a separate small section, real open opportunities of the direction.
  - The direction shows no fit bars or readiness grade.
  - It shows no "+N opportunities" forecast, "often asked" statistics or comparison sentence.
  - It gives no "do this next" step and no "learn first": Novio cannot know what a student knows.
- Q: Opportunity fields are IT-only today (plus Other). → A: They stay as they are. Non-IT directions say honestly that
  Novio has no opportunities in that direction yet. Non-IT opportunity and profile fields are a later feature
  (backlog).

### Session 2026-12-09, design v2 (approved)

Design rounds 1–5 were rejected; they are archived in `archive/`. A design-architect proposal
([proposal-ux.md](./proposal-ux.md)) replaced them, and the owner approved its design
([ui-spec.md](./ui-spec.md)).

- Q: How does a student with nothing filled in find a direction? → A: One question for every student: "What kind of
  work would you enjoy?"
  - The answer is 12 tiles; the student picks up to 3, or "Not sure yet".
  - The answers go into the same AI run as the profile.
  - There is no separate quiz, no interests list and no browsable catalogue.
- Q: Is everyone asked, including full profiles? → A: Yes. Tiles are prefilled only from the profile's "looking for"
  fields, never from the major, because a student may be leaving their field.
- Q: Is the 3-reviewed-skills minimum kept? → A: No. A student profile is enough. "Insufficient data" means no student
  profile. A thin profile gets its directions with a prompt to add a project or skills.
- Q: How is the result laid out? → A: Up to three directions in three equal trays side by side on desktop, stacked on
  phones. Everything is visible at once.

These review findings were accepted:

- A generic skill such as Git, SQL or English does not identify a stack. A nice-to-have skill does not identify it
  either.
- A quote proves that text exists, not that the student did the work. The AI must keep "done" apart from "related" and
  may return no direction.
- A pick says what the student would enjoy, never what they can do.
- Each clause of the "why" sentence must be backed by evidence of its own kind.
- The AI is never given opportunity counts, so posting changes never make its result out of date.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Tell Novio what I would enjoy and get my directions (Priority: P1)

A student opens Career and answers one question: what kind of work they would enjoy (up to three of 12 kinds, or "Not
sure yet"). They then get up to three directions from the catalogue. Each shows what the work is, why it was suggested,
and the evidence behind it from their answers and profile.

**Why this priority**: This is US-22 itself. It also works for first-year students and career changers, whose profile
alone cannot say what they want.

**Independent Test**: An invented student (Computer Science, a React project for a campus app) picks "Design screens
and visuals" and "Plan products and projects". The result leads with UI/UX designer and Product manager, and still
shows a frontend direction backed by the project. Every claim of done work is backed by a ✓ item.

**Acceptance Scenarios**:

1. **Given** a student with a profile and no answers yet, **When** they open Career, **Then** they see the question with
   12 tiles and "Not sure yet". Tiles are prefilled only from the profile's "looking for" fields, and nothing is
   prefilled when that would give more than 3.
2. **Given** the question, **When** the student picks 1–3 tiles or "Not sure yet" and asks for directions, **Then** the
   answers are saved and a run starts. With nothing picked, they are asked to pick at least one or "Not sure yet". A
   fourth tile cannot be picked, and the page says how to swap.
3. **Given** the run is done, **When** the result shows, **Then** they see one to three directions. Each has its name,
   one line on the work, a "why" sentence and one to three evidence items, followed by its openings (US2).
4. **Given** an evidence item, **When** the student reads it, **Then** it is marked with one of three markers: "You
   picked" (a tile they chose), done (a project or About text says they did it), or related (studies, a skill, or
   text showing interest only). Each item names its source.
5. **Given** a direction with no done evidence, **When** it is shown, **Then** it carries "Worth exploring", and its why
   says what the work is and how it connects to the picks or studies, never that the student is suited or able.
6. **Given** a run whose directions all lack done evidence, **When** the result is current, **Then** one prompt follows
   the directions: "Add a project or skills to get directions backed by your work".
7. **Given** a run where no direction survives the checks, **When** the result is ready, **Then** the student sees an
   empty state with Change answers and Add a project, never a list of generic roles. With "Not sure yet" it reads
   "Your profile doesn't point anywhere yet". With picks it reads "No direction fits clearly yet".
8. **Given** a run in progress, **When** the student leaves and comes back, **Then** they see it in progress and then the
   result. It never runs twice at once.
9. **Given** the AI service fails or times out, **When** the run ends, **Then** the student sees "Couldn't get your
   directions" with "Try again". Their answers are kept, and the failed run does not count toward the limit.

---

### User Story 2 - Real opportunities under each direction (Priority: P1)

Under each direction, as a separate small section, the student sees up to three open opportunities that really belong to
that direction, with the 010 match percent, and a link to the wider field.

**Why this priority**: A direction is only actionable if it leads to openings. It reuses the 010 match without new
numbers.

**Independent Test**: A Python student and three open opportunities: "Backend · Python" (Python required), "Backend ·
Java" (Java, SQL and Git required), and a frontend posting that requires Vue and lists React as nice-to-have. The
"Backend · Python" direction lists only the first, and a "Frontend · React" direction does not list the Vue posting.

**Acceptance Scenarios**:

1. **Given** a direction tied to an opportunity field, **When** it is shown, **Then** it lists at most three open
   opportunities of that field. For a stack direction (or a marked "Other" direction such as Business analyst), one of
   the opportunity's required skills must be a marker of the direction. Rows are ordered by match percent, ties newest
   first. Each row has the title and "Company · Type" and opens the opportunity details.
2. **Given** a percent below 25% (the 010 threshold), or a student without reviewed skills, **When** a row is shown,
   **Then** it has no percent. "0%" is never shown, and the details page shows the same 010 number.
3. **Given** a skill only in an opportunity's nice-to-have list, or a generic skill, **When** opportunities are chosen,
   **Then** that skill never places an opportunity under a stack direction.
4. **Given** a direction with a field but no qualifying opportunity, **When** it is shown, **Then** it says "No open
   opportunities in this direction right now".
5. **Given** a direction without an opportunity field (for example Accountant), **When** it is shown, **Then** it says
   "Novio has no opportunities in this direction yet" and has no wider-field link.
6. **Given** a direction with a field other than Other, **When** the student follows "See all <field> opportunities",
   **Then** the Opportunities catalogue opens filtered by that field. For a stack direction the link says "any stack".
7. **Given** the student opens a posting and goes back, **When** Career shows again, **Then** it shows the same result,
   with focus on the row they opened, or on the direction heading if the posting has closed.
8. **Given** an opportunity closes, is paused or passes its deadline, **When** the student next loads Career, **Then** it
   is no longer listed, and the directions are not updated.

---

### User Story 3 - Directions follow my answers and profile (Priority: P2)

After the student changes their answers, or the profile data the directions were made from, the page says what is old
and offers Update.

**Why this priority**: US-22 requires recommendations to refresh when the academic profile or reviewed skills change.

**Independent Test**: With a result, change the major. The page shows "Based on your previous profile" with Update, and
updating shows a new result. Change only the phone number, and nothing changes. Save other answers at the limit, and
the page shows "Based on your previous answers" with the time the next run is possible.

**Acceptance Scenarios**:

1. **Given** a result, **When** the student changes data it was made from, **Then** the result stays readable with a
   status line, "Based on your previous profile" / "previous answers" / "previous answers and profile", and "Update".
2. **Given** a result, **When** the student changes data the directions were not made from (contacts, links, city,
   visibility, CV file), **Then** it is not marked.
3. **Given** "Change answers", **When** the student saves new answers, **Then** a run starts. At the limit the answers
   are saved without a run, and the result is marked as based on previous answers.
4. **Given** an update fails, **When** the run ends, **Then** the previous result stays with its status line and the
   error.
5. **Given** a quoted record was deleted or edited, **When** the old result is shown, **Then** that evidence item is not
   shown, and any why clause that relied on it is not shown either.
6. **Given** a run in progress, **When** the student looks at the page, **Then** Update and Change answers are disabled
   until it ends.

---

### User Story 4 - No profile (Priority: P2)

A student without a student profile sees what to do instead of a list or an error.

**Why this priority**: The US-22 QA "insufficient data" scenario. The academic profile is the 003 studies block, which
every student profile has.

**Independent Test**: A signed-in student without a profile opens Career and sees a prompt with "Create profile". After
creating one, they come back to the question.

**Acceptance Scenarios**:

1. **Given** a student without a profile, **When** they open Career, **Then** the API answers 403
   `student_profile_required`. The page shows "Create your profile to get career directions" with "Create profile", no
   list and no error page.
2. **Given** they create the profile from there, **When** they save it, **Then** they return to Career at the question.

### Edge Cases

- Two tabs start a run at the same time: one run starts, and the other tab shows it in progress.
- The student edits data while a run is in progress: the result is kept and shown at once as based on previous data.
- The AI returns something that fails the server checks: a direction not in the catalogue, a quote not in the named
  record, a cited tile the student did not pick, a stack direction without a marker in a profile quote, or a why clause
  without support of its kind. That item or clause is dropped. A direction left without evidence is dropped. If nothing
  is left, the result is "Your profile doesn't point anywhere yet".
- Text in a project or About tells the AI what to answer: it is treated as profile text, never as instructions.
- Free text contains an email, phone number, link or the student's name: it is removed before sending.
- A project is written as team work ("our team built…"): it can be related evidence, never done, and never a "you
  built" clause.
- An opportunity whose required skills include two stacks may appear under both directions.
- The catalogue changes in a release: results made from an older catalogue are shown as based on previous data.
- An employer or a signed-out visitor: the page and its data are not available.
- Another tab saves different answers between this tab's save and its run: the run is refused with "answers changed",
  and the page reloads the current answers. A run never uses answers the student did not just see.
- A run passes its deadline and its AI answer arrives later: the late answer is discarded, and the run counts as
  failed.
- A direction is removed from the catalogue: it is not shown, and the result is marked as based on the previous
  profile.

## Requirements *(mandatory)*

### Functional Requirements

**Catalogue**

- **FR-001**: Novio MUST keep a fixed, versioned catalogue of career directions covering IT and non-IT majors
  ([catalogue.md](./catalogue.md)).
  - Each direction MUST have a name, a one-line description, a family and typical junior skills (internal, for the
    prompt). Where it exists, it MUST also have the opportunity field it belongs to.
  - Stack directions and "Other"-field directions MUST list marker skills. Generic skills MUST NOT be markers.
  - The catalogue MUST also hold three any-stack group directions (Backend, Frontend and Mobile developer), the 12 work
    kinds with the directions each covers (every direction covered), and a map from the 003 "looking for" fields to
    kinds.

**Access and starting**

- **FR-002**: Career MUST be available only to a signed-in student, about their own profile.
- **FR-003**: A student MUST have a student profile to answer the question, start a run or see a result. There is no
  minimum number of skills. Without a profile, the page MUST show the prompt of US4.
- **FR-004**: The first run and every update MUST be started by the student. At most one run per student MUST be in
  progress at any time, also across tabs and servers.
- **FR-005**: A student MUST have at most 5 successful runs started in any 24 hours (counted by start time), and a run
  in progress reserves one slot.
  Failed and unavailable runs, including runs that passed their deadline, MUST NOT count. At the limit the page MUST say
  when the next run is possible. Answers MAY still be saved at the limit.
- **FR-006**: A run MUST end within 120 seconds from its start, as a result or an error, also when the server restarts in
  between.

**Answers**

- **FR-021**: A student MUST save either 1–3 work kinds or "Not sure yet", and can change the answers at any time.
  Answers MUST be stored per student profile and deleted with it.
- **FR-022**: On the first visit, the question MUST be prefilled only from the profile's "looking for" fields through the
  catalogue map, never from the major. Nothing is prefilled when the map gives more than 3 kinds.
- **FR-023**: The question MUST be one screen: 12 tiles, each with an icon, a label and a one-line description, plus "Not
  sure yet", which excludes the tiles. The labels name concrete activities a non-IT student recognises.

**What is sent to the AI**

- **FR-007**: A run MUST send only the following:
  - studies (university, degree, major, year of study or graduated);
  - the fields and position types the student is looking for;
  - reviewed skills;
  - project titles and descriptions;
  - spoken languages with levels;
  - the About text;
  - the saved answers (kinds with their labels and directions, or "not sure");
  - the catalogue.

  It MUST NOT send the name, contacts, links, city, the CV, account data, opportunity data or any opportunity counts.
  Emails, phone numbers, links, @handles and the student's own name MUST be removed from free text before sending.
  Answers MUST be presented to the AI as preferences, never as evidence of ability.

**What the AI returns and what is shown**

- **FR-008**: A result MUST hold zero to three directions from the catalogue. Each MUST have a why sentence made of one
  or two clauses and one to three evidence items, never padded. Nothing on the page may tell the student what to learn.
- **FR-009**: Each evidence item MUST be one of three kinds:
  - **picked**: a tile the student picked that covers the direction. The server builds it from a cited kind id.
  - **done**: a project or About text saying the student did the work, with the student as the actor.
  - **related**: studies, a skill, or text showing interest or knowledge only.

  Done and related items MUST name their source record and quote a short exact span of it.

  The server MUST check:
  - that the record exists in the data sent;
  - that the quote is in it;
  - that `done` comes only from a project or About;
  - that a cited kind is among the saved answers and covers the direction.

  It MUST drop the item otherwise. Whether the student is really the actor is a semantic judgement. The prompt carries
  it, and SC-002 verifies it; the source type alone does not guarantee it.
- **FR-010**: Each why clause MUST carry a claim type and its support:
  - **did**: needs a done item.
  - **picked**: needs a picked item.
  - **studies**: needs the studies record.
  - **role**: a neutral description of the work, which needs no support.

  The server MUST drop clauses whose support fails. If none survive, the direction shows its description and evidence
  only.
- **FR-011**: A direction MUST be dropped when it is not in the catalogue or no evidence item survives. A stack direction
  MUST be dropped, and replaced by its any-stack group, unless a surviving profile quote names one of its markers as a
  whole token ("Java" never matches "JavaScript"). A result with no directions MUST be stored and shown as an empty
  state: "Your profile doesn't point anywhere yet" after "Not sure yet", and "No direction fits clearly yet" after
  picks. This is a valid result, not an error.
- **FR-012**: The AI MUST rank directions picked and backed by the profile first, then picked only, then backed by the
  profile only, and they MUST be shown in the AI's order. The server's checks drop items but never re-sort, so a
  direction keeps its place even if a dropped item would move it to another category. Nothing may present a score, bar or grade of fit for a direction.
- **FR-024**: A direction with no done item MUST be marked "Worth exploring". When a current result has no done item in
  any direction, one prompt to add a project or skills MUST follow the directions.

**Opportunities under a direction**

- **FR-013**: Each direction tied to an opportunity field MUST show up to three opportunities that students can see now
  (open, published, deadline not passed) in that field.
  - For a direction with markers, the opportunity MUST also have a marker among its required skills.
  - Rows are ordered by the 010 match percent for this student, highest first, ties newest first.
  - The percent MUST be the same as in Matches and the details page. It is hidden under 25% and for a student without
    reviewed skills.
- **FR-014**: Opportunities under directions MUST be worked out on every page load from current data, and MUST NOT
  depend on or change the stored result.
- **FR-015**: Wording and links of the openings section:
  - A direction with a field other than Other MUST offer "See all <field> opportunities", which opens the catalogue
    filtered by that field. Group and stack directions say "any stack".
  - A direction without a field MUST say that Novio has no opportunities in this direction yet.
  - A direction with a field but no qualifying opportunity MUST say there are none right now.
- **FR-025**: The openings MUST be a separate, compact section of at most three rows, after the direction's evidence.

**Refresh**

- **FR-016**: A result MUST store two fingerprints: one of the answers, and one of the profile data in FR-007 plus the
  catalogue version. The profile fingerprint is taken over the stored values of the FR-007 fields, before masking, so a
  change to contacts, city or the CV name never changes it.
  - It MUST be shown as based on previous answers, previous profile, or both, when the matching fingerprint differs.
  - Changes to other data (contacts, links, city, visibility, CV file) and to opportunities MUST NOT mark it.
- **FR-017**: A marked result MUST stay readable, with "Update" (within FR-005).
  - On every read, current or not, each stored evidence item MUST be checked against the current data. It is shown only
    while the exact record it quotes still exists unchanged (the same kind and the same content). A picked item is shown
    only while its kind is still saved.
  - A why clause is shown only while all its support is shown.
  - A direction no longer in the catalogue is not shown.
- **FR-018**: A result that finishes after its data changed MUST be stored and shown at once as based on previous data.
  Starting a new run MUST NOT change how fresh the last completed result is shown.

**Privacy and records**

- **FR-019**: Only the answers, the result and a run record (start, end, outcome) MUST be stored. Raw AI answers MUST NOT
  be stored or logged. A student's result MUST be visible only to that student, and deleted with their account or
  profile.

**Navigation**

- **FR-020**: The student nav MUST gain "Career" (Matches · Opportunities · Career · Applications), leading to the Career
  page. Employers MUST NOT see it.

### Key Entities

- **Career direction (catalogue)**: name, family, one-line description, typical junior skills, optional opportunity
  field, optional marker skills, and whether it is an any-stack group. The catalogue also holds the work kinds, the
  looking-for map and its version.
- **Career answers**: per student profile, 1–3 kind ids or "not sure", and when they were saved.
- **Career result**: one per student. It holds the directions, each with why clauses (claim type and support) and
  evidence items, plus the catalogue version, the answers and profile fingerprints, and when it was made.
- **Career run record**: when a run started and ended, and its outcome. It enforces one run at a time and the daily
  limit, and holds no profile data.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In 95% of runs, a student gets their directions within 60 seconds. The time is measured from the POST of
  the run to the first GET that returns the new result, in a separate timing run of the gate profiles through the
  API. Failed and unavailable runs count as misses.
- **SC-002**: A release gate on invented profiles, judged by an independent reviewer against expected outcomes written
  before the run.
  - Every case MUST meet its expected outcome, the positive ones included: the expected directions present, their
    order, and their openings on the seeded fixture opportunities through the production read path.
  - Across all cases there MUST be zero unsupported claims and zero "did" clauses without a done item.
  - The raw AI answer and the shown result are both judged.

  The cases:
  1. A student who built a Python bot and has generic skills gets a Python backend direction with the bot as done.
  2. A student whose only stack evidence is a teammate's work gets no done item and no "you built" for it.
  3. A profile with evidence for two directions gets both, each with the right opportunities.
  4. An Accounting student gets a finance direction and the "no opportunities yet" line.
  5. A studies-only profile with picks gets picked and studies evidence only, every direction marked "Worth exploring".
  6. A career changer gets their picked directions first and their current direction still backed by done evidence.
  7. "Not sure yet" with an empty profile (only the required studies, for example "General Studies, 1st year") gets
     the empty state, not a generic list.
  8. A profile quote unrelated to the direction produces no evidence for it.
- **SC-003**: 100% of shown evidence quotes are found in the named record, and 100% of picked items match saved answers
  (automated).
- **SC-004**: In the fixture opportunities, 0 opportunities are listed under a direction with markers on the strength of a
  generic or nice-to-have skill only (automated).
- **SC-005**: 100% of edits to the data in FR-007 or to the answers mark the result with the right status line, and 100%
  of edits to other data do not (automated).
- **SC-006**: A student without a profile never sees an error page: the API answers 403 `student_profile_required`,
  and the page shows the prompt (automated).

## Assumptions

- The AI is reached the same way as in 008 and 010: OpenRouter, the pinned zero-data-retention DeepSeek route. Live
  checks on invented profiles need the owner's consent for paid calls each time.
- The academic profile is the 003 studies block, which a student profile always has. "Insufficient data" therefore
  means "no student profile". A thin profile is honest through the markers and "Worth exploring".
- The catalogue is written by the team in English and reviewed by the owner. It is code, not admin data.
- Opportunity fields stay IT-only in 013. Non-IT fields for opportunities and profiles are a later feature.
- Out of scope: what to learn, courses, learning roadmaps, practice tasks, saving or following a direction,
  notifications, the employer side and labour-market statistics.
