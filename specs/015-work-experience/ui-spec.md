# UI spec: Work experience in the student profile

**Feature**: `015-work-experience` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-10)
**Designer**: ui-designer · **Prototype**: `/prototypes/015-work-experience`

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference | Stories |
|---|---|---|---|---|---|---|
| S1 | My profile: Work experience section | `/app/profile` | Student | Detail (own profile) | `/styleguide/templates/profile` | US1 |
| S2 | Edit profile: Work experience editor | `/app/profile/edit` | Student | Form | `/styleguide/templates/form` | US1 |
| S3 | Profile analysis: readiness row + experience step | `/app/profile/analysis` | Student | Detail (own profile), existing 008 | `/prototypes/008-profile-analysis/analysis` | US3 |
| S4 | Career: experience evidence row | `/app/career` | Student | existing 013 | `/prototypes/013-career-v2/career` | US4 |
| S5 | Candidate and Applicant detail: Work experience section | `/company/vacancies/:id/candidates/:profileId`, `…/applicants/:applicationId` | Employer | Detail (employer) | `/styleguide/templates/candidate` | US2 |

Prototype routes: `/prototypes/015-work-experience/{profile, profile-edit, analysis, career, candidate, applicant}?state=…`.
Onboarding is unchanged.

## 2. Screen details

### S1 — My profile

**Goal**: show experience in the same shape as a project; offer a neutral way to add it when there is none.

**Placement (decision)**: between Skills and Projects, always drawn. Order: Looking for · About · Education · Skills · **Work experience** · Projects · Languages · Contacts. Work first, projects second is the CV and employer reading order. It is drawn even when empty (FR-006) and is **not** a row of "Complete your profile" and does not change its "n of 6" count.

**Layout**: `Section title="Work experience"` in the profile `Card`. Filled: native list, one block per entry, same grid as a project: icon tile (`experience` icon) beside the role (h3, title size, ink); the period right-aligned on the role line in muted small tabular text (the way GPA sits in Education); next line organisation (text colour) + " · kind" (muted); description as `Prose` (line breaks, "- " lists). Missing description takes no space. Order as given by the API (current first, then newest). Below 640 px the short role and the period stay on one line (a long role wraps and the period stays at the right); organisation and description start at the card's content edge.

**Copy**:
| Element | Text |
|---|---|
| Section title | Work experience |
| Period | `Jun 2026 – Aug 2026` · `Sep 2025 – present` · one month `Jun 2026` |
| Kind line | `Brightline Soft · Internship` |
| Empty text | Internships, part-time jobs, volunteering and freelance work go here, if you have any. |
| Empty action (secondary sm) | Add work experience → `/app/profile/edit#experience` |

**States** (`?state=`): `default` (3 entries, one current), `one-entry` (no description), `long-text` (very long role, organisation, paragraphs and a list), `empty`, `saved` (what Edit saved in this browser session, sorted). Loading / error: unchanged (the existing skeleton and error card; the experience block has no skeleton of its own, it is one of the sections inside the card).

**Test hooks**: `profile-experience` (list), `experience-entry`, `profile-experience-empty`; button name "Add work experience".

### S2 — Edit profile: editor

**Goal**: add, edit, remove entries; no manual ordering.

**Layout**: new `FormSection id="experience"` between Looking for and Projects, using the Projects recipe: hairline-separated entries, ghost trash "Remove {role}" with Tooltip, secondary sm "Add work experience" under the list. A new entry focuses its Role; a removed one hands focus to "Add work experience"; removal is undone with Discard (the unsaved bar), no confirmation. Entry head shows the typed role (or "Experience n" until typed). Entries stay in place while editing; saving re-sorts them (the section description says so).

Entry fields, in order: Role · Organisation (two columns, `Grid min=200`) · Kind (`SelectField`) · Start (month + year) · End (month + year, disabled and reading "Present" while the checkbox is on) · `Checkbox` "I currently work here" · "What you did" `TextareaField` (optional, 4 rows, `n of 1500 characters`).

**Month and year picker: no new kit component.** `MonthField` is a feature part (`features/profiles/views/parts.tsx`) made of a `fieldset` + legend and two `SelectField`s (month 3fr, year 2fr). A calendar (`DateField`) is wrong for "Jun 2026". Month list is January–December (disabled after now in the current year); year list is this year back 15 years. One error line per group: the first select prints it, the second keeps the error edge only. If the owner prefers it as a kit component, it needs a styleguide section; flagged in §3.

**Copy**:
| Element | Text |
|---|---|
| Section title | Work experience |
| Section description | Internships, jobs, volunteering or freelance work, if you have any. Up to 10, sorted by date when you save. |
| Labels | Role · Organisation · Kind · Start · End · I currently work here · What you did (optional) |
| Hints | Organisation: Your own name is fine for freelance |
| Placeholders | e.g. QA intern · e.g. Brightline Soft · Choose a kind · Month · Year · End while current: Present / — · "What you worked on, with what, and what you did yourself. Lines starting with “- ” make a list." |
| Kind options | Job · Internship · Part-time job · Volunteering · Freelance |
| Add | Add work experience |
| Remove (aria / tooltip) | Remove {role} / Remove experience {n} |
| Empty list | No work experience added. |
| At 10 | You've added 10, the maximum. Remove one to add another. (the Add button is gone) |
| Errors | Role: Enter your role · Organisation: Enter the organisation · Kind: Choose a kind · Start: Choose a start month and year · End: Choose an end month and year · End before start: The end is before the start. Choose a later month · Future: Choose a month that isn't in the future · Length: Use 1500 characters or fewer · 2–80 / 2–120 characters: Enter at least 2 characters / Use 80 characters or fewer |
| Summary Alert (2+ entries wrong) | Fix 2 fields to save, then `Experience 2 · Experience 4` |
| Toast | Changes saved (existing) |

