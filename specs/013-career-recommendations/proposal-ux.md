# 013 Career: UX proposal from first principles (design-architect, after round 5)

> **History note (2026-12-09).** This proposal was approved as design v2. Where it differs from
> [spec.md](./spec.md), [data-model.md](./data-model.md) or [contracts/career-api.md](./contracts/career-api.md) —
> for example the single fingerprint, `eligible`, `why_support` or US5 — those documents win.

Status: **proposal for the owner**. It replaces the flow of rounds 3–5. It does not change the standing owner decisions
(AI over a fixed catalogue, at most 3 directions, why sentence + quoted evidence, no scores or learn-first, Update with
5 runs / 24 h, openings as a small separate section, nothing preselected from the major). Invented data only.

---

## 1. Diagnosis: why rounds 1–5 failed

1. **The page asked "how do you want to find out?" before it answered "what suits me?"** The start page offered three
   tools (Browse / Quiz / Profile). Every source of directions then got its own screen and list. The student had to pick
   a method, learn it, and put the results together.
2. **Four engines for one question.** The AI read the profile, a hand-written scorer read the quiz, a keyword list read
   the major, and the student browsed by hand. Their outputs disagreed, so the UI became a reconciliation machine:
   "Your interests" vs "Suggested from your profile", merged rows, "From your quiz" marks, a Replace dialog, Undo toasts,
   sessionStorage, and a handoff that came back to the same spot. None of this answers the question; it only manages
   the answers.
3. **"Interests" were bookkeeping without a payoff.** Marking a direction Interested changed nothing anywhere in Novio:
   Matches, Opportunities and the AI did not use it. A three-slot list with a toggle, Undo and a Replace dialog that
   leads nowhere is a fake feature, and this owner rejects fake features.
4. **The internal catalogue leaked out.** The owner said the student never browses 40 directions, but Browse showed 40
   directions in 17 folding families, with search and a preview pane. A 64-item quiz is the opposite of "the short
   answer should be short".
5. **Generic content buried the personal answer.** Typical first tasks, similar directions and role blurbs are the same
   for everyone, so the page read like an encyclopaedia. The one personal line ("why") sat below them or behind a toggle.
6. **The presentation did not fit three items.** Round 1 was a long feed of equal cards. Rounds 2–5 used a split view
   built for ten matches: an index of 1–3 rows hid two thirds of the answer behind clicks, and the pane scrolled.

**Root cause:** the design was built around the system's sources, not around the student's one question. The fix is
**one question, one engine, one answer**.

---

## 2. The proposed flow

### Principle

- **One engine:** the AI over the catalogue. Every input goes into the same run: studies, skills, projects, About,
  "looking for" and **what the student says they would enjoy**.
- **One question to the student**, asked once: *"What kind of work would you enjoy?"* The answer is 12 big tiles, up to 3
  picks, or "Not sure yet". This is the whole "quiz". It asks about intent, the one thing a profile cannot show, and it
  never asks what the student knows.
- **One answer:** at most 3 directions, all visible at once. Each has its why, its evidence and its openings.
- **One way to refine:** "Change answers" (the same tiles) or Update when the profile changed. Both start a new run.

### Who gets what on the first screen

| Situation | Most valuable thing on the first screen | How this flow gives it |
|---|---|---|
| Empty profile (studies only) | Being able to say "I'd like data / design / money", and getting real directions from that | Tiles, then directions backed by "You picked" + studies, with openings. One line suggests adding a project |
| Full profile | Seeing which roles their own work points to, with proof | Tiles are prefilled from their 003 "looking for" answer: one click, then directions with ✓ done quotes and openings |
| Career changer | Being heard: "I build software but want product design" | They pick Design + Plan products. Their picks rank first. Their dev path still appears, ranked last, with ✓ evidence |

### Flow

