# Design QA — 010 Opportunity matching (2026-12-06, design-qa / Sol)

**Verdict: FAIL.** The normal-data layouts match round 7 B + 7a. Valid long values break the Matches layout, and the
mobile breakdown shortcut does not move keyboard focus to the breakdown.

## Fixes, in priority order

1. **S1 desktop: keep long vacancy titles inside the white card.** At 1024 px a valid 120-character unbroken title
   widened the document to 3013 px and pushed the hero percent off-screen. Let the title/facts flex child shrink
   (`min-inline-size: 0`) and wrap unbroken titles (`overflow-wrap: anywhere`); keep the percent non-shrinking.
   `frontend/src/features/matches/views/matches.module.css:145–159`; add a regression test at 1024.
   Evidence: `design/qa/s1-long-title-1024.png`.
2. **S1 desktop and mobile: constrain long skill chips.** One valid 40-character skill grew the document to 1164 px at
   1024; at 390 the modal body scrolled sideways (569 px scroll width vs 342 px). Use a shrinkable grid track
   (`minmax(0, 1fr)`), limit the chip to the line width and let its label wrap; check matched and missing chips.
   `matches.module.css:227–249,321–329`. Evidence: `design/qa/s1-long-skill-1024.png`, `design/qa/s1-long-skill-390.png`.
   Both lengths are allowed by `src/vacancies/schemas.py:11,59`.
3. **S3 mobile: "See match breakdown" must be a keyboard-accessible jump and respect reduced motion.** At 390 Enter
   scrolled toward the tray, but focus stayed on the trigger and the next Tab went to Copy link. Smooth scrolling is
   requested even under reduced motion. Use an in-page kit link or focus the labelled destination (`tabIndex={-1}`),
   and drop the animation under reduced motion. `frontend/src/features/opportunities/views/OpportunityDetailsView.tsx:168,202–205,257–263`.
   Context: `design/qa/s3-default-390.png`.
4. **S2 minor drift: separator in the scored card footer.** Shows "73% match [calendar] Apply by …" instead of
   "73% match · Apply by …". Add a muted decorative dot only when both score and deadline are present; keep the deadline
   icon and closing-soon treatment. `frontend/src/components/domain/cards.tsx:109–120`. Evidence: `design/qa/s2-list-390.png`.

## Checklist

| Item | Result | Notes |
|---|---|---|
| 1. Archetypes | Pass | Split (400 px index, 24 px gap, sticky pane ≥1024; list/dialog below), Browse and Detail as specified. |
| 2. Components | Pass with note | Kit components throughout; only the approved Modal change in `components/ui`. Prefer a kit link for fix 3. |
| 3. Tokens and build | Pass | build, lint:css, lint pass (Vite chunk-size warning); no raw colours or inline styles. |
| 4. Copy | Pass with note | Footer separator (fix 4). No "New matches ready". |
| 5. State coverage | Pass | S1 ready, pending → AI, loading, no skills, no matches, error, narrow dialog; S2 and S3 states. |
| 6. Responsive and primary action | Fail | Normal data fine at 1440/1024/390; long title/skill break containment (fixes 1–2). |
| 7. Primary action hierarchy | Pass | One graphite primary; retry secondary. |
| 8. Accessibility and keyboard | Fail | 39 passed, 17 inapplicable skips; axe clean; S3 jump issue (fix 3). |
| 9. Screenshot fidelity | Fail on edge data | Matches round 7 B on normal data; differences from older r5-b_* are intended revisions. |

Screenshots: 55 PNGs in `design/qa/`. Environment: production build on 127.0.0.1:5190, API proxy off, Playwright mocks,
headless, one worker; no live app or database.

## Recheck 1 (2026-12-06) — FAIL

All four original findings fixed (long title, long chips, S3 focus jump and reduced motion, S2 footer dot); the same
overflow class was also fixed in the index row, dialog header, S2 card, S3 header, section titles and company row.
Shared kit/domain CSS changes caused no visible regression on the styleguide templates, profile or employer pages.
Remaining:

1. **S1 + S3: a long skill name inside the reason sentence overflows** (S1 1047 px at 1024, modal 637/342 px at 390;
   S3 1468/1180/564 px). The R9 skill sentence interpolates skill names (`src/matching/skill_sentence.py:23–32`). Wrap
   reason text (`overflow-wrap: anywhere`) and make its tracks shrinkable; test with the long skill in the sentence.
   Evidence: `design/qa/recheck/s1-long-reason-390.png`, `design/qa/recheck/s3-long-reason-390.png`.
2. **S3 mobile: the jump puts a tall tray's top behind the sticky header** (tray at y=0, header to y=61). Add a mobile
   `scroll-margin-block-start` from `--header-height` plus a spacing token; test that the tray top clears the header.
   Evidence: `design/qa/recheck/s3-dense-jump-390.png`.

Focused Playwright: 52 passed, 20 inapplicable skips. 87 screenshots in `design/qa/recheck/`.

## Recheck 2 (2026-12-06) — FAIL

Recheck 1 findings fixed (long skill inside reason copy; dense breakdown jump lands at y=76 below the 61 px header).
Shared CSS: no visible regression on templates, profile or employer pages. Remaining, on other valid employer data:

1. **S2/S3: an unbroken 60-character duration overflows FactList** (S2 1160/832 px at 1024/390; S3 1797/1509/809 px),
   and at 390 the duration icon shrinks away. `components/domain/cards.tsx:34–43`, `domain.module.css:188–215`.
   Evidence: `design/qa/recheck-2/s2-freetext-duration-390.png`, `design/qa/recheck-2/s3-freetext-duration-390.png`.
2. **S3: unbroken tokens in the job or company description, and a long company website URL, overflow**
   (up to 1884 px). `opportunities.module.css:40–50,126–129`, `OpportunityDetailsView.tsx:280–305`.
   Evidence: `design/qa/recheck-2/s3-freetext-{job,company,website}-390.png`.

Focused Playwright: 58 passed, 22 inapplicable skips. 102 screenshots in `design/qa/recheck-2/`.

## Recheck 3 (2026-12-06) — PASS

Recheck 2 findings resolved: a 60-character duration wraps and its icon stays; long job and company prose and a long
website URL stay contained at 1440/1024/390; the link keeps its target. A combined S1 probe (120-character title, long
company, 20 long skills, a reason naming six skills) kept the 390 dialog at 342/342 px with Close and Open opportunity
in view. Shared styling and the global `svg[focusable="false"] { flex: none; }` rule caused no visible change on
templates, profile, employer pages, landing, sign-in or sign-up at 1440 and 390. Build, lint, lint:css and
`git diff --check` pass; focused Playwright 67 passed, 25 inapplicable skips; axe clean on checked states. Normal-data
S1 captures are pixel-identical to the first QA pass. Evidence: `design/qa/recheck-3/`.
