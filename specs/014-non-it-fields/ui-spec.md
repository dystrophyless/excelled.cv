# UI spec: Non-IT fields for opportunities and profiles

**Feature**: `014-non-it-fields` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-10)
**Designer**: ui-designer · **Prototype**: `/prototypes/014-non-it-fields`

No new page and no new archetype. Five existing screens change only where the field list is picked or shown. The list is
25 fields: 11 IT, 13 non-IT, Other last.

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference template | User stories |
|---|---|---|---|---|---|---|
| S1 | Student onboarding, step "Looking for" | `/onboarding` | Student / wizard frame | Wizard | `/styleguide/templates/wizard` | US2 |
| S2 | My profile (view) and Edit profile, section "Looking for" | `/app/profile`, `/app/profile/edit` | Student | Detail (own profile) / Form | `/styleguide/templates/profile`, `/form` | US2 |
| S3 | Post a vacancy (step Basics) and Edit vacancy, control "Field" | `/company/vacancies/new`, edit route | Employer | Wizard / Form (employer) | `/wizard`, `/vacancy-edit` | US1 |
| S4 | Opportunities, filter "Field" | `/app/opportunities` | Student | Browse | `/styleguide/templates/browse` | US2 |
| S5 | Career, footer "Open on Novio" of a non-IT direction | `/app/career` | Student | existing 013 trays | 013 prototype | US3 |

## 2. The one decision: how 25 fields are grouped

**Grouping rule (all pickers).** Two headings: **IT fields** (11) and **Non-IT fields** (13 + Other as the last entry).
The API group `other` is folded into the Non-IT section in the UI, so no heading ever has a single row. Helper:
`lib/field-groups.ts` (`sectionOf`, `splitSections`). A catalog without `group` renders as one flat list (old mocks).

**What the kit can and cannot do (checked in source):**

| Kit component | Option groups? | Result |
|---|---|---|
| `FilterMenu` (affect port) | Yes: its unit is a collapsible group of checkboxes with a count | Use it as is: two groups, "IT fields" and "Non-IT fields". No kit change. |
| `ChoiceCardGroup` | No headings, and "not for > 12 options" (patterns §16) | Use two groups (one `ChoiceCardGroup` per section, legend = heading, shared count). No kit change. Works, but 25 cards are 3300 px tall at 390 px, see S1. |
| `Combobox` (Novio-owned) | **No** | **Kit extension**: optional `group` on an option. The list shows a muted heading row before the first option of each group, only while the list is not filtered (a typed search ranks across groups). Optional `tall` for the in-flow list (about 6 options with descriptions instead of 3). Token-only CSS (`.groupLabel`). Needs a styleguide section on approval. |
| `SelectField` | No | Not used: > 12 options means Combobox (patterns §16). Not extended. |

The `Combobox` extension is the only kit change. It is Novio-owned (origin N), not an affect port. If the owner rejects it,
the in-system fallback is: S2 and S3 use a flat `Combobox` in the API order (IT first, non-IT, Other), with no headings,
and the group is shown as the muted second line of each option ("IT field" / "Non-IT field"). I recommend the extension.

## 3. Screen details

### S1 — Looking for step (onboarding)

**Goal**: pick up to 3 fields from all 25, or say "I'm not sure yet".

**Layout (owner-approved 2026-12-10, variant B)**: under "I know which field" a multiple in-flow `Combobox` "Pick up to 3 fields": chips for
picks, the list opens on a press, shows the headings "IT fields" / "Non-IT fields" and each field with its description, and is
searchable ("fin" puts Finance and Accounting first; description words match too, label matches rank first). `tall` list, about 6
options visible. Hint: "{n} of 3 chosen".

Archived note (not built): variant A, one `ChoiceCardGroup` per section, was 3340 px tall at 390 px and made a non-IT student scroll
past 11 IT cards. Archived shots: `design/screens/archive/`.

**Copy** (exact):

| Element | Text |
|---|---|
| Choice card "I know" description | Pick up to 3 of 25 fields, each explained (the number is the catalog length) |
| Choice card "Not sure" | I'm not sure yet · Show me opportunities from every field. I'll decide later (unchanged) |
| Label / placeholder / hint | Pick up to 3 fields · Type or choose a field · {n} of 3 chosen |
| Error (none chosen after "I know") | unchanged from 003 ("Choose at least one field" family) |

**States** (`/prototypes/014-non-it-fields/onboarding?state=`): `looking-for` (nothing chosen) · `looking-for-exploring` · `looking-for-fields`
(2 IT) · `looking-for-non-it` (Finance, Sales) · `looking-for-max` (Backend, Finance, Translation: 3 across groups, rest disabled) ·
`looking-for-error`. Other 003 states unchanged.

**Responsive**: the list is a scrolling in-flow region and never covers
Continue (patterns §16).

**Test hooks**: `data-testid="field-choices"` on the Combobox; `getByRole("combobox", { name: "Pick up to 3 fields" })`, then
`getByRole("option", { name: /Finance and Accounting/ })`; chips have "Remove {label}" buttons.

### S2 — Profile

- **Edit, section "Looking for"**: `Combobox multiple` "Fields of work" with `group` headings and `tall`, up to 3, hint "Up to 3. Each
  field says what the role does", checkbox "I'm not sure yet" unchanged. Same control as S1-B.
- **View**: "Looking for" entry unchanged: the chosen labels joined by ", " as the title, position types as the meta line. Three long
  labels wrap to three lines on mobile ("Finance and Accounting, Sales and Business Development, Translation and Languages"); no
  truncation, no layout break (see `profile-non-it.mobile.png`).
- States: all 003 states; `/profile?state=non-it` shows non-IT fields.

### S3 — Vacancy Field

