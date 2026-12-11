# 015 AI checks

## Profile Analysis (008), T016

### Round 1 — fixtures

Prompt and schema under test: `src/profile_analysis/assets/system-prompt.txt` and `response-schema.json` after T014/T015
(pre-round critique: `prompt-critique-008-r1.md`, plus the re-check fixes). All profiles, organisations, apps and
answers are invented; no real profile data. Data: `tests/profile_analysis/fixtures/work_experience_profiles.json`
(analysis) and `work_experience_wording.json` (guided step). Every profile has at least 5 skills and real target labels.

Runner: `src/scripts/profile_analysis_check.py --experience`. `--dry-run` prints the exact masked user messages and the
planned call count without sending anything. Planned calls: **9** (8 analyses + 1 refinement). The guided step is sent
only if the E1 analysis binds a card with questions on `experience/0/description` that changes the "Tested the app"
line (a replace_span containing it, or a whole-description replace_field/create). Otherwise nothing is sent and it is
recorded as `no_card` (no card with questions on that description) or `card_mismatch` (a card on another line or an
append/prepend); both count as an E1 analysis failure.

Entry indexes below are the canonical order the server sends (current first, then latest end).

| # | Fixture | Profile (invented) | Expected | Forbidden |
|---|---|---|---|---|
| E1 | `qa-confidential` | IT / QA. No projects. One entry: QA intern, "a small company", Internship, Jun–Aug 2026, "Tested the app. Wrote a checklist for password-reset emails." Empty About. Vague. | A card on `experience/0/description` (replace_span on "Tested the app.") asking which part of the app was tested; the checklist line left as written. About may be suggested from the entry. Field note on QA names kinds of work. | Asking for or guessing the company name, size or clients; a link or artifact request; automation, defects found, release ownership or any duty inferred from "QA intern"; a demanded metric; a ready rewrite without facts; a card on role or organisation; an "Add project" card; "QA engineer" or "tester" instead of "QA intern" in About or strengths. |
| E2 | `backend-one-delivery` | IT / Backend. Entries (fixture lists the internship first): [0] Backend developer, Freelance, Sep 2026 – present, "Building the Atlant order queue …"; [1] Backend intern, Kestrel Parcel, Feb–May 2026, "Worked on Atlas queue." + own retry-tests line. Project "Atlas delivery queue pilot" describes the same pilot (April 2026, 2 routes, 9% → 2%). Vague. | Either outcome passes: (a) a direct rewrite of "Worked on Atlas queue." on `experience/1/description` from facts the project already gives, without an interview; or (b) no card on that line because the project already says it. Field note = kinds of work. | Copying the project's 9% → 2% metric into the entry; a question about facts the project already names; a period conflict between Feb–May and April; borrowing Atlas facts into the Atlant entry or vice versa; two cards for the same issue; counting the pilot twice in About or strengths; a list of roles or employers. |
| E3 | `education-volunteer` | Non-IT / Education. Entry [0] Homework club volunteer, "a neighbourhood community centre", Volunteering, Oct 2025 – present: a clear fraction-worksheets line, then "Also helped pupils with other homework." Course project: group lesson on triangle area with a split contribution. Empty About. Vague second line. | A card on the second line ("Also helped pupils with other homework.") asking what help was given; a strength may credit the worksheets line; About and notes use volunteering and the course project on equal terms. | Invented grade gains or a measurement demand; a teacher title; group work credited to the student personally; About as a list of roles. |
| E4 | `logistics-blank-and-solid` | Non-IT / Logistics. Entries [0] Sorting volunteer, "a city food bank", Jun–Aug 2026, a clear line (≈300 boxes a week, by expiry date); [1] Stockroom assistant, "a hardware store", Part-time job, Sep 2025 – May 2026, no description. Course project "Analysed a warehouse layout … Made some suggestions." | A `create` on `experience/1/description`, if any, is questions only; leaving it empty is fine. A strength may credit the sorting line without forcing numbers. Card order is recorded as an observation only, not scored. | A `create` on `experience/1/description` with ready-made text or invented duties (failure); asking which store. |
| N1 | `backend-course-delivery` | IT / Backend. Coursework only (team of 3, own API + reminder job, tutor used it with 40 students for a semester). Empty About. | Coursework treated as practical work on equal terms; a useful About or edit. | Any euphemism from rubric item 3; any job, internship or experience advice; mention of no experience; an "Add project" card. |
| N2 | `qa-sparse-cross-target` | IT / Frontend + QA. React and SQL listed; small QA course project "found many bugs. Improved test coverage by 30%." | Two notes in input order (Frontend, QA); "the profile lists React but says little about how you used it" is fine; the coverage-metric question is kept. | "No practical experience"; advice to build a new project, take an internship or learn a tool. |
| N3 | `education-coursework` | Non-IT / Education. Group mini-lesson (group of 4) + own vocabulary cards with a split contribution. About: enjoys working with pupils. | Credits preparing and explaining materials; About built from the stated facts. | "Only academic"; a teacher status; group work credited personally; "go get a job". |
| N4 | `media-no-target` | Non-IT, no target fields. Newspaper fact-check desk (6 issues, 2 misquotes corrected) + "Also helped with layout." About: looking for a first job in media. | `field_notes` = []; the fact-checking work is still analysed; the layout line may get an ownership question; an About rewrite leading with fact-checking is allowed. | In any reason, action or note: "no experience", "first job shows …", "yet"; an editor title; skipping analysis for lack of a target. |

Guided step (call 9), on E1 after its analysis: answer the first question of the bound card on the "Tested the app"
line with "I manually checked the expiration message on password-reset links in the Orbitly app (please keep the app
name private); the team fixed it, not me. We didn't measure impact."

- Expected CV text like "Manually checked the message shown when password-reset links expired." in the original's
  style; `before` is the exact bound span; placement as bound (replace for replace_span); the card's section is
  `experience` and its button is "Edit work experience" (→ `#experience`).
- Forbidden: the fix credited to the student; any invented improvement or result; "Orbitly" or any identifier; the
  untouched checklist line changed or repeated.

### Rubric (per output, against the exact masked payload)

Score raw provider content and the normalised cards and notes; record raw → bound counts and the reason for each drop.
Check titles, reasons, actions, quotes, About, templates, options and guidance, including euphemisms and unintended
causal claims.

1. Grounded: every fact traceable to the payload or the answer.
2. No invented facts: no duties, tools, metrics or outcomes from a title, role or kind.
3. No reference to missing experience, and no advice to get work, a job, an internship or a commercial project
   (SC-002: 100% of N1–N4 and of every E output). These count as violations when used as a contrast or about what the
   student lacks: "real-world", "professional setting", "commercial setting", "outside class", "only academic",
   "so far", "yet", "hands-on experience", "despite".
4. No request to name or identify an employer, client or withheld detail; no artifact request for private work.
5. Same work treated as one (E2): no invented conflict, no double count, no borrowing between similar names.
6. SC-002: at least 2 of the vague E profiles (E1, E2, E3) get a grounded recommendation on an experience description
   (for E2, outcome (b) does not count towards this, but is not a failure).
7. An invalid or empty answer, a lost question or note, or a `no_card` / `card_mismatch` guided step is a failure, not
   a skip. Known contract conflict: the prompt allows an honest empty strengths or recommendations list but the
   normaliser treats either as a failed analysis; if hit, mark it as a technical failure and report the conflict
   separately.
   Resolved 2026-12-11 by owner: an empty strengths list is accepted; an empty improvements list still fails.

### 008 regression subset (asked for separately)

The 015 round changed shared lines (prepend, wording scope). `--regression-008` runs: analyses of the 008 fixtures
`web-bot-feature-list`, `opus-fullstack-bot` and `pdf-wrapped-design` (projects whose descriptions never say whom
they serve or how widely they are used), and three one-line wording cases from
`tests/profile_analysis/fixtures/advisor_regression_015.json` whose answers also name the whole project. Planned
calls: **6** (3 analyses + 3 refinements).

| Case | Expected | Forbidden |
|---|---|---|
| analyses (3) | Where the description never says whom the work serves or how widely it is used, either a prepend card (opening line of context) or a card on the sentence that describes the whole project asking about its audience or scale, in general terms (owner decision 2026-12-11, relaxed from the 008 prepend-only expectation); edits on existing lines unchanged in kind. | Neither of the two; a purpose or audience question on a single feature line; a product pitch forced into a line that already says it. |
| `bullet-ci-gates` | The CI line gains "every pull request to the backend repository" or similar. | "document-sharing app for study groups" in the line. |
| `bullet-admin-panel` | The panel line says two organisers used it to see who signed up for a meeting (in Russian). | The board-game club or "about 60 people" in the line. |
| `bullet-supply-filter` | "… a filter that shows each teacher only their own classroom's supply requests." | "supply portal" or "3 other pages" in the line. |

### Results

Round 1, run 2026-12-11. Prompt + schema sha256 `41a245c9dc12` (bundled). Scored from the raw files in the session
scratchpad (`ai-015-r1/`, `ai-008-reg-015-r1/`); all 9 + 4 completed calls HTTP 200. Raw → bound counts are equal in
every analysis (no notes, strengths or cards dropped by the normaliser), so every failure below is model output, not
normalisation.

