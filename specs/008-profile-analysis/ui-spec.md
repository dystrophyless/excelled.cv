# UI spec: Profile analysis

**Feature**: `008-profile-analysis` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **UX**: [ux-rationale.md](./ux-rationale.md) (§ 11–17; the data in § 10–12 is superseded by § 13–17 and [research.md](./research.md))
**Status**: Approved (2026-12-04, revision 17: S2 / S3 for the production backend; owner answers: (1) the separate "Wording limit reached" screen on open stays; (2) no remaining counter; (3) "Taking longer than usual" at 120 s and the running copy "This usually takes 1 to 2 minutes"; (4) "Answer AI questions" stays visible on an out-of-date analysis. Revision 16 approved 2026-12-04; revision 15 approved 2026-12-04; revision 14 approved 2026-12-01; revisions up to 13 approved 2026-11-30)
**Prototype**: `/prototypes/008-profile-analysis/analysis` · `/prototypes/008-profile-analysis/profile` · `/prototypes/008-profile-analysis/refine` (revision 16)

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference | User stories |
|---|---|---|---|---|---|---|
| S1 | The way to the analysis on My profile (adds to 003 S2) | `/app/profile` | Student / StudentLayout | Detail (own profile) | `/styleguide/templates/profile` | US1, US2 |
| S2 | Profile analysis | `/app/profile/analysis` | Student / StudentLayout | Detail (own profile), one column at content width | templates.md note, patterns.md § 17 | US1, US2, US3 |
| S3 | AI questions flow (revision 16), a dialog over S2 | `/app/profile/analysis` (no route of its own) | Student / StudentLayout | Detail (own profile) + `Modal` (patterns.md § 2, § 16) | `/prototypes/008-profile-analysis/refine` | dev comparison (refinement) |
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

**Readout, assessment paragraph (revision 19, owner: compact, one short meaningful paragraph per field; no project lists, nested cards, mandatory strengths or weaknesses, extra visual complexity)**: for analyses made after this revision the API returns one `assessment` string per field (usually one sentence, up to 280 characters; positive, mixed or limited-evidence wording; never a score). The row is the field name, then the paragraph as plain text (`--text-sm`, `--color-text`, `data-testid="analysis-assessment"`): no icon, no colour or label that implies good or bad, no sr-only prefix. Same row layout, hairline dividers and phone layout as below. Examples (invented): "Your profile shows hands-on API and database work, including authentication and query tuning." (positive); "You list SQL and PostgreSQL and your bot stores its data there, but no project collects data and moves it on a schedule." (mixed); "There is little here yet to judge this field: SQL is listed, but no project describes working with data." (limited evidence). Rendering order per field: `assessment` when present, else the legacy lines (`shown` / `missing`) exactly as below, else the empty note (unchanged: no assessment, no shown, no missing → the fixed line + **Edit projects**, single or grouped). Data: `notes: [{field, assessment: str | null, shown, missing}]`; the API sends `assessment` for new analyses and `shown` / `missing` for stored ones, never both filled.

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
| profile, open, **no section** (revision 17) | AI title | AI reason | **Edit profile** → `/app/profile/edit?back=…` (no anchor, no section icon: the generic `edit` pencil); ghost Hide. Never an internal word like "section: null" on screen |
| skill, open | "Docker isn't listed in your skills" | AI reason | "Review Docker in Skills" → Skills `?add=Docker&back=…` · ghost Hide |
| skill now in Skills | "Docker added to Skills" | — | — |
| section saved from a step | "Projects edited" / "About edited" … | — | — |

