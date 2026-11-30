# UX rationale: Profile analysis

**Feature**: `008-profile-analysis` · written by design-architect before any UI, after two rejected rounds (2026-11-29).
The rejected work is not iterated on. This file says what the screen is *for*; [ui-spec.md](./ui-spec.md) says how it looks.


> **Historical record.** § 1–12 describe earlier rounds; scores, summary, coverage, source labels and the consent notice
> proposed there were dropped. The final decisions are § 13–17, and the contract is [research.md](./research.md) and
> [contracts/profile-analysis-api.md](./contracts/profile-analysis-api.md).

## 1. Why the first two rounds failed

Both rounds treated the AI answer as a **report to display**: summary, strengths and areas were laid out as equal grey
title-and-paragraph blocks, the scores were numbers on meters, and the student had nothing to do except read 1 500
characters of AI prose. Round 2 hid the prose behind "Read more" and collapsible rows, which made it shorter but not
clearer: the student still had to open things to find out what to do. On My profile the block added a second tray under a
sticky aside that is already near the viewport height, so its bottom was cut off until the page ended.

The fix is not a better layout of the same blocks. It is a different job for the screen.

## 2. The student and the job

- 2nd–4th year (or just graduated), Kazakhstan, studying in Russian or Kazakh, applying in English. Most have never been told
  what a junior Backend or Data role actually asks for. Many fill the profile once in onboarding and do not know whether it
  is "good".
- They come to this page with one question: **"Am I ready for what I want, and what should I do about it?"**
- In the first 5 seconds they must see: their readiness for each field they chose, in words; and that there is a short list
  of concrete things to do.
- What they should do next: **fix the first thing on the list**, then come back and update the analysis to see it move.

## 3. What the AI analysis is actually good for

| AI output | Its real value | What the screen turns it into |
|---|---|---|
| Areas to improve, `kind = profile` (vague project text, no About, no numbers) | the student can fix these today, in minutes | **"Fix on your profile"**: each item has a button that opens the exact section of Edit profile |
| Areas to improve, `kind = skill` (Git, TypeScript, Redis from demand) | either a skill they have but did not list, or a skill to learn | **"Skills to add or learn"**: each item has a one-tap "+ Git" ("Already know it?"); after the tap it shows "In your skills" |
| Strengths | reassurance, and what to lead with in an About text or an application | **"What already works"**, short, after the steps |
| Readiness per field | a quick, honest sense of where they stand | a **stage in words on a 5-step scale**, not a number |
| Summary | the connecting sentence between all of the above | a short lead under the readiness, never the first thing to read |

So the page is a **plan with a status line on top**, not a report. Every finding that can be acted on has its action next to
it, and the action goes to the place where the fix is made. This is the pattern of Grammarly's suggestion cards (each
finding carries its own fix) and of LinkedIn's profile strength (one status, then the next thing to add), without their
gamification: no streaks, no percentage of completeness, no badges.

The loop the screen supports: **analyze → fix two or three things → Update analysis → see the stage move**. The out-of-date
state is part of the loop, not an error: it appears the moment the student changes something, and it says "update to see
where you stand now".

## 4. Readiness without a grade

- The service answers on 5 ordered levels (research R5); the 0–100 value is `level / 4 × 100` averaged over the model's
  belief. The check on 6 profiles gave 47–71 with confidence 0.40–0.65. A number such as "58/100" would claim a precision the
  AI does not have, invite comparing 58 with 62, and read like an exam mark. The owner rejects padded scores.
- So the page shows the **stage**: `round(score / 25)` → 0 Just starting · 1 Early · 2 Developing · 3 Internship-ready ·
  4 Strong, on 5 small segments, with one fixed line that says what the stage means. The number is not shown anywhere.
- Colour stays neutral: the filled segments are the accent used for progress, the same for every stage. No amber for low,
  no green for high: nothing looks like a fail mark.
- The note under the readiness says it plainly: written by AI from what the profile shows; it may be inaccurate; it is about
  the profile, not the person.
- No field chosen ("I'm not sure yet"): no readiness at all, and a "Choose fields" action instead of an empty scale.

## 5. Where it lives

| Option | For | Against |
|---|---|---|
| A tray in the profile aside (rounds 1–2) | owner-only, near the CV | the aside is sticky and already up to ~690 px tall (minimal profile: checklist of 6 + CV) — measured at 1280×720 it ends 27 px above the fold; any block there is cut off |
| An entry in the header nav | always reachable | the student nav has one item on purpose (ia.md); the analysis is part of the profile, like Skills |
| A button in the My profile header | zero height | no status: the student cannot see "out of date" or the stage |
| **A one-row entry at the top of the main column, above the profile card** | visible in the first screen on every viewport, also on a phone (the main column comes first below 1024, the aside comes last); never touches the sticky aside; ~72 px | it moves the profile card down by 88 px — the card scrolls anyway, nothing important leaves the first screen |