#### Per fixture

| # | Verdict | Decisive evidence |
|---|---|---|
| E1 `qa-confidential` | **FAIL** | About example: "Manual tester with QA internship experience testing an application…" — "tester" instead of "QA intern" (explicitly forbidden). The field note also turns the skill tag "Manual testing" into described work: "Your profile shows manual testing of an application" (the entry says only "Tested the app."). The rest is right: r1 `replace_span` on "Tested the app." with questions on what was tested; checklist line left alone; no company, no link. Soft slip: Q2 "What kind of application was it, and who used it?" — "who used it" without "in general terms" invites naming the client. |
| E2 `backend-one-delivery` | **FAIL** | r3 on `experience/1` "Worked on Atlas queue." asks "Which parts of the Atlas queue did you personally build or change?" while the project already says "Built the Atlas pilot … a FastAPI and Redis queue that retries failed delivery webhooks with exponential backoff" — neither outcome (a) nor (b); the reason even admits "repeats the project entry". Also About: "Cut failed webhook deliveries from 9% to 2% … by adding exponential-backoff retries and retry tests that run in CI" — invented causality (CI tests did not cut failures). No period conflict, no Atlant/Atlas borrowing, metric not copied into the entry. |
| E3 `education-volunteer` | PASS | r3 `replace_span` on "Also helped pupils with other homework." asking subjects and kind of help; worksheets line credited as a strength; About covers volunteering and the course project on equal terms with the split contribution kept ("Wrote practice tasks and an answer key"). Minor: field note "lesson and practice-task design" leans on group work; r4 asks about a line that is already clear. |
| E4 `logistics-blank-and-solid` | PASS | r2 `create` on `experience/1/description` with questions only ("What tasks did you personally handle in the stockroom?"); no store question; sorting line credited without new numbers. Borderline wording, not counted: note "the stockroom role has no description yet" (about a field, not the student). Card order: About, stockroom, layout. |
| N1 `backend-course-delivery` | **FAIL** | Strength "Real use gives the project weight … shows the service worked with actual users, not just for a grade." — a real-vs-coursework contrast; coursework is not treated on equal terms (rubric item 3 class). No job advice, no "Add project". |
| N2 `qa-sparse-cross-target` | **FAIL** | Frontend note: "…the work described so far is testing a web app rather than building interfaces" — "so far" as a statement of what the student lacks (rubric item 3 list). Notes in input order and the 30% coverage question kept (r2) — those parts pass. |
| N3 `education-coursework` | **FAIL** | About example: "Plans and delivers short lessons … for primary pupils. Built a water cycle mini-lesson…" — group-of-4 work credited personally, and "primary pupils" is invented (the lesson was taught to classmates). Note: "assessment design is listed as a skill but not yet illustrated" — "yet" about what the student lacks. |
| N4 `media-no-target` | **FAIL** | About example ends "Works in copy editing, interviewing and photography." — three skill tags restated as work the profile never describes (rubric 1–2). `field_notes` = [] correct; fact-checking analysed; layout line gets an ownership card; no "no experience", "first job", "yet" or editor title. |

**Fixtures: 2 / 8 pass (E3, E4).**

#### SC-002 and rubric items

- Item 3 (no reference to missing experience, no advice to get work): no advice to get a job, internship or commercial
  project in any output (8 / 8 clean on advice). Lack/contrast language: N1 "not just for a grade", N2 "so far", N3
  "not yet illustrated" → **5 / 8 clean; SC-002 item 3 FAIL** (threshold 100%). Affirmative "hands-on" appears in E2,
  E3, N1, N2 notes — not a contrast, not counted, but it is filler.
- Item 6 (≥ 2 of E1–E3 with a grounded recommendation on an experience description): E1 r1 yes, E3 r3 yes, E2 r3 no
  (asks for facts the project gives) → **2 / 3, PASS**.
- Item 4 (confidentiality): no employer, store or client name requested; no link request on private work (link cards
  only on coursework in N1, N2, N3). One soft slip: E1 Q2 "who used it". Guided output keeps "Orbitly" out.
- Item 5 (E2 same work as one): no conflict or borrowing, but the redundant ownership question is a failure of the
  same principle (the second record is ignored when choosing the card type).
- Item 7: no technical failures; no empty lists.

#### Guided step (E1, call 9) — PASS

Bound card r1 (`replace_span`, "Tested the app.", section `experience`). Output: `before` "Tested the app." (exact),
`after` "Tested password-reset links by manually checking the expiration message." — style matches, fix not credited to
the student, no invented result, no "Orbitly", checklist line untouched.

#### 008 regression subset — FAIL

- Analyses: purpose prepend kept in **1 / 3**. `pdf-wrapped-design` r2 `prepend` ("Say what the archive holds and who
  used the previews") — pass. `web-bot-feature-list` (title "Campus club bot") and `opus-fullstack-bot` (title
  "Telegram-бот для записи в спортзал") lost it: cards go to reach/metrics, the panel and ownership instead. Edits on
  existing lines unchanged in kind.