**Step card, revision 14 (advisor fields)**. Top to bottom, each part only when the field is present:
1. h3 `title` (the short action), as before.
2. `evidence`: the student's own words as a quote, in curly quotes, `--text-sm`, `--color-muted-strong`, a 2 px `--color-line-strong` rule on the left; sr-only "From your profile: " (`analysis-evidence`).
3. One paragraph: `issue` + " " + `reason` (the existing body style). (Legacy steps are retired, see 5b.)
4. `action`: one line in `--color-ink` (`analysis-action`).
5. `example` (profile steps only): an inset with `--color-tray` background, `--radius-control`; label "Try writing:" (medium, muted) over the example text in ink (`analysis-example`). The example is in the student's language and keeps `[placeholders]`; not copyable (not required).
5b. **Template block (revision 15)**: when the step carries a `template` (parts) instead of an `example`, the inset of part 5 becomes the template block (`analysis-template`, `data-revealed` while open); same `--color-tray` inset, same position, same width. Head row: label "Template:" (medium, muted) on the left, a quiet note on the right. Body: the sentence in ink; text parts as plain text, each blank as an inline chip.
   - **Default**: chip = `--color-surface` fill, 1 px **dashed** `--color-line-strong`, `--radius-tiny`, 6 px side padding, `--color-muted-strong` text = the `hint` ("number", "interval"). Right of the label (muted, `--text-xs`): "Hover or tap to see an example".
   - **Revealed** (pointer over the block, keyboard focus inside it shown by `:focus-visible`, or a tap on touch; leaving / tapping again returns to default): **every** chip at once shows its `example`, border becomes solid `--color-line`, text `--color-ink`. `from_profile: true` = regular text; `from_profile: false` = *italic*. The right note becomes a small pill "example" (`--color-surface`, 1 px `--color-line`, medium, `--text-xs`). The note slot is the same size in both states, so only the chips reflow the sentence; chips are inline-block (a chip never breaks across lines; a very long example wraps inside it). Colour / border transition `--duration-fast`, off under reduced motion.
   - **Touch**: pointer-enter from touch is ignored (no sticky hover); a tap toggles. **Keyboard**: the block is focusable (`tabindex=0`, `role=group`, labelled by "Template:"), the focus ring is the standard `--focus-outline`; focus reveals, blur returns. Mouse click alone does not pin it open.
   - **Screen readers**: the visible chip text is `aria-hidden`; each blank carries sr-only text "blank: {hint}, example: {example}" in both states, so the example is always available without hovering.
   - **Retired in revision 17**: the legacy string template and the legacy (no advisor fields) steps and strengths. The database upgrade deletes every old analysis (`format = 2`), so none exists; the prototype states `legacy`, `template-legacy`, `template-mapped`, `template-runs` and the comparison run switch are gone. A rewrite still wins over a template and keeps "Try writing:".
   - Examples are never copied into the profile, a rewrite or a refinement answer; the block is read-only.