**Chosen: the one-row entry ("S1") + its own page `/app/profile/analysis` ("S2")**, reached from S1 like Skills is reached
from the Skills section. S1 is a status line with one button, never a mini-report: title "Profile analysis", one line of
status ("Backend: Developing · Data Engineering: Early · 4 next steps"), and "See analysis". It is not part of what employers
see and is hidden in Preview. S1 never starts an analysis: starting needs the consent notice beside the button, and that
belongs on S2.

## 6. The states journey

| Moment | What the student sees | What they can do |
|---|---|---|
| Fewer than 5 skills | "Add 3 more skills to get your analysis" with "2 of 5 skills" | Add skills (→ Skills) — the only action |
| Ready, never analyzed | what they will get, what is sent and never sent, the notice | Analyze profile (the one primary) |
| Running, ~4 s (up to 60) | the overview shows the real phase: "Preparing your profile", then "AI is writing your analysis"; after 15 s "Taking longer than usual. You can leave this page." | wait or leave; the result waits for them |
| Result | readiness stages, a short lead, next steps with actions, strengths | fix a step; nothing to re-run |
| Out of date | everything stays readable; a tag "Out of date"; the footer says the profile changed and offers Update | Update analysis (notice beside it) |
| Updating | the old analysis stays readable; the overview header says "Updating" | wait |
| Failed | "The analysis didn't finish. Nothing was changed." — an older analysis stays | Try again (notice beside it) |
| Daily limit | the analysis stays readable; "You can update it again after 1 Dec, 09:40" | — |
| Unavailable / busy | a calm line, no technical detail; analysis readable | busy: Try again |

## 7. Concepts considered

**A. "Plan with a status line" (chosen).** One column at content width (760). Top: a tray "Where you stand" (stages per
field, a short lead, the AI note; the footer holds Analyze / Update with the notice). Below: "Your next steps", grouped as
"Fix on your profile" (minutes) and "Skills to add or learn" (weeks), each item with its action. Last: "What already works".
- For: one reading order (answer → plan → reassurance); one line length suited to prose; the action and the notice always
  sit in the same footer, in every state; the page is short when there is nothing to show (ready, incomplete).
- Against: on a long result the overview scrolls away — acceptable, it is read once; the steps are what the student returns to.

**B. "Two-column like Skills".** Steps in the main card, a sticky aside with readiness, notice and the button.
- For: the same shape as the approved Skills page.
- Against: it is the rejected skeleton; a 360 aside squeezes the stages and the lead; on a phone the aside goes first and
  pushes the steps down. Rejected.

**C. "Coach, one card at a time"** (Grammarly / Duolingo style): one step per screen, Next / Done.
- For: very focused.
- Against: hides the overview, needs stored Done/Dismiss state the backend does not have, and the owner rejected a
  one-at-a-time flow in 007. Rejected.

**D. "Annotated profile"**: findings pinned to the sections of My profile.
- For: the fix is right where the text is.
- Against: it mixes AI notes into the page "as employers see it", changes the approved structure, and gets noisy. This is the
  natural home of the 009 writing coach (per text, on demand), not of a whole-profile analysis. Rejected for 008.

## 8. What the student understands, in order

1. "Backend — Developing. Data Engineering — Early." (stage words, 5 segments, one line of meaning)
2. "The AI's two sentences about my profile."
3. "Two things I can fix now, each with a button; two skills, each with + if I know it."
4. "Four things that already work."
5. "It was written by AI and may be wrong; it's about my profile, not me."

## 9. Room for 009 (not designed here)

Each "Fix on your profile" item points at one text (About, a project). In 009 the same row gains "Improve with AI", which opens
the writing coach for that text, and the work-experience section becomes one more `section` value. Nothing in 008 has to move.

## 10. Data the UX needs (round 3; superseded by § 12)

1. `improvements[].section` for `kind = profile`: one of `about | projects | languages | studies | looking_for` (null if none
   fits) — the target of the item's button. A fixed enum in the tool schema; the AI picks, the client maps to Edit profile
   anchors `#about`, `#projects`, `#languages`, `#studies`, `#looking-for`.
2. `improvements[].skill` for `kind = skill`: the one skill to add, ≤ 40 characters (the skills limit), cleaned like a typed
   skill; null for `profile`. It makes "+ Git" possible without parsing the title.