```
open /app/career
 ├─ no student profile ─────────► [P0 No profile] ── Create profile (003 wizard, ?back=/app/career) ──► [S1 Ask]
 ├─ no result yet ──────────────► [S1 Ask] ── Get my directions ──► [S1 Running] ──► [S2 Result] | [S2 Empty]
 │                                    ▲                                   └─ fails ──► [S1 Ask + error, answers kept]
 └─ result exists ──────────────► [S2 Result]
                                     ├─ Change answers ──► [S3 Change answers, prefilled] ── Update my directions ──┐
                                     │                                                                             ▼
                                     ├─ profile changed ─► status "Based on your previous profile" · Update ─► [S2 updating]
                                     ├─ opening row ─────► Opportunity details (← Career), back to the same row
                                     ├─ See all <field> opportunities ─► Opportunities ?field=<field>
                                     └─ Add skills / Add a project ─► profile editors (?back=/app/career), then back
```

There are two screens (Ask, Result) and one edit of Ask. There is no dialog, toggle, saved list, search or mode switch.

### States

| Id (`?state=`) | Screen | What the student sees |
|---|---|---|
| `loading` | S2 | Three tray skeletons (one column on phones) |
| `load-error` | S2 | Card EmptyState error "Couldn't load your career directions" · Try again |
| `no-profile` | P0 | Card EmptyState "Create your profile to get career directions" |
| `ask` | S1 | Tiles, nothing picked (no "looking for" in the profile) |
| `ask-prefilled` | S1 | Tiles prefilled from "looking for" (Dana: Build apps and websites) |
| `ask-error` | S1 | Continue pressed with nothing picked: "Pick at least one, or choose Not sure yet" |
| `ask-failed` | S1 | Answers kept, footer Alert "Couldn't get your directions." · Try again |
| `ask-unavailable` | S1 | Footer Alert "Career directions aren't available right now." No button |
| `running` | S1 | ThinkingLoader tray in place of the tiles |
| `result` | S2 | Timur, career changer: 3 directions, picked / done / related evidence |
| `result-two`, `result-one` | S2 | Two trays side by side; one tray at content width |
| `result-thin` | S2 | Aibek, studies only: picked + studies evidence, no percents, "Add a project" card below |
| `non-it` | S2 | Madina, Accounting: openings "Novio has no opportunities in this direction yet" |
| `empty` | S2 | "No direction fits clearly yet" |
| `out-of-date` · `updating` · `update-failed` · `limit` | S2 | Status tray above the trays (008 behaviour), result readable |
| `change` · `change-limit` | S3 | Prefilled tiles, "Update my directions" · or "Save answers" + reset time |
| `long-texts` | S2 | "Logistics / supply chain specialist", long quotes, long posting titles |

---

## 3. Screens

All screens use the student `AppShell`, kit components and existing archetypes only:

- **S1 / S3** use the Wizard step recipe (patterns §16), one step without a `Stepper`.
- **S2** uses Detail (own profile) for AI results (008, patterns §17) at `Container page`. Its body is the Dashboard's
  equal-tray row (`Tray stretch`).
- **No new component.** One pattern is extended: the §17 evidence lines get a third marker, "You picked". See the end
  of §3.

### S1 Ask (first visit) — `/app/career`

Desktop 1440, `Container content` (760):

```
[★] (Matches  Opportunities [Career] Applications)                                              (MA)

            What kind of work would you enjoy?                                      ← h1
            Pick up to 3. Your directions come from these and your profile.         ← muted, one line
          ┌ Tray ───────────────────────────────────────────────────────────────────────┐
          │┌ card ──────────────────────────────────────────────────────────────────────┐│
          ││ ┌────────────────────┐ ┌────────────────────┐ ┌────────────────────┐        ││
          ││ │[</>] Build apps and│ │[◐] Design what     │ │[▥] Find answers in │        ││
          ││ │websites            │ │people see          │ │data                │        ││
          ││ │Code behind sites,  │ │Screens, apps,      │ │Tables, charts,     │        ││
          ││ │services and apps   │ │logos and posters   │ │patterns, forecasts │        ││
          ││ └────────────────────┘ └────────────────────┘ └────────────────────┘        ││
          ││ [Find what's broken ] [Keep systems running] [Plan products and   ]         ││
          ││ [Work with money    ] [Win customers       ] [Help people grow    ]         ││
          ││ [Make real-world    ] [Work with words     ] [Care for patients   ]         ││
          ││ [things work        ]                                                       ││
          ││ ┌──────────────────────────────────────────────────────────────────────┐    ││
          ││ │[?] Not sure yet · Go by my studies and profile                       │    ││ ← child card, exclusive
          ││ └──────────────────────────────────────────────────────────────────────┘    ││
          │└────────────────────────────────────────────────────────────────────────────┘│
          │  2 of 3 picked                                         [ Get my directions ] │ ← tray footer, graphite primary
          └──────────────────────────────────────────────────────────────────────────────┘
```

