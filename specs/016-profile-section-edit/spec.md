# Feature Specification: Edit the student profile by section

**Feature Branch**: `016-profile-section-edit`

**Created**: 2026-12-12

**Status**: Approved by the product owner, 2026-12-12; amended the same day in design review: the owner rejected the menu of
sections, each section of My profile gets its own Edit button instead

**Input** (original wording; the menu was dropped, see Status): "'Edit profile' opens a short menu of sections (About you, Studies, Looking for, Work
experience, Projects, Languages, Contacts) and each opens its own short editor with Cancel and Save next to the fields.
Projects and Work experience edit one entry at a time. Analysis steps open their section directly. A section save must
send only that section's changes and keep the profile version check. Company profile and vacancy edit stay as they are."

## Context

Profile editing is one long form with seven sections. A student who wants to change a phone number scrolls past
everything else, and the only way to save is a bar that covers the bottom of the screen. Links from Profile Analysis,
Career and My profile already point at a section, but only scroll the same long form.

Saving also sends the whole profile. When the profile was changed in another tab, saving again after the conflict
message overwrites every section, including the ones the student did not touch in this tab.

The first design opened a separate menu of sections. The owner rejected it: My profile already shows the sections, so the
way to edit each one belongs there.

Four redesigns of the bar at the bottom were rejected by the product owner. This feature removes the need for it.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Change one section and leave (Priority: P1)

A student has a new phone number. On My profile they press Edit next to Contacts, change the number and press
Save right below the fields. They are told it is saved and are back at My profile.

**Why this priority**: This is the reason for the feature: a small change takes a short screen, not a long form.

**Independent Test**: Edit and save each of About you, Studies, Looking for, Languages and Contacts, and check that My
profile shows the change and that the other sections are the same as before.

**Acceptance Scenarios**:

1. **Given** a student on My profile, **When** they look at any section it shows, **Then** that section has its own Edit
   button, and there is no general "Edit profile" button or menu of sections.
2. **Given** My profile, **When** they press a section's Edit, **Then** they see only that section's fields, filled with the
   current data, with Cancel and Save directly after the last field.
3. **Given** a changed section with valid data, **When** they press Save, **Then** the change is stored, a short
   confirmation is shown, and they return to where they opened the section from.
4. **Given** an invalid value, **When** they press Save, **Then** nothing is stored, the message is next to the field,
   the first invalid field has the focus and everything typed is still there.
5. **Given** a section with unsaved changes, **When** they press Cancel, go back, follow another link or close the tab,
   **Then** they are asked to confirm before the changes are lost; without changes they leave at once.
6. **Given** an open section where nothing was changed, **When** they press Save, **Then** they return as after a save,
   the stored profile is not touched and no "saved" confirmation is shown.

---

### User Story 2 - Edit one project or one work experience entry (Priority: P1)

A student with six projects wants to fix one description. They open Projects, see their six projects by title, open
one, change the description and save. The other five are never shown as form fields and are not changed.

**Why this priority**: Projects and Work experience make the long form long: up to 20 entries with large text fields.

**Independent Test**: With several entries, add, edit and remove one entry in each of the two sections, and check that
the others are unchanged.

**Acceptance Scenarios**:

1. **Given** a student with entries, **When** they open Projects or Work experience, **Then** they see their entries in
   the order My profile shows them, each recognisable (project title; role, organisation and period), and a way to add one.
2. **Given** the list, **When** they open an entry, **Then** they see only that entry's fields with Cancel and Save
   directly after them, and a way to remove the entry.
3. **Given** a changed entry, **When** they save, **Then** only that entry changes; the others keep their content and order.
4. **Given** a student adding an entry, **When** they save it, **Then** a project is placed last, and a work experience
   entry is placed by its dates as today.
5. **Given** an existing entry, **When** they choose to remove it, **Then** they are asked to confirm, and after
   confirming only that entry is gone.
6. **Given** 10 entries in a section, **When** they look for a way to add another, **Then** none is offered and the
   limit is explained.
7. **Given** no entries, **When** they open the section, **Then** they see a short neutral message and the way to add
   one. Work experience does not suggest that experience is expected.

---

### User Story 3 - Arrive at the right section from elsewhere and return (Priority: P2)

A Profile Analysis step suggests a clearer project description. "Edit projects" opens Projects directly. The student opens the project, pastes the new wording, saves, and is back at the same step, marked as edited.

**Why this priority**: The analysis is the main reason to come back to the profile. Today its links land in the middle
of a long form.

