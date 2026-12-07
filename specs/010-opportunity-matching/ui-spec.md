# UI spec: Opportunity matching

**Feature**: `010-opportunity-matching` · **Spec**: [spec.md](./spec.md) (authoritative) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-05, round 7 B, revision 7a)
**Designer**: ui-designer · **Prototype**: `/prototypes/010-opportunity-matching/{matches,catalogue,details}`

## 1. Screens
| # | Screen | Route | Role / layout | Archetype | Reference | Stories |
|---|---|---|---|---|---|---|
| S1 | Matches (new) | `/app/matches` | Student / StudentLayout | Split view | `/styleguide/templates/split` | US1 |
| S2 | Opportunities (changed): percent and skills summary on cards | `/app/opportunities` | Student / StudentLayout | Browse | `/styleguide/templates/browse` | US2 |
| S3 | Opportunity details (changed): match tray | `/app/opportunities/:id` | Student / StudentLayout | Detail | `/styleguide/templates/detail` | US2 |

Student nav: "Matches" (icon `match`) before "Opportunities". Details opened from Matches keep "Matches" current and show
the back link "← Matches" to `/app/matches?selected=<id>`.

## 2. Screen details

### S1 — Matches
**Layout**: PageHeader "Your matches" (no actions) · grid `400px | 1fr`, gap `--space-24`.
- **Index** (`Card padding=sm`): up to 10 rows, best first. Row = `MatchBars` (3-bar signal, ≥ 75 three bars success,
  50–74 two bars accent, < 50 one bar warning) + percent (`--text-title`, tabular-nums; ≥ 75 ink semibold, 50–74
  `--color-text` regular, < 50 `--color-muted` regular) · title (`--text-body` regular `--color-text`, ink when selected)
  over company (`--text-sm` muted). Selected row: tray background. Wide screens: `tablist` (vertical), arrow keys / Home /
  End move the selection; narrow: a list whose rows open the dialog.
- **Pane** (sticky `Tray size=lg padding=lg`, `tabpanel`):
  - Tray header: company avatar (square sm) + name (`--text-body` regular `--color-text`).
  - White card: title (`--text-h2` medium ink) over facts "Part-time · Remote · Up to 250 000 ₸ / month" (`--text-body`
    `--color-text`, faint dot separators), the percent top-right as the one hero ("90%" `--text-display` semibold +
    "match" caption muted); then the skill lines: "On your profile" ✓ chips and "Not on your profile" outlined chips
    (labels caption muted in a 136px column; Required first, Nice to have lighter; chips regular weight).
  - Tray footer: the **Why it matches** strip — `match` icon 14px `--color-accent` + "Why it matches" (caption,
    `--color-text`), the sentence below (`--text-reading`, `--color-text`) — then a `--color-line` hairline, then the
    deadline ("Apply by 18 Dec", body `--color-text`; ink with the warning icon when soon) and the primary sm button "Open
    opportunity".
- **< 1024**: the index is the page; a row opens `Modal size=lg` titled with the opportunity title: company, facts and
  percent, skill lines, the Why-it-matches block on a tray-grey box, the deadline; footer "Open opportunity".
- **Order and updates**: rows and order never change while the page is open. An AI sentence that arrives replaces the
  skill sentence of its row in place (no announcement, no focus move). A reload or new visit shows the current set.
  The "New matches ready" button of rounds 3–7 is removed (owner, after the spec review, 2026-12-05).

**States** (`?state=`):
| State | What the user sees |
|---|---|
| `default` | 10 rows, first (or `?selected=`) row in the pane |
| `pending` | the same, every sentence is the skill sentence |
| `sentences-arrive` | starts as `pending`; after ~2 s the AI sentences replace the skill sentences in place |
| `preview-open` | narrow: the dialog open |
| `loading` | skeleton index (6 rows) and skeleton pane in the same shape |
| `no-skills` | EmptyState "Add your skills to see your matches" + ghost "Browse all opportunities" + "Add skills" |
| `no-matches` | EmptyState "No matches from your skills right now" + ghost "Review your skills" + "Browse all opportunities" |
| `error` | EmptyState error "Couldn't load your matches" + secondary "Try again" (loading while retrying) |

**Test hooks**: `match-row` (data-id), `match-percent` (data-score), `match-pane`, `pane-percent` (data-score),
`skill-lines`, `match-why`, `match-reason` (data-source `ai`|`skills`), `open-match`, `matches-loading`, `matches-no-skills`,
`matches-none`, `matches-error`.