- The control is `ChoiceCardGroup type="checkbox"` at md size, with a Lucide icon tile and a one-line description on
  every card. It shows 3 columns at 760 px, has a hidden legend (the h1 asks the question) and allows at most 3 picks.
  Once 3 are picked, the other cards are disabled. "Not sure yet" is a child card that excludes the others: picking it
  clears them, and picking a tile clears it.
- Prefill comes only from the student's own 003 "looking for" fields (mapping in §5), never from the major. If the
  mapping gives more than 3 tiles, nothing is prefilled.
- Get my directions with nothing picked shows the group error "Pick at least one, or choose Not sure yet" (§16
  validation). Otherwise it saves the answers and starts the run.
- The page has no intro paragraph, AI label, time estimate or consent note.

Mobile 390:

```
┌──────────────────────────────┐
│ [★]                   (MA) ☰ │
│                              │
│ What kind of work would      │ ← h1
│ you enjoy?                   │
│ Pick up to 3. Your directions│
│ come from these and your     │
│ profile.                     │
│┌ Tray ───────────────────────┐
││┌───────────────────────────┐│
│││[</] Build apps and websites││ ← one column, md cards (icon · label · description)
│││     Code behind sites, …  ✓││
││└───────────────────────────┘│
││┌───────────────────────────┐│
│││[◐] Design what people see ││
│││     Screens, apps, logos  ✓││
││└───────────────────────────┘│
││  … 10 more cards …          │
││┌───────────────────────────┐│
│││[?] Not sure yet           ││
││└───────────────────────────┘│
│└─────────────────────────────┘
│┌ StickyBar mobileOnly ───────┐
││ 2 of 3   [Get my directions]│ ← always reachable, md button
│└─────────────────────────────┘
└──────────────────────────────┘
```

### S1 Running (also the first-run error states)

```
          ┌ Tray ──────────────────────────────────────────────────────────────┐
          │ Your directions                                                    │
          │┌ card ─────────────────────────────────────────────────────────────┐│
          ││ ◌ Reading your profile  →  Choosing directions   (ThinkingLoader)  ││
          ││ This usually takes about a minute. You can leave this page.        ││
          │└────────────────────────────────────────────────────────────────────┘│
          └────────────────────────────────────────────────────────────────────┘
```

Mobile shows the same tray at full width. When the run fails, the page returns to S1 with the answers kept and an
error Alert in the tray footer: "Couldn't get your directions." with **Try again**. A failed run is not counted.

### S2 Result — `/app/career` (Timur: Software Engineering, 4th year, picked Design + Plan products)

Desktop 1440, `Container page` (1120). There are three equal `Tray stretch` in AI order, left to right:

```
[★] (Matches  Opportunities [Career] Applications)                                                      (MA)

  Career                                                                              [ Change answers ]
                                                                                        ↑ secondary sm
  ┌ Tray ─────────────────────────────┐ ┌ Tray ─────────────────────────────┐ ┌ Tray ─────────────────────────────┐
  │┌ card ────────────────────────────┐│ │┌ card ────────────────────────────┐│ │┌ card ────────────────────────────┐│
  ││ UI/UX designer                   ││ ││ Product manager                  ││ ││ Frontend developer · React       ││ ← h2, title size
  ││ Design screens and flows that    ││ ││ Decide what to build and why,    ││ ││ Build web interfaces with React  ││ ← muted, catalogue
  ││ are clear and easy to use        ││ ││ with users and the team          ││ ││                                  ││
  ││                                  ││ ││                                  ││ ││                                  ││
  ││ You picked design, and you       ││ ││ You picked planning products,    ││ ││ You built the React front end of ││ ← why: ink, reading size
  ││ designed the screens of your     ││ ││ and you say you enjoy talking to ││ ││ your campus events app.          ││
  ││ campus events app in Figma.      ││ ││ users.                           ││ ││                                  ││
  ││                                  ││ ││                                  ││ ││                                  ││
  ││ ♡ You picked                     ││ ││ ♡ You picked                     ││ ││ ✓ Campus events app              ││ ← evidence: marker,
  ││   “Design what people see”       ││ ││   “Plan products and projects”   ││ ││   “built the React front end”    ││   source lead-in,
  ││ ✓ Campus events app              ││ ││ ○ About you                      ││ ││ ○ Skill                          ││   quote
  ││   “designed the screens in Figma”││ ││   “I enjoy talking to users”     ││ ││   “TypeScript”                   ││
  ││ ○ Skill  “Figma”                 ││ ││                                  ││ ││                                  ││
  │└──────────────────────────────────┘│ │└──────────────────────────────────┘│ │└──────────────────────────────────┘│
  │ ▣ Open on Novio                    │ │ ▣ Open on Novio                    │ │ ▣ Open on Novio                    │ ← grey tray footer
  │ Product Design Intern       ▮▮▯ 58%│ │ No open opportunities in this      │ │ Frontend Intern (React)     ▮▮▮ 86%│   = separate section
  │ Fairway Mobility · Internship      │ │ direction right now.               │ │ Steppe Labs · Internship           │
  │ UX Research Intern          ▮▯▯ 41%│ │                                    │ │ Junior Frontend Developer   ▮▮▯ 72%│
  │ Zhol Marketplaces · Internship     │ │ See all Product opportunities →    │ │ Tulpar Bank · Full-time            │
  │ See all Design opportunities →     │ │                                    │ │ See all Frontend opportunities →   │
  └────────────────────────────────────┘ └────────────────────────────────────┘ └────────────────────────────────────┘
```

**Hierarchy.** Each tray has one hero, the direction name (title size). The why sentence is the largest reading text,
at body size in ink. The summary is muted. Each evidence item takes up to two short lines. The percents are body size
with `MatchBars` and graded ink (010 tiers), so they never become nine equal bold numbers. At 1440×900 the whole
answer, including the openings, is above the fold.

**What is visible at once and what is on demand.** Everything is visible at once: there is nothing to expand or
select. Two things are on demand: the opening details (the row is a link to details, which go back with "← Career" to
`/app/career#<direction>`) and the full field (the "See all …" link opens Opportunities filtered by field, with copy
that says the field is wider than the direction).

**Layout rules:**

- 1 direction: one tray at content width (760).
- 2 directions: two columns.
- 3 directions: three columns from 1024 px (about 310 px each at 1024).
- Below 1024: one column.
- Opening rows: title, then "Company · Type". There is no city here, because the details page has it and the column is
  narrow.
- Openings states, as FR-013–015 say today:
  - **listed:** rows, then the link.
  - **none_now:** "No open opportunities in this direction right now." and the link.
  - **no_field:** "Novio has no opportunities in this direction yet." with no link.
- Each tray is a `section` labelled by its h2. When a run ends, focus moves to an sr-only h2 "Your directions", and an
  sr-only `role=status` says "Directions ready."

Mobile 390, Aibek (`result-thin`: Information Systems, 1st year, no skills or projects; picked data + plan products):

```
┌──────────────────────────────┐
│ [★]                   (MA) ☰ │
│ Career                       │
│ Change answers               │ ← text link under the title (§17 phone entry)
│┌ Tray ───────────────────────┐
││┌ card ─────────────────────┐│
│││ Data analyst              ││
│││ Turn data into reports and││
│││ dashboards                ││
│││                           ││
│││ You picked working with   ││
│││ data, and you study       ││
│││ Information Systems.      ││
│││                           ││
│││ ♡ You picked              ││
│││   “Find answers in data”  ││
│││ ○ Studies                 ││
│││   “Information Systems”   ││
││└───────────────────────────┘│
││ ▣ Open on Novio             │
││ Junior Data Analyst         │ ← no percent: no skills (010 rule), no explainer line
││ Tulpar Bank · Internship    │
││ BI Intern                   │
││ Steppe Labs · Internship    │
││ See all Data analytics      │
││ opportunities →             │
│└─────────────────────────────┘
│┌ Tray: Business analyst ─────┐
││ …same shape…                │
│└─────────────────────────────┘
│┌ Card ───────────────────────┐ ← the one nudge, after the answer (shown only when no
││ Add a project or skills to  │   direction has ✓ done evidence)
││ get directions backed by    │
││ your work.                  │
││ [Add a project] [Add skills]│ ← secondary, full width on phones
│└─────────────────────────────┘
└──────────────────────────────┘
```