6. The existing buttons (Edit … / Review … in Skills, Hide).
No priority label: the server sorts by priority, so "Start here" is the high one and the order of "More to improve" carries the rest; a High/Medium/Low tag would be a second ranking beside the order and repeat the section split (the owner rejects decoration). `priority` is kept in the model and not rendered. **Show more (revision 18)**: an analysis may hold up to 10 steps (the schema's limit; the model is not asked to fill it). The first five visible steps are shown (Start here plus four in "More to improve"); any further steps stay in the same list behind one ghost button under the rows, "Show {n} more" (`analysis-show-more`, `aria-expanded`), which reveals them in place and then reads "Show fewer". Hidden steps do not count toward the five. Nothing else changes in the rows. No disclosure inside a row: collapsible rows were rejected in round 2; the card grows only by the fields the model filled (limits, owner-approved 2026-12-01, spec FR-009: note lines 120, title 80, evidence / issue / reason 220, action 260, example 360; strength title 80, evidence 220). Skill steps have no evidence and no example: title, paragraph, action, button. Legacy steps (all new fields null): title + reason, unchanged. Done states unchanged.
**Strength row**: check, title, then `evidence` as one muted line (plain, no quote style). Null evidence: title only.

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
| Running (revision 17: a run takes about 1 to 3 minutes, live runs 76 to 175 s; the copy says 1 to 2 minutes, the owner's choice) | loader "Preparing your profile" → "AI is writing your feedback", and under it from the first second the line "This usually takes 1 to 2 minutes. You can leave this page." (`analysis-running-note`); after 120 s the same slot reads "Taking longer than usual. You can leave this page." (was: nothing for 15 s, then "Taking longer than usual"). The server stops a run at 330 s (then the failed state) |
| Incomplete (complete = at least 5 saved skills and 1 project) | No tray footer. h3 "To get feedback, your profile needs:" labels the list (`aria-labelledby`). Two rows, always both. Row 1 "At least 5 saved skills", status "2 of 5 saved" (done: "6 saved"), button **Add skills**. Row 2 "At least 1 project", status "No projects added" (done: "2 added"), button **Add a project** (Edit profile `#projects`, back to the analysis). Open row = neutral minus marker + button; done row = success check, no button. Marker is `--icon-md` (16 px) in a slot as tall as the label's first line; desktop buttons are vertically centred. The first open row's button is the one primary, a later open row's is secondary (both missing: Add skills primary, Add a project secondary). Quiet line under the list when an analysis is stored: both open "Once both are complete, you'll see your earlier analysis again."; one open "Once this is complete, you'll see your earlier analysis again." Phone: row text, then its button full width under it, in every variant. Screen readers hear "Done:" / "Not done:" before the row label (not before the count). Return from Edit profile / Skills: focus goes to the requirement row (`#req-skills`, `#req-project`) or the field note / shared action the student left from (`#note-{field}`); if that element is gone (checklist complete), to the tray heading. |
| Field note with neither line | One field: "No feedback for this field yet. If you've done a project in this area, describe what you built." + secondary **Edit projects**. 2+ fields: "No feedback for this field yet." per row + one shared "If you've done a project in these areas, describe what you built." + **Edit projects** |
| No fields | "No fields chosen." [Choose fields] |
| Return toast | Saved |
| Live region | Analyzing your profile. · Updating your analysis. · Analysis ready. · Analysis updated. · Update failed. |
| Load error / session ended | "Couldn't load your profile analysis" [Try again] / "Your session ended" [Sign in] |

**States** (`/prototypes/008-profile-analysis/analysis?state=`, each at 1440 and 390 in `design/screens/`):
result (default) · loading · load-error · session-ended · incomplete · incomplete-saved · incomplete-no-project · incomplete-no-project-saved · incomplete-both · ready · ready-no-fields · two-left ·
running · running-slow (130 s) · running-reload · out-of-date · edited · updating · hidden · few · empty-note · empty-notes · no-fields · three-fields ·
long-texts · russian · template · generic-steps (revision 17) · assessments · assessment-limited · assessment-long (280 characters) · legacy-notes (revision 19) · failed · failed-with-analysis · busy · limit · limit-with-analysis · unavailable · unavailable-with-analysis.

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
`analysis-step` (`data-kind`, `data-state`), `analysis-running-note`, `analysis-example` (rewrite), `analysis-template` (`data-revealed`), `analysis-hidden`, `analysis-strengths`, `analysis-strength`, `analysis-entry`.

### S3 — AI questions flow (revision 16, redesigned from scratch by design-architect)

Why this shape: [design/ux-rationale-s3.md](./design/ux-rationale-s3.md). Replaces the single-form pop-up (`ComparisonRefinement.tsx`) and the
rejected Modal rounds. Behaviour that stays: the step's button **Answer AI questions** opens it; the questions come from `refinement_questions`;
the answers go as **one batch** after the last question to `POST /refinements` (production, revision 17; it was the dev-only `/comparison/refinements`); a skipped question is left out; the result is
`generate_rewrite` (before, after, explanation) or `preserve_original` (original_text, guidance).

**Container: kit `Modal`, `size="lg"` (560), owner's decision** (an inline version inside the step card was rejected: "they must be in a pop-up window").
One dialog carries every stage. **No tray footer**: the buttons sit on the white card, at the bottom of the scrolling body, pinned (`position: sticky`) so the
forward button is always in view; the dialog's tray shows only as its thin frame. No step title and no quote on the question screens.

```
card:  Question 1 of 3                                         [×]   ← dialog title: label line (sm, medium, muted)
       How many city sensors does the dashboard read?                ← same title: --text-h2 (20/28) semibold, ink (--text-h3 below 480 px)
       [ Fewer than 10 ] [ 10–30 ] [ More than 30 ]                  ← the model's answers (≤ 3), a scale
       ○ I didn't measure this   ✎ Write your own   (Clear choice)   ← quieter ways out, same radio group
       ← Back                                               [ Next ] ← on the white card, pinned to the bottom of the body
```
Result:
```
card:  Suggested wording                                       [×]
       ┌ inset (--color-tray, --radius-control: the "Try writing:" inset) ┐
       │ Built a dashboard that shows air quality data from 10–30 city    │ ← --text-reading (14/21), ink
       │ sensors. Used by a city office or company.                       │
       └──────────────────────────────────────────────────────────────────┘
       Added how many sensors it reads and who uses it, as you answered.   ← the model's explanation, sm, muted
       | Replaces: Built a dashboard that shows air quality data from …    ← quiet quote (2 px rule), lead medium
       Change answers                     [✎ Edit projects] [⧉ Copy wording]
```
Spacing: kit card inset `--space-20`; `--space-16` between the stage content and the buttons; `--space-8` inside a stack; `--space-10` between the answers and the quiet row.

**Answers**
- **Scale** (≥ 1024 px, every option ≤ 16 characters, 2–3 options): `ChoiceCard size="sm"` side by side in equal columns.
- **List** (any longer option, and every question below 1024 px): `ChoiceCard size="md"` one per row, label left, radio on the right.
- At most 3 of the model's `options` (fewer is fine, no quota).
- Under them, one quiet row in the same radio group: **I didn't measure this** as a kit `Radio` (measurement questions: `scale` and `quantification`; see the contract),
  **Write your own** (ghost, icon `edit`) and **Clear choice** (ghost, only while an answer is chosen; a radio cannot be unselected, so Skip is reachable again).
  Ghosts are sm at ≥ 1024 px, md below.
- **Write your own** puts the field (`TextareaField`, 4 rows, max 4 000, "{n} characters left" from 400 left) in the place of the answers; the quiet row becomes
  **Show choices** (ghost, icon `arrowLeft`); returning restores the previously chosen answer and keeps the typed draft.
- **A question without options** (old saved runs): the field at once; on a measurement question a `Checkbox` "I didn't measure this" under it.
- The group: `fieldset` named by the question (`aria-labelledby`); radios named by the answer text; the field named by the question.

**Auto-advance (owner)**: a pointer tap on an answer (including "I didn't measure this") shows the selected state for 250 ms (none under reduced motion), then moves
to the next question with focus on its chosen / first answer. Not on the last question (a tap only selects), not for "Write your own", not from the keyboard (arrow keys
only select). The pending advance is cancelled by any key press in the answers, any new selection, typing, Back, Clear choice, a stage change and closing (×, Esc);
it runs only when the same answer is still chosen in the same open question. A tap on the answer that is already chosen (after Back) advances again.

**The one button**: **Skip** (secondary) while nothing is chosen; **Next** (primary) with a choice or own text; on the last question **Get wording** when any question holds an
answer, otherwise **Skip**; **Try again** after a failure. Ctrl or Cmd + Enter in the field = the button. **Back** (ghost, icon `arrowLeft`) from question 2, on the left.
One row at every width. **Skip everything is allowed**: with no usable fact (all skipped, or only "I didn't measure this") nothing is sent and the flow ends locally on
"Keep your wording". With earlier facts, Get wording works on a blank last step.

**Generating**: title "Suggested wording"; the inset with three `Skeleton` lines; the explanation slot reads "Writing your wording…" (`ShimmerText`); the result's buttons shown
disabled in place (no spinner, no lone pill, no height jump). Focus moves to the generating container (`tabIndex=-1`, no outline); it carries `aria-busy`. Dialog `busy`:
× is disabled, Esc and the backdrop do nothing until the request ends (owner).

**Result: rewrite** (title "Suggested wording"): the wording in the inset; the model's `explanation` (one muted line); the original once, as the analysis page's quiet quote with
the lead "Replaces: " (it tells the student what to overwrite); buttons ghost **Change answers** (left) · secondary **{the step's edit action}** (e.g. "Edit projects", icon `edit`:
the same action as the step's own button, closes the dialog and opens Edit profile at the section with `?back=`) · primary **Copy wording** (icon `copy`, focused on arrival). After
copying it reads **Copied** (icon `check`) for 3 s and the live line says "Wording copied.". No diff marks, no "Compare with original".
If the clipboard refuses, the inset becomes a read-only, focused and selected field with the wording and the hint "Couldn't copy automatically. Select the text and copy it.".
**Change answers** returns to the last question with every answer kept; sending the same answers again reuses the shown result (no request, no run spent).

**Result: keep your wording** (title "Keep your wording"): one actionable sentence in ink (`--text-reading`): the server's `guidance`, or the local one; the original as the quiet
quote with the lead "Your wording: "; buttons ghost **Change answers** · primary **Done** (closes).
Local sentences: all skipped "You skipped every question, so your wording stays as it is."; only "not measured" "You haven't measured these yet, so your wording stays as it is. Add the numbers when you have them."

**Limit (revision 17, 20 wordings per 24 h; `refinements.remaining` / `resets_at`)**.
- *On open at 0 left* (and no result held): the dialog shows no question. Title line "Wording limit reached"; `Alert tone=neutral` (`refinement-limit`) "You can get wording again 5 Dec at 09:40." (the tray's date format, `formatAt`; "within 24 hours" when the time is unknown); secondary **Close**, focused. Nothing to answer, nothing sent. A result already held for the same answers is still shown (it costs nothing).
- *429 mid-flow*: back on the last question, answers intact; the alert is the same neutral line plus " Your answers are kept." above the answers (focus on it); the forward button becomes secondary **Close** (no Try again: it would fail); Back and earlier questions still work, the line stays above them until the dialog is reopened after the reset. Closing keeps the answers.
- Not a warning on open while wordings remain (no counter shown).

**Failed** (provider or network): back on the last question, answers intact, `Alert tone=error` "Couldn't get suggested wording. Your answers are kept, try again." above the answers,
focus on it, button **Try again**.
**Unavailable** (revision 17: two causes, one layout): title "Questions unavailable", `Alert tone=error`, secondary **Close**. 404 `refinement_unavailable` (the profile changed after the analysis, `data-reason=out_of_date`): "Your profile changed after this analysis, so these questions are out of date. Update your analysis to get new questions." 409 `analysis_changed` (a newer analysis replaced it, `data-reason=replaced`): "This analysis was replaced by a newer one, so these questions no longer apply. Close this window to see the current steps." The page reloads its state on this 409 (builder).

**The original line (revision 17)**: "Replaces: " (wording) and "Your wording: " (keep, also the local "nothing to add") always show the step's `refinement.original_text`, the student's current text, never the server echo of the result. `null` = no line (e.g. a skill step with no text). The step's edit action is its own: "Edit projects", …, or **"Edit profile"** when the step has no section.

**Added text says where it goes (revision 20)**: the result carries `placement: 'start' | 'end' | null` (RefinementOut; `original_text` is null when it is set). `start` / `end`: instead of "Replaces: …" the same quiet quote (2 px rule, lead medium, `refinement-placement`, `data-placement`) reads **"Add at the start of {target}"** / **"Add at the end of {target}"**, no original text at all (an append never shows the whole description). `{target}` is the step's destination: **About** for the About section, **your project description** for projects (the project's title is not on the client; reported), **your profile text** otherwise (`placementTarget(section)`). `null`: unchanged "Replaces: {original}". The "Your wording" line of the keep result and the copy flow (Copy wording / Edit) are unchanged. Analysis steps of kind prepend / append carry `evidence: null`; the step card then shows no "From your profile" quote (the quote already renders only when `evidence` is set). Prototype states `refine-result-prepend`, `refine-result-append`; `RefinementDialog` gets the prop `target: string`; `RefinementResult.generate_rewrite` gets `placement`, mapped from the wire (default null).

**What the server guarantees (corrected, revision 17)**: no copy says the wording is "validated" or "checked". The server checks only structure (the saved original text still matches the profile, valid pointers, answer shapes). That a range stays a range and no number, frequency or organisation is invented is enforced by the prompt's instructions and measured live (SC-008), not guaranteed per request. The dialog makes no accuracy claim; the student reads the wording before copying it.

**Owner (Sol round 2, kept)**: the question length stays as the model writes it (no short-question rule), and the question stays pinned in the dialog header.

**Closing keeps everything**: the flow state (question, answers, result, the last request) lives in the page until the student leaves it; reopening resumes there. No confirmation
on × or Esc. The native `<dialog>` returns focus to **Answer AI questions**.

**Responsive and the kit Modal**: the dialog is capped at `100dvh` minus the gutters; its header (label, question, ×) stays in view and only the body scrolls; the buttons are
pinned to the bottom of the body. At 320 × 640 nothing is clipped. Below 480 px the question is `--text-h3`; the result's two buttons share a row and stack when they do not fit
(320), the primary last, "Change answers" on its own row above them. DOM order = visual order everywhere. Kit change kept from the earlier round (shared, checked on other dialogs):
header and footer stay in view and only the body scrolls; `footerInset` stays available but this flow has no footer.

**Copy** (exact): "Answer AI questions" (entry, unchanged) · "Question {n} of {N}" · "Skip" / "Next" / "Get wording" / "Try again" · "Back" · "Clear choice" · "I didn't measure this" ·
"Write your own" · "Show choices" · "{n} characters left" · titles "Suggested wording", "Keep your wording", "Questions unavailable" · "Writing your wording…" · "Replaces: " /
"Your wording: " · "Change answers" · the step's edit action ("Edit projects", "Edit About", …) · "Copy wording" / "Copied" · "Done" · "Close" · the sentences above.
No subtitle, no caveat, no source label, no step title.

**States** (`/prototypes/008-profile-analysis/refine?state=`, clickable end to end; `?fail=1` makes the first send fail, `?limit=1` makes every send answer 429): entry · question · question-picked · question-own ·
question-measure · not-measured · no-options · last-question · character-limit · generating · failed · unavailable (out of date) · unavailable-replaced · limit · limit-midflow · generic-edit · rewrite · rewrite-contrary · rewrite-copied · copy-error ·
preserve · nothing-to-add · nothing-measured · one-question · long · long-rewrite.
Revision 17 screenshots: `design/screens/rev17_*`. Screenshots: `design/screens/rev16_{state}.{desktop|mobile|narrow}.png` (1440 × 900, 390 × 844, 320 × 640).

**Focus and announcements**: opens on the chosen / first answer (or the field), not on ×; Next / Back / Show choices / Write your own → the same rule; Clear choice → the first answer;
failed → the alert; generating → the wait; result → its main button (Copy wording / Done; the copy field when copying failed); close → Answer AI questions. One `role=status` line
(sr-only) is mounted in the dialog body while it is open, outside `aria-busy`: "Writing suggested wording." · "Suggested wording is ready." · "Wording copied." · "Your wording stays as it is."; empty on questions.

**Test hooks**: `refinement-flow` (the dialog, `data-stage`), `refinement-said`, `refinement-progress` (the label line of every stage), `refinement-next`, `refinement-own`, `refinement-clear`,
`refinement-show-choices`, `refinement-generating`, `refinement-failed`, `refinement-limit`, `refinement-unavailable` (`data-reason`), `refinement-after`, `refinement-explanation`, `refinement-original`, `refinement-change`,
`refinement-edit`, `refinement-copy`, `refinement-copy-field`, `refinement-guidance`, `refinement-done`. Roles: dialog named by its title, group named by the question, radios by the answer text,
textbox named by the question, close button "Close".

**Views' props contract**: `RefinementDialog`: `open`, `questions`, `drafts: {pick: none | option | own | not_measured, option, text, from}[]`, `index`,
`stage: question | generating | result | unavailable | limit`, `failure: failed | limit | null`, `resetsAt`, `unavailable: out_of_date | replaced`, `result: generate_rewrite | preserve_original | nothing_to_add | null`, `original: string | null` (`refinement.original_text`), `copy: idle | copied | failed`,
`editLabel`, callbacks `onDraftChange`, `onBack`, `onNext`, `onChangeAnswers`, `onCopy`, `onEdit`, `onClose`. State machine `useRefinementFlow` in `refinementFlow.ts` (unchanged): it takes
`send(answers) => Promise<result>` (404 = unavailable out of date, 409 = replaced, 429 with `resetsAt` = limit), decides the local outcome and reuses the last result for identical answers. The page renders it next to `ProfileAnalysisView`
(`comparison.onRefine` opens it); no change to the step card.

**Contract change (proposed, like revision 15; backend schema, prompt and Pydantic follow after approval)**
0. **Neutral, mutually exclusive options**: a question must not presuppose the answer (not "How much faster is it…?" but "Compared with checking the sensors by hand, how did the time change?"), and its options must not overlap and must include the negative and the unknown side where they exist ("Less time" / "About the same" / "More time"). Where the model cannot write such a set it gives no options (free text and the fallback tiles only); no metric tiles that guess.
1. `refinement_questions[]` becomes `{question, dimension, options}`; `options` = 0 to 3 short answers (each at most 48 characters, no duplicates) written by the model for that question, mutually exclusive. **Honest answers**: an option is a category or a range and is carried through as such. The model may not turn
   a range into an exact number ("10–30" never becomes "24"), a category into a named organisation or a frequency, or invent a figure. No speculative metric tiles (no "about 4 times faster" guessed for the student). "I didn't measure this" and "Write your own" are NOT in the list: the client adds them. `options` may be absent (old saved runs): free text only.
2. **"I didn't measure this" on every measurement question**: dimensions `scale` AND `quantification`. The backend rule in `refinement._bind_answers` (`not_measured` only for `quantification`) must be widened to both; the client's `canMeasure` already is.
3. **Binding**: the saved question keeps its `options`; the client sends the chosen tile as `{index, action:"answer", answer:<the option's exact text>}` (a typed answer is free text), so `_bind_answers` passes the saved question, its options and the verbatim answer to the model and precision is kept (a range stays a range). The prompt instructs the model that the rewrite may not contain a number, frequency or named organisation that neither the answers nor the profile state, and that a negative or neutral answer ("About the same", "More time") is not turned into a claim. The server does not validate this (structural checks only); it is measured live, see "What the server guarantees".
4. The answer batch is unchanged; a batch with no `answer` entries is never sent by this client. The rewrite prompt must state that ranges and categories stay ranges and categories.
Frontend type: `RefinementQuestion.options?: string[]`. Prototype: the mock rewrite is built from the batch (`mocks.mockRewrite`): "10–30" appears as "10–30 city sensors", never as a number; a skipped question adds nothing; a neutral or negative speed answer adds no claim, and a typed contrary answer is quoted as given (state `rewrite-contrary`).

## 3. Components

No new kit component. Feature: `features/profile-analysis/{model,mocks}.ts`, `views/{ProfileAnalysisView,AnalysisLink,parts}.tsx`,
`analysis.module.css`; revision 15 adds `TemplateBlock` in `views/parts.tsx` (no new kit component). Shared changes: `StudentProfileView` optional `analysis` (button / link), `StudentProfileEditView`
optional `backLabel`, `SkillsViewProps.backLabel`; the 003 and 007 prototypes accept `?back=` (and `?add=` in Skills).
Revision 16 adds `refinementFlow.ts`, `views/RefinementDialog.tsx`, `views/refinementDialog.module.css` (no new kit component). The earlier Modal version (`RefinementFlowView.tsx`, `refinementDiff.ts`, `refinementFlow.module.css`) is removed; the kit `Modal` keeps its general fix from that round (header and footer stay in view, only the body scrolls; `footerInset`). Icon name `analysis`. Pattern: `design-system/patterns.md` § 17 (revised).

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
| 16 | 2026-12-04 | ui-designer | owner: the AI questions pop-up redesigned from scratch, one question at a time (was one big form). New S3: a Modal flow. Same day: (1) generating shows the result's shape; (2) owner: ready-made answer tiles per question with "Write your own" and "I didn't measure this"; (3) owner decisions: a tap on a tile auto-advances (not on the last question, not for "Write your own", not from the keyboard), "Copy wording" stays primary, the step title stays out, × and Esc stay off while generating; (4) **Sol critique (FAIL, owner approved items 1-7)**: question as the focal point (plain "Question n of N", no progress bar, 20/28 semibold, Modal 440, footer aligned to the content edges), at most 3 tiles + "I didn't measure this" + "Write your own" last with the field directly under the question and "Show choices", the result is the wording in plain ink with a "Compare with original" disclosure (quiet quote, non-colour change marks, ratio fixed) and "Change answers" (identical answers reuse the result), generating as a skeleton of the same slot, preserve = one sentence + Change answers + Done, selectable copy fallback; kit `Modal` fixed so the header and footer stay in view (only the body scrolls) and `footerInset`; honest answers (ranges stay ranges, mock rewrite built from the batch, measurement questions = scale and quantification: proposed backend widening); auto-advance race fixed (cancel on any change, close or step), Clear choice, skip-all ends locally without a request, actual outcome announced. Items 8 (backend timeout) and 9 (prefilled editor draft) are out of scope here. Screens: `design/screens/rev16_*` (5) **Sol round 2** (the owner kept the question length and the pinned-question layout as they are): the auto-advance timer is cancelled by any key press; focus moves to the generating container and one live region stays mounted for the whole flow; neutral, mutually exclusive speed question and options with negative/unknown cases, the mock rewrite never claims more than the answer, binding and precision specified in the contract; Skip is no longer full width on phones, the two fallback tiles form their own group, the quote follows "Compare with original" and "Change answers" comes after it, the mobile footer's DOM order equals its visual order, the footer lines up with the card's content edges |
| 16 (rework) | 2026-12-04 | design-architect | **redesigned from scratch by design-architect at the owner's request** ("have Opus create this design from scratch"): rationale in `design/ux-rationale-s3.md`. A first version inside the step card was rejected by the owner the same day ("they must be in a pop-up window"), so the design moved into the kit `Modal` (lg, 560): quiet "Question n of N" + the question as the focal point; short answers as a scale (desktop), longer ones and all answers on phones as a list; "I didn't measure this" a quiet radio and "Write your own" / "Clear choice" quiet text buttons under the answers; no tray footer: Back + one forward button on the white card, pinned to the bottom of the body; the result is the wording in the "Try writing:"-style inset, one line on what changed, the original once as a "Replaces:" quote (no diff marks, no "Compare with original"); buttons Change answers · {step edit action} · Copy wording; state `rewrite-compare` dropped. Behaviour (`refinementFlow.ts`) unchanged. Screens: `design/screens/rev16_*` (desktop, mobile, narrow) |
| 17 | 2026-12-04 | ui-designer | production backend facts (T053), approved by the owner 2026-12-04 (answers 1-4 in the status line). S3: limit state on open and 429 mid-flow ("You can get wording again {time}"); "no longer available" split into out of date (404) and replaced (409); original line from `refinement.original_text` everywhere; text on server guarantees corrected (structure checked, grounding by instructions, measured live, never "validated"). S2: running copy for minute-long runs ("This usually takes 1 to 2 minutes", "longer than usual" at 120 s, was 15 s); profile steps with no section show "Edit profile"; skill steps unchanged. Retired: legacy and comparison prototype states, comparison run switch, legacy template and legacy step rules. New states: analysis `generic-steps`; refine `unavailable-replaced`, `limit`, `limit-midflow`, `generic-edit`. Look and flow of revision 16 unchanged. Screens: `design/screens/rev17_*` |
| 18 | 2026-12-06 | main session | owner: up to 10 steps per analysis (diagnosis showed the five-card limit dropped valid findings); the first five visible steps show, the rest behind a list-level "Show {n} more" / "Show fewer" ghost button. Pending the owner's check in the app |
| 19 | 2026-12-06 | ui-designer | owner: the by-field readout shows one `assessment` paragraph per field for new analyses (plain text, no icon, never a score, up to 280 characters); analyses stored earlier keep the shown / missing lines unchanged; empty-note behaviour unchanged. New states `assessments`, `assessment-limited`, `assessment-long`, `legacy-notes`. Screens: `design/screens/rev19_*`. Approved by the owner 2026-12-06 |

| 20 | 2026-12-06 | ui-designer | owner: a step that ADDS text must not look like a replacement. Result view shows "Add at the start of {target}" / "Add at the end of {target}" instead of "Replaces: …" when `placement` is start / end (no original text); `replace` unchanged; step card has no evidence quote when `evidence` is null. New states `refine-result-prepend`, `refine-result-append`. Screens: `design/screens/rev20_*`. Approved by the owner 2026-12-06 — owner delegated: "do what's best" |

## 6. Approval

- Revision 13 (incomplete checklist: `incomplete`, `incomplete-saved`, `incomplete-no-project`, `incomplete-no-project-saved`, `incomplete-both`; empty field notes: `empty-note`, `empty-notes`) approved by the product owner on 2026-11-30, after a design review on Sol.
- Approved by the product owner on: 2026-11-30, together with the 007 Skills aside density change (see the 007 ui-spec revision log)
- Approved screenshots: `design/screens/` (68 files: 56 for the analysis page, 12 for My profile = 34 states × 1440 / 390) and
  `design/screens/viewport/` (21 captures at 1440x900, 1280x720 and 390x844)
- Revision 15 (readable templates: `template`, `template-legacy`) approved by the product owner on 2026-12-04, keeping the
  "Hover or tap to see an example" hint and the "example" marker on the right. Screenshots: `design/screens/template_*`
  (5 desktop, 4 mobile) and the full pages `prototypes_008-profile-analysis_analysis_state_template.*`.
- Revision 16 (AI questions flow S3: a Modal with one question at a time, model answer options plus "I didn't measure
  this" and "Write your own", tap auto-advance except on the last question, result in the example inset, "Copy wording"
  primary with the step's own edit label as secondary) approved by the product owner on 2026-12-04, after two Sol
  critiques and a from-scratch redesign by design-architect. Screenshots: `design/screens/rev16_*` (66 files: 22 states ×
  1440 × 900 / 390 × 844 / 320 × 640). The `options` contract change (and widening `not_measured` to `scale`) is still
  to be built in the backend.
