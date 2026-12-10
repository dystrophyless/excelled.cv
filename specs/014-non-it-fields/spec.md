# Feature Specification: Non-IT fields for opportunities and profiles

**Feature Branch**: `014-non-it-fields`

**Created**: 2026-12-10

**Status**: Draft

**Input**: User description: "Non-IT fields for vacancies and the student profile 'looking for' fields (finance, marketing,
HR, logistics, engineering, education, medicine, law, etc.). Continuation of 013 career recommendations: non-IT career
directions must start showing vacancies."

## Clarifications

### Session 2026-12-10

- Q: Which non-IT fields, at what granularity? → A: The 13 fields of FR-001; Engineering is one field whose
  directions are told apart by skills.

## Context

Novio is not only for IT students. Today an opportunity's field and a student's "looking for" fields come from one fixed
list of eleven IT fields plus Other. Employers outside IT can only file their openings under Other, students outside IT
can only say "Other" or "not sure yet", and 013's career recommendations tell every non-IT student that Novio has no
opportunities in their direction yet (backlog note of 2026-12-09). This feature adds non-IT fields to that one list, so
the same field drives the vacancy form, the opportunity filter, the profile, matching and career recommendations.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - An employer publishes a non-IT opportunity in its own field (Priority: P1)

An HR specialist at a logistics company creates an internship "Junior supply chain analyst". In the field list they find
"Logistics and supply chain", pick it and publish. The opportunity shows that field everywhere: in their own vacancies,
in the student catalogue and on its details page.

**Why this priority**: Without opportunities in non-IT fields nothing else in this feature can show anything. It is
also the smallest slice that is useful on its own: employers stop filing everything non-IT under Other.

**Independent Test**: Create and publish a vacancy with a non-IT field, then open it as the employer and as a student;
edit it to another non-IT field and back.

**Acceptance Scenarios**:

1. **Given** an employer with a company profile, **When** they open the new-vacancy form, **Then** the field list
   offers the IT fields, the non-IT fields and Other, grouped so that IT and non-IT fields are easy to tell apart.
2. **Given** a published vacancy in "Finance and accounting", **When** a student opens the catalogue or the details
   page, **Then** the field is shown by its name, the same way IT fields are shown.
3. **Given** an existing vacancy in an IT field or in Other, **When** the feature ships, **Then** it keeps its field
   and nothing about it changes.
4. **Given** an employer editing a vacancy, **When** they move it from Other to "HR and recruiting" and save,
   **Then** the new field is shown everywhere, as with any other edit.

---

### User Story 2 - A non-IT student says what they are looking for and finds it (Priority: P1)

A third-year Finance student signs up. In "Looking for" they pick "Finance and accounting" (up to three fields, as
today). In Opportunities they filter by that field and see only finance openings. Their matches give the usual field
bonus to openings in fields they picked.

**Why this priority**: This is the student half of the same promise; together with Story 1 it is the MVP.

**Independent Test**: Complete onboarding with a non-IT field, edit Looking for to another non-IT field, filter the
catalogue by non-IT fields, and check that an opening in a picked field gets the field bonus in its match.

**Acceptance Scenarios**:

1. **Given** a student in onboarding at the Looking for step, **When** they choose to pick fields, **Then** they can
   pick any mix of IT and non-IT fields, up to three, each with a one-line description a first-year student
   understands.
2. **Given** a student whose profile has "Law", **When** they open their profile, **Then** "Law" is shown in Looking
   for, and they can change it in the Looking for section editor.
3. **Given** the student catalogue, **When** a student filters by "Marketing" and "Sales and business development",
   **Then** only opportunities in those two fields are listed, and the chosen filters survive a reload, as today.
4. **Given** a student looking for "Engineering" and an engineering opportunity whose skills they partly have,
   **When** they see its match, **Then** the field counts as a match exactly as an IT field does today.
5. **Given** an employer's recommended candidates for a non-IT opportunity, **When** a candidate looks for that field,
   **Then** the field counts for the candidate the same way.

---

### User Story 3 - Non-IT career directions show real opportunities (Priority: P1)