**Independent Test**: Follow every link that points at a section from Profile Analysis, Career and My profile; save
and cancel from each.

**Acceptance Scenarios**:

1. **Given** an analysis step about a section, **When** the student follows its edit action, **Then** that section opens
   directly and the way back is named "Profile analysis".
2. **Given** a section opened from an analysis step, **When** they save a change, **Then** they return to that step and
   it is marked as edited, as today. **When** they cancel or save without changes, **Then** they return to the step
   and it is not marked.
3. **Given** Career's "Add a project", **When** the student saves the project or cancels out of Projects, **Then** they
   return to Career.
4. **Given** an "Add" action on My profile (city, About, GPA, projects, languages, contacts, work experience), **When**
   the student follows it, **Then** the section holding it opens with the focus on that field, and for an empty list
   section the new entry is open. After saving they return to My profile.
5. **Given** an analysis step that concerns no single section, **When** the student follows its edit action, **Then**
   My profile opens, where every section has its Edit button.
6. **Given** an old link or bookmark to a section of the long form, **When** it is opened, **Then** the same section opens
   in its new editor; an unknown section, or none, opens My profile.

---

### User Story 4 - Two tabs do not overwrite each other (Priority: P2)

A student has Contacts open in one tab and saves a new project in another. Saving Contacts tells them the profile was
changed elsewhere. They save again: the phone number is stored and the new project is still there.

**Why this priority**: It closes a data loss that exists today. It is less frequent than the everyday paths above.

**Independent Test**: Open two tabs, save different sections, then the same section, then the same entry, and compare
the stored profile with what each tab was told.

**Acceptance Scenarios**:

1. **Given** the profile was saved elsewhere after the section was opened, **When** the student saves, **Then** nothing
   is stored, they are told the profile changed, what they typed stays, and they can load the latest version or save again.
2. **Given** that message, **When** they save again, **Then** only this section (or this entry) is replaced; changes
   made elsewhere to other sections and other entries stay.
3. **Given** that message, **When** they load the latest version, **Then** the section shows the stored data.
4. **Given** an entry that was removed elsewhere, **When** the student saves or removes it, **Then** they are told it no longer
   exists, what they typed stays readable, and they can add it as a new entry or go back to the list. It is never silently
   recreated and another entry is never changed in its place.

---

### Edge Cases

- The section cannot be loaded: an error with a way to try again; the way back still works.
- Saving fails (connection, server): what was typed stays, the student is told and can try again.
- Save is pressed twice quickly: one save; an added entry is not added twice.
- The connection drops after an add was stored but before the answer arrived: trying again meets the conflict message,
  not a silent second copy.
- Another section holds data that today's rules would refuse: it does not block saving this section.
- An entry is added elsewhere and brings the list to 10 while the student fills in a new one: saving is refused with
  the limit explained and the text stays.
- A student changes the degree so the stored year of study no longer fits: both are in Studies and are checked together.
- The address of an entry that does not exist, or of another student's entry: the section's list opens with a note
  that the entry was not found; nothing about another student's data is revealed.
- The session ends while a section is open: as for any other page today.
- A student without a profile, or an employer, opens a section address: the same redirect as Edit profile today.
- A page opened before the release still saves the whole long form, exactly as before the release: the first save after a change
  made elsewhere is refused with the conflict message, and a second save replaces the whole profile with that page's copy. This is
  the old behaviour, it ends when the page is reloaded, and FR-010 and FR-013 do not cover it.
- Another person signs in to this browser while a section is open in another tab: a save from the old tab is refused and never
  reaches the other person's profile.
- The student keeps the form open while its entry disappears, or the list fills up, in fresh data: the form and the typed text stay
  (removed elsewhere, or limit); the student is not moved to the list.

## Requirements *(mandatory)*

### Functional Requirements

**Sections**

- **FR-001**: Every section shown on My profile MUST have its own Edit button that opens that section's editor. The name and
  city at the top have one too (About you). There MUST be no menu of sections and no general Edit profile button. A section
  My profile does not show because it is empty is reached by its "Add" action, as today. Skills and the CV stay as they are.
- **FR-002**: Each section MUST have its own address that can be opened directly, reloaded and reached with the browser's
  back and forward. The same holds for each existing entry and for a new entry of Projects and Work experience.