### S2 — Opportunities
- Cards (existing VacancyCard): footer "73% match · Apply by 15 Dec" left, "Posted today" right. Under the skill chips one
  line: "3 of 4 required skills on your profile" (optional-only role: "No required skills listed · 1 of 2 nice to have on
  your profile"). Chips stay neutral. No skills listed: footer "Not enough data to match — the employer listed no skills".
  Student without skills: no percent, no summary line. Sorts, search and filters unchanged (no Best match).
**Test hooks**: `match-percent` (data-score), `match-note`.

### S3 — Details
- **Desktop**: unchanged two columns. Aside tray (header: type tag + field): "90% match" with caption "Based on the skills
  on your profile and the fields you look for. Not a hiring estimate." · "Why it fits" + AI sentence (only when ready;
  nothing about AI otherwise) · breakdown · field line · facts (place, salary) and deadline.
- **Breakdown** (`MatchBreakdown`): "Required  2 of 2" then "On your profile" / "Not on your profile" chips; the same for
  "Nice to have". Counts always, including "0 of 2". Empty group: "No required skills listed" / "No nice-to-have skills
  listed". Field line: "In a field you are looking for" / "Not in a field you are looking for".
- **Mobile 390**: the job first (title, company and posted date, facts, deadline), then "90% match" + "See match
  breakdown" (scrolls to the tray), About this opportunity, About company, Copy link (ghost, end of page), then the tray.
- No percent: "Not enough data to match — the employer listed no skills"; no saved skills: "Add your skills to see how
  well you match." + "Add skills".
**States**: `default`, `no-ai-reason`, `zero-match`, `optional-only`, `no-skills`, `not-enough-data`, `loading`, `error`.
**Test hooks**: `match-percent`, `match-caption`, `match-reason`, `match-breakdown`, `breakdown-required`,
`breakdown-nice`, `field-match`, `mobile-summary`, `match-note`, `no-skills-note`, `decision-panel`.

## 3. Components
- Existing: Card, Tray, Modal (kit change: header and footer pinned, body scrolls), PageHeader, Button, EmptyState,
  Skeleton, Avatar, SkillChip, VacancyCard, FactList.
- New / changed domain: `MatchBars` (extracted from `MatchScore`, which now renders it; colours by `data-level` on
  `.bars`), `MatchPercent` ("82% match", sm / lg), `MatchBreakdown`. Feature view `MatchesView` (S1). Styleguide:
  `/styleguide/templates/split` (Split view archetype).

## 4. Data contract for views
```ts
OpportunityMatch = { status: "scored"|"not_enough_data"|"no_skills"; percent; fieldMatch; required: {have,lack}|null; nice: {have,lack}|null; reason: string|null }
MatchItem = { opportunity: OpportunityItem; match: OpportunityMatch & { percent: number }; reason: string /* reason_text */; aiReason: boolean; rev: string;
              typeLabel: string; place: string; salary: string|null; deadline: { label: string; soon: boolean } }
MatchesView props: { state: "loading"|"ready"|"no-skills"|"no-matches"|"error"; items?; selectedId?; onSelect; restoreFocus?;
                     onRetry; retrying?; detailHref; browseHref; skillsHref }
OpportunityDetailsView + { skillsHref?; backLabel? }   // match comes with opportunity.match
```
API: [contracts/matching-api.md](./contracts/matching-api.md) (`GET /api/student/matches` with
`sentences_pending`; `reason_text` / `reason_source` per item).

## 5. Leftovers
- `MatchItem.work` and `facts` in the prototype mocks are no longer shown; drop them when wiring the API.
- Obsolete screenshots (r1, r4 and the r7 A/C variants) stay in `design/screens` as history unless the owner asks to
  delete them.

## 6. Revision log
| Round | Date | Feedback | Changes |
|---|---|---|---|
| 1 | 2026-12-04 | first review; owner rejected "For you" (copy of All, a separate tab, long monotonous feed); Sol critique `design/critique-sol-r1.md` | see "Round 2 in short" |
| 2 | 2026-12-04 | picks block, one signal, Best match sort, details job-first | details job-first kept; picks and Best match dropped later |
| 3–5 | 2026-12-04/05 | picks rejected; Opus directions A/B/C, owner picked B (Matches page); r4 critic polish rejected, r5 restored r3 | `design/critique-b-r1.md` |
| 6 | 2026-12-05 | owner: composition fine, components too bold, text too big, too little emphasis on the data that matters | Round 6 — type pass, below (6b bars, 6c one match block; 6d percent move rejected and reverted) |
| 7 | 2026-12-05 | owner: "Why it matches" is in the wrong place | A/B/C; owner chose B with an icon. **Approved.** |
| 7a | 2026-12-05 | spec review; owner: drop "New matches ready", sentences swap in place, reload shows the current set | `new-ready` state and the header button removed; `sentences-arrive` state |