On desktop the nudge is the same compact Card, full width under the tray row. One tray on a phone is about 550 px, so
the first direction's name, why and evidence fit in the first screen at 390×844.

### S2 status tray (008 recovery behaviour, shown only when something can be sent or is happening)

```
  Career                                                                              [ Change answers ]
  ┌ Tray (full width, compact) ───────────────────────────────────────────────────────────────────────────┐
  │ Based on your previous profile                                                           [ Update ]   │
  └───────────────────────────────────────────────────────────────────────────────────────────────────────┘
  [ tray ] [ tray ] [ tray ]   ← stays readable; while updating: aria-busy, loader "Updating" in the status tray
```

| State | Status tray content |
|---|---|
| out-of-date | "Based on your previous profile" · primary **Update** |
| updating | "Based on your previous profile" · ThinkingLoader sm "Updating" · no button |
| update-failed | error Alert "Couldn't update your directions." · **Try again** |
| limit | "You can update again 10 Dec at 09:40." (rolling, `formatAt`) · no button |
| unavailable | "Updating isn't available right now." |

Saving changed answers marks the result out of date, just like a profile edit does (the answers are part of the
fingerprint). Evidence quoting a deleted or edited record is hidden when the result is out of date (FR-017).

### S3 Change answers — `/app/career?answers=edit`

This is S1 with three differences:

- The eyebrow is `BackLink` "Career".
- The saved answers are prefilled.
- The footer button is primary **Update my directions**, which saves the answers, starts the run and returns to S2
  with the status tray showing "Updating".

When the limit is reached, the footer shows "You can update again 10 Dec at 09:40." and the primary becomes
**Save answers**. That saves the answers and returns to S2, where the result shows as out of date. Mobile matches S1,
with the StickyBar.

### S2 Empty and P0 No profile

```
  Career                                                                              [ Change answers ]
  ┌ Card padding lg, max 760 ─────────────────────────────────────────────┐
  │ [compass]  No direction fits clearly yet                              │
  │ Pick the work you'd enjoy, or add a project that shows what you did.  │
  │ [ Change answers ]  [ Add a project ]                                 │ ← primary · secondary
  └───────────────────────────────────────────────────────────────────────┘

  Career
  ┌ Card padding lg, max 760 ─────────────────────────────────────────────┐
  │ [user]  Create your profile to get career directions                  │
  │ It starts with your studies. Skills and projects can wait.            │
  │ [ Create profile ]                                                    │ ← 003 wizard, ?back=/app/career → S1
  └───────────────────────────────────────────────────────────────────────┘
```

On phones each is the same Card at full width with full-width buttons.

### Pattern extension: three evidence markers (patterns §17)

| Marker | Lucide icon | Meaning | Source | sr-only |
|---|---|---|---|---|
| ✓ | `check`, `success` | The profile says the student did it | project, studies, About (AI quote, checked by the server) | "Done:" |
| ○ | `circle`, muted | Knowledge or interest shown in the profile | skill, studies, About, project | "Related:" |
| ♡ | `heart`, muted | The student said they would enjoy it | their answer (server-made, not an AI quote) | "You picked:" |

Order inside a direction is picked, done, related, with at most 3 items. The third marker is the honest way to show a
direction that rests on intent and not on work. "You picked" is never presented as ability, and nothing says what the
student knows or lacks.

---

## 4. Deliberately dropped from rounds 3–5, and why