`Combobox` single, `clearable`, overlay list (not in flow: only City and Format sit below), options show the label only, two headings.
Replaces the `SelectField` (25 options is above the 12-option limit for a select). Search works by label ("law", "sales").
Chosen value shows the full label ("Sales and Business Development") inside the half-width field; verified at 390 px and 1440 px.
States: `/vacancy-new?state=basics` (empty, open it), `basics-non-it` (a non-IT value), `basics-error`; `/vacancy-edit?state=default`.
Test hook: `data-testid="vacancy-field"` on the Combobox, `getByRole("combobox", { name: "Field" })`.
Behavior change for the e2e: it is a text input with a list, not a button.

### S4 — Opportunities, Field filter

`FilterMenu` gets two groups instead of one: **IT fields** (11) and **Non-IT fields** (14, Other last), both collapsed by default
and open when they hold a pick; each header shows its count and "n filters". Format and City stay open by default. The
URL stays `?field=a&field=b` (one repeatable param; the view splits it by group). Chips and the "Filters (n)" modal on mobile are
unchanged. Known limit: the affect chip row is fixed-width, so the chip "Sales and Business Development ×" touches the right
edge of the menu at 280 px; the port is not edited. States: `/opportunities?state=default`, `filters-open`, `?field=finance&field=sales&field=backend`.
Loading (added after code review, 2026-12-10): until the catalog arrives the aside (and the mobile filter sheet) shows kit
`Skeleton` bars, decorative and `aria-hidden`, so `FilterMenu` mounts once with the right open groups; the prototype's
`loading` state still passes a catalog and shows the menu.

### S5 — Career openings footer

`no_field` state and its line "Novio has no opportunities in this direction yet." are deleted. A non-IT direction uses the two
states of IT directions:

| State | Footer |
|---|---|
| listed | "Open on Novio" + up to 3 rows (title, "Company · Type", match %) + link |
| none_now | "Open on Novio" + "No open opportunities in this direction right now." + link |

Link text (clarified after spec review, same approved wording): a direction with an any-stack group keeps "any stack" (013);
a non-IT direction whose openings are filtered by its skills (`shared`: Finance 3 directions, Engineering 4) reads
"All {Field} opportunities, any specialty"; every other direction reads "See all {Field} opportunities" (QA automation included). Example shown: Accountant /
auditor (listed, 3 rows, link "All Finance and Accounting opportunities, any specialty") and Financial analyst (none now, same
link) for the student Madina: `/career?state=non-it`.

**API needs beyond plan.md** (the view cannot know these today): `openings.field.group` (it | non_it | other) and `openings.shared`
(bool; true when the direction's openings are filtered by its markers; see contracts/career-api.md). Both are optional in
the view; without them the link falls back to "See all …" / "any stack". Add to `contracts/career-api.md`.

## 4. Field list copy

Labels as in data-model §1. IT descriptions unchanged. Descriptions of the non-IT fields below are **my proposals** (shorter, plain,
fit two lines in a half-width card); the prototype uses them.

| Field | data-model draft | Proposed |
|---|---|---|
| Finance and Accounting | …accounts, audit, budgets, financial analysis | Keeps a company's money in order: accounts, audit, budgets |
| Marketing | …research, campaigns, content, social media | Helps people find and choose a product: research, campaigns, content |
| Medicine and Healthcare | Treats patients and works in clinics, hospitals and labs | Treats patients in clinics, hospitals and labs |
| Graphic Design | …print and social media graphics | Creates visuals: branding, illustrations, print, social media |
| Translation and Languages | Translates and interprets texts and speech between languages | Translates texts and interprets speech between languages |
| Other | Any role not listed above | unchanged |
| The other 8 | as drafted | unchanged |

## 5. Components

- Existing: `ChoiceCardGroup`, `Combobox`, `FilterMenu`, `Tray`, career domain parts.
- **New / changed**: `Combobox` gains `option.group` (heading rows) and `tall`. Needs a styleguide section on approval.
- Helper: `lib/field-groups.ts`.

## 6. Data contract for views

```ts
type FieldOption = { value: string; label: string; description?: string; group?: "it" | "non_it" | "other" };
// ProfileCatalog.fields, Catalog.fields (vacancies, opportunities): FieldOption[]; views group by `group`
// career Openings = { state: "listed" | "none_now"; field: { value; label; group? }; items? }; Direction.splitByStack covers shared fields
```

## 7. Owner answers (2026-12-10)

Approved by the product owner on 2026-12-10 in chat. Final screenshots: `design/screens/` (20 screens × desktop 1440 / mobile 390); variant A in `design/screens/archive/`.

1. Onboarding: **B**, the searchable grouped Combobox. Variant A dropped (archived note above).
2. `Combobox` `option.group` + `tall`: **approved**. Styleguide section added (`/styleguide` → "Combobox — multiple, grouped"), documented in `design-system/components.md`.
3. Other: the last entry under "Non-IT fields".
4. Approved as proposed: searchable Combobox for the vacancy Field; the shorter descriptions of §4; search matches description words, label matches first; career link "…, any specialty".

API additions kept (for plan.md and `contracts/career-api.md`): `openings.field.group` (it | non_it | other) and `openings.shared`
(bool). Without them the view falls back to "See all …" / "any stack".

## 8. Revision log

| Round | Date | Feedback | Changes |
|---|---|---|---|
| 1 | 2026-12-10 | first review | — |
| 2 | 2026-12-10 | B for onboarding; extension approved; rest approved | variant A and the `?picker` switch removed; styleguide section and components.md entry added; screenshots re-taken |

## 9. Approval

Approved by the product owner on 2026-12-10 (see §7). Screenshots: `design/screens/` (screen × state × desktop 1440 /
mobile 390).
