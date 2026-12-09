# UI spec: Career directions, one question and one answer

**Feature**: `013-career-recommendations` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md) · **Source**: [proposal-ux.md](./proposal-ux.md)
**Status**: Approved (2026-12-09)
**Designer**: ui-designer · **Prototype**: `/prototypes/013-career-v2`

This design replaces rounds 1–5 (archived in `archive/ui-spec-rounds-1-5.md` and `archive/design/screens-rounds-1-5/`). Owner decisions applied: (1) everyone is asked the one question on the first visit, prefilled only from the profile's "looking for" fields; (2) no 3-reviewed-skills minimum, a student profile is enough; with no student profile there is an informative prompt and no list; (3) on desktop the result is three equal trays side by side (one column below 1024 px).

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference template | User stories |
|---|---|---|---|---|---|---|
| S1 | Ask (first visit) | `/app/career` | Student / `StudentLayout`, `Container content` | Wizard step recipe (one step, no Stepper), patterns §16 | `/styleguide/templates/wizard` | US1 |
| S2 | Result | `/app/career` | Student / `StudentLayout`, `Container page` | Detail (own profile), AI result (patterns §17), body = Dashboard equal-tray row (`Tray stretch`) | `/styleguide/templates/profile`, `/styleguide/templates/dashboard` | US1–US3 |
| S3 | Change answers | `/app/career?answers=edit` | Student / `Container content` | S1 with three differences | as S1 | US1, US3 |
| P0 | No profile | `/app/career` | Student | Card + `EmptyState` | `/prototypes/008-profile-analysis/analysis` | US4 |
| — | Opportunity details opened from Career | `/app/opportunities/:id` (back "← Career") | Student | Detail | existing 010 view | US2 |

Two screens and one edit of the first. No dialog, toggle, saved list, search or mode switch.

## 2. Screen details

### S1 — Ask

**Goal**: say what kind of work you would enjoy, once, in one click for a full profile.

**Layout** (desktop 1440, `Container content` 760):
```
PageHeader: title (h1) "What kind of work would you enjoy?" · description "Pick up to 3. Your directions come from these and your profile."
Tray padding=md, footer
  card: ChoiceCardGroup type=checkbox size=md columns=3 min=180 hideLegend, 12 option cards (icon tile · label · one-line description)
        + child ChoiceCard "Not sure yet" (full row, exclusive)
  footer: "<n> of 3 picked" (left) · Button sm primary "Get my directions" (right)
Mobile < 1024: one column of cards; tray footer empty; StickyBar mobileOnly "<n> of 3" + Button md primary
```
The 12 tiles (label · description · icon, existing dictionary names): Write code · Websites, apps and the services behind them · `industryIt`; Design screens and visuals · App screens, logos, posters · `industryOther`; Work with data · Tables, charts, finding patterns in numbers · `analytics`; Test software · Try apps and catch bugs before users do · `success`; Run computers and networks · Servers, cloud, office IT, security · `settings`; Plan products and projects · Talk to users, write requirements, keep a team on schedule · `pipeline`; Count and manage money · Accounting, budgets, investments, prices and markets · `salary`; Sell and promote · Ads, social media, finding clients · `postVacancy`; Hire and teach people · Recruiting, teaching, helping newcomers · `candidates`; Build and move real things · Machines, buildings, power, oil and gas, deliveries · `industryManufacturing`; Write, translate, draft contracts · Articles, translation, legal documents · `language`; Treat patients · Diagnose, treat and look after people · `industryHealthcare`; Not sure yet · Go by my studies and profile · `help`. Labels name an activity a non-IT student recognises; they were tried on the personas below.

**Behaviour**:
- At most 3 picks; once 3 are picked the other tiles are disabled. "Not sure yet" excludes the others: picking it clears the tiles, picking a tile clears it.
- Prefill only from the student's own "looking for" (mapping in proposal §5); never from the major. More than 3 mapped tiles: nothing prefilled.
- Get my directions with nothing picked: group error, all cards get the error edge, focus moves to the first card. Otherwise the answers are saved and the run starts.
- No intro paragraph, AI label, time estimate or consent note.

**Copy**:
| Element | Text |
|---|---|
| h1 | What kind of work would you enjoy? |
| Description | Pick up to 3. Your directions come from these and your profile. |
| Counter | `0 of 3 picked` · `2 of 3 picked` · `Not sure yet` |
| Primary | Get my directions |
| Not sure card | Not sure yet · Go by my studies and profile |
| Validation error | Pick at least one, or choose Not sure yet |
| Failed run (footer Alert error, answers kept) | Couldn't get your directions. · **Try again** |
| Unavailable (footer Alert neutral, no button) | Career directions aren't available right now. |