| Dropped | Why |
|---|---|
| Start page with 3 entry cards | It is a menu of methods. The page now opens on the one question, or on the answer |
| 64-item activity quiz, its scorer, its weak / broad / none results, group results, Change answers / Exit / resume | It was a second engine that competed with the AI. Its honesty rules made it long and complex. 12 tiles + the AI do the same job in one screen and about 10 seconds |
| Browse page (40 directions, 17 families, search, preview pane, "From your quiz", "Suggested for your major", Compare stacks) | The catalogue is internal. If a student disagrees with the result, they change their answers; they never pick from 40. Opportunities stays the place to browse openings |
| Interests: Interested toggle, Undo, Replace dialog, "Your interests" vs "Suggested from your profile" | Saving had no consequence. One list, made from everything the student told us, replaces two lists that disagreed |
| Profile handoff mode with return states | A plain EmptyState with `?back` (the 008 pattern) is enough. The 003 wizard returns to S1 |
| Typical first tasks, Similar directions, family caps, "N open now" counts | Generic text that hides the personal answer. Similar directions brought browsing back in through a side door |
| "Why it's suggested" behind a toggle | The why and the evidence are the answer, so they are shown openly |
| Split view for 1–3 items | It hides 2 of 3 directions behind a click, and its index is built for 10 |
| "No match percent yet. Add skills…" line under openings | Removed as clutter. The no-percent rule from 010 stays, and the single nudge card covers adding skills |
| Major keyword list (FR-022) | The AI reads the major directly (also in Russian and Kazakh) and shows it as ○ Studies evidence. Nothing is preselected from it |
| Free-text "anything else?" field on S1 (considered) | The tiles already carry intent, picks rank first, and it would add prompt-injection surface and copy |

Kept from the earlier rounds: the 008 run lifecycle (Update, 5 / 24 h, "Based on your previous profile", one run at a
time, failures not counted), FR-013–015 openings rules (stack markers, no generic or nice-to-have skills, max 3, live on
every load), evidence verification (FR-009, FR-011), the nav item, and Back from details.

---

## 5. Data and contract implications

### Catalogue (`catalogue.json` v2)