**States**: `default` (3 entries), `empty` (no entries: one line + Add), `adding` (empty + one new blank entry, unsaved bar), `limit` (10 entries, no Add, limit line), `validation` (end before start on entry 2, entry 4 empty: per-field errors + summary), `saving`, `conflict` (existing warning Alert "Your profile was changed elsewhere" + Load latest version; the newer version has one more entry), `long-text`. Save, Discard, leave dialog, save error: existing behaviour, unchanged.

**Interactions**: Add → fill → Remove → Save works in the prototype; Save writes to sessionStorage and returns to My profile (`?state=saved`) with the sorted list. Keyboard: selects use the kit's listbox keys; unchecking the checkbox re-enables End with its old values.

**Responsive**: column is about 450 px at 1440, so Start and End stack (one row each: month · year); Role and Organisation sit side by side from the section's `Grid min=200`; at 390 everything stacks, the entry is ~ 12 controls tall (accepted; same recipe as Projects).

**Test hooks**: `experience-rows`, `experience-row`, `add-experience`, `experience-start`, `experience-end`, `experience-current`, `experience-limit`; role/label queries "Role", "Organisation", "Kind", "Start month", "Start year", "End month", "End year", "I currently work here".

### S3 — Profile analysis

Only two changes to the 008 design.
1. **Readiness row** (incomplete tray): label **At least 1 project or work experience**, status **Nothing added** (or "n added" once met; projects plus entries). Buttons: the existing "Add a project" (primary or secondary by the existing rule) and a ghost **Add work experience** beside it (stacked full width at 390). Still one primary per view. Skills row unchanged. States: `incomplete`, `incomplete-both`.
2. **Experience card**: a recommendation whose `section` is `experience` is the existing step card unchanged; icon `experience`; button **Edit work experience** (opens Edit profile `#experience`, returns with `?edited=experience`, then reads "Work experience edited"). Placement dialog target reads "your experience description". State `result` shows it as "Start here" ("Say what you tested as a QA intern", quote "Tested the app").
Unchanged: everything else, including the "Edit projects" blank-field note copy. Not prototyped: the AI-questions dialog (same dialog, target text above).

### S4 — Career

An evidence row with `source: experience` is the existing "done" row: label `<role>, <organisation>` (e.g. "QA intern, Brightline Soft"), quote the student's own text. No view change, only the `EvidenceSource` type. State `result` (Dana picked testing; third direction).

### S5 — Candidate and Applicant detail

`CandidateProfileCard` (shared by both pages) gets a **Work experience** `Section` between Skills and Projects, same `ExperienceList` as S1, **left out entirely when the candidate has none** (no empty block, no wording). Prototype: Candidate `default` (2 entries), `long-text` (long role and organisation), `minimal` (none); Applicant `default`, `long-text`, `no-note` (none).

## 3. Components

- Existing: `Section`, `FormSection`, `TextField`, `SelectField`, `Checkbox`, `TextareaField`, `Button`, `Tooltip`, `Prose`, `Icon` (`experience`), analysis step card, evidence row.
- **Feature parts, not kit**: `ExperienceList`, `ExperienceEmpty` (profile-parts.tsx), `ExperienceRows`, `MonthField` (parts.tsx). Model/logic: `features/profiles/experience.ts` (types, period text, canonical sort, validation); mocks `experience-mocks.ts`.
- **New components**: none. Flag: a month picker built from two `SelectField`s. If you want a reusable `MonthField` in the kit it needs a `/styleguide` section.

## 4. Data contract for views

```ts
type StudentExperience = { role: string; organisation: string; kind: "job"|"internship"|"part_time"|"volunteering"|"freelance"; start: "YYYY-MM"; end: "YYYY-MM"|null; description: string|null };
StudentProfile.experiences?: StudentExperience[]        // canonical order from the API; required once pages are wired
CandidateProfile.experiences?: StudentExperience[]      // same
StudentValues.experiences: ExperienceValues[]           // form rows (month and year as strings, `current` flag)
AnalysisData.experiencesCount?: number                  // counts with projectsCount for readiness
ProfileAnalysisViewProps.onEditExperience?: (source: string) => void
IncompletePanel: experiencesCount?, onAddExperience?
```
422 `loc` `["body","experiences",i,part]` maps to error key `experiences.i.part` (`studentErrorKey`).

## 5. Open questions

1. Placement of the section between Skills and Projects (vs after Projects)?
2. Empty section is always drawn on My profile (spec FR-006) and absent from "Complete your profile". OK?
3. Month/year as two selects, kept as a feature part. OK, or promote to the kit?
4. Readiness row offers two buttons (project / work experience). Alternative: one "Add a project or work experience" opening Edit profile at Work experience.
5. Not prototyped: loading skeleton of My profile has no block for the new section (unchanged shape).

## 6. Revision log

| Round | Date | Feedback | Changes |
|---|---|---|---|
| 1 | 2026-12-10 | — (first review) | — |

## 7. Approval

- Approved by the product owner on: 2026-12-10 (round 1, as presented; open questions in §5 resolved as designed: section above Projects, empty section always drawn on My profile, month picker stays a feature part, two buttons on the readiness row)
- Screenshots: `design/screens/` (`<screen>-<state>.<desktop|mobile>.png`)
