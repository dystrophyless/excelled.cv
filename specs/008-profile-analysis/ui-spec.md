# UI spec: Profile analysis

**Feature**: `008-profile-analysis` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **UX**: [ux-rationale.md](./ux-rationale.md) (§ 11–17; the data in § 10–12 is superseded by § 13–17 and [research.md](./research.md))
**Status**: Approved (2026-12-04, revision 15; revision 14 approved 2026-12-01; revisions up to 13 approved 2026-11-30)
**Prototype**: `/prototypes/008-profile-analysis/analysis` · `/prototypes/008-profile-analysis/profile`

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference | User stories |
|---|---|---|---|---|---|---|
| S1 | The way to the analysis on My profile (adds to 003 S2) | `/app/profile` | Student / StudentLayout | Detail (own profile) | `/styleguide/templates/profile` | US1, US2 |
| S2 | Profile analysis | `/app/profile/analysis` | Student / StudentLayout | Detail (own profile), one column at content width | templates.md note, patterns.md § 17 | US1, US2, US3 |
| — | Edit profile opened from a step (003) | `/app/profile/edit?back=…#section` | | Form | | US2 |
| — | Skills opened from a step (007) | `/app/profile/skills?add=Docker&back=…` | | Detail (own profile) | | US2 |

## 2. Screen details

### S1 — My profile

Desktop (≥ 1024): a secondary sm button "Profile analysis" (icon `analysis`) left of "Edit profile" in the page header.
Below 1024: a text link "Profile analysis" under the title (`PageHeader description`).

| Case | Entry | Leads to |
|---|---|---|
| No analysis yet, and one can start now (complete, available, under the limit, nothing running) | plain button / link | `/app/profile/analysis?start=1` — the first analysis starts at once |
| An analysis exists (current) | plain button / link | `/app/profile/analysis` |
| An analysis exists, out of date | plain button / link + warning Tag "Profile changed" | `/app/profile/analysis` (Update analysis there) |
| Incomplete, limit, unavailable, busy | plain button / link | `/app/profile/analysis` (the page explains) |

States (`/prototypes/008-profile-analysis/profile?state=`): `current`, `first` (auto-start → result), `first-fails`
(auto-start → failed + Try again), `changed`, `incomplete`, `limit`, `minimal-profile`.
Test hooks: `analysis-entry` (`data-changed`).

### S2 — Profile analysis

```
PageHeader: BackLink "My profile" · h1 "Profile analysis"
PageBody
  sr-only role=status line (progress and completion, outside aria-busy)
  Tray "analysis-overview"  header: [analysis icon] h2 "AI feedback on your profile" (the only AI marker; focus target) … [Tag Out of date | loader Updating]
    card: [one recovery Alert] · one line per field | "No fields chosen." [Choose fields] | intro title | running | incomplete
    footer (only when something can be sent): Analyze profile / Update analysis / Try again
  Section h2 "Start here" [ghost "Go to update", phones only, when an update is offered]   Card: one step (h3) + its button + Hide
  Section h2 "More to improve" (or "Your steps" when no step is open)   Card: rows (h3), profile fixes then skills · "n hidden" [Show again]
  Section h2 "What already works"   Card: check · title · reason
```
Phone: same order; field lines read "**Backend:** …"; step rows lose their icon tiles; the send button is md, full width.

