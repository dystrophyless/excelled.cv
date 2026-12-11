# Design QA: 015-work-experience

Date: 2026-12-12. Reviewer: design-qa (Opus 5.5 medium; Sol unavailable, owner approved the substitution).

**Verdict: PASS WITH NOTES.** S1, S2, S4, S5 pass; S3 fails at 390 px only. All 18 implemented desktop states match the
approved screenshots pixel for pixel (apart from the dev StateSwitcher overlay).

## Findings

1. **High — S3 mobile readiness buttons not full width (also 008's "Add skills").** At 390 px the buttons are
   right-aligned and content-width. Cause: desktop `justify-content: flex-end`
   (`frontend/src/features/profile-analysis/views/analysis.module.css:324`) still applies after the phone rule switches
   `.reqActions` to grid. Fix: `justify-content: stretch` in the 639.98px media query (`analysis.module.css:335-338`).
2. **Medium — no @mobile e2e guards finding 1.** Add a 390 px check in `frontend/e2e/profile-analysis.spec.ts`
   (incomplete-both: each requirement button as wide as its row content).
3. **Low — Organisation hint missing.** Approved `screens/edit-adding.desktop.png` shows "Your own name is fine for
   freelance" under an empty Organisation field; not in code or ui-spec §S2. Decision: follow the approved screenshot —
   add the hint (`frontend/src/features/profiles/views/parts.tsx:405`) and to the ui-spec copy table.
4. **Low — ui-spec §S1 text vs approved mobile screenshot (period position).** Implementation matches the approved
   screenshot; correct the ui-spec text.
5. **Low — raw layout value** `minmax(260px, 1fr)` (`frontend/src/features/profiles/views/profiles.module.css:571`);
   use `<Grid min={260}>` in `ExperienceRows`.

## Per screen

| Screen | Result |
|---|---|
| S1 My profile (default, empty, one-entry, long-text) | PASS |
| S2 Edit (default, empty, adding, limit, validation, conflict, long-text) | PASS (note 3) |
| S3 Analysis (result, incomplete, incomplete-both) | FAIL at 390 (note 1); desktop and 1024 PASS. Approved mobile references for incomplete states are blank images; checked against the spec |
| S4 Career (result) | PASS |
| S5 Candidate (default, minimal) / Applicant (default) | PASS |

## Checklist

Archetype, kit only (no changes in `components/ui`), tokens (lint:css clean; note 5), copy (note 3), states reachable,
widths 1440/1024/390 without horizontal scroll (FAIL note 1), one primary per view, a11y (e2e with axe: 423 passed,
4 skipped by design), matches approved screenshots (notes 3, 4), `npm run build` OK, `npm run lint` only 2 old
warnings in `prototypes/011-candidate-matching.tsx`.

Screenshots: `specs/015-work-experience/design/qa/` (36 prototype snapshots, 3 at 1024 px, 2 comparison crops).

## Code review finding handled with the same UI fix round

`frontend/src/features/profiles/edit.ts:93-95` + `StudentProfileEditPage.tsx:70,77-83`: after a 409 the form adopts the
conflict profile (`experiencesLoaded: true`) while keeping typed values with `experiences: []` when the first GET had
no `experiences` key (tab opened against 0.14.1) — a second Save would delete every stored entry. Fix: "not loaded"
stays sticky across a conflict.