An Accounting student opens Career. Their recommendations include an accounting direction. Instead of "Novio has no
opportunities in this direction yet", the direction now lists current opportunities in "Finance and accounting" that
fit it, and offers the link to all opportunities in that field, as IT directions already do.

**Why this priority**: This is the reason for the feature (continuation of 013).

**Independent Test**: With published opportunities in a non-IT field, open Career for a student whose recommendations
include a direction in that field; check the listed opportunities and the field link; then close those opportunities
and check the "none right now" state.

**Acceptance Scenarios**:

1. **Given** every non-IT direction in the career catalogue, **When** the feature ships, **Then** each one belongs to a
   field, and no direction is left saying that Novio has no opportunities in it.
2. **Given** an accounting direction and published finance opportunities, **When** the student opens Career, **Then**
   the direction lists up to three current opportunities that fit it, ranked as IT directions are, with the link to all
   opportunities in that field.
3. **Given** no current opportunities in that field, **When** the student opens Career, **Then** the direction says
   there are no opportunities right now and still offers the field link, as IT directions do.
4. **Given** a student whose recommendations were made before this feature, **When** they open Career, **Then** their
   non-IT directions show opportunities without a new AI run, and nothing asks them to refresh only because of this
   change.
5. **Given** several directions that share one field (for example mechanical and civil engineering), **When** the
   student sees them, **Then** each one lists the opportunities that fit that direction rather than the same list
   repeated.
6. **Given** the "What kind of work do you like" step of Career, **When** a student picks a kind of work that covers
   non-IT directions, **Then** it relates to the new fields as IT kinds relate to IT fields today.

---

### User Story 4 - Demo data shows non-IT fields at work (Priority: P3)

The demo and test data include a few non-IT companies, opportunities and students, so a demo of Career, Matches and
recommended candidates works for an Accounting, a Marketing and an Engineering student, not only for developers.

**Why this priority**: Needed to show and test the feature end to end, but no user depends on it.

**Independent Test**: Load the demo data into an empty database and walk Story 3 with a seeded non-IT student.

**Acceptance Scenarios**:

1. **Given** the demo data loaded, **When** a seeded Accounting student opens Career, Matches and Opportunities,
   **Then** each shows finance opportunities.
2. **Given** the demo data loaded, **When** a seeded employer opens recommended candidates for a non-IT opportunity,
   **Then** students who look for that field appear.

### Edge Cases

- A vacancy or profile saved with a field that the current list no longer offers (the retired `data` field) keeps
  being handled as today; no new field is retired by this feature.
- A link or bookmark to the catalogue with an unknown field filter value is ignored the same way as today, not an error.
- A student picks three non-IT fields and then tries a fourth IT one: the three-field limit applies to the whole list,
  not per group.
- The field list roughly doubles in length: the pickers (onboarding cards, profile editor, vacancy form, catalogue
  filter) must stay usable on a phone without endless scrolling.
- Opportunities filed under Other before this feature stay in Other; Novio does not move them into a new field by
  itself. Employers can move them by editing.
- A non-IT opportunity with no listed skills has no match percent, the same as an IT one today.
- Profile analysis (008) receives a non-IT target field: the advice stays about the student's own profile and does not
  start judging the student against an imagined job, as today for IT targets.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Novio MUST offer one fixed list of fields shared by vacancies and student profiles, made of the current IT
  fields, these new non-IT fields, and Other last:

  | Field | One-line description (draft, final wording in design) |
  |---|---|
  | Finance and accounting | Keeps a company's money in order: accounts, audit, budgets, financial analysis |
  | Marketing | Helps people find and choose a product: research, campaigns, content, social media |
  | Sales and business development | Finds clients and partners and closes deals |
  | HR and recruiting | Finds, hires and supports a company's people |
  | Logistics and supply chain | Moves goods on time: purchasing, warehouses, transport |
  | Project management | Plans projects and keeps the team on time and on budget |
  | Engineering | Designs and builds real things: machines, buildings, power, oil and gas |
  | Education and teaching | Teaches and trains children, students or adults |
  | Medicine and healthcare | Treats patients and works in clinics, hospitals and labs |
  | Law | Advises on the law, drafts contracts, represents clients |
  | Media and journalism | Writes, edits and produces news, articles and video |
  | Graphic design | Creates visuals: branding, illustrations, print and social media graphics |
  | Translation and languages | Translates and interprets texts and speech between languages |