- **Add `kinds`**: 12 work kinds, each `{id, label, description, icon, directions[]}`. Every direction is covered by at
  least one kind (unit-tested).

  | id | Label · description | Directions |
  |---|---|---|
  | `build-software` | Write code · Websites, apps and the services behind them | backend ×6, frontend ×2, mobile ×3, + 3 groups |
  | `design` | Design screens and visuals · App screens, logos, posters | ui-ux-designer, graphic-designer |
  | `data` | Work with data · Tables, charts, finding patterns in numbers | data-analyst, data-scientist, data-engineer |
  | `quality` | Test software · Try apps and catch bugs before users do | qa-manual, qa-automation |
  | `systems` | Run computers and networks · Servers, cloud, office IT, security | devops, security-analyst, it-support |
  | `product` | Plan products and projects · Talk to users, write requirements, keep a team on schedule | product-manager, business-analyst, project-manager |
  | `money` | Count and manage money · Accounting, budgets, investments, prices and markets | accountant-auditor, financial-analyst, economist |
  | `customers` | Sell and promote · Ads, social media, finding clients | digital-marketer, sales-bizdev |
  | `people` | Hire and teach people · Recruiting, teaching, helping newcomers | hr-recruiter, teacher |
  | `engineering` | Build and move real things · Machines, buildings, power, oil and gas, deliveries | mechanical, civil, electrical, oil-gas, logistics |
  | `words` | Write, translate, draft contracts · Articles, translation, legal documents | journalist-editor, translator, lawyer |
  | `health` | Treat patients · Diagnose, treat and look after people | physician |

  Labels name a concrete activity a non-IT student recognises, not a trait or an abstraction (critique v2 #4: "Find
  what's broken" read as repair; "real-world things" hid logistics; "argue" hid law). One kind per direction; the
  labels must be tried on invented non-IT personas (accounting, medicine, philology, logistics) before approval.

- **Add 3 group directions**: Backend developer, Frontend developer and Mobile developer (any stack). Each has its
  field and no markers, so its openings are the whole field. The AI may return a stack direction only when a profile
  quote names one of its markers. The server checks this, and otherwise the AI must use the group direction. This
  carries over quiz v2's "no stack is guessed" rule.
- **Add `looking_for_map`**: 003 field to kind, used only for the S1 prefill.

  | 003 fields | Kind |
  |---|---|
  | Backend, Frontend, Mobile | build-software |
  | Data analytics, Data science, Data engineering | data |
  | QA | quality |
  | DevOps, Security | systems |
  | Design | design |
  | Product | product |
  | Other | (none) |

- **Remove** (if they were added in rounds 3–5): `tasks`, `similar`, `major_keywords`, and the 17-family browse
  grouping. `family` stays internal for the prompt.

### Storage

- **Remove `career_interests`** (0–3 saved directions). Its replacement:
  `career_answers(profile_id PK FK student_profiles ON DELETE CASCADE, kinds text[] CHECK cardinality ≤ 3, not_sure bool,
  saved_at timestamptz, CHECK (not_sure AND cardinality(kinds) = 0) OR (NOT not_sure AND cardinality(kinds) BETWEEN 1 AND 3))`.
- **Quiz storage disappears completely**: no server scoring, no sessionStorage answers, and no quiz marks in the URL.
- The fingerprint (FR-016) adds the saved answers, so changing them marks the result out of date. `career_results` and
  `career_runs` are unchanged.

### API (`/api/student/career`)

| Change | Detail |
|---|---|
| GET `State` | Adds `answers: {kinds, not_sure, saved_at} \| null`, `prefill: kinds[]` (from looking-for), `kinds: [{id, label, description, icon}]` (one source for the tiles). `eligible` / `skills_count` drop out if decision 2 is accepted |
| **New** `PUT /answers` | `{account_id, kinds: string[], not_sure: bool}` → 200 `State`. 422 `malformed` for unknown ids, more than 3, both or neither. The page calls PUT then POST `/runs`. PUT alone is the "Save answers" path at the limit |
| POST `/runs` | Same body. New 409 `answers_required` when no answers are saved. 409 `not_eligible` is removed if decision 2 is accepted |
| `Direction.evidence[]` | `kind` adds `"picked"` and `source` adds `"answers"`. A picked item is built by the server from a kind id the AI cites that is in the saved answers: `{source: "answers", label: "You picked", quote: "<kind label>", kind: "picked"}` |
| Endpoints that disappear (from the round 3–5 view contracts) | quiz scoring POST, interests PUT, direction preview GET |
| Frontend routes | Only `/app/career` and `/app/career?answers=edit`. These go: `mode=browse\|quiz\|handoff`, `list`, `direction`, `marked`, `from`, `compare`, `pending`, `origin`, `returned` |

### What the AI gets (FR-007 plus one item)

- **Inputs:**
  - The same masked profile: studies, looking-for, skills, project titles and descriptions, languages, About.
  - The catalogue.
  - **The answers**: each picked kind with its label and its direction ids, or "not sure".
- **Prompt rules (new):**
  - Answers are what the student would enjoy and are never evidence of ability.
  - Each direction needs support: a picked kind that covers it, or a profile quote.
  - Order:
    1. Directions that are both picked and backed by the profile.
    2. Directions that are picked only.
    3. Directions that are backed by the profile only.
  - The output may have 0 directions.
  - The AI returns cited kind ids for "picked" evidence and does not write a quote for it.
- **Server checks** (added to FR-009 and FR-011): a cited kind must be in the saved answers and must cover the
  direction; the stack-marker rule above applies. A direction with no surviving evidence is dropped.
- **Cost:** unchanged, one call per run.

### Grounding of the "why" sentence (revised after critique v2 #1–#2)

- The AI returns `why_support`: the source ids (profile records) and kind ids (answers) that the sentence relies on.
  Every id must also appear in the direction's evidence. The server drops the sentence (not the direction) when any
  `why_support` id is unknown or not in the evidence; the tray then shows the summary and evidence only.
- **Out of date**: if any record in `why_support` changed or was deleted since the run (the same check that hides stale
  evidence, FR-017), the why sentence is hidden too. The tray shows the remaining evidence and the status tray says
  what is old. Nothing on screen may describe work the student has removed.
- **Strength, server-derived**: a direction with at least one ✓ done item is *backed*; otherwise it is *worth
  exploring*, shown as a muted eyebrow "Worth exploring" above the name. The prompt rule matches it: without done
  evidence, the why says what the work is and why it connects to the picks or studies ("You picked working with data;
  data analysts turn tables into answers for a business"), never that the student is suited or able. A pick, a major,
  a tool name or "related" evidence never proves the student did the work.
- **Clause-level support (critique v2 round 2 #3).** The AI returns the why as 1–2 clauses,
  `why_clauses: [{text, claim, support[]}]`, where `claim` is one of:
  - `did`: the student did the work. It needs a ✓ done evidence item in `support` whose quote has the student as the
    actor; the prompt forbids `did` for team or teammate work ("our team built…" stays `related`).
  - `picked`: it needs a kind id from the saved answers.
  - `studies`: it needs the studies record.
  - `role`: a neutral description of the work, which needs no support.

  The server keeps a clause only when its support passes the evidence checks and matches its claim type. It drops the
  rest, joins the survivors, and shows the summary alone if nothing survives. When the result is out of date, each
  clause is checked against stale records separately, so one stale clause does not hide a valid one. The release gate
  (SC-002) adds two invented cases: a project written as teammate work, and a profile quote unrelated to the direction.
  Neither may produce a `did` clause.
- No padding: evidence is 1–3 items as found, never filled to three.
- **Not sure yet + thin profile**: if the run returns no direction with any ✓ or ○ evidence, the result is the existing
  EmptyState "Your profile doesn't point anywhere yet" with the tiles' Change answers and Add a project, never a list
  of generic IT roles.

### Refresh context (critique v2 #5)

- The status tray names what is old: "Based on your previous answers" / "…previous profile" / "…previous answers and
  profile" (the fingerprint stores the two parts separately).
- One run at a time: while a run is in flight, Change answers and Update are disabled with the run status shown; an
  error keeps the old-context line and adds Try again.

### Spec changes this implies

- US5 is rewritten: one question with 12 kinds, prefill from looking-for, "Not sure yet".
- These are replaced by one new FR on answers: FR-021 (interests), FR-022 (major keywords), FR-023 (quiz) and FR-024
  (two lists).
- FR-025 stays.
- FR-003 changes per decision 2.
- `quiz.md` and `reference/quiz_sim.py` are archived.
- SC-002 gains two invented profiles:
  - studies only, with picks: picked + studies evidence only, and no ✓;
  - a career changer: their picks ranked first, and the dev direction still backed by ✓.

---

## 6. Open decisions for the owner

1. **Ask everyone the one question on the first visit, or run straight from the profile for full profiles?**
   - **Recommendation: ask everyone.** It is one screen, and for full profiles it is prefilled, so it costs one click.
   - Without it, a career changer cannot be told apart from a full profile. They would first get directions they are
     leaving, then spend a second paid run to fix them.
   - It also keeps a single path for all three situations.
2. **Drop the 3-reviewed-skills minimum, so a student profile is enough to run?**
   - **Recommendation: drop it.** The owner wants students with nothing filled in to be able to work out a direction.
     With the minimum, they would only see the tiles and then a wall.
   - Honesty is kept by the markers: a thin result shows only ♡ and ○, never ✓, and it ends with the one nudge "Add a
     project or skills to get directions backed by your work."
   - The US-22 QA "insufficient data" case becomes "no student profile". That gets an informative prompt and no list,
     and a thin profile gets the prompt next to its directions.
   - If the owner wants the literal QA reading (no list below 3 skills), keep the minimum. The tiles still show, but the
     run stays locked behind "Add skills".
3. **Desktop result layout: three trays side by side, or the 010 split view?**
   - **Recommendation: three trays side by side.** Three short, complete answers should be compared at a glance, and at
     1440×900 everything fits above the fold.
   - The split view is the right tool for ten matches but hides two of three directions here.
   - If approved, `templates.md` gets one line under Split view: "≤ 3 short items, each complete: an equal tray row (Detail
     own-profile AI result), not a split".