- **FR-003**: A section MUST show only its own fields. The fields, their limits, rules and messages stay as today:
  About you (full name, city, About), Studies (university, degree, major, year of study, GPA), Looking for (position
  types, fields), Languages (the whole list at once), Contacts (phone, WhatsApp, Telegram, LinkedIn, GitHub, website).
- **FR-004**: Cancel and Save MUST be placed directly after the section's fields, in the flow of the page. Profile editing
  MUST NOT have a floating or fixed bar for saving or leaving.
- **FR-005**: Leaving a section with unsaved changes MUST ask for confirmation, by any way of leaving including Cancel.
- **FR-006**: Saving without changes MUST NOT alter the stored profile or make a saved analysis, career result or match out
  of date.

**Entries**

- **FR-007**: Projects and Work experience MUST list their entries and edit, add or remove one entry at a time. Removing
  MUST be confirmed and takes effect at once, without a separate save.
- **FR-008**: Adding, editing or removing one entry MUST NOT change the content or relative order of any other entry.
  Existing order rules stay: projects in their stored order with new ones last, work experience by dates.
- **FR-009**: The limit of 10 entries per section MUST hold on every way of saving.

**Saving**

- **FR-010**: A save MUST carry only the section (or the one entry) being edited, and MUST NOT change any other section,
  whatever it holds.
- **FR-011**: A save MUST check only the rules of the section (or entry) being edited.
- **FR-012**: Every save and removal MUST be refused when the profile was changed since the student's copy was loaded, and
  the refusal MUST bring the current profile. Two saves at the same moment MUST NOT both succeed from the same copy.
- **FR-013**: After a refusal the student MUST be able to load the latest version or save again; saving again replaces
  only this section or entry (US4).
- **FR-014**: An entry MUST be identified so that a save or removal can only reach the entry the student opened, even when
  entries were added, removed or reordered meanwhile.
- **FR-015**: Students MUST be able to read and change only their own sections and entries. A save MUST name the account the form was
  opened for, and MUST be refused when another account is signed in.
- **FR-016**: Anything computed from the profile (analysis, career, matches, candidates) MUST become out of date by the same
  rules as today, whichever section was saved. Upgrading to this version MUST NOT by itself make any of it out of date.

**Arriving and returning**

- **FR-017**: Profile Analysis, Career and the "Add" actions on My profile MUST open their section directly. Old section
  links MUST keep working.
- **FR-018**: After a save or a removal the student MUST return to the page that sent them to editing (the analysis step,
  Career or My profile's "Add"). Without such a page, a section returns to My profile and an entry to its list; the list leads back to My profile. Cancel does
  the same, except that Cancel in an entry returns to the list whenever the section has entries.
- **FR-019**: A return place MUST be accepted only for Profile Analysis, Career and My profile; any other is ignored.
- **FR-020**: An analysis step MUST be marked as edited only after its section was actually changed.

**Unchanged**

- **FR-021**: Student onboarding, My profile's content (apart from the Edit buttons), employer views, Company profile and vacancy editing MUST NOT change.

### Key Entities

- **Profile section**: one of seven named parts of a student profile, with its own fields and rules.
- **Project / Work experience entry**: as today, plus a lasting identity that lets one entry be edited on its own.
- **Profile version**: one counter for the whole profile; every section or entry save moves it forward.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: From My profile, a student reaches the fields of any single-form section in 1 selection, and of an existing
  project or work experience entry in 2.
- **SC-002**: With a full profile (10 projects, 10 work experience entries, 10 languages), About you, Studies, Contacts and
  one project entry each fit, with their Cancel and Save, within two screen heights on a 1440 × 900 desktop.
- **SC-003**: In two-tab tests over every pair of different sections, 0 changes made in the other tab are lost.
- **SC-004**: 100% of section links in Profile Analysis, Career and My profile open the right section and return to the page
  they came from.
- **SC-005**: After any section save, every other section of the stored profile is identical to before in 100% of tests.
- **SC-006**: The product owner approves My profile with its Edit buttons and the section editors in the running prototype before implementation.

## Assumptions

- The sections keep today's names; the backlog's "Education" is "Studies".
- After a save the student returns to My profile, where they see the change and can edit another section.
- The version check covers the whole profile, as today: a save elsewhere in another section also shows the conflict message,
  and saving again is then safe.
- Languages stay one short editor: an entry is two small fields.
- Reordering projects by hand is not offered today and stays out of scope.
- An analysis step names a section, not a particular entry, so it opens the section's list; opening the exact project is
  out of scope.
- No AI prompt, schema or paid call changes in this feature.
- Versioned as 0.16.0.