**Running** (in place of the tiles; h1 becomes "Career"): `Tray` header "Your directions", `ThinkingLoader` phases "Reading your profile" → "Choosing directions", line "This usually takes about a minute. You can leave this page." When the run ends, focus moves to an sr-only h2 "Your directions" and an sr-only `role=status` says "Directions ready." A failed run is not counted; the page returns to S1 with the answers kept.

**Why clauses** (proposal-ux.md, "Clause-level support"): a why is one or two clauses, and each is allowed by its kind only. "You did / you built …" (`did`) only where the persona has a ✓ done item with the student as the actor; "You picked …" (`picked`) needs a saved answer; "You study …" (`studies`) needs the studies record; a neutral description of the work (`role`) needs nothing. Skills and "about you" quotes are shown as ○ evidence and are not used as clauses. Teammate work ("Our team built a booking app in 24 hours; I took the notes", Aibek, Business analyst) shows as ○ related, and the why for that direction has no "you built". Each clause lists its sources; a stale source hides only that sentence in this mock.

**Percent rule**: the row and the details page use the same persona and the same 010 calculation. Only the row hides a percent under 25% (Madina's Data Analyst Intern: no percent on the row, 23% match on its details page); details keep the number.

**Reload and edit rules (prototype)**: the saved answers, the last completed result and the quota are kept apart in the address; reloading at the limit keeps the limit and the old result with "Based on your previous answers". Update and Change answers are locked from the first click. A run that ends while the edit is open does not announce or take focus; it does so when the student is back on the result. `bar=0` hides both dev bars. On phones the empty-answer message is announced once (the group's alert, which also describes the fieldset); the Alert in the StickyBar is the visible copy only.

**States** (`?state=`):
| State | What the user sees |
|---|---|
| `ask` | Tiles, nothing picked (no "looking for" in the profile) |
| `ask-prefilled` | Build apps and websites picked from "looking for: Backend" |
| `ask-three` | 3 picked, the other 9 disabled, counter "3 of 3 picked" |
| `ask-not-sure` | "Not sure yet" selected, counter "Not sure yet" |
| `ask-error` | Validation error under the grid |
| `ask-failed` | Answers kept, footer Alert + Try again |
| `ask-unavailable` | Footer Alert, no button |
| `running` | The Running tray (ends by itself after about 3 s, then S2) |

**Responsive**: 3 columns at 760, 2 columns from about 560, 1 column at 390 (never horizontal scroll). The primary is above the fold at 1440×900 (button at about 740–770 px). Phones: "Not sure yet" comes first; the StickyBar holds the counter and the primary, and also every message that must stay in sight, as an Alert above them (the empty-answer error, Couldn't get your directions. + Try again, the unavailable text, "You can update again …"). At the cap the counter reads "3 of 3 picked · Uncheck one to swap" on desktop and "3 of 3" in the phone StickyBar (as in the approved images; the hint is announced) and a live region says "3 picked. Uncheck one to swap."; the picked tiles stay operable.

**Test hooks**: `getByRole("checkbox", { name: "<label>" })`; `data-testid`: `career-ask`, `kinds`, `kind-<id>`, `kind-not-sure`, `pick-count`, `career-submit`, `career-running`, `career-failed`, `career-unavailable`.

### S2 — Result

**Goal**: see which roles your own work and wishes point to, with proof and open postings, all at once.

**Layout** (desktop 1440, `Container page` 1120):
```
PageHeader: title "Career" · actions [Button secondary sm "Change answers"]   (phones: TextLink "Change answers" under the title)
(optional) status Tray padding=sm, one row
three equal Tray stretch (data-count 1: 760 wide · 2: two columns · 3: three columns from 1024; one column below 1024)
  card: h2 direction name (title weight, h2 size) · summary (muted) · why (reading size, ink) · evidence list (≤ 3)
  footer (grey): "Open on Novio" · ≤ 3 opening rows · "See all <field> opportunities" link
(optional) Card padding=md: the one nudge
```
Cards and openings footers line up across the row (subgrid, from 1024). At 1440×900 the whole answer including the openings is above the fold (measured: last tray ends at 663 px with three listed openings; 736–749 px with 3 openings or a status tray). Each tray is a `section` labelled by its h2.

**Evidence** (three markers, pattern extension of patterns §17, see §6):
| Marker | Icon | Meaning | sr-only |
|---|---|---|---|
| ✓ | `check`, success | The profile says the student did it (project or About only; AI quote checked by the server) | "Done:" |
| ○ | ring, muted | Knowledge or interest shown in the profile (skill, studies, About, project) | "Related:" |
| ♡ | `heart`, muted | The student said they would enjoy it (their answer, built by the server, not an AI quote) | the lead-in itself ("You picked") |

Order: picked, done, related; at most 3. A short related item sits on one line (`Skill “Figma”`); the others show the lead-in (source) above the quote. "You picked" is never presented as ability.

**Openings** (separate section, FR-013 to FR-015 rules unchanged; row = title, then "Company · Type", no city):
| Openings state | Copy |
|---|---|
| `listed` | rows, each with `MatchBars` + percent (010 tiers: 75+ ink semibold, 50–74 body, below muted; no percent for a student without skills, no explainer line; a score below the 010 threshold of 25% shows the row without a percent, never "0%", and rows stay ordered by score), then the link |
| `none_now` | No open opportunities in this direction right now. + link |
| `no_field` | Novio has no opportunities in this direction yet. (no link; e.g. Accountant) |
| Link | See all <field> opportunities → ; for a stack direction: All <field> opportunities, any stack → ; no link for the catch-all field "Other" |

A row opens Opportunity details with "← Career" (the 010 BackLink pattern); the address carries the direction and the posting id, so Back returns to the same direction and focuses the clicked row (any row); if the posting is closed it focuses the direction's heading. A first run and its result survive the round trip (the saved answers and the run start live in the address). Create profile → Save returns to this page (the 003 prototype allows the v2 path).

**Status tray** (008 behaviour; exists only when the result is out of date or a run is going):
| State | Content |
|---|---|
| `out-of-date` | "Based on your previous profile" / "…previous answers" / "…previous answers and profile" (names what is old) · primary **Update** |
| `updating` | same line · `ThinkingLoader` sm "Updating" · Update disabled; trays `aria-busy`; Change answers disabled too (one run at a time) |
| `update-failed` | the old-context line stays, plus "Couldn't update your directions." · **Try again** |
| `limit` | the old-context line + "You can update again 25 Nov at 09:40." (`formatAt`, rolling) · no button |
| `update-unavailable` | the old-context line + "Updating isn't available right now." |

After a run ends (keyed on the run id, once per run) focus moves to the sr-only h2 "Your directions" and "Directions ready." is announced; a failed run says "Update failed." / "Couldn't get your directions.".

Evidence quoting a deleted record is hidden while out of date (FR-017). Saving changed answers marks the result out of date.

**Nudge** (only on a current result, never while out of date or updating, and only when no direction has ✓ done evidence): Card, "Add a project or skills to get directions backed by your work." + secondary **Add a project**, **Add skills** (content width on phones, side by side, as in the approved images).

**Empty** (`empty`): Card padding=lg, `EmptyState` (match icon) "No direction fits clearly yet" / "Pick the work you'd enjoy, or add a project that shows what you did." · primary **Change answers**, secondary **Add a project**. The header "Change answers" is not repeated.

**Personas** (dev bar `?persona=`; the result depends on persona and picks; `buildResult` in `mocks.ts` plays the server):
| Persona | Profile | Picks → result |
|---|---|---|
| Timur | Software Engineering, builds software | Design + Plan products → UI/UX designer (♡ ✓ ○), Product manager (worth exploring), Frontend · React (✓ ○); Treat patients → Physician, worth exploring, then his own backed directions; Not sure yet → his three profile directions, no ♡ |
| Dana | Computer Science, backend projects | Write code + Work with data + Run computers and networks → Backend (✓✓), Data analyst (✓), Security analyst (worth exploring, none_now) |
| Aibek | Information Systems, thin | Work with data + Plan products → ♡ + ○ Studies, no percents; Not sure yet → three studies-based directions, all worth exploring |
| Madina | Accounting | Count and manage money + Work with data → Accountant (no_field, ✓), Financial analyst, Data analyst (listed) |
| Aruzhan | Medicine, first-aid volunteer | Treat patients → Physician / medical resident, no_field, ✓ |
| Zarina | Philology | Write, translate, draft contracts → Translator, Journalist (✓), Teacher (worth exploring) |
| Dias | Tourism, studies only | Not sure yet → "Your profile doesn't point anywhere yet" (no generic IT roles); Count and manage money → Accountant, worth exploring |

**Why grounding**: a direction with at least one ✓ done item is *backed*; without one it carries the muted eyebrow "Worth exploring" above its name (no reserved line in the other trays: the owner had the empty band removed), and its why says what the work is and why it connects to the picks or studies, never that the student is suited. Evidence is 1–3 items as found, never padded. Every why clause names the evidence it relies on (spec FR-010); when that evidence is no longer shown, the clause is hidden with it, so nothing describes work the student removed.

**States** (`?state=`):
| State | What the user sees |
|---|---|
| `result` | Timur, career changer: picked Design + Plan products; UI/UX designer (♡ ✓ ○), Product manager (♡ ○, none_now), Frontend developer · React (✓ ○) |
| `result-two` / `result-one` | Two trays side by side; one tray at content width |
| `result-thin` · `result-not-sure` | Aibek, studies only: ♡ + ○ Studies, no percents, the nudge below · "Not sure yet" answer, ○ only, all worth exploring |
| `result-backend` · `result-medicine` · `result-words` | Dana (none_now direction) · Aruzhan (Physician, no_field) · Zarina (Translator, Journalist, Teacher) |
| `non-it` | Madina, Accounting: no_field directions, one listed |
| `empty` · `empty-not-sure` | No direction fits clearly yet · Your profile doesn't point anywhere yet (Dias, "Not sure yet") |
| `out-of-date` · `out-of-date-answers` · `out-of-date-both` · `updating` · `update-failed` · `limit` · `update-unavailable` | status tray above the trays, result readable; the tray names what is old; why sentences and evidence that rest on changed records are hidden |
| `long-texts` | Canonical short titles, shorter exact quotes; nothing is clipped; checked at 1024 (`long-texts.tablet.png`) |
| `loading` | three tray skeletons in the shape of the answer (one column on phones) |
| `load-error` | Card `EmptyState tone=error` "Couldn't load your career directions" · Try again |

### S3 — Change answers

S1 with: eyebrow `BackLink` "Career"; saved answers prefilled; footer primary **Update my directions** (saves the answers, starts the run, returns to S2 with the status tray "Updating"). At the limit: footer line "You can update again 25 Nov at 09:40." and primary **Save answers** (saves, returns to S2, result out of date). States: `change`, `change-limit`.

### P0 — No profile

Card padding=lg, `EmptyState` profile icon, "Create your profile to get career directions" / "It starts with your studies. Skills and projects can wait." · primary **Create profile** (003 wizard, returns to S1). State: `no-profile`.

**Interactions**: tile changes update the counter at once; Get / Update with an empty answer shows the error; Update in the status tray starts a run (button `loading`, then the status line); the run ends by itself in the prototype after about 3 s; "Change answers" opens S3 prefilled with the saved answers; "Add a project" and "Add skills" open the editors with `?back=`.

**Responsive** (390 / 1024 / 1440): below 1024 one column of trays (one tray about 550 px, the first direction's name, why and evidence fit in the first 390×844 screen), "Change answers" becomes a text link under the title, S1 gets the StickyBar. From 1024 three columns.

**Test hooks**: `getByRole("checkbox"|"button"|"link", { name })`; `data-testid`: `direction` (`data-id`), `direction-why`, `evidence-item` (`data-kind`), `direction-openings` (`data-state`), `opening-row`, `match-percent`, `see-all`, `career-status` (`data-mode`), `career-update`, `career-nudge`, `career-empty`, `career-no-profile`, `career-loading`, `career-load-error`, `change-answers`, `career-said`.

## 3. Components

- Existing: `StudentLayout`, `Container`, `PageHeader`, `BackLink`, `TextLink`, `Tray` (stretch, footer, padding), `Card`, `ChoiceCardGroup` / `ChoiceCard` (checkbox, md, icon, child card), `Button`, `Alert`, `EmptyState`, `ThinkingLoader`, `Skeleton`, `StickyBar`, `Stack`, `MatchBars`, `Icon`.
- **New components**: none. Views are `features/career-v2/views/CareerV2View.tsx` (the three screens) and `parts.tsx` (`DirectionTray`, `EvidenceList`, `Openings`, `StatusTray`), plus `career-v2.module.css` (tokens only).
- Two pieces of CSS go beyond the kit and are noted for the pending design-system changes: the equal tray row aligns the cards and the footers with a grid subgrid (it resets `container-type` on those trays, because a size container turns subgrid off); and the heart marker uses Lucide `Heart` passed as `icon={…}` (no dictionary name yet).

## 4. Data contract for views

```ts
type CareerV2ViewProps = {
  load: "loading" | "error" | "ready";
  data?: CareerData;                       // hasProfile, kinds[12], answers|null, prefill[], result|null, run
  screen: "result" | "ask" | "change";
  draft: Answers;                          // { kinds: string[]; notSure: boolean }
  onDraft: (next: Answers) => void;
  error: boolean;                          // Get / Update pressed with nothing picked
  starting?: boolean;
  onSubmit: (mode: "run" | "save") => void;   // "save" = Save answers at the limit
  onUpdate: () => void;                    // status tray: Update / Try again
  onRetryLoad?: () => void;
  routes: { opening(id, directionId): string; field(value): string; result: string; change: string; createProfile: string; projects: string; skills: string };
};
// CareerData.run = { running: boolean; problem: "failed" | "unavailable" | null; limitAt: string | null }
// Direction = { id, name, summary, why, evidence: { kind: "picked"|"done"|"related"; source; label; quote }[], openings, splitByStack }
// Openings = { state: "listed"; field; items[≤3] } | { state: "none_now"; field } | { state: "no_field" }
```
The views take props only; they do not fetch or read the URL.

## 5. Open questions

- The first run is lost if the student leaves the page in the prototype (the real page reads the run from the server).
- "Add a project" / "Add skills" go to the existing 003 / 007 prototypes with `?back=`.

## 6. Pending design-system changes (not made; for the owner's decision)

- `patterns.md` §17: add the third evidence marker "You picked" (♡, `heart`, muted; the lead-in is its sr-only text) and the order picked, done, related; add `heart` and the ring marker to the icon dictionary in `icons.tsx`.
- `patterns.md` §17: the muted eyebrow "Worth exploring" for a direction with no ✓ done item, and the rule that its why says what the work is, never that the student is suited; and that a why is hidden with its stale evidence.
- `templates.md`, under Split view: "≤ 3 short items, each complete: an equal tray row (Detail own-profile AI result), not a split".
- `patterns.md` / `components.md`: the aligned `Tray stretch` variant (cards and footers line up across a row with a grid subgrid; it resets the tray's `container-type`), and the status tray as one row that names what is old.
- `ChoiceCard`: an `icon` accepts only dictionary names; the 12 tiles reuse existing ones (`success` for Test software); a later pass may add `palette`, `code`, `bug`.

## 7. Revision log

| Round | Date | Feedback (owner) | Changes made |
|---|---|---|---|
| 1 | 2026-12-09 | — (first review of v2) | — |
| 2 | 2026-12-09 | Cleaner mock openings; S1 button above the fold; no "0%"; nudge only on a current result | Data analyst lists only data-analytics postings; S1 tiles compact (tray padding sm, descriptions shortened to two lines); percents under 25% hidden; nudge hidden while out of date or updating |
| 3 | 2026-12-09 | Design critique of v2 (FAIL), owner: fix every finding, keep the question, the 3 equal trays and the separate openings | Seven personas, result depends on persona and picks; "Worth exploring" and why grounding (stale why hidden, no padding); new tile labels; round trip keeps the run and the clicked row, 003 return allowed; status tray names what is old, one run at a time, focus keyed on run id; phone: Not sure yet first, messages in the StickyBar, cap announced; canonical long titles, nothing clipped |
| 4 | 2026-12-09 | Critic re-check: three state bugs and the clause rule | Saved answers, completed result and quota persist separately; both actions locked from the first click; a run ending in edit waits; `bar=0` hides both dev bars; one error alert; details use the persona's skills; why clauses limited by kind, teammate-work case added |

## 8. Approval

- **Approved by the owner on 2026-12-09** after design-critic verdict PASS WITH NOTES (round 3) and two follow-up fixes
  (freshness after a second run; `bar=0` through the onboarding return).
- Screenshots: `design/screens/` (`<state>.desktop.png`, `<state>.mobile.png`, some `<state>.tablet.png` at 1024).
- Prototype: `/prototypes/013-career-v2`. Source of truth for behaviour: this file plus [proposal-ux.md](./proposal-ux.md).