### Round 6 — type pass (matches page, direction B)
Weight, size and grey steps only; no layout, copy or element changes. Screens: `design/screens/r6-b_*.png`.
- Index percent: `--text-title` (was h2), tabular-nums, graded by score: >= 75 ink + semibold, 50-74 `--color-text` regular, < 50 `--color-muted` regular. Column 44px (was 52px). Title: `--text-body` regular `--color-text` (ink when selected); company `--text-sm` muted.
- Pane: percent is the one hero (`--text-display` semibold); title `--text-h2` medium; company in the tray header regular `--color-text`.
- AI reason: `--text-reading` / `--leading-reading`, `--color-text` (was h3 ink).
- Facts line: `--text-body`; format and place `--color-text`, faint dot separators (salary is not emphasised, see 6b). Deadline: `--text-body` `--color-text` (ink when soon, as before).
- Skill chips inside the pane are regular weight (local override in `matches.module.css`, SkillChip untouched); matched stay green with a check, missing stay outlined.
- 6b (owner): salary is a plain fact (body, regular, `--color-text`); index rows carry the shared `MatchBars` (3-bar signal, extracted from `MatchScore`, same level colours) before the percent; percent column 36px + bars.
- 6c (owner): pane has one match block, "Why it matches" caption label (caption, muted, regular), the reason, then the skill lines; the description excerpt is removed from the pane and the Modal.
- Skeleton sizes follow the new type. Semibold/medium left: top percents, pane percent, pane title, button.

### Round 7 — Why it matches placement (A/B/C)
Owner: the "Why it matches" block (label + AI reason) is in the wrong place; the percent beside it (6d) was rejected. Only the
block's placement changes; composition, copy and round-6 type stay. Switch on the prototype: `?why=a|b|c` (absent = 6c), also
the bottom-right "why" switcher; the <1024 Modal follows the same variant. Screens: `design/screens/r7-why-{a,b,c}.png`,
`r7-why-{b,c}_modal-768.png` (history).
- **Owner chose B** (2026-12-05) and asked for a more recognisable strip. B is now the only layout (the `?why=` switch is
  removed). Treatment: the label is led by the `match` icon (Lucide Target, 14px, `--color-accent`) and set one grey step
  stronger (`--color-text`, caption size, regular); the sentence stays `--text-reading` `--color-text`; a `--color-line`
  hairline separates the strip from the deadline + "Open opportunity" row. Modal: the same label and sentence in a
  tray-grey block (`--color-tray`, `--radius-card`) after the skill lines, before the deadline. The pane skeleton mirrors
  it (strip lines + hairline in the footer). Final screens replace `r6-b_desktop-default.png`,
  `r6-b_modal-768-preview-open.png`, `r6-b_desktop-loading.png`. Approved 2026-12-05.
- A: after the skill lines, as the conclusion at the end of the white card (label + reason).
- B: outside the card, a strip on the grey tray above the deadline and the button, hairline above the footer row; in the
  Modal a tray-grey block after the skill lines.
- C: a hairline splits the card into the vacancy (title, facts, percent) and "you vs. this role"; the reason is the first
  row of the skill table, in the same label column ("Why it matches" / "On your profile" / "Not on your profile"), so it
  reads as the summary with its evidence aligned under it, not as a floating paragraph between two headings.

## 7. Approval
- **Approved** by the owner on 2026-12-05: Matches page direction B with round 6 (type pass, 6b bars, 6c one match
  block) and round 7 B ("Why it matches" strip on the tray with the `match` icon). Final screens:
  `design/screens/r6-b_desktop-default.png`, `r6-b_modal-768-preview-open.png`, `r6-b_desktop-loading.png`.
  Revision 7a (same day, after the spec review): no "New matches ready"; AI sentences swap in place; screens
  `r7a-sentences-{before,after}.png`. Sections 1–5 describe the approved state.