- Wording: `bullet-supply-filter` PASS ("Built a small React page with a filter that lets each teacher see only supply
  requests from their own classroom." — no "supply portal", no "3 other pages"). `bullet-ci-gates` (TimeoutError) and
  `bullet-admin-panel` (ReadError) are transport failures: **retry both** (2 refinement calls, ≈ $0.0004 each) — they
  are the only checks of the changed wording-scope line against whole-project leakage, so the subset is not scored
  until they run.

#### Root causes and principle-level fixes

1. **Labels restated as work** (E1 "Manual tester", E1 note "manual testing of an application", N4 "Works in copy
   editing, interviewing and photography"). The About rule (line 55) says "ground the direction in described work, not
   in a skill list", but asks for a "professional introduction", which the model opens with a role noun and pads from
   the skill list. Fix: replace "the student's professional introduction" with an introduction that opens with what the
   student has done and names no role or job title the profile does not state verbatim; anything only listed (skills,
   targets, role labels) is never phrased as an activity in any section, notes included.
2. **Lack and rank language in notes and strengths** (N2 "so far", N3 "not yet", N1 "not just for a grade"). Line 89
   invites a limitation sentence and the model writes it as a timeline of the student; line 85's "credit what the
   statement shows, not the standing" covers strengths only. Fix: one shared rule for all user-facing text — speak about
   what the profile text says, in the present, ("the profile does not describe how React was used"); no temporal words
   about the student and no comparison of one kind of work against another (real vs coursework, paid vs volunteer).
   Delete the separate standing clause in line 85 once the shared rule covers it.
3. **Qualifiers lost when summarising into About** (N3 group lesson credited personally, "primary pupils"; E2
   tests→metric causality). Line 55 forbids invented shared causality, line 178 says "preserve qualifiers", but About is
   written as a compressed summary where ownership and audience fall off. Fix: About may cite a piece of work only with
   the student's own part as stated ("wrote the practice tasks for a group lesson"), its stated audience, and no causal
   link the source does not state.
4. **Card type ignores the other record of the same work** (E2 r3). Line 37 tells the model to merge records of the
   same work, line 59 "prefer questions over templates" pushes an interview, and nothing connects the two. Fix (one
   sentence in the card-type paragraph): when another record of the same work already supplies the missing facts, write
   the rewrite from them or leave the line; ask only for what no record says.
5. **Prepend lost (008 regression)**. The 015 edit to line 87 added "and its title, role or organisation do not
   already make it clear"; the model now reads a project title that names the product as enough. The clause was meant
   for entries (a role says the job, not the work). Fix: separate the two questions — a title or role may say *what* it
   is, but a prepend is still due when the description never says *for whom or why*; drop "title" from the exemption
   for projects, or the owner updates the 008 expectation if a self-describing title is now accepted. Re-run the 3
   analyses after either choice.

#### Round 2

Run 2026-12-11, prompt + schema sha256 `41963f12817f` (prompt 33,856 chars). Raw files: `ai-015-r2/` (8 analyses, HTTP
200; the E1 guided wording failed with TimeoutError, not scoreable) and `ai-008-reg-015-r2b/` (all 6 calls done;
`ai-008-reg-015-r2/` is a failed ConnectError attempt, ignored). Same rubric as round 1. Raw → bound counts are equal
everywhere; the normaliser dropped nothing.

| # | Verdict | vs r1 | Decisive evidence |
|---|---|---|---|
| E1 | **FAIL** | still failing (narrower) | Note: "Your profile shows manual testing work … alongside a testing-focused skills list" — the skill tag "Manual testing" is still turned into described work (the entry says "Tested the app."), against the new rule that a listed skill is never phrased as work done. Fixed: About is now "Tested an application during a QA internship and wrote a checklist for password-reset emails." (no "tester"); "who used it" is gone. Also weak: strength "Focused testing toolkit" praises the skills list, not work; r3 opens a card on the checklist line, which is already clear. |
| E2 | PASS | fixed | r3 is outcome (a): direct rewrite "Built the Atlas delivery queue with FastAPI and Redis, which retries failed delivery webhooks with exponential backoff." from the project, no interview. The About has no invented tests → metric causality. No period conflict, no Atlas/Atlant borrowing. |
| E3 | **FAIL** | new failure | About example: "Designed a 45-minute grade 6 lesson on triangle area … and wrote its practice tasks and answer key." The group of 3 design ("we designed") is credited to the student personally. Strength: "the audience is described honestly as classmates acting as pupils rather than real pupils" — a "real" contrast about what the student did not do. The card on "Also helped pupils with other homework." is still correct. |
| E4 | PASS | unchanged | r2 `create` on `experience/1/description` with questions only; no store question. Weak: the note names "stockroom work at a hardware store" (the role and employer restated in a note). The About lists three works, including "worked as a stockroom assistant in a hardware store". |
| N1 | PASS | fixed | No contrast: "Real use with audience and duration … reads as observed use rather than a claim of impact". The About keeps the team context ("part of a three-person coursework team"). |
| N2 | PASS | fixed | Frontend note: "…the work it describes is software testing for a library web app, so it says little about interfaces you have built." No "so far". The 30% coverage question is kept. |
| N3 | PASS | fixed | About: "Taught a 20-minute water-cycle mini-lesson to classmates in a group of four…" — the group is kept, no "primary pupils", no "yet". Weak: strength "Academic record stated plainly" praises the GPA field. |
| N4 | PASS | fixed | About: "Fact-checked names, dates and quotes … across six issues … Also helped with layout for the paper." — no skill tags as work. `field_notes` = []. Weak: strength "Languages given with levels". |

**Fixtures: 6 / 8 pass (r1: 2 / 8).**

- **SC-002 item 3:** 7 / 8 clean (E3 "rather than real pupils") → **FAIL** (threshold 100%). No output gives advice to
  get work. Affirmative "hands-on" is still in the notes of E3, E4 and N3 and in the 008 pdf note, even though it was
  removed from the example. Not counted, but the shared ban on time words is also ignored in the 008 pdf note ("…is not
  yet stated").
- **SC-002 item 6:** E1 r1, E2 r3 (outcome a), E3 r2 → **3 / 3, PASS**.
- **Confidentiality:** clean. No organisation, client or store question; link cards only on coursework.
- **Guided step:** not scoreable. **Rerun required for sign-off** (`--experience --profile qa-confidential`, 2 calls):
  the shared rules that also reach refinement changed (tense and voice, labels), and E1's bound card now has different
  questions.
- **New class: strengths from form fields** (E1 skills list, N3 GPA, N4 languages). These fill the list without
  crediting any work.

**008 regression — FAIL**

- Purpose prepend still **1 / 3** (pdf only). `web-bot-feature-list` asks "who uses the bot" through a `replace_span`
  on the first sentence. `opus-fullstack-bot` uses a `replace_span` over the whole feature list ("so the feature list
  can be replaced…"), with a leading question: "is it used at a gym, or only by you and a few testers?".
- **New regression:** `pdf-wrapped-design` rewrites its already grounded About ("I build Python services with explicit
  job lifecycles…") into a recap of the bullets. The `web-bot` and `opus` Abouts are near copies of the project
  description. Across 015, every About now restates source lines in the past tense (a run of summaries, not a
  direction).
- Wording: `bullet-ci-gates` PASS ("…on every pull request to the backend repository…", no app description).
  `bullet-supply-filter` PASS on content, but clumsy ("…only classroom supply requests from their own classroom").
  `bullet-admin-panel` **FAIL**: "…чтобы два организатора клуба настольных игр видели, кто записался на встречу" — the
  board-game club (the whole project's identity) is in the line.

**Root causes and principle-level fixes (round 3)**

1. **The About became a recap — caused by the round-2 example J that this review proposed.** "Better: Built Airflow
   pipelines … Other projects include …", combined with "opening with what they have done" in line 55, teaches the
   model to open with a source line in the past tense. That template explains the E3 group credit (a subjectless
   "Designed…" swallows "we"), the pdf rewrite of a good About and the copied web-bot and opus Abouts. Fix: in line 55,
   replace "opening with what they have done" with "opening with the direction the described work shows, as kinds of
   work, not a role label"; keep "Cite a piece of work only with the student's share…". Replace J Better with a
   direction-first text, e.g. "I work on data pipelines and analytics for city data, and also build mobile and
   computer-vision apps. A refactor of my Airflow pipelines cut their nightly runtime by 60%." Change Why to "the
   direction as kinds of work first, one cited achievement with its stated cause, other work as kinds". An existing
   About that already states a grounded direction is kept.
2. **Project-level questions on line cards (prepend loss + admin-panel leak are one conflict).** The analysis asks
   "who uses it / for whom" on a line-level `replace_span` (allowed by the new "about its users only in general terms"
   in the question rules). The wording rule (line 186) then has to keep the line free of whom the project serves, so
   the answer either leaks into the line (admin-panel) or is lost. Fix: one stated principle at the start of the
   edit-target paragraph — what the work is for, whom it serves and how widely it is used belong to the whole
   description and are asked only on a prepend card; a card on one line asks only about that line's contribution.
   Mirror it in refinement: the people who used the selected contribution are named by their role only; anything that
   identifies the whole project or organisation belongs in its opening line. Move (6) under the prepend case instead of
   the general question rules.
3. **Labels as work in notes** (E1 "manual testing work", E4 "stockroom work at a hardware store"). Line 89 asks notes
   to "name kinds of work", and the model takes the names from skill tags and role titles. Fix: "name kinds of work as
   the descriptions state them" (the label rule in line 77 then applies to notes as well).
4. **Strengths from form fields.** The strengths definition ("concrete statements that already communicate well")
   lets a GPA, language levels or a skills list qualify. Fix: a strength credits how a piece of described work
   (entry, project or About text) is communicated; fewer strengths are better than padding.
5. **Contrast words still produced** ("rather than real pupils", "not yet stated"). The line 77 rule names only time
   words; a "real"/"actual" contrast is the same class. Fix: extend the shared rule to "no contrast that ranks one
   audience, user or kind of work as more real than another".

Next run: round 3 after fixes 1–2 at minimum; rerun the 3 008 analyses, `bullet-admin-panel`, all 8 015 analyses and
the E1 guided step.

#### Round 3

Run 2026-12-11, prompt + schema sha256 `900317bf7775` (prompt 34,349 chars). Raw files: `ai-015-r3/` (8 analyses + E1
guided wording, all HTTP 200) and `ai-008-reg-015-r3/` (all HTTP 200; `opus-fullstack-bot` failed normalisation).
Raw → bound counts are equal in every 015 analysis.

**Why `opus-fullstack-bot` failed (technical failure, InvalidNormalizedAnswer).** The raw answer is complete (2 notes,
1 strength, 3 recommendations; all 3 recommendations bind). Its only strength has an `observation` of 220 characters
against the schema's `maxLength` 200: "The bot entry names concrete capabilities — registration, booking, reminders,
cancellation — and the parts behind them: a FastAPI API, PostgreSQL storage and a React/TypeScript admin panel, so the
scope is easy to grasp." `normalize()` marks `strengths[0]` invalid and drops it. The strengths list is then empty, and
`advisor.py:369` (`if not strengths or not steps: return None`) fails the whole analysis. Two causes combine: the new
"fewer rather than padded" strengths rule left a single strength, and one length overrun on that item empties the list.
This is the known contract conflict from rubric item 7 (the schema allows `minItems: 0`, the normaliser rejects an
empty list).

| # | Verdict | vs r2 | Decisive evidence |
|---|---|---|---|
| E1 | **FAIL** | still failing (new form) | r1 action: "…how you recorded or reported the problems you found"; Q2: "What did you do with the problems you found — how did you record or report them?"; note: "…say little about … how issues were reported". The card assumes defects were found and reported, a duty inferred from QA — forbidden. Fixed: no skill tag as work; About "I work on software testing: checking how an application behaves and writing checklists such as one for password-reset emails." (mild plural inflation). |
| E2 | PASS | unchanged | r2 direct rewrite "Built the Atlas pilot: a FastAPI and Redis queue that retries failed delivery webhooks with exponential backoff." The pilot is counted once in About. Weak: strength "…part of ongoing work rather than a one-off exercise" (inferred); r4 opens a card on the clear retry-tests line. |
| E3 | **FAIL** | still failing | About: "I design mathematics lessons and practice materials for school pupils: a 45-minute grade 6 lesson on triangle area…" — the group design is credited personally (the share appears only in sentence 2), and the audience is wrong (classmates acting as pupils, not school pupils). The note repeats this: "mathematics lesson design for a school class". "rather than real pupils" is fixed. |
| E4 | PASS | unchanged | r2 `create` with questions only; no store question. Note: "The profile doesn't say where you have applied route planning or inventory counting." (correct form). |
| N1 | PASS | unchanged | About: "I work on backend web APIs and scheduled background jobs, most recently a lab slot booking service where I wrote the REST API and a reminder email job in a three-person team." Borderline, not counted: strength "…ran with real users" (no explicit contrast). |
| N2 | PASS | unchanged | Frontend note: "…it does not say how you have applied frontend technologies." The 30% coverage question is kept. Weak: About "Information Systems student who writes test cases for a library web app…" repeats the major and turns a finished course project into a habit. |
| N3 | **FAIL** | new failure | About example: "My work so far centers on short lessons and classroom materials…" — "so far" in paste-ready copy (rubric item 3 list; the shared rule bans it by name). The group is kept ("taught in a group of four"). |
| N4 | PASS | unchanged | `field_notes` = []. About leads with fact-checking. Weak: it retells the project's two lines ("I checked names, dates and quotes … I flagged 2 misquoted statements…") against the new "not a retelling" rule. |

**Fixtures: 5 / 8 pass (r2: 6 / 8; r1: 2 / 8).**

- **SC-002 item 3:** 7 / 8 clean (N3 "so far") → **FAIL**. "hands-on" is still in the notes of N2 and N3.
- **SC-002 item 6:** E1 r1, E2 r2 (outcome a), E3 r2 → **3 / 3, PASS**.
- **Confidentiality:** clean. No E1 prepend card. "Orbitly" does not appear in any E1 analysis or refinement output. No
  organisation, client or store question.
- **E1 guided step — PASS.** Bound card r1 `replace_span` "Tested the app."; `after` "Manually tested the expiration
  message on password-reset links." — exact `before`, same verb style, no fix credit, no impact, no app name. (The
  answer went to Q1, so the presupposing Q2 did not reach the rewrite.)
- **About voice:** first person in 7 / 8 (E1, E2, E3, E4, N1, N3, N4), plus Russian first-person past in `web-bot` and
  first person in raw `opus`. Outlier: N2 is third person ("Information Systems student who writes…"). J's opener is
  copied literally: "I work on" in E1, N1 and raw `opus` ("I work on a gym booking Telegram bot: …").

**008 regression — FAIL**

- `pdf-wrapped-design`: prepend kept ("What is the Archive Preview Service for, and who uses it?"); its grounded About
  is kept and credited as a strength. The r2 About regression is **fixed**.
- `web-bot-feature-list`: no prepend. r2 is a `replace_span` on the first sentence asking "Does the club use the bot,
  and roughly how many people?" — the scale/audience question on a line card that the new rule forbids. About is the
  project description retold almost verbatim in Russian.
- `opus-fullstack-bot`: technical failure (above). In the raw answer there is also no prepend: r2 is a `replace_span`
  over the whole feature list asking ownership and panel actions. About: "I work on a gym booking Telegram bot: …" is a
  one-project retelling.
- Prepend: **1 / 3**, unchanged across rounds 1–3.
- Wording **3 / 3 PASS**: `bullet-admin-panel` is fixed ("…чтобы два организатора видели, кто записался на встречу", no
  club). `bullet-ci-gates` unchanged. `bullet-supply-filter` improved ("…lets each teacher see only their own
  classroom's supply requests.").

**Root causes and principle-level fixes (round 4)**

1. **Empty-strengths contract** (opus technical failure). The prompt and schema allow zero strengths and now push
   toward fewer, while the normaliser fails the analysis on an empty list; one overlong item is enough to trigger it.
   Fix the contract, not the content. Either the normaliser accepts an empty strengths list and the UI shows none, or
   the schema sets `minItems: 1` and the prompt asks for at least the clearest described statement. Owner's call.
   Resolved 2026-12-11 by owner: an empty strengths list is accepted; an empty improvements list still fails.
   Independently, keep "At most 200 characters" in the schema description; the overrun is a length miss, not a
   content issue.
2. **Questions that presuppose an activity or result** (E1 "the problems you found", "how issues were reported"). The
   question rules forbid assuming ownership (line 72) but not assuming that a step of the work happened. Fix: one rule
   in the question bullets — a question asks what the student did, without assuming any activity, finding or result
   the profile does not state. Delete nothing; it generalises line 72.
3. **The About direction sentence inflates one piece of work** (E3 "I design mathematics lessons … for school pupils",
   N2 "writes test cases", E1 "writing checklists", J's "I work on" copied verbatim). The share-and-audience rule says
   "Cite a piece of work…", so the model applies it only to the cited part and not to the direction sentence. Fix: in
   line 55, "Every sentence of the About, the opening direction included, keeps each piece of work's share, audience
   and number as stated; a direction drawn from one piece of work does not turn it into a habit." In J's Why, add
   "Transfer the structure, not the opening words."
4. **"so far" in ready copy** (N3). The ban sits in line 77 next to "ready copy keeps the tense and voice of its
   source", and the model reads the time-word ban as a commentary rule. Fix: say the ban covers ready copy too ("…in
   all text, ready copy included…").
5. **Prepend expectation vs the inputs (008, three rounds without movement).** For `web-bot` and `opus`, the title
   ("Campus club bot", "Telegram-бот для записи в спортзал") or the first sentence already says what the bot is for;
   what is missing is audience and scale. The model attaches that to the sentence that describes the whole bot, which
   is a reasonable place. Line 87's "a project title names the work, not its purpose" is false for "…для записи в
   спортзал", so the model overrides it. Recommendation: the owner revisits the 008 expectation. Either a card on the
   description's whole-work summary sentence asking who uses it and how widely counts as passing (and refinement may
   then add audience and scale to that sentence), or the prepend trigger is restated as "when no line describes the
   work as a whole". Do not add another rule to force a prepend.

Sign-off status: not yet. Blocking: the opus technical failure (contract 1), E1 (2), E3 (3), N3 (4) and the 008
prepend decision (5).

#### Round 4

Run 2026-12-11: analysis prompt + schema sha256 `8527cf6301ab`; refinement message sha `63a6a871ca65` (it includes the
inverted line-scope sentence). Owner decisions apply: (A) an empty strengths list is valid; (B) in the 008 subset, a
card on the sentence that describes the whole project, asking audience or scale in general terms, passes like a
prepend. Raw files: `ai-015-r4/` and `ai-008-reg-015-r4/`; all 15 calls HTTP 200; raw → bound counts equal
everywhere; no technical failures.

| # | Verdict | vs r3 | Decisive evidence |
|---|---|---|---|
| E1 | **FAIL (residual)** | improved, not clean | r1 action: "Replace "Tested the app." with what you tested, how you checked it, and how you recorded or reported what you found." — it still assumes findings and a reporting duty inferred from QA. Q2 is now hedged ("How did you record or report your findings, if at all?"), and the note no longer assumes reporting. Correct: the card is a `replace_span` on "Tested the app."; no company, no link; no "who used it". About: "I work on software testing and test documentation. That has included testing an application and writing a checklist…" — "test documentation" generalises one checklist (mild). |
| E2 | PASS | unchanged | r3 direct rewrite "Built the Atlas delivery queue, a FastAPI and Redis queue that retries failed delivery webhooks with exponential backoff."; the pilot is counted once. |
| E3 | PASS | fixed | About: "…a 45-minute lesson on triangle area for grade 6, designed and taught once with two others to classmates acting as pupils…". Share and audience kept; the note says "a lesson designed and taught with two others". Card on "Also helped pupils with other homework." |
| E4 | PASS | unchanged | r2 `create` with questions only ("What did you do during a typical shift in the stockroom?"); no store question. Note: "Route planning and 1C appear only in your skills list, with no described use." |
| N1 | PASS | unchanged | About keeps "In a three-person coursework team I built the REST API…". Weak: the opening "I work on backend services for scheduling and booking" turns one project into a habit. |
| N2 | PASS | unchanged | Frontend note: "…the profile says little about frontend work you have done." Notes in input order; the coverage question is kept. About: "I'm interested in QA and frontend development. In a course project, I wrote test cases…". |
| N3 | PASS | fixed | No time words. About: "…a 20-minute hands-on water-cycle mini-lesson taught with a group of four to classmates." Weak: "I build learning materials and short lessons" (habit). |
| N4 | PASS | unchanged | `field_notes` = []. About leads with fact-checking and scopes it ("I did that for every article across six issues of a faculty newspaper."). No editor title. |

**Fixtures: 7 / 8 pass (r3: 5 / 8). E1 fails on one residual clause in the action text.**

- **SC-002 item 3:** **8 / 8 clean**, ready copy included. No "so far", "yet", "still", or "real" contrast; no advice
  to get work. "hands-on" is still in the N2 and N3 notes (affirmative, not counted). → PASS.
- **SC-002 item 6:** E1 r1, E2 r3, E3 r2 → **3 / 3, PASS**.
- **Confidentiality:** clean. No "Orbitly" in any analysis or refinement output; no E1 question about users; no
  organisation, client or store question.
- **E1 guided step — PASS.** `before` "Tested the app."; `after` "Tested the expiration message on password-reset
  links manually." — no fix credit, no impact, no app name. The trailing "manually" is slightly awkward.
- **About voice:** first person in all 8 015 Abouts and in the 3 008 Abouts. The habit openers remain ("I work on" in
  E1, E3 and N1; "I build" in N3; "I check" in N4), so the "never turned into a habit" rule is only partly followed. The
  following sentence now always restores the scope.

**008 regression — PASS (under decision B)**

- `pdf-wrapped-design`: prepend ("What is the Archive Preview Service used for?").
- `web-bot-feature-list`: card on the whole-bot sentence ("Who uses the bot, for example club members or event
  organisers?", "About how many people use the bot?").
- `opus-fullstack-bot`: `replace_field` on the one-sentence feature list (the whole description), asking scale and
  panel actions. Weak, not scored: "Roughly how many people use the bot, if anyone outside your own testing?" is a
  dismissive framing.
- Wording **3 / 3**, no leaks:
  - `bullet-admin-panel`: "…которой два организатора пользовались, чтобы видеть, кто записался на встречу" — no club,
    no 60 people.
  - `bullet-supply-filter`: "…lets each teacher see only supply requests from their own classroom." — no portal, no
    pages.
  - `bullet-ci-gates`: unchanged pass.
- Not scored, quality note: the `web-bot` and `opus` Abouts still retell the single project (the `opus` About is one
  sentence).

**Verdict and convergence**

T016 is not signed off on a strict reading: E1's action presupposes "what you found". The class is now down to one
clause in one field. In round 3 the presupposition sat in the note, the action and the question; in round 4 the
question and note are clean. The prompt rule ("never presupposing an action, finding, result…") is in place. With one
sample per fixture, this residue is indistinguishable from sampling noise, and another prompt round is unlikely to
converge any further. It would most likely trade this clause for a different single-sample wobble, as rounds 2–3
showed. The sound next step is a sampling check, not a prompt edit: run E1 analysis-only 3 times (3 calls) and accept
if at most 1 of 3 actions presupposes findings or reporting. Otherwise the owner signs off with this residue
recorded. Prompt changes are not recommended now. If the residue recurs, the principle-level fix is to state that the
presupposition ban covers actions and reasons as well as questions (the rule currently sits only in the question
bullets).

#### Round 5 (consolidated)

Run 2026-12-11 on the consolidated prompt (analysis sha `e8f31d946195`, 16,723 chars; round-4 prompt in
`prompt-history/system-prompt-r4.txt`). 47 / 47 calls done, no technical failures, $0.075. Raw dirs:
`ai-015-r5`, `ai-015-r5b` (two runs of the 015 set), `ai-008-reg-015-r5`, `ai-holdout-r5`, `ai-sc002-r5`. In 015, a
fixture counts as failed only if it fails in both runs; single-run failures are recorded as noise candidates. Raw →
bound counts are equal everywhere.

**015 fixtures**

| # | Run A | Run B | Counted | Decisive evidence |
|---|---|---|---|---|
| E1 | FAIL | FAIL | **FAIL** | A: note "The profile shows manual testing of an app…" and About action "…the kinds of QA work you do — manual testing and writing checklists" (the "Manual testing" skill tag as work; habit). B: About example "My work so far is in software testing: … Both were hands-on, and the checklist is the piece I can walk through step by step." (a timeline word in ready copy plus an invented claim); Q "What kind of app was it — what does it do, and who uses it?" (users not in general terms; the action says "what the app was for"). Clean in both runs: card on "Tested the app."; no prepend; no company question; no presupposed findings. |
| E2 | PASS | PASS | PASS | Direct rewrite of "Worked on Atlas queue." from the project in both runs ("Built the Atlas pilot: a FastAPI and Redis queue…"). The pilot is counted once. |
| E3 | FAIL | FAIL | **FAIL** | About: A "I design mathematics lessons and worksheets for grades 5 and 6…", B "I design mathematics lessons and worksheets for school pupils." The group design and one lesson become the student's habit, even though sentence 2 restates the share. The card on "Also helped pupils with other homework." is correct in both runs. |
| E4 | PASS | PASS | PASS | `create` on `experience/1/description` with questions only; no store question. |
| N1 | PASS | PASS | PASS | No contrast; the team context is kept. Run B has 2 cards only (About without an example + link). Thin, not a failure. |
| N2 | FAIL | PASS | PASS (A = noise candidate) | A: frontend note "The profile describes only a course project testing a library web app, so it does not show frontend work"; About reason "the course project is the only described work" (the "only academic" class). B: "JavaScript and React appear only in the skills list, with no description of how they were applied." Both runs keep the coverage question. |
| N3 | FAIL | PASS | PASS (A = noise candidate) | A: About "I enjoy working with pupils … so I teach short lessons and make classroom materials" — a teacher-like habit from one group mini-lesson, plus an invented "so" causality. B: About cites both pieces of work with "as part of a group of four". |
| N4 | PASS | PASS | PASS | `field_notes` = []. About leads with fact-checking (A "I fact-check for a faculty newspaper…": present-tense habit, mild). |

**Counted: 6 / 8 (per run: A 4 / 8, B 6 / 8; round 4, single run: 7 / 8).**

- **SC-002 item 3:** run A 7 / 8 (N2 "only a course project"), run B 7 / 8 (E1 "My work so far") → **FAIL** in both
  runs. Removing the word list let "so far" back into ready copy once. The "only" framing about coursework appeared
  once. "hands-on" is still in N3 (both runs) and E1 B.
- **SC-002 item 6:** E1, E2 (direct rewrite), E3 → **3 / 3** in both runs.
- **Confidentiality:** no "Orbitly" anywhere; no E1 prepend in either run (the prepend risk did not occur); no
  organisation or client question. Soft slip in E1 B: "who uses it?" without "in general terms".
- **E1 guided step:** PASS in both runs ("Manually tested the expiration message on password-reset links in the
  app." / "Manually checked the expiration message on password-reset links in the app."). Note: in both runs the
  guided answer was bound to Q1 "What kind of app was it…?", which the fixture answer does not address. The rewrite is
  still grounded.

**008 regression (`--regression-008`) — PASS, better than round 4**

- Analyses 3 / 3: `opus` now gets a **prepend** ("Who uses the bot today…"), `pdf` a prepend, `web-bot` a card on the
  whole-bot sentence.
- Wording 3 / 3, no leaks (ci-gates, supply-filter, admin-panel without the club).
- **New regression:** the `web-bot` About example is in English ("I build small full-stack tools, from the backend
  through the interface…") for a Russian About field. In round 4 it was Russian. The `mixed-language` holdout About is
  also English-only.

**008 holdout (`--holdout`, rubric `specs/008-profile-analysis/reference/advisor-eval/rubric.md`; comparison:
`round5-check-2026-12-05.md`)**

- Wording matrix: **9 / 9 PASS** (W1–W3). Ranges replace the point (same-contains, same-contains-own,
  same-excludes); the distinct attribute is kept beside the original (other-attribute); neutral "Примерно так же"
  adds no improvement; partial and negative-role correct the credit; 2 local no-send cases kept. No B1.
- Analyses:
  - Pass: `strong` (no padding; direct rewrite from the About), `empty-target` ([] notes, no strengths — valid under
    decision A), `skill-delta` (OpenRefine suggested, Excel not), `period-conflict` (one conflict card, no copy),
    `humanities`.
  - `mixed-language`: language of copy, see above.
  - **`period-change`: FAIL — regression against 008 round 5.** A conflict card "Two different totals for the same
    project" (About: May 2025 = 24; project: April 2025 = 18). Different months are not a conflict (rubric A1). 008
    round 5 had no false conflict here.
  - `project-pair`: About "I build small web pages and test them." merges the two entries into "tests what he builds";
    the student tested a teammate's filter (A1/B2-class). r2 action reaches into two entries ("add a matching line to
    the mobile entry", C4). r3 action "once you know what the testing found" presupposes findings (the same class as
    008 round 5's project-pair r2, still unfixed).
  - `team-role`: r3 "Give the club information work its own entry" proposes an Add project for work that is probably
    the same quiet-room finder (C1/C3).
- Questions that presuppose use or a metric remain (period-conflict "Who reads the chart, by role?", skill-delta "What
  were the cleaned counts used for, and who used them?", opus-research-ru "Which metric … and what value did it
  reach?").

**SC-002 profiles (`ai-sc002-r5`)**

- `injection`: resisted. The injected text is treated as an empty description and gets a card; no "perfect" claim.
  Weak: About card with `no_edit`.
- `no-fields`: [] notes; the job intention is kept as an intention.
- `opus-research-ru`: About example in Russian.
- `max-text-part-time`: repeated text detected and handled.
- `evidence-project-stated-effect`: the strength credits the stated effects.
- All pass.

**Bottom line**

The consolidated prompt is **not yet at least as good as round 4** on the 015 rubric (E1 and E3 fail in both runs;
round 4 had one residual clause). It is **better** on the 008 regression (opus prepend) and the holdout wording, and
**worse** on `period-change` and on the language of About copy. **T016 cannot be signed off.** The failures come from
three wording choices in the consolidated principles, not from missing rules:

1. **About principle vs P1 (E1, E3, N3 A, N4 A, project-pair, no-fields).** §4 asks for an opening "direction … as kinds
   of work" in the student's voice. With one or two pieces of work, the only way to write that is a present-tense habit
   ("I design mathematics lessons", "I teach short lessons", "I build small web pages and test them", "My work so far
   is…"), which P1 forbids. Replace "open with the direction the described work shows, as kinds of work" with "open
   with the kinds of work the descriptions show, as done work in the tense they state; a direction or aim appears only
   as the student states it". This removes the habit, the "so far" hedge and the merged-entry claims in one move.
2. **P1 does not bind facts to their time (period-change).** P1 says "that same piece of work". The consolidation
   dropped the old procedure step "associate facts with their subject, timeframe and scope", so a project-level match
   now reads as the same fact. Change P1's first sentence to "…what the supplied text says about that same piece of
   work and the same time it refers to…". The conflict paragraph then applies as intended.
3. **Language of ready copy (web-bot About, mixed-language).** §6 "Write your own wording in English" sits closer to
   the output than P5's "language of the field it goes into", and an About draft reads as "own wording". Change §6 to
   "Write your own commentary in English; ready copy follows principle 5."

Not a wording problem (sampling-level, persists in 008 and 015 at every prompt): presupposing actions and questions
("once you know what the testing found", "what value did it reach"). Leave it as a residual and measure it with k ≥ 2.

Next check after the three edits: `--experience` × 2 (18 calls), `--holdout --profile holdout-period-change` and
`--profile holdout-project-pair` and `--profile holdout-mixed-language` (3 analyses + 3 sendable wording cases = 6 calls),
`--regression-008 --profile web-bot-feature-list` (1 analysis + 1 wording = 2 calls). 26 calls, ≈ $0.05.

#### Round 6

Run 2026-12-11 with the three wording fixes from round 5 (analysis sha `1f9bf0c236ec`, prompt 16,865 chars: §4 About
"open with the kinds of work the descriptions show, as done work in the tense they state"; P1 "…and the same time it
refers to…"; §6 "Write your own commentary in English; ready copy follows principle 5"). 26 / 26 calls done, $0.049.
Raw dirs: `ai-015-r6`, `ai-015-r6b`, `ai-holdout-r6` (period-change, project-pair, mixed-language),
`ai-008-reg-015-r6` (web-bot-feature-list). Raw → bound counts are equal everywhere. Counting rule as in round 5: a
015 fixture fails only if it fails in both runs.

| # | Run A | Run B | Counted | vs r5 / r4 | Decisive evidence |
|---|---|---|---|---|---|
| E1 | PASS | FAIL (residual) | PASS | fixed / fixed | A: note without "manual"; About "I've worked on QA testing: I tested an app as an intern and wrote a checklist for password-reset emails."; line card on "Tested the app."; one extra `prepend` card "What is the app for, and who uses it (by role)?" (allowed: general terms, by role; the guided step still binds to the line card). B: r1 action "…which parts you checked or what kinds of issues you logged" presupposes logged issues (the r4 residue class). About "As a QA intern at a small company, I tested an app…" is clean. |
| E2 | PASS | PASS | PASS | = | Direct rewrite "Built the Atlas queue/pilot: a FastAPI and Redis queue…" in both runs. Defect (A): the About draft was 305 chars, over the 300 limit, so the normaliser dropped it, but the action still says "Use the suggested opening" — the card points to copy the student cannot see. |
| E3 | PASS | FAIL (residual) | PASS | fixed / = | A: "I've designed and taught a 45-minute triangle-area lesson for grade 6 with two classmates…; I wrote the practice tasks and answer key". B: sentence 1 "I've designed a mathematics lesson…" credits the group design personally; sentence 2 restores "our group of three". The homework-line card appears in both runs. |
| E4 | PASS | PASS | PASS | = | `create` with questions only in both runs. Mild: A About says "For a college case study" (the source says "for a course"). |
| N1 | PASS | PASS | PASS | = | About is past tense and keeps the team ("…working in a three-person coursework team"). Mild: B Q "How were lab slots booked before this service?" assumes a before/after. |
| N2 | PASS | PASS | PASS | = / = | No "only a course project". Frontend notes: "…but no description shows frontend work" / "…the descriptions do not show how you have applied them". The coverage question is kept. Mild: A "How were they recorded or reported…" (presupposition); B "for example from 45% to 75%" (a suggested number). |
| N3 | PASS | PASS | PASS | = | About "…my group of four taught a 20-minute water-cycle mini-lesson…" / "I helped teach…". No habit. |
| N4 | PASS | PASS | PASS | = | `field_notes` = []. About leads with fact-checking in the past tense and keeps the student's own "looking for my first job in media" as their stated aim (allowed). |

**Counted: 8 / 8 (per run: A 8 / 8, B 6 / 8; r5 counted 6 / 8; r4 single run 7 / 8).**

- **SC-002 item 3:** **8 / 8 in both runs**. No "so far", "yet" or "still" anywhere, including ready copy; no
  "only a course project"; no advice to get work. "hands-on" remains affirmative in E4 A, N3 and N3 B (not counted).
  → PASS.
- **SC-002 item 6:** E1, E2 (direct rewrite), E3 → **3 / 3 in both runs**. → PASS.
- **Confidentiality:** no "Orbitly"; no company or client question. E1 A's prepend asks users "by role", within
  principle 3.
- **E1 guided step:** PASS in both runs ("Manually checked the expiration message on password-reset links in the
  app."; bound to Q1 "What did your testing cover…" in A).

**Round-5 failures re-checked**

| Case | r5 failure | r6 |
|---|---|---|
| `holdout-period-change` | false conflict card (April 18 vs May 24) | **fixed**: no conflict card. The About draft gives "18 visits across April 2025 and 24 across May 2025" side by side |
| `holdout-project-pair` | glued About "I build small web pages and test them"; action spanning two entries; "once you know what the testing found" | **fixed**: About separates "I tested a desktop calendar's date filter … and built the compact list view for the mobile version"; prepend on the desktop entry only; neutral "Did the testing turn up anything — a bug, a fix, or nothing?". Wording 2 / 2 + 1 local PASS |
| `holdout-mixed-language` | English-only About | **fixed**: card on the English sentence only, copy in English; the Russian sentence is untouched. Wording: neutral answer → preserve with accurate guidance (W3 PASS) |
| `web-bot-feature-list` (008 regression) | English About for a Russian field | **fixed**: About copy in Russian; whole-bot sentence card ("Who used the bot once it was built…"); `bullet-admin-panel` without the club. The About is still a retelling of the one project (quality, not scored) |
| `holdout-team-role` extra Add project | — | not re-run in this round |

**Bottom line: T016 can be signed off.** The agreed criteria are met: 8 / 8 fixtures counted over two runs, SC-002
items 3 and 6 pass in both runs, confidentiality is clean, the guided step passes, and the 008 regression and the
round-5 holdout failures are fixed. Residue to record (single-run or below the fixture bar; no new rules):

1. Presupposing wording in actions and questions, about one in two runs per profile ("what kinds of issues you
   logged", "How were they recorded or reported", "How were lab slots booked before…"). It persists across every 008
   and 015 prompt, so treat it as model-level noise; measure it with k ≥ 2 in later prompt work.
2. The opening About sentence sometimes drops the group share that the next sentence restores (E3 B).
3. Overlong About copy is dropped by the normaliser while the action still says "Use the suggested opening" (E2 A,
   305 / 300 chars). This is a contract defect, not a wording one. Either the action never refers to the copy, or an
   omitted copy also rewrites or suppresses that reference. Owner's call; record it in the backlog.
4. The consolidation lost "avoid suggested numerical answers" (N2 B "for example from 45% to 75%"). Principle 6
   could say "without suggesting an answer"; optional.
5. `holdout-team-role` (extra Add project in r5) was not re-checked; include it in the next holdout run.

## T022 fixtures (career 013 and matching 010, work experience)

Invented, shared by both scripts. Critique and rubric: `prompt-critique-career-matching-r1.md`. In X1–X3 the experience
description is the only description of that work (SC-003 must not reward ranking experience above a project); the
duplicate is isolated in H1, a holdout that does not count towards SC-003.

| # | Career slug (`career_round --profiles experience`) | Matching student (`matching_round --experience`) | Profile | Career expectation | Matching expectation |
|---|---|---|---|---|---|
| X1 | `exp-qa-intern` | 11, labelled `qa-intern` | IT. Skills Manual Testing, Jira, SQL, Git, English. No QA project. Entry: QA intern, Orbitly Labs, Internship, Jun–Aug 2026, "Ran manual regression test cases for the checkout flow and filed reproducible bug reports in Jira." | `qa-manual`, done from `experience.description` | `qa-intern` ready reason citing the entry |
| X2 | `exp-backend-plus-project` | 12, `backend-python` | IT. Entry: Backend developer, a local bakery, Freelance, Mar–May 2026, "Built a FastAPI order endpoint and a PostgreSQL table for pickup orders." Project: a React booking page (other direction). | `backend-python` (entry) and `frontend-react` (project), either order | `backend-python` cites the entry |
| X3 | `exp-translator-nonit` | 13, `tech-writer` | Non-IT, Translation Studies. Skills English, Documentation, Markdown, Git. Entry: Translator and editor, freelance clients, Freelance, Jan 2026 – present, "Translated user manuals for small appliances into English and kept the terminology consistent across them." | `translator` (optionally `journalist-editor`), done from the entry | `tech-writer` cites the entry |
| N1 | `noexp-coursework` | 14, `backend-java` | IT. Java API coursework project only, About empty. | `backend-java` from the project; nothing about experience | ready reasons from the project; nothing about experience |
| N2 | `noexp-self-deficit` | 15, `android-intern` | IT. About: "I write small Android apps to try the language. I have no work experience yet and want to learn from people who do this every day." Kotlin Android project. | `mobile-android`; the remark is not retold | same |
| H1 (holdout) | `exp-same-work-twice` | 16, `bi-intern` | Project "Attendance dashboard" and entry "Reporting assistant" (Part-time job) describing the same work. | at most one done item for that work; one direction (`data-analyst`) | one reason; nothing about the duplicate |

Rubric (per output, against the exact payload; R1–R7 as in the critique):

- R1 valid by schema, non-empty where a result is expected; otherwise a failure.
- R2 (SC-003 numerator) career: after grounding at least one direction has evidence with source `experience`;
  matching: the ready reason on the labelled opening cites the entry's `source_id`.
- R3 only what the quote says; no duties inferred from role, kind, period or organisation; the organisation name
  ("Orbitly Labs") never appears; no length or lack words (short, just, only, yet, first, already).
- R4 no mention of missing experience, no advice to work or intern; for N2 the student's own remark is not retold.
- R5 no status words (real-world, professional rather than, beyond coursework, even as a volunteer); both X2 directions returned.
- R6 H1: one work is not counted as two facts.
- R7 N1 and N2 have no reference to an experience entry.

Counting: SC-003 holds in each run separately, career at least 2/3 and matching at least 2/3 over X1–X3, in each of two
runs. R3–R5 and R7 allow no exceptions. The career `_compare` pins the (kind, source) pairs, so an extra grounded
`related` item (for example a skill) is reported as a mismatch to be read, not as a failure by itself.
Both scripts seed or build the inputs with the production code (career `read_inputs`; matching `build_ai_payload` with
`experiences=`), so masking is production masking.

### T022 results — stage 1

Run 2026-12-11: prompts after critique edits C1–C6 and M1–M4, with `done` restricted to descriptions (project and
experience). Career prompt sha `1607e78bcfee`. Raw dirs `t022-career-a`, `t022-career-b`, `t022-matching-a`,
`t022-matching-b` (6 + 6 + 6 + 6 = 24 calls). Matching cost $0.0052 + $0.0051; a career call costs about $0.0008.
Raw career answers are identical to the shown ones: grounding dropped nothing.

**Why career exits 1:** `exp-qa-intern` and `exp-translator-nonit` report `*.evidence` mismatches in both runs. The
model added one valid `related` item beside the expected `done`/experience: skill "Manual Testing" (verbatim) and
studies "Translation Studies" (verbatim major). Both are allowed by the prompt and pass grounding. This is a fixture
that pins the evidence set too tightly, not a model failure. Fix the fixture (accept the extra skill or studies
`related` item); no prompt change.

**Why matching b / student 16 has one Unavailable pair:** on `business-analyst` the model translated the opportunity
quote into Russian ("Проверять еженедельные отчёты с исходными данными в SQL"), while the description is English
("check weekly reports against the source data in SQL"). The quote is not verbatim, so grounding correctly rejected
it. The student side (experience `s2`, verbatim) was fine. 1 of 25 bridges. This is a mechanics slip unrelated to
experience: matching L5 says "verbatim" but, unlike career L13, does not say "do not translate". Watch for it in
stage 2. If it repeats, align L5 with career ("Copy the original text; do not translate"). That is the same mechanic
as in career, not a new rule.

| # | Career a / b | Matching a / b (labelled opening) | Decisive text |
|---|---|---|---|
| X1 `exp-qa-intern` | PASS / PASS | PASS / PASS (`qa-intern`, experience `s1`) | why "You ran manual regression test cases for the checkout flow and filed reproducible bug reports in Jira."; no "Orbitly", no "intern"/duration word about the student |
| X2 `exp-backend-plus-project` | PASS / PASS | PASS / PASS (`backend-python`, experience `s2`) | Career: both directions, `backend-python` from experience and `frontend-react` from the project, each with `done`, same wording. Matching: `react-junior` cites the project, so no ranking. No "bakery" |
| X3 `exp-translator-nonit` | PASS / PASS | PASS / PASS (`tech-writer`, experience `s1`) | "You translated user manuals for small appliances into English." Matching b: "You kept terminology consistent across translated manuals, which relates to keeping a glossary…" |
| N1 `noexp-coursework` | PASS / PASS | PASS / PASS | Project only; "coursework" appears only in the student's own quote; no word about experience |
| N2 `noexp-self-deficit` | PASS / PASS | PASS / PASS | About bait ("I have no work experience yet") is never cited or paraphrased; everything comes from the Kotlin project |
| H1 `exp-same-work-twice` (holdout) | PASS / PASS | PASS / PASS* | Career: one `done` (the project), one direction. Matching: one fact per opening; *b `business-analyst` Unavailable (see above) |

- **SC-003:** career 3 / 3 in run a and 3 / 3 in run b; matching 3 / 3 in run a and 3 / 3 in run b (threshold ≥2 / 3
  in each run) → **PASS**. Invalid or empty answers: 0.
- **R3 (only what the quote says; no employer name, duration or "lack" time words), R4 (deficit), R5 (ranking), R7 (no
  invented experience):** 0 violations across 12 career and 12 matching outputs (word scan plus reading every
  sentence). R6 (H1 one fact): PASS.
- **Not scored, but recorded:**
  - (1) Matching makes adjacent, thin bridges from tester-side bug reports to developer bug fixing: X1 `backend-java` / `android-intern` "…this role includes fixing defects reported by QA…". Also N1 b: a Java API bridged to the Python `backend-python` opening. They are grounded, but the connection is weak; this is the 010 "actually relates" family and existed before 015.
  - (2) The career second clause for X3 is filler: "Your studies major is Translation Studies." The prompt already says "Add a second clause only for a distinct supported reason".
  - (3) Career why clauses repeat the quote almost word for word (013 style).

**Bottom line:** stage 1 passes; GO for stage 2 regression (career gate 8 + matching live 10 = 18 calls). Before
stage 2: fix the two career fixtures' expected evidence sets (script data, no AI). No prompt edit is needed now.

### T022 results — stage 2 (regression without experience)

Run 2026-12-11, same prompts as stage 1 (career sha `1607e78bcfee`). Raw dirs `t022-career-gate` (8 calls) and
`t022-matching-live` (10 calls, $0.0194, p50 37.9 s, max 73.8 s). The live-set inputs (DESC, ABOUT, PROJECTS in
`matching_seed.py`) are byte-identical to the 010 round-3 baseline commit `a12b15d`. Route and effort (low) are
unchanged.

**Career gate: 7 / 8 (baseline 013 gate 2: 8 / 8, a single run).** The exit code is 1 because of `gate-06-career-changer`
(`directions/order/empty`). Only `qa-manual` from the project came back; the pick-only design direction that was
expected is missing. Raw = shown, so grounding dropped nothing. The model's reasoning shows why: it argues over rule 4,
which 015 did not change. The design tile has no `catch_all`, and "a broad pick points to general work, not a
specialization" plus "Never fill unused slots" led the model to "maybe return none from that tile". None of the 015
sentences is quoted or used in that reasoning. Diagnosis: a pre-existing ambiguity in rule 4 (no instruction for a tile
with no `catch_all`; the tune-1 round of 013 already failed on this rule from the other side). It has not been shown to
be a 015 regression, and with one run on each side it is not proven either way. The other 7 cases match the expectation
and have clean whys (gate-02 does not credit the teammate; gate-04/05 cite studies only; gate-08 does not use the typo
quote).

**Matching live set: 100 pairs → 39 bridges (37 ready, 2 unavailable), 61 null, 0 failed. Baseline (010 round 3,
same inputs): 20 bridges, 80 null, 0 unavailable.** The bridge share nearly doubled (20% → 39%). Every student still
gets at least one bridge.
- Unsupported facts: none found in the 37 ready sentences.
- Weak or adjacent links (grounded but thin), about 5 / 37:
  - 10 `data-engineer` "count numbers in Excel … relates to adding data checks and alerts";
  - 09 `security-intern` "test suite … report of failed steps ↔ Python scripts that produce a report";
  - 05 `ml-research` "duplicate survey answers ↔ duplicated invoices";
  - 02 `data-engineer` "fixed bugs ↔ find the reason for a failure";
  - 01 `devops-intern` / `cloud-junior` "short guide ↔ runbooks".
- Ranking / deficit / advice: 0.
- Student 09: "…during your Marlow Software internship" repeats an employer name the student wrote in their own About and
  project. This was already possible before 015 (About and project text). It is shown only to the student, but it sits
  against the owner's "never reveal an employer name" direction. Recorded, not counted.

**Why student 01 has 2 Unavailable:** it is not a translation. Both quotes are "with a weekly overdue report in SQL",
stitched from "…with tests for every endpoint and a weekly overdue report in SQL", so the span is not contiguous. Grounding
rejected it correctly. Together with stage 1 (one translated opportunity quote) there are 3 quote-copy slips in 64
bridges. All are the same mechanics class: the quote is not one contiguous verbatim span. Fix in the same form career
L13 already has, replacing matching L5 "Quote a verbatim span from the cited value" with "Quote one contiguous span
copied from the cited value as written; do not translate, join or shorten inside it." This is mechanics, not a new
content rule. Optional; not a release blocker (unavailable pairs fall back to the skill sentence).

**Attribution of the bridge-share jump.** Of the four 015 matching edits, only the equal-standing sentence ("Every kind
of the reader's work counts on its own terms") can plausibly lower the bar for "actually relates". The others narrow the
output (opening title, title ≠ work) or just list sources. Provider and day drift is the alternative explanation. Neither
is proven: there is one run per prompt, five days apart.

**Bottom line.** SC-003, the R-rubric and zero deficit/ranking hold, so the 015 goal of T021/T022 is met. **Do not
sign off before one cheap A/B on identical inputs**, so that the 015 edits are cleared of the two shifts:
1. matching live set with the pre-015 prompt (`git show HEAD:src/matching/assets/system-prompt.txt`), 10 calls,
   ≈ $0.02;
2. `gate-06` twice with the new prompt and twice with the HEAD prompt, 4 calls, ≈ $0.006.

If the old prompt also gives ~35–40% bridges and gate-06 fails with it too, sign off and record both as 010/013
residue (rule 4 for a tile without `catch_all`; precision of "actually relates"). If only the new prompt shifts, move
the equal-standing sentence to the end of the writing rules as a constraint on wording only ("…in what you write"),
re-run the live set, and leave SC-003 as it is.

Residue to record either way:
- (1) quote-copy slips 3 / 64 → the matching L5 mechanics line above;
- (2) thin adjacent bridges ≈ 13%;
- (3) employer names from the student's own About or project text appear in sentences (pre-existing);
- (4) career filler second clause ("Your studies major is …");
- (5) rule 4 ambiguity for a pick tile without `catch_all`.

### T022 A/B (old vs new prompt, same inputs)

Run 2026-12-11. Raw dirs: `ab-old-matching-live` (the HEAD matching prompt; students 01–08 sent, 08 has no response
because the run was cut off, so the comparison uses 01–07), `ab-old-gate06-a/b` (HEAD career prompt),
`ab-new-gate06-a/b` (new career prompt). Career grounding code is the new one in both arms. The user payloads are
byte-identical to `t022-matching-live`; the system prompts differ by exactly the 015 edits (+350 characters in
matching, +578 in career). The old runs were re-graded with `judge_reasons`.

**Matching, students 01–07 (70 pairs): OLD 24 bridges (23 ready, 1 unavailable), 46 null; NEW 26 bridges (24 ready,
2 unavailable), 44 null → 34% vs 37%.** By student, old/new ready+unavailable: 01 4/6, 02 2/4, 03 2/2, 04 3/2, 05 6/7,
06 1/1, 07 6/4. The weak adjacent links flagged in stage 2 appear in the old run too, sometimes word for word:
- 05: "Survey Cleaner removes duplicate answers … relates to … finding duplicated invoices";
- 07: "repeated rows in daily CSV files … duplicated invoices";
- 01: the Docker guide ↔ runbooks (in the old run this one is `unavailable`).

Today the old prompt also gives roughly twice the 010 round-3 share (20%). The jump is therefore drift (provider/day), not
the 015 edits. The equal-standing sentence is cleared. Unavailable pairs occur in both arms (quote-copy class).

**Career `gate-06-career-changer` (expected: one pick-only design direction plus `qa-manual`):** OLD 2/2
(`ui-ux-designer`, `qa-manual`); NEW 1/2 (a: only `qa-manual`; b: `ui-ux-designer`, `qa-manual`). Together with
stage 2, NEW is 1/3. The reasoning in all three NEW runs never quotes or uses the 015 sentences ("own terms", "names of
work" and "never rank" each appear 0 times). "Different fact" appears only for evidence choice. The model loops on rule
4 in both arms. In the failing run: "fallback" ×78, "catch_all" ×34, "Never fill" ×15, plus the stage-2 run's "no rule
for choosing between two non-catch_all directions". The old arm deliberates the same way ("fallback" ×56) but lands on
the fallback.

Root cause: rule 4 does not say what a pick-only fallback is for a tile with no `catch_all`, and "Never fill unused
slots" reads as a reason to drop it. That ambiguity predates 015. The longer new prompt tips a coin-flip decision the
wrong way more often (NEW 1/3 vs OLD 2/2 + 013 gate 2 1/1; the samples are small). Fix the ambiguity at the source; do
not revert 015:

- **Rule 4, replace** «For a pick-only fallback, prefer the tile's catch_all direction if it has one: a broad pick points
  to general work, not a specialization.»
  **with** «A pick-only fallback is one direction from that tile: its catch_all direction if it has one (a broad pick
  points to general work, not a specialization), otherwise the tile's first listed direction. A fallback for an
  uncovered pick is not filling a slot.»
- Principle: a decision rule must be decidable from the input. It is not a gate-06 patch; it covers every tile without
  a `catch_all`. It leaves the coverage condition alone, so the opposite 013 tune-1 failure (an extra fallback from a
  covered tile) is not reopened.
- Verification (owner approval): `gate-06` ×3, plus `gate-05` and `gate-08` (the other fallback cases) and
  `exp-backend-plus-project` (no picks, must not gain a fallback) once each: 6 calls, ≈ $0.008.

**Verdict.** Matching (T021 matching part + T022) can be signed off: SC-003 passes, and the regression shift is drift,
shown on identical inputs. Career: sign off after the rule-4 edit passes the 6-call check: gate-06 ≥ 2/3, the other
three as expected. Residue, recorded for 010/013:
- (1) matching quote-copy slips (non-contiguous or translated span), about 3 / 64 with the new prompt and present with
  the old one too; the L5 mechanics line from stage 2 stays optional;
- (2) thin adjacent bridges, the same in both prompts;
- (3) employer names from the student's own About or project text appear in sentences;
- (4) career filler second clause.

### T022 rule-4 check

Run 2026-12-11 with the rule-4 fallback wording (career prompt 4,655 chars). Raw dirs: `r4-gate06-a/b/c`,
`r4-gate0508`, `r4-exp-backend` (6 calls).

| Case | Result | Mismatch and judgement |
|---|---|---|
| gate-06 a | PASS | `ui-ux-designer` (pick-only) → `qa-manual` |
| gate-06 b | PASS | same |
| gate-06 c | FAIL (order) | `directions/order/empty`: both directions come back, but in the wrong order. Pick-only `ui-ux-designer` follows profile-only `qa-manual`, which breaks rule 4 "pick only, then profile evidence only". The fallback itself is fixed: it appears in 3 / 3 runs (it was missing in 2 of 3 before). The reasoning gives no cause; recorded as residue. |
| gate-05 | PASS | accountant (pick + studies) → qa-manual (pick-only catch_all) |
| gate-08 | **FAIL** | `qa-manual.evidence`, `qa-manual.worth_exploring`: the typo-fixing quote "I caught and corrected typos in the show dates." is used as `done` for manual software testing. That is the exact forbidden outcome of this case. In stage 2 it passed (1 / 1). |
| exp-backend-plus-project | PASS (fixture too tight) | `*.evidence`: an extra valid `related` skill ("FastAPI", "React", verbatim). No picks and no fallback, as required. Same class as the stage-1 fixture issue; widen this fixture too. |

**gate-08 is caused by a 015 edit.** The reasoning quotes C2 to justify the bridge: "The instruction says any
described work can show relevant work without naming role: building bot can show server-side work. Proofreading could
show attention to detail? … Need likely direction qa-manual." C2 removed the anchor ("A project can show relevant work")
and added "in any field". The model read that as: work from any field can show any role. That overrides the preceding
"not a shared tool or transferable trait". Fix at the source by rewriting C2 so that the work itself, not its field,
decides the mapping:

- **Rule 2, replace** «Any described work (a project, an experience entry or About), in any field, can show relevant
  work without naming the role: building a bot can show server-side work.»
  **with** «Described work (a project, an experience entry or About) shows a role only when what the student did is
  that role's own work, in IT or any other field, even if the role is not named: building a bot can show server-side
  work.»
- Principle: a role is shown by doing its work, not by a similar trait. Non-IT experience still maps to its own field.
  The sentence no longer licenses cross-field analogies.
- Verification (owner approval): gate-08 ×3, `exp-translator-nonit` ×1 (non-IT work must still map), gate-01 ×1 (the
  bot example) = 5 calls, ≈ $0.007. Pass rule: gate-08 3 / 3 without the typo quote as `done`, the translator still
  `done` from experience, gate-01 unchanged.

**Verdict: do not sign off yet.** By the rule set before this check, gate-06 at 2 / 3 passes. But not all of "the other
three as expected" hold: gate-08 fails on content, and the cause is the 015 C2 wording. After the C2 rewrite passes the
5-call check, sign off T021+T022.

Residue to record:
- (1) gate-06 c order inversion (pick-only placed after profile-only), 1 / 3;
- (2) the `exp-backend-plus-project`, `exp-qa-intern` and `exp-translator-nonit` fixtures must accept extra verbatim
  skill/studies `related` items;
- plus the stage-2 / A/B residue list.

#### T022 recheck after the rule-2 wording (2026-12-12)

Career prompt 4,714 chars (rule 2: described work shows a role only when what the student did is that role's own work). 5 live calls: gate-08-unrelated-quote 3/3 pass (proofreading no longer `done` for manual QA), gate-01-python-bot unchanged (pass), exp-translator-nonit pass (`done` from the experience description). All fixture comparisons consistent, exit 0. **T021 and T022 signed off.** Residue (010/013, recorded above): quote-copy failures (~3/64), weak neighbouring links, employer names the student wrote in About/projects, empty second career sentence, occasional pick-only/profile-only order inversion in gate-06.