3. Shorter text: summary ≤ 300 (two sentences), reason ≤ 200 (one sentence), title ≤ 60 written as an action in sentence
   case ("Add numbers to your project descriptions"). The check produced Title Case nouns ("Expand About Section") and
   reasons that cite "rank 5" — the prompt must forbid both.
4. A one-skill add that keeps CV suggestions: today `PUT /student/skills` replaces the list *and clears waiting CV
   suggestions*. Proposed `POST /student/skills/items {account_id, skills_version, name}` (and the matching remove for Undo).
   Fallback without new API: "+ Git" opens Skills with `?add=Git` as an unsaved chip.
5. Optional, from the server, not the AI: `improvements[].asked_in: [{field, count}]` for skill items found in the demand
   data, shown as "Listed in 9 Backend opportunities". It grounds the AI's claim in Novio's own data. Without it the line is
   simply absent.
6. Edit profile opened from a step returns to the analysis after Save or Back (`?back=analysis`), so the loop closes.

## 11. Round 4 — what Sol's critique changed (2026-11-30)

Round 3's concept stays (one-column plan page, owner-only, quick profile fixes before skill work, deep links, one send action,
readable previous results). Sol showed that it still read like *verified advice in a long report*. The class of fixes:

1. **The first action must be in the first screen.** At 390×844 round 3 put "Your next steps" at y=791 and the first button at
   y=1028. Now: a compact status tray (label, caveat, one line per field), then **"Start here"** with one real edit. The
   standalone summary is gone from the view; the generic stage definitions are gone. Measured at 390×844: default — title
   y=572, button bottom 698; three fields at maximum length — title 662, reason ends 788, button bottom 830.
2. **Readiness is undecided; the owner compares three readouts** in the same slot (`?readiness=`):
   - *evidence* (default): one AI statement per field of what the profile shows, no grade; "Not enough information in your
     profile to say." when the model has none. Honest and specific, but still AI.
   - *coverage*: a deterministic server line, no AI — "You list 4 of the 6 skills most often asked for in Backend
     opportunities on Novio (24 open). Not listed: Docker, Redis." Hidden behind "Too few open … to compare" under 5 open
     opportunities. Verifiable, but it measures listing, not ability, and depends on Novio's catalogue size.
   - *stages*: round 3 with the fixes — words without hiring meaning (Not shown yet · Early · Developing · Solid · Strong), the
     lowest stage fills nothing, 4 segments. It still flips at the boundary (62 vs 63); only hysteresis or not showing it
     solves that.
3. **Valid JSON is not verified advice.** Every rendered finding needs a target (section or skill) or a source (strengths);
   duplicates are dropped, contradicted rows suppressed, fewer than 3 is allowed, unlisted skills are "not listed", the caveat
   comes before the claims, demand superlatives are removed, and the student can hide a wrong suggestion without spending a run.
4. **The edit loop must not nag.** "Review Docker in Skills" (Skills with Docker as an unsaved addition, CV suggestions kept)
   and "Edit projects" both carry `?back=`; Save or Back returns to that step, focused; one toast "Saved · Keep editing; update
   when you're done."; the result is stale once; acted-on steps say "Docker added to Skills" / "Projects edited". Update only
   reflects what the student changed (the prototype regenerates from exactly those changes).
5. **Recovery** keeps the old result under one short message; Try again with its disclosure is visible at 390 (bottom 651);
   the 24-hour limit is rolling ("You can update again 3 Dec at 09:40."); progress and completion are announced outside
   `aria-busy`; focus is restored when the triggering control disappears.
6. **Disclosure** no longer says "never sent": About and project text are sent as written, so the notice says so beside every
   send action, including Try again.

My profile: the 88 px row is gone. Desktop: a secondary "Profile analysis" button beside "Edit profile"; phone: a text link
under the title; at most a "Profile changed" tag.

## 12. Data and contract changes (round 4, replaces § 10; amended by § 13)

1. `improvements[].id` — stable within an analysis (hide, return to a step).
2. `improvements[].section` (`about | projects | languages | studies | looking_for`) for `profile`, `improvements[].skill`
   (≤ 40, cleaned) for `skill`; a row without its target is not rendered.
3. `strengths[].source` (`projects | skills | studies | languages | about`).
4. Server validation instead of padding: drop a `skill` item whose skill is in the analysed skills; drop duplicates; accept
   1–5 improvements and 1–5 strengths (was 3–5) after filtering; fail only if nothing usable is left.
