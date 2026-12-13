# UI spec: Edit the student profile by section

**Feature**: `016-profile-section-edit` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-13)
**Designer**: ui-designer · **Prototype**: `/prototypes/016-profile-section-edit`

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference template | User stories |
|---|---|---|---|---|---|---|
| S1 | My profile, with an Edit button in every section | `/app/profile` | Student / `StudentLayout`, Container `page` | Detail (own profile), unchanged | `/styleguide/templates/profile` | US1, US3 |
| S2 | Section form: About you, Studies, Looking for, Languages, Contacts | `/app/profile/edit/about-you`, `/studies`, `/looking-for`, `/languages`, `/contacts` | Student / Container `content` | Form | `/styleguide/templates/form` | US1, US3, US4 |
| S3 | Projects list | `/app/profile/edit/projects` | Student / Container `content` | Form, as an index of entries | `/styleguide/templates/form` | US2, US3 |
| S4 | Project form (existing, new) | `/app/profile/edit/projects/:entryId`, `/projects/new` | Student / Container `content` | Form | `/styleguide/templates/form` | US2, US4 |
| S5 | Work experience list | `/app/profile/edit/experience` | as S3 | as S3 | | US2, US3 |
| S6 | Work experience form (existing, new) | `/app/profile/edit/experience/:entryId`, `/experience/new` | as S4 | Form | | US2, US4 |

**Archetype decision.** Round 1 put a menu of seven sections before the forms; the owner rejected it (see the log). There is no
menu or index page any more. S1 is the existing My profile (Detail, own profile) with Edit buttons added; `/app/profile/edit`
redirects to it. S3 / S5 are the Form archetype's list of one section's entries (`PageHeader` + link tiles from `Card interactive`
and the My profile entry shape); S2 / S4 / S6 are Form. No NEW-ARCHETYPE and no new kit component.

## 2. Screen details

### Decisions the owner should look at

1. **An Edit button in every section of My profile, nothing else added.** It sits at the right of the section title (the `actions` slot of
   `Section`), ghost, small, pencil icon, visible text "Edit", accessible name "Edit <section>" ("Edit work experience"). It is always
   visible, also on phones. "Edit skills" now reads "Edit" too (name unchanged). The name and city at the top have the same button
   ("Edit name and city", leads to About you). The general "Edit profile" header button is gone; the header keeps "Profile analysis" (desktop button, text link under the title below 1024) or nothing.
2. **Empty sections stay as they are.** An empty section that is hidden stays hidden and is reached by the checklist's "Add". About and Work
   experience keep their own invitation ("Write about yourself", "Add work experience") and get no Edit button until they have content, so
   no two buttons do the same thing. Work experience never suggests that experience is expected.
3. **Where Edit leads:** name and city `/about-you`; About `/about-you#about`; Education `/studies`; Looking for `/looking-for`; Work experience `/experience`
   and Projects `/projects` (the list, then an entry); Languages `/languages`; Contacts `/contacts`. Save and Cancel return to My profile; the back link says "Profile".
4. **Cancel and Save are the last row inside the form card**, right-aligned (two equal buttons on phones). Cancel secondary, Save the one primary.
   Nothing floats, sticks or fixes. Messages about a refused save sit directly above this row.
5. **Remove sits below the card, apart, left**, as a quiet ghost button with a trash icon and the object in the label, asking first in a dialog whose
   safe button ("Keep it") takes the focus. The soft-red `destructive` variant in the same place is the louder alternative.
6. **Conflict and "gone" keep the student's text**; for "gone" the actions become "Back to projects" and "Save as new project".

### S1 — My profile

**Goal**: unchanged (read the profile, manage the owner panel). New: change any section from where it is shown.