- **FR-002**: Other MUST stay and its description MUST no longer suggest it is only for IT roles.
- **FR-003**: Every place that shows or accepts a field — vacancy create and edit, the employer's vacancy list and page,
  the student catalogue card, filter and details, the student onboarding and profile editor, the student profile, the
  employer's candidate and applicant views — MUST accept and show the new fields by name, with no IT-only wording left
  around them.
- **FR-004**: Wherever the full field list is shown for picking, IT and non-IT fields MUST be visibly grouped, and the
  picker MUST stay usable on a phone with the longer list.
- **FR-005**: The student's Looking for MUST keep its limit of three fields across all groups, and the "not sure yet"
  choice MUST stay.
- **FR-006**: Matching (student Matches and the percent on opportunities, employer recommended candidates, applicant
  match) MUST treat a non-IT field exactly like an IT field; the scoring rules do not change.
- **FR-007**: The student catalogue MUST filter by any of the new fields, alone or combined with other fields and
  filters, as it does today.
- **FR-008**: Every non-IT direction in the career catalogue MUST be linked to a field from FR-001; no direction may be
  left without a field, so the "no opportunities in this direction yet" state no longer occurs for current directions.
- **FR-009**: When several directions share one field, each direction MUST list only the opportunities that fit that
  direction (as 013 already does for IT directions that share a field).
- **FR-010**: Each non-IT kind of work in Career's "What kind of work do you like" step MUST be related to the matching
  new fields, so a student's Looking for fields and their picked kinds agree as they do for IT.
- **FR-011**: Recommendations saved before this feature MUST show opportunities for their non-IT directions on the next
  visit without a new AI run and without being marked out of date only because of this change.
- **FR-012**: Existing vacancies and profiles MUST keep their fields unchanged; nothing is reclassified automatically.
- **FR-013**: The demo and test data MUST include non-IT companies, opportunities and students covering at least finance,
  marketing and engineering.
- **FR-014**: Profile analysis (008) MUST accept the new fields as target fields; its advice for a profile with a
  non-IT target MUST be checked on an invented non-IT profile before release.

### Key Entities

- **Field**: one entry of the fixed list shared by vacancies and student profiles — a stable value, a display name, a
  one-line description and its group (IT or non-IT). Other belongs to neither group and is shown last.
- **Career direction** (from 013): gains a field for every non-IT direction; directions that share a field are told
  apart by the skills that mark them.
- **Kind of work** (from 013): its relation to Looking for fields extends to the new fields.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With the demo data loaded, 100% of the non-IT career directions shown to the seeded non-IT students list
  at least one opportunity or the "none right now" state with a field link; none says Novio has no opportunities in the
  direction.
- **SC-002**: An employer can find and pick a non-IT field in the vacancy form in under 10 seconds, and a student can
  pick a non-IT field in onboarding in under 15 seconds, on desktop and on a phone.
- **SC-003**: All vacancies and profiles that existed before the release show the same field after it (0 changed).
- **SC-004**: A non-IT student looking for a field and an opening in that field get the same field bonus in the match as
  an IT student and an IT opening with the same skills overlap (verified by test).
- **SC-005**: No paid AI call is needed to make existing saved recommendations show non-IT opportunities.

## Assumptions

- Fields stay a fixed list maintained by Novio; employers and students cannot add their own.
- The company's Industry (in the company profile) is a separate list and is not changed by this feature.
- The three-field limit for Looking for stays as it is.
- The matching rules (skills overlap plus a fixed bonus for a looked-for field) stay unchanged; only the list of fields
  grows.
- The career directions themselves (which directions exist, their names and summaries) stay as in 013; this feature
  only gives the non-IT ones a field and, where directions share a field, the skills that tell them apart.
- The profile analysis prompt is already field-neutral; it is not changed unless the FR-014 check shows a problem. That
  check runs on invented data and, as a paid call, only with the owner's consent.
- The skills suggestions combobox already offers any skill employers and students have entered, so non-IT skills need no
  separate list.
- UI changes (grouped field pickers and filter, new labels) go through `/speckit-design` before implementation.