**Readout (evidence, owner's choice; plus and minus apart, round 6)**: per field, the name, then up to two short lines:
- success check (`success` icon, `--color-success`) + what the profile already shows (≤ 120): "A Telegram bot with about 900 users, built with Python, FastAPI and PostgreSQL"
- neutral minus (`gap` icon = CircleMinus, `--color-muted-strong`) + what is missing (≤ 120): "None of your projects says how it runs on a server (for example with Docker)"

Either line may be absent. Both absent (the model gave no note; round 13): never a claim about the profile. One blank field: the row reads "No feedback for this field yet. If you've done a project in this area, describe what you built." and a secondary **Edit projects** button (icon `edit`, the same glyph as the step's Edit projects; sm on desktop, md on phones; `aria-label` "Edit projects for {Field}") sits under it, in the lines column (desktop) / under the text (phone). Two or more blank fields: each row reads "No feedback for this field yet." and ONE shared line "If you've done a project in these areas, describe what you built." + one **Edit projects** button follows the list (`analysis-blank-action`; a button per field pushed "Start here" below the fold on phones). The action opens Edit profile `#projects` with `?back=` to the analysis. "Start here" stays a separate section below. No "Strengths:" / "Missing:" labels on screen; screen readers
hear "Shown:" / "Missing:" (sr-only). Desktop: name column 168 | lines; phone: the name above its lines.
Spacing (revision 14, owner: "separate the areas with a divider"): fields are rows divided by a 1 px `--color-line-subtle` hairline over the full width of the card, like the step rows; none before the first or after the last row. `--space-16` above and below the hairline on desktop, `--space-12` on phones (name above its lines); 2 px between a field's own lines. (Before: no divider, `--space-20` / `--space-16` gaps from round 10.)

**Copy rule for AI lines (round 7)** — field notes, step titles and reasons, strengths. The prompt enforces it; the mocks follow it.
- Each line is a plain, concrete statement about *this* profile, in words a 2nd-year student understands.
- No bare category nouns ("tooling", "stack", "pipeline", "deployment", "shipped", "containers"). Name the thing, or say what
  it does in everyday words ("how it runs on a server", "collects data and moves it on a schedule").
- A plus names the evidence: what, how big, with what. A minus says what the profile does not show yet, concretely enough that
  the student knows what to add, as a sentence with a subject or a "No …" clause.
- Each note line ≤ 120 characters (was 80 until revision 14).

| Bad | Good |
|---|---|
| ⊖ Deployment tooling, such as Docker | ⊖ None of your projects says how it runs on a server (for example with Docker) |
| ⊖ A project that moves or schedules data | ⊖ No project that collects data and moves it somewhere on a schedule |
| ✓ A project with real users; Python, FastAPI, PostgreSQL | ✓ A Telegram bot with about 900 users, built with Python, FastAPI and PostgreSQL |
| ✓ SQL, PostgreSQL | ✓ You list SQL and PostgreSQL, and your bot keeps its data in PostgreSQL |
| Step: "Name your tools in About" · "…mentions APIs but not the stack" | "Say in About what you build with" · "Your About says you build APIs but not with what…" |
| Strength reason: "…shows something shipped and in use" | "…shows something people actually use" |


**Steps** (only with a target; duplicates dropped; hidden left out; 1–5, never padded):
| Kind / state | Title | Body | Actions |
|---|---|---|---|
| profile, open | AI title | AI reason | Edit About · Edit projects · Edit languages · Edit studies · Choose fields → Edit profile `?back=…#section` · ghost Hide |
| skill, open | "Docker isn't listed in your skills" | AI reason | "Review Docker in Skills" → Skills `?add=Docker&back=…` · ghost Hide |
| skill now in Skills | "Docker added to Skills" | — | — |
| section saved from a step | "Projects edited" / "About edited" … | — | — |

**Step card, revision 14 (advisor fields)**. Top to bottom, each part only when the field is present:
1. h3 `title` (the short action), as before.
2. `evidence`: the student's own words as a quote, in curly quotes, `--text-sm`, `--color-muted-strong`, a 2 px `--color-line-strong` rule on the left; sr-only "From your profile: " (`analysis-evidence`).
3. One paragraph: `issue` + " " + `reason` (the existing body style). Legacy step: `reason` alone.
4. `action`: one line in `--color-ink` (`analysis-action`).
5. `example` (profile steps only): an inset with `--color-tray` background, `--radius-control`; label "Try writing:" (medium, muted) over the example text in ink (`analysis-example`). The example is in the student's language and keeps `[placeholders]`; not copyable (not required).
5b. **Template block (revision 15)**: when the step carries a `template` (parts) instead of an `example`, the inset of part 5 becomes the template block (`analysis-template`, `data-revealed` while open); same `--color-tray` inset, same position, same width. Head row: label "Template:" (medium, muted) on the left, a quiet note on the right. Body: the sentence in ink; text parts as plain text, each blank as an inline chip.
   - **Default**: chip = `--color-surface` fill, 1 px **dashed** `--color-line-strong`, `--radius-tiny`, 6 px side padding, `--color-muted-strong` text = the `hint` ("number", "interval"). Right of the label (muted, `--text-xs`): "Hover or tap to see an example".
   - **Revealed** (pointer over the block, keyboard focus inside it shown by `:focus-visible`, or a tap on touch; leaving / tapping again returns to default): **every** chip at once shows its `example`, border becomes solid `--color-line`, text `--color-ink`. `from_profile: true` = regular text; `from_profile: false` = *italic*. The right note becomes a small pill "example" (`--color-surface`, 1 px `--color-line`, medium, `--text-xs`). The note slot is the same size in both states, so only the chips reflow the sentence; chips are inline-block (a chip never breaks across lines; a very long example wraps inside it). Colour / border transition `--duration-fast`, off under reduced motion.
   - **Touch**: pointer-enter from touch is ignored (no sticky hover); a tap toggles. **Keyboard**: the block is focusable (`tabindex=0`, `role=group`, labelled by "Template:"), the focus ring is the standard `--focus-outline`; focus reveals, blur returns. Mouse click alone does not pin it open.
   - **Screen readers**: the visible chip text is `aria-hidden`; each blank carries sr-only text "blank: {hint}, example: {example}" in both states, so the example is always available without hovering.
   - **Legacy string template** (old saved runs): no chips; the old inset with label "Template:" and the string as plain text (brackets as sent), no hover behaviour. A `suggested_rewrite` still wins over a template and keeps "Try writing:".
   - Examples are never copied into the profile, a rewrite or a refinement answer; the block is read-only.
6. The existing buttons (Edit … / Review … in Skills, Hide).
No priority label: the server sorts by priority, so "Start here" is the high one and the order of "More to improve" carries the rest; a High/Medium/Low tag would be a second ranking beside the order and repeat the section split (the owner rejects decoration). `priority` is kept in the model and not rendered. No disclosure: collapsible rows were rejected in round 2; the card grows only by the fields the model filled (limits, owner-approved 2026-12-01, spec FR-009: note lines 120, title 80, evidence / issue / reason 220, action 260, example 360; strength title 80, evidence 220). Skill steps have no evidence and no example: title, paragraph, action, button. Legacy steps (all new fields null): title + reason, unchanged. Done states unchanged.
**Strength row**: check, title, then `evidence` as one muted line (plain, no quote style: for legacy analyses this field holds the old reason sentence). Null evidence: title only.

Hide: toast "Suggestion hidden" [Undo]; line "1 hidden" [Show again]; focus → the row that took its place. Name: "Hide suggestion: {title}".

**Tray by state** (one message at the top of the card; the old result stays beneath; precedence: research R14 — the limit wins over a failure):
| Situation | Alert | Footer |
|---|---|---|
| current | — | none |
| out of date | — (Tag "Out of date") | **Update analysis** |
| no analysis | — | **Analyze profile** |
| failed | error "Update failed." / "Analysis failed." | **Try again** |
| busy | neutral "Too many analyses are running. Try again in a minute." | **Try again** |
| limit | neutral "You can update again 3 Dec at 09:40." / "You can analyze again …" | none |
| unavailable | neutral "Analysis isn't available right now." | none without a key; **Try again** after a provider refusal (research R14) |
| running / updating | — (header loader "Updating" over an old result) | none |

**Copy** (exact):
| Element | Text |
|---|---|
| Intro | Get feedback for Backend and Data Engineering (no fields: Get feedback on your profile) |
| Running | loader "Preparing your profile" → "AI is writing your feedback"; after 15 s "Taking longer than usual. You can leave this page." |
| Incomplete (complete = at least 5 saved skills and 1 project) | No tray footer. h3 "To get feedback, your profile needs:" labels the list (`aria-labelledby`). Two rows, always both. Row 1 "At least 5 saved skills", status "2 of 5 saved" (done: "6 saved"), button **Add skills**. Row 2 "At least 1 project", status "No projects added" (done: "2 added"), button **Add a project** (Edit profile `#projects`, back to the analysis). Open row = neutral minus marker + button; done row = success check, no button. Marker is `--icon-md` (16 px) in a slot as tall as the label's first line; desktop buttons are vertically centred. The first open row's button is the one primary, a later open row's is secondary (both missing: Add skills primary, Add a project secondary). Quiet line under the list when an analysis is stored: both open "Once both are complete, you'll see your earlier analysis again."; one open "Once this is complete, you'll see your earlier analysis again." Phone: row text, then its button full width under it, in every variant. Screen readers hear "Done:" / "Not done:" before the row label (not before the count). Return from Edit profile / Skills: focus goes to the requirement row (`#req-skills`, `#req-project`) or the field note / shared action the student left from (`#note-{field}`); if that element is gone (checklist complete), to the tray heading. |
| Field note with neither line | One field: "No feedback for this field yet. If you've done a project in this area, describe what you built." + secondary **Edit projects**. 2+ fields: "No feedback for this field yet." per row + one shared "If you've done a project in these areas, describe what you built." + **Edit projects** |
| No fields | "No fields chosen." [Choose fields] |
| Return toast | Saved |
| Live region | Analyzing your profile. · Updating your analysis. · Analysis ready. · Analysis updated. · Update failed. |
| Load error / session ended | "Couldn't load your profile analysis" [Try again] / "Your session ended" [Sign in] |

**States** (`/prototypes/008-profile-analysis/analysis?state=`, each at 1440 and 390 in `design/screens/`):
result (default) · loading · load-error · session-ended · incomplete · incomplete-saved · incomplete-no-project · incomplete-no-project-saved · incomplete-both · ready · ready-no-fields · two-left ·
running · running-slow · running-reload · out-of-date · edited · updating · hidden · few · empty-note · empty-notes · no-fields · three-fields ·
long-texts · legacy · russian · template · template-legacy · failed · failed-with-analysis · busy · limit · limit-with-analysis · unavailable · unavailable-with-analysis.

**First analysis starts by itself (round 8)**: the page starts a run on load only when all hold — opened with `?start=1`, the
profile is complete, no analysis is stored, nothing runs, the limit is not reached, the service is available (and no busy
refusal is shown). It goes straight to the running state, and `start` is removed from the URL with `replace` so a reload
cannot start a second run. A failed first run shows "Analysis failed." with Try again; it never retries by
itself. Without `?start=1` (a direct link or bookmark) the page shows the ready state with Analyze profile. An
out-of-date analysis never updates by itself: Update analysis stays, so a series of edits costs one run.
Helper: `canAutoStart(data, busy)` / `entryStarts(data)` in `model.ts`.

**The loop in the prototype** (sessionStorage-backed): Review Docker in Skills → Skills with Docker unsaved and CV suggestions
kept, back link "Profile analysis" → Save → back at the Docker step, focused, toast "Saved", out of date. Edit projects → Edit
profile `#projects` → Save → back at the projects step. Update analysis → a new analysis built only from those changes.

**Focus and announcements**: return → the step (`li#step-{id}`); after a run → the tray heading; after Hide → the next row or
"Show again"; the live line sits outside `aria-busy`.

**Measured** (headless Chrome, round 5): the loop above passes at 390×844 with the keyboard; axe with contrast ON finds no
issue in the feature's own markup (remaining: kit Avatar, BackLink, warning Tag). Default result page: 233 words (round 4: 271).
Round 6 at 390×844: default — Start here button bottom 626; three fields — 674; three fields at maximum length (2 × 80 per
field) — 836. Word count of the default page 233 → 232. Round 7 (plain wording): default 686, three fields 734, maximum
length 836 (rounds 6-7: before the advisor fields and the raised limits of revision 14).

**Test hooks**: `analysis-overview` (`data-mode`), `analysis-said`, `analysis-readout`, `analysis-no-fields`, `analysis-intro`,
`analysis-incomplete` (`data-missing` = skills | project | both), `analysis-running` (`data-phase`), `analysis-send`, `analysis-out-of-date`,
`analysis-failed`, `analysis-busy`, `analysis-limit`, `analysis-unavailable`, `analysis-start`, `analysis-steps`,
`analysis-step` (`data-kind`, `data-state`), `analysis-example` (rewrite or legacy string), `analysis-template` (`data-revealed`), `analysis-hidden`, `analysis-strengths`, `analysis-strength`, `analysis-entry`.

## 3. Components

No new kit component. Feature: `features/profile-analysis/{model,mocks}.ts`, `views/{ProfileAnalysisView,AnalysisLink,parts}.tsx`,
`analysis.module.css`; revision 15 adds `TemplateBlock` in `views/parts.tsx` (no new kit component). Shared changes: `StudentProfileView` optional `analysis` (button / link), `StudentProfileEditView`
optional `backLabel`, `SkillsViewProps.backLabel`; the 003 and 007 prototypes accept `?back=` (and `?add=` in Skills).
Icon name `analysis`. Pattern: `design-system/patterns.md` § 17 (revised).

## 4. Data and contract changes

See [ux-rationale.md § 12–13](./ux-rationale.md): item ids; `section` / `skill` targets; server filtering with 1–5 items; limits
title 80, evidence / issue / reason 220, action 260, example 360; `notes: [{field, shown: str | null, missing: str | null}]` (each ≤ 120, replaces `text`) as the only readout; prompt rules:
the round 7 copy rule above (plain concrete sentences about the profile, no bare category nouns, a minus says what to add); `summary`, `scores`, `coverage` and
`strengths[].source` dropped (and the Decisions call); `made_at` kept in the API, not displayed; stored `hidden` ids;
`has_saved`; Skills `keep_suggestions` + `?add=&back=`; Edit profile `?back=` returning `?edited=`.

**Template parts (revision 15; brief: [design/template-blanks.md](./design/template-blanks.md))**: `suggested_template` becomes `{"parts": [{"text"} | {"hint", "example", "from_profile"}]}` (at least one blank; `hint` 1–4 words; `from_profile` true only when the profile states the value) or null; an old saved string still renders as plain text. Frontend: `Improvement.template?: TemplatePart[]`; `ModelComparison.tsx` maps a string to `example` + label "Template:", an object to `template`. Backend schema, prompt and Pydantic models follow after approval.

## 5. Revision log

| Round | Date | By | Change |
|---|---|---|---|
| 1–2 | 2026-11-29 | ui-designer | rejected; deleted on the owner's order |
| 3 | 2026-11-30 | design-architect | clean slate: ux-rationale first; one-column plan page; S1 as a row above the profile card |
| 4 | 2026-11-30 | design-architect | after Sol's critique: compact status tray + "Start here"; three readout variants; grounded, hideable findings; round-trip deep links; recovery and focus; honest disclosure; S1 = header button / text link |
| 5 | 2026-11-30 | design-architect | owner: evidence readout only; every line that does not change what the student does removed; shortest consent; footer only when something can be sent |
| 6 | 2026-11-30 | design-architect | owner: per-field note split into a plus line (success check) and a minus line (neutral minus); `notes` = `{field, shown, missing}` |
| 7 | 2026-11-30 | design-architect | owner: plain wording; copy rule with good and bad examples for every AI line; all mock notes, step and strength texts rewritten; limit was 80 |
| 8 | 2026-11-30 | design-architect | owner: the first analysis starts by itself from the entry on My profile (`?start=1`); updates stay manual |
| 9 | 2026-11-30 | Sonnet (polish) | Polish: spacing and alignment: straight row dividers, centred done rows, icons on the text line, 40 px buttons and 44 px links below 1024, no overflow from long skill names, no one-word last lines |
| 10 | 2026-11-30 | design-architect | owner: no consent notice; more space between field blocks in the readout |
| 11 | 2026-11-30 | design-architect | owner: more air in divided lists — row padding 14 → 24 (steps), 10 → 20 (strengths), title–reason 2 → 4, reason–buttons 8 → 12, hidden line 12 → 24 |
| 12 | 2026-11-30 | main session (spec review) | behaviour only, no visual change: tray precedence and Try again after a provider refusal (research R14); first run needs the entry's router state (R13); return context `?step=&made=` (R12) |
| 13 | 2026-11-30 | ui-designer | owner's manual check (first version of the incomplete panel, a sentence plus footer buttons, rejected: "looks weird, not clear what is required"; replaced by the two-row requirements list described in the copy table, all five incomplete states use it): complete = 5 skills and 1 project; incomplete panel names what is missing (skills / project / both) with Edit projects; empty field note = fixed hint + Edit projects instead of "Not enough information."; new states incomplete-no-project, incomplete-no-project-saved, incomplete-both, empty-note, empty-notes. Sol review: empty note no longer claims anything about the profile (the model may simply have given no note), and **blank notes are grouped into one shared action when 2 or more fields are blank** (owner earlier accepted one button per field; changed because it pushed "Start here" below the fold on phones; one blank field keeps its own button); checklist copy "At least 5 saved skills" / "At least 1 project", "No projects added", sr-only "Done:" / "Not done:" before the label; markers aligned to the label's first line; h3 labels the list; `AnalysisData.projectsCount` and `onEditProjects(source)` are required props (no silent fallbacks); prototype save-and-return recomputes counts and completeness, no run on return, Back without saving changes nothing. Owner: hierarchy of the checklist: the lead-in is a quiet h3 (`--text-sm`, regular, `--color-muted-strong`), the requirement labels use the step-row title style (`--text-title`, medium, ink; owner: semibold was too heavy), status small below |
| 14 | 2026-12-01 | ui-designer | advisor fields (T033): step card gets evidence quote, issue + reason paragraph, action line and a "Try writing:" example inset; strengths show `evidence`; priority not rendered (order carries it); legacy steps and strengths degrade to title + reason / evidence; new states `legacy`, `russian`; `long-texts` at the raised limits (invented realistic text, English and Russian). Limits raised the same day (owner): the readout name column stays 168 and each 120-character note line wraps to two lines beside it; at 1440 and 390 the long-texts page has no horizontal overflow (scrollWidth = viewport; 390: Start here ends at y 1499, page height 4904; 1440: 3548). No internal enum (`kind`, `section`, `priority`) is ever printed: they only choose the icon and the button label. Owner, same round: the readout rows of the AI feedback block are separated by a hairline divider (spacing above). Screens: `design/screens/` result, few, long-texts, legacy, russian at 1440 and 390 |
| 15 | 2026-12-04 | ui-designer | owner: readable templates. The "Template:" block draws each blank as a chip with its hint (before: one string with [brackets]); hover / keyboard focus / tap fills all blanks at once with examples (profile values regular, illustrations italic, "example" marker); data `suggested_template.parts`; legacy string unchanged. New states `template`, `template-legacy`. Owner kept the hint "Hover or tap to see an example" and the "example" marker on the right of the head row. Screens: `design/screens/template_*` |

## 6. Approval

- Revision 13 (incomplete checklist: `incomplete`, `incomplete-saved`, `incomplete-no-project`, `incomplete-no-project-saved`, `incomplete-both`; empty field notes: `empty-note`, `empty-notes`) approved by the product owner on 2026-11-30, after a design review on Sol.
- Approved by the product owner on: 2026-11-30, together with the 007 Skills aside density change (see the 007 ui-spec revision log)
- Approved screenshots: `design/screens/` (68 files: 56 for the analysis page, 12 for My profile = 34 states × 1440 / 390) and
  `design/screens/viewport/` (21 captures at 1440x900, 1280x720 and 390x844)
- Revision 15 (readable templates: `template`, `template-legacy`) approved by the product owner on 2026-12-04, keeping the
  "Hover or tap to see an example" hint and the "example" marker on the right. Screenshots: `design/screens/template_*`
  (5 desktop, 4 mobile) and the full pages `prototypes_008-profile-analysis_analysis_state_template.*`.