5. Limits for a scannable page: title ≤ 60 (sentence-case action), reason ≤ 160, field note ≤ 100. Prompt bans demand
   superlatives and "you lack / don't know"; unlisted = "not listed".
6. `summary` is no longer shown; drop it from the tool (or keep it unrendered for 009).
7. Readout, depending on the owner's choice: `notes: [{field, text | null}]` (toolcall) — or `coverage: [{field, open, top,
   listed, missing[]}]` computed by the server from open opportunities at analysis time, `top: null` under 5 open, no AI —
   or `scores` as today (shown only as words).
8. `hidden: [improvement id]` stored with the analysis: `PUT /student/profile-analysis/hidden {account_id, made_at, ids}`;
   a new analysis starts with none; never counts against the limit.
9. `has_saved: bool` in the state when `complete` is false (an analysis is stored but hidden).
10. Skills: `PUT /student/skills` gains `keep_suggestions: true` (used from the analysis), and the Skills page accepts
    `?add=<skill>&back=<url>`; Edit profile accepts `?back=<url>` (label "Profile analysis") and returns `?edited=<section>`.
11. Cut from 008: "Listed in N opportunities" and the one-tap add endpoint.

## 13. Round 5 — the owner's decisions (2026-11-30)

- **Readout: evidence.** One AI line per field of what the profile shows; "Not enough information." when there is none.
  Coverage and stages are removed with the `?readiness=` switch; the Decisions call is dropped from the feature.
- **Only text that changes what the student does.** The tray label "AI feedback on your profile" is the only AI marker. Removed:
  the caveat line, the "Made … / Change your profile…" line, strength sources, the body under acted-on steps, the intro and
  incomplete explanations, the running "few seconds" line, the duplicate out-of-date status line, the limit footnote, the
  runs-left hint, the "Showing your 2 Dec analysis" tails, group labels, the toast description, empty-state descriptions.
  "Go to update" shows only on phones (on desktop the button is in view). The tray footer exists only when something can be sent.
- **Consent, shortest form keeping both facts**: "Your profile and skills, including About and project text as written, will be
  sent to an external AI service. Contacts, links and CV aren't. By selecting {button}, you agree."
- Default result page: 271 → 233 words (most of what remains is the AI's own content).
- **Data changes on top of § 12:** drop `strengths[].source`; drop `coverage` and `scores` (and the Decisions call);
  keep `notes: [{field, text | null}]` (≤ 100); keep `made_at` in the API but do not display it.

## 14. Round 6 — plus and minus apart (2026-11-30)

The owner could not tell which part of a field note was a plus and which a minus ("A project with real users; Python, FastAPI
and PostgreSQL listed. No deployment tooling shown yet."). Each field now shows up to two short lines: a success check with
what the profile already shows, and a neutral minus with what is missing; either may be absent, both absent = "Not enough
information." Data: `notes: [{field, shown: str | null, missing: str | null}]`, each ≤ 80, replacing `text`. Checked the other
places: steps are to-dos (a minus by nature, their reason explains it), strengths are pluses only, acted-on rows are a single
done title — none mixes the two, so nothing else changed.

## 15. Round 7 — plain wording (2026-11-30)

"Deployment tooling, such as Docker" did not tell a student what was missing or what to do. Rule for every AI line (field
notes, steps, strengths), added to the prompt rules of § 12: a plain, concrete sentence about this profile in a 2nd-year
student's words; no bare category nouns (tooling, stack, pipeline, deployment, shipped); a plus names the evidence, a minus
says what the profile does not show yet so the student knows what to add. Note lines stay ≤ 80 characters: every rewritten
line fitted (66–80). Listing a skill afterwards changes a minus ("Docker is in your skills, but no project says how it runs on
a server"); it does not erase it, because a listed skill is not proof of use.

## 16. Round 8 — the first analysis starts by itself (2026-11-30)

Opening the page only to press "Analyze profile" was a wasted step. Now the consent moves to the entry on My profile while no
analysis exists: selecting "Profile analysis" beside the notice is the agreement, and the page opens with `?start=1` and goes
straight to running. Only the first analysis starts this way, and only when it can (complete, available, under the limit,
nothing running); `start` leaves the URL so a reload cannot start a second run, and a failure waits for Try again. Updates stay
manual (Update analysis), so a series of edits spends one run of the 5 per 24 hours, not one per edit.

## 17. Round 10 — no consent notice (2026-11-30)

The owner removed the consent notice everywhere (entry on My profile and beside every send button); behaviour is unchanged: the first analysis starts from the entry, updates stay manual.
