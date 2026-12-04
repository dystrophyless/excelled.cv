# Design QA report: 008-profile-analysis

**Date**: 2026-11-30 · **Reviewer**: design-qa (Sonnet 5.5; Sol was out of quota, owner's choice) · **Verdict: PASS WITH NOTES**

No design drift and no blocking defect.

## Findings

1. **E2E flaky under load (not a design defect).** In a 4-worker run of `profile-analysis`, `skills` and `profiles`, four
   mobile tests failed: "Undo belongs to its analysis" (`frontend/e2e/profile-analysis.spec.ts:486`, after 8.2 s), "a full
   list shows the normal Skills message" (`:543`), "a result page is a single column of the right shape" (`:684`), "limit
   with an analysis" (`:790`); the last three at 0 ms, likely a worker restart. Re-run of those four: 8/8 passed. The
   project's own run with `--workers=2` (one file at a time) passed 144/144 for `profile-analysis.spec.ts`. Suggested
   hardening: replace any fixed delay in `:486` with an explicit visibility wait.
2. No other fix needed.

## Static checks

| Item | Result | Evidence |
|---|---|---|
| `npm run build` | PASS | built in 1.71 s; only the existing chunk-size warning |
| `npm run lint:css`, `npm run lint` | PASS | no output |
| Raw values in `frontend/src/features/profile-analysis` | PASS | none in `.tsx`; in `views/analysis.module.css` only 1 px borders, the 168 px name column (`:58`), a 72 px min-height (`:179`), breakpoints |
| Kit edits | PASS | `git diff --stat main -- frontend/src/components/ui` empty |
| New components outside the kit | PASS | only `views/{ProfileAnalysisView,AnalysisLink,parts}.tsx` and the CSS module, as ui-spec §3 |
| One primary button per view | PASS | Update analysis / Try again / Edit profile; "Profile analysis" is secondary |
| Axe in e2e | PASS | no violation reported |

## Visual comparison (captures in `design/qa/`, from the e2e mocks)

| Screen | Result | Evidence |
|---|---|---|
| S1 desktop, Profile changed | PASS | `qa/profile-changed.1440x900.png` vs `screens/…profile_state_changed.desktop.png` |
| S1 mobile | PASS | `qa/profile-changed.390x844.png` |
| S2 out of date, desktop | PASS — layout, copy, spacing match | `qa/out-of-date.1440x900.png` vs `screens/…analysis_state_out-of-date.desktop.png` |
| S2 out of date, mobile | PASS | `qa/out-of-date.390x844.png` |
| S2 failed with analysis, mobile | PASS — matches the tray table | `qa/failed-with-analysis.390x844.png` |
| Skills from a step with the 007 aside density | PASS | `qa/step-skills-top.390x844.png` |

Other captures in `design/qa/` were not compared individually.

## Accepted differences

1. Mock data: the e2e My profile has no About, projects or contacts; the prototype profile is complete.
2. The out-of-date mock shows Docker as an open step; the prototype shows the loop state "Docker added to Skills".
3. The approved screenshots include the prototype's state switcher; the app has none (correct).

---

## Revision 15 — readable templates (2026-12-04)

**Reviewer**: design-qa (Sol) · **Scope**: `TemplateBlock`, states `template`, `template-legacy`, `template-mapped`,
`template-runs` · **Verdict: PASS WITH NOTES**

All nine approved `template_*` screenshots match the live inset at 1440×900 and 390×844 (after scroll alignment),
including the keyboard focus outline.

**Fix (non-blocking):** at 320 px the default hint "Hover or tap to see an example" wraps to a second header row while
the revealed "example" pill fits beside "Template:", so a tap moves the sentence up 18 px; S2 §5b says only the sentence
reflows. Reserve one note slot sized by the longer label (stack both in one grid area, switch visibility) —
`frontend/src/features/profile-analysis/views/parts.tsx:227–231`, `views/analysis.module.css:513–534`. Evidence:
`design/qa/rev15/template_8-narrow-default.mobile-320.png`, `design/qa/rev15/template_8-narrow-revealed.mobile-320.png`.

| Checklist item | Result | Notes |
|---|---|---|
| 1. Archetype and hierarchy | Pass | S2 Detail (own profile) structure kept; template in the same step-card inset |
| 2. Kit composition | Pass | `TemplateBlock` is the approved read-only inset; no `components/ui` changes |
| 3. Tokens and contrast | Pass | No raw colors; helper 2.84:1 (documented quiet-text exception), chip text 4.74:1, revealed 17.93:1 |
| 4. Copy and typography | Pass | Labels match §5b; profile values regular, illustrations italic |
| 5. Scoped states | Pass | Legacy text plain; rewrite wins in `template-mapped`; Run B replaces and closes the previous template |
| 6. Responsive layout | Pass with note | No overflow at 1440/1024/390; header jump at 320 (fix above) |
| 7. Actions | Pass | Read-only; Edit/Hide reachable on mobile |
| 8. Accessibility and input | Pass | Hover, focus, tap, tap-away, sr text, reduced motion; axe clean (color-contrast per policy) |
| 9. Screenshot fidelity | Pass | Nine crops match; supplemental captures in `design/qa/rev15/` |

Checks: build, lint, lint:css pass; Playwright "templates with blanks (revision 15)": 21 passed, 7 intentional skips.