**Layout**: unchanged (`PageHeader` "My profile", `TwoColumn` main card + owner tray). Added only:
```
identity block:   [avatar] [name / facts]                      [Edit]      aria-label "Edit name and city"
Section title row: "Looking for" … [Edit]   (ghost sm, pencil)             aria-label "Edit looking for"
  same for About (only with text), Education, Skills ("Edit", name "Edit skills"), Work experience (only with entries),
  Projects, Languages, Contacts (the last three are drawn only when they have content)
PageHeader actions: [Profile analysis] on desktop; text link under the title below 1024; none when the analysis entry is absent
```
**Placement of the Edit button (round 3, measured at 1440 and 390)**: its label is centred on the title line (name line for the identity block; first line on phones), within 0.5 px, and ends 1 px short of the card's content edge (the divider's right end). The title-to-divider gap is 24 px with and without an Edit button. Done in `profiles.module.css` / `skills.module.css` (`.editAction`, `.editActionName`) by pulling the 32 px button back to the 24 px title row (negative block margin) and giving its 12 px padding back at the right (negative right margin, tokens only); the button keeps its full 32 px hit area and an unclipped focus ring (inside the card's 24 px padding). The shared `Section` is untouched.

**Copy**: button text "Edit" everywhere; no other text changes. `default` now has skills (so Skills' Edit is shown). **Test hooks**: `section-edit` on each button (named "Edit <section>").
**States** (`?state=`): default (full) · sparse (only the required facts: no City, About, GPA, entries, languages, contacts; the checklist and both invitations show; only Looking for and Education have Edit) · long · no-analysis (header without any action; a state of the View only: the real page always offers Profile analysis) · loading (no Edit buttons) · error (as today).
**Responsive**: the Edit button stays on the title row on phones; a long name wraps beside it. The employer's views of a student do not use `StudentProfileView` and get no Edit button.

### S2 — Section form

**Goal**: change one section and leave.

**Layout**:
```
PageHeader: eyebrow BackLink {back label} · title {section name}
ErrorSummary (Alert error, only when ≥ 2 fields are wrong)
Card padding=lg → <form aria-label={section}> (Stack 16)
  the section's fields (unchanged fields, hints and messages)
  SaveAlert (only after a refused save)
  Cancel (secondary) · Save (primary)       ← right-aligned; two equal columns below 640
LeaveDialog
```
Fields per section: **About you** full name · city (`#city`) · About me (`#about`); **Studies** university · major ·
degree + year of study · GPA (`#gpa`); **Looking for** position type · fields of work + "I'm not sure yet"; **Languages**
the whole list (rows, "Add language", the ghost trash per row); **Contacts** phone · WhatsApp · Telegram · LinkedIn · GitHub · Website.
No section has a description: names, field labels and hints already say what to do.

**Copy**:
| Element | Text |
|---|---|
| Back link | "Profile" (default) · "Profile analysis" · "Career" |
| Title | the section name |
| Cancel / Save | Cancel · Save (loading while saving; Cancel disabled) |
| Toast after a stored change | "Changes saved" (as today); none when nothing changed |
| Summary | "Fix 2 fields to save" + the names (as today) |
| Save error (Alert error) | "Couldn't save" · "Check your connection and try again. Nothing you typed is lost." |
| Conflict (Alert warning + secondary sm "Load latest version") | "Your profile was changed elsewhere" · "Nothing was saved. Save again to keep what you typed, or load the latest version." |
| Toast "Load latest version" | "Loaded the latest version" |
| Leave dialog | "Leave without saving?" · "You have unsaved changes. They'll be lost if you leave this page." · [Keep editing] [Leave without saving] (as today) |
| Load error | "Couldn't load this section" · "Check your connection and try again." · Try again |

**States** (all per section unless noted):
| State | What the user sees | Real trigger |
|---|---|---|
| default | fields filled with the stored data | loaded |
| empty (About you, Languages, Contacts) | optional fields empty, "Add" arrivals land here | nothing stored |
| long (About you) / ten (Languages) | long About text; 10 languages (the add button is replaced by "You've added 10, the maximum") | |
| invalid | messages under the fields, the summary when ≥ 2, focus on the first | Save with invalid data |
| saving | Save loading, Cancel disabled | request in flight |
| save-error | error Alert above the buttons, typed values stay | network / 5xx |
| conflict | warning Alert above the buttons with Load latest version; typed values stay; Save again replaces this section only | 409 |
| leave | Leave dialog open over the dirty form | Cancel / back / link with changes |
| loading / error | skeleton of the fields (same count) / EmptyState error | query |
| from-analysis | back link "Profile analysis" | `?back=` |

**Interactions**:
- Save with valid, changed data: one request, toast, then to `back` (+ `edited` for an analysis step), else My profile.
- Save with nothing changed: no request, no toast, same return. Cancel without changes: leaves at once; with changes:
  the Leave dialog. Enter in a one-line field saves like the button.
- After a refused save the page scrolls to the message and the Save button keeps its place.
- A field hash focuses and scrolls to that field, clear of the sticky header.

**Responsive**: 760 content width (full width < 760 with the 16 px gutter). Field grids switch as today (200 px min). Buttons are
`md` (40 px) and fill their half of the row on phones.

**Test hooks**: form `section-form` (`data-section-form=<id>`), `form-actions`, `form-cancel`, `form-save`, `save-error`,
`conflict-alert`, `leave-dialog`; existing field test ids stay (`student-city`, `university-input`, `gpa-input`, …).

### S3 / S5 — Projects and Work experience lists

**Goal**: see the entries, open one, add one.

**Layout**:
```
PageHeader: eyebrow BackLink {back label} · title "Projects" | "Work experience" · actions [Button primary sm + "Add project" | "Add work experience"]
PageBody
  (Alert info "entry not found", when the address pointed at an entry that does not exist)
  <ul> one tile per line: [iconTile project | experience] [title / one muted line] [chevron]
```
A tile: **project** = title, then the first line of its description (a "- " prefix removed), else the link without scheme;
**work experience** = role, then `{organisation} · {period}` ("Brightline Soft · Jun 2026 – Aug 2026", "Self-employed · Sep 2025 – present").
Title and line are each cut to one line (the work experience line may take two, so the period stays visible, as in the approved `long` frame); the form shows them whole. Order as My profile: projects as stored, work experience
by dates (current first).

**Copy**:
| Element | Text |
|---|---|
| Back link | "Profile" (no `back`) · "Profile analysis" · "Career" |
| Add (header, primary) | Add project · Add work experience |
| Empty (Card + EmptyState, the primary lives here, the header has none) | Projects: "No projects added" · "A course project, a bot or a site you built can go here." · [Add project]. Work experience: "No work experience added" · "Internships, jobs, volunteering and freelance work can go here." · [Add work experience] |
| 10 entries (header description; the Add button is gone) | "You've added 10, the maximum. Open one to remove it before adding another." |
| Entry not found (Alert info) | "That project wasn't found. It may have been removed." · "That work experience entry wasn't found. It may have been removed." |
| Error | "Couldn't load your profile" · "Check your connection and try again." · Try again |

The empty Work experience says "can go here": it permits, it never expects. Both empty states carry the same shape.

**States**: default · one (1 entry) · ten (limit text, no Add) · long (a 120-character project title, a long role and organisation) ·
empty · not-found (note above the list) · from-career / from-analysis / from-profile (back link) · loading (3 tile skeletons) · error.

**Interactions**: tile → the entry form; Add → the new-entry form; with 10 entries `/new` opens this list instead (container rule).

**Responsive**: always one column; on phones the primary Add wraps under the title (PageHeader's own wrap).

**Test hooks**: `entry-list` (list named "Projects" / "Work experience"), `entry-tile` with `data-id`, `add-entry`, `entry-not-found`.

### S4 / S6 — Entry form (project, work experience)

**Goal**: change, add or remove one entry.

**Layout**:
```
PageHeader: eyebrow BackLink {the list, or where the student came from} · title "Edit project" | "New project" | "Edit work experience" | "New work experience"
ErrorSummary (≥ 2 wrong fields)
Card padding=lg → <form> (Stack 16)
  project: Title · What it does (optional, counter) · Link (optional)
  work experience: Role | Organisation · Kind · Start | End (month + year) · "I currently work here" · What you did (optional, counter)
  SaveAlert (after a refused save)
  Cancel (secondary) · Save (primary)
(existing entry only) ghost sm "Remove project" | "Remove entry", trash icon, left, 56 px below the card (as in the approved frames)
RemoveDialog · LeaveDialog
```

**Copy** (additional to S2):
| Element | Text |
|---|---|
| Remove button | Remove project · Remove entry |
| Remove dialog | title "Remove this project?" / "Remove this work experience?" · body "“{title}” will be removed from your profile. This can't be undone." (work experience: "“QA intern, Brightline Soft” …") · [Keep it] (safe, takes the focus) [Remove project] / [Remove entry] (destructive) |
| Toast after removing | "Removed" (the real page: "Project removed" / "Work experience removed") |
| Gone (Alert warning) | "This project was removed elsewhere" · "What you typed is still here. Save it as a new project, or go back to your projects." · work experience: "This entry was removed elsewhere" · "… Save it as a new entry, or go back to your work experience." |
| Gone: actions | Cancel → "Back to projects" / "Back to work experience"; Save → "Save as new project" / "Save as new entry"; the Remove button is gone |
| Limit on save (Alert warning) | "You already have 10 projects" / "You already have 10 work experience entries" · "Remove one to save this one. What you typed stays here until you leave." |
| Not found (an unknown or foreign id) | no form: the list opens with the "not found" note |

**States**: default (existing entry) · new · invalid · saving · save-error · conflict · **gone** · **limit** · remove-confirm ·
removing (dialog button loading, Close and Esc inert) · leave · long (long title, 1 500-character text) · loading · error.

**Interactions**:
- Save: only this entry changes (a project is placed last when new, work experience by its dates). Cancel: the list while the
  section has entries, else `back`. Save and Remove return to `back` (+ `edited`) when there is one, else to the list.
- Remove: confirm → takes effect at once, no Save → toast → return. If the entry is gone meanwhile the dialog closes and the form
  shows the "gone" state with the typed text.
- Conflict: Load latest version loads this entry's stored data; Save again replaces only this entry.

**Responsive**: as S2; Remove stays left on phones, below the card, with the same distance.

**Test hooks**: `entry-form` (`data-section-form=projects|experience`), `remove-entry`, `remove-dialog`, `keep-entry`, `confirm-remove`,
`gone-alert`, `limit-alert` plus S2's.

## 3. Components

- Existing, reused as they are: `StudentProfileView` (Edit buttons added), `Section` `actions`, `StudentLayout`, `Container`, `PageHeader`, `BackLink`, `PageBody`, `Card` (`interactive`), `Button`,
  `Alert`, `EmptyState`, `Modal`, `Skeleton`, `Icon`, `toast`, all the field components of `parts.tsx` (unchanged text, limits,
  hints, messages), `LeaveDialog`, `ErrorSummary`.
- Extracted so the old rows keep working: `ProjectFields` and `ExperienceFields` (the fields of one entry; `ProjectRows` and
  `ExperienceRows` now call them).
- `SectionEdit` in `profile-parts.tsx` (the Edit button). View-private parts in `views/edit-parts.tsx`: `Tile` (list entries: Card interactive + Link + the My profile entry shape), `TileSkeleton`,
  `FormActions`, `SaveAlert`, `RemoveDialog`, `FieldsSkeleton`. Not exported to the kit.
- `features/profiles/sections.ts`: the seven sections (id, name) and the entry nouns.
- **New components**: none in the kit. The tile may deserve a `/styleguide` section if the owner wants it reused.
- `UnsavedBar` and `StickyBar` are not used by any 016 screen. The old `StudentProfileEditView` stays only until implementation.

## 4. Data contract for views

```ts
type BackTo = { label: string; to: string };                       // "Profile" | "Profile analysis" | "Career"

// S1 is StudentProfileView with two new optional props (no menu view exists any more)
type StudentProfileViewNew = {
  sectionTo?: (id: SectionId, hash?: string) => string;   // where a section's Edit leads; default: old `edit#<hash>`
  addTo?: (target: "city" | "about" | "gpa" | "projects" | "experience" | "languages" | "contacts") => string;   // "Add" buttons
};

type ProfileSectionViewProps = {                                    // S2
  section: "about-you" | "studies" | "looking-for" | "languages" | "contacts";
  state: LoadState; values: StudentValues; errors?: StudentErrors;
  formAlert?: "conflict" | "save-error"; saving?: boolean; leaveOpen?: boolean;
  catalog: ProfileCatalog; back: BackTo;
  onChange: (patch: Partial<StudentValues>) => void;
  onSave: () => void; onCancel: () => void;
  onLeaveCancel: () => void; onLeaveConfirm: () => void; onLoadLatest?: () => void; onRetry?: () => void;
};

type ProfileEntriesViewProps = {                                    // S3 / S5
  kind: "projects" | "experience"; state: LoadState;
  entries: { id: string; title: string; meta: string; to: string }[]; max: number;
  notFound?: boolean; back: BackTo; addTo: string; onRetry?: () => void;
};

type ProfileEntryViewProps = {                                      // S4 / S6
  kind: "projects" | "experience"; mode: "new" | "edit"; state: LoadState;
  values: ProjectValues | ExperienceValues; errors?: Partial<Record<ProjectPart | ExperiencePart, string>>;
  onChange: (patch: Partial<ProjectValues | ExperienceValues>) => void;
  formAlert?: "conflict" | "save-error" | "gone" | "limit";
  saving?: boolean; leaveOpen?: boolean; removeOpen?: boolean; removing?: boolean;
  back: BackTo; entryName: string;
  onSave; onCancel; onAskRemove; onKeep; onConfirmRemove; onLeaveCancel; onLeaveConfirm; onLoadLatest?; onRetry?;
};
```
`back` is computed by the page from the address: the list when the section has entries, else the accepted `?back=` (contract in
`contracts/edit-routes.md`). Views never read the address. The validation the prototype runs is today's `validateStudent`
filtered to the section's keys (section forms) and to `projects.0.*` (project form); the real pages split it per section / entry (plan: `form.ts`, `model.ts`).

## 4a. Profile Analysis: the step without a section (round 3)

The action of a step the model could not tie to a section reads **"Open profile"** (was "Edit profile") with the `profile` icon instead of the pencil, because it opens My profile. Steps with a section keep "Edit projects", "Edit work experience" etc. with the pencil. Changed: `profile-analysis/views/parts.tsx` (step row), `StepRefinement.tsx` (`editLabelOf`), `views/RefinementDialog.tsx` (both buttons, icon by label), `prototypes/008-profile-analysis.tsx` (`generic-edit`). The link target is unchanged (implementation). Screens: `design/screens/prototypes_008-profile-analysis_analysis_state_generic-steps.*.png`, `…_refine_state_generic-edit.*.png`.

E2E assertions to update at implementation (not run now):
- `e2e/profile-analysis.spec.ts:169` button or link named "Edit profile" (a step without a section) → "Open profile".
- `e2e/profile-analysis.spec.ts:824-839` test "a profile step without a section offers Edit profile…" (name, `g1` button "Edit profile" at 837 and 839) → "Open profile", and the round trip opens My profile, not the whole form.
- `e2e/profile-analysis.spec.ts:2518-2523` test "a step without a section: the action is 'Edit profile'…", `refinement-edit` `toHaveText("Edit profile")` → "Open profile".
- Not in this label's scope but changed by 016 as a whole: `e2e/profiles.spec.ts:453-471`, `e2e/cv.spec.ts:314`, `e2e/design-system.spec.ts:278` (the general "Edit profile" button on My profile is gone), and the long-form flows in `profile-analysis.spec.ts` (626-691, 1128-1142, 2481) and `career.spec.ts:719`.

## 5. Open questions

- Remove as a ghost button, or the soft-red `destructive` variant (louder)?
- `templates.md` still describes the Form archetype with a `StickyBar` when dirty; it is still right for the vacancy and company
  forms. A one-line note "student profile: no bar, Cancel and Save after the fields" is proposed at implementation.
- The `limit` message says "Remove one to save this one": removing needs leaving the form (or another tab); the text stays only
  while the page is open. Accepted as is; it is rare (an add elsewhere, to 10, while this form is open).

## 6. Revision log

| Round | Date | Feedback (owner) | Changes made |
|---|---|---|---|
| 1 | 2026-12-12 | — (first review) | — |
| 2 | 2026-12-12 | Rejected the menu page: "нетт это говно ало, просто кнопку для эдита в каждом разделе" (no, this is crap; just an edit button in each section) | Menu (S1 tiles, view, mock summaries, screenshots) deleted. S1 is now My profile with an Edit button per section and beside the name; the general "Edit profile" button is removed; back links and returns say "Profile". Section, list and entry forms unchanged. |
| 3 | 2026-12-13 | Edit button text sits ~4 px above the title and 13 px short of the content edge; sections with Edit have the title ~8 px lower. Profile Analysis: "Edit profile" on a step without a section | Edit buttons centred on the title line and flush right, equal 24 px gap with and without Edit (scoped CSS, `Section` untouched); `default` has skills. The step action without a section is "Open profile" with the profile icon. |

## 7. Approval

- Approved by the product owner on: 2026-12-13 (round 3)
- Approved screenshots: `design/screens/` (screen × state × desktop/mobile)
