# Design QA — 012 Applications, approved revision 2a

**Date**: 2026-12-08 · **Agent**: design-qa · **Verdict: FAIL** — fix the mobile Apply blocker and recheck the interview form before sign-off. Layouts S1–S8 match the approved archetypes; failures are responsive behaviour and keyboard/form handling.

## Fixes

1. **P1 — S2: Apply and application status independent of match data on mobile.** An accepting vacancy with no skills and no match score has no reachable Apply at 390 px; paused / applied / rejected show no status there. A scored accepting vacancy shows two Apply buttons at 390 px. `frontend/src/features/opportunities/views/OpportunityDetailsView.tsx:167–185, 223–239, 333–337`: one mobile Apply in the StickyBar (percent optional), in-tray Apply desktop-only, status/availability shown without the match tray. Add 390 px coverage (accepting, paused, applied, rejected without skills; exactly one Apply when scored).
2. **P2 — S7: time field keyboard.** `applicants/views/InterviewDialog.tsx:73–85` requests a numeric keyboard but `applicants/model.ts:84–89` requires `:`. Use the text keyboard or insert the colon as digits are typed; keep paste.
3. **P2 — S3/S4/S6/S7: focus return on dialog close.** Escape lands focus on `<body>` (Apply, Your application, Withdraw, Invite to interview). Use the restore-focus pattern of `company-vacancies/focus.ts:16–45` (or a shared one) in `applications/ApplyFlow.tsx:83–91, 160–164`, `applications/views/ApplicationsView.tsx:104–106, 116–146`, `applicants/views/ApplicantView.tsx:115–119, 242–269`; restore to the opener, or the tray heading / next row when it is gone.
4. **P2 — S7: date minimum in the viewer's calendar.** `applicants/ApplicantPage.tsx:100` uses `todayKz()`; use the viewer's local date for DateField `min` and validation. Add a cross-midnight timezone test.
5. **P2 — S7: server errors scoped to the dialog session.** A refused edit's error reappears on a fresh reopen (`ApplicantPage.tsx:44–47, 68–77, 98–100`, `ApplicantView.tsx:257–269`). Clear on cancel/reopen; editing note/place must not clear a time error (`InterviewDialog.tsx:30–36`).
6. **P2 — touch targets.** At 390 px Send application / Send invitation are 32 px high (min 40). Kit medium size on mobile for primary/confirm actions: `applications/views/ApplyModal.tsx:58–63`, `applicants/views/InterviewDialog.tsx:64–67`, `applications/views/ApplicationsView.tsx:125–134`, `applicants/views/ApplicantView.tsx:249–251`, `company-vacancies/views/parts.tsx:268–271`.
7. **P2 — interview validation focus.** `InterviewDialog.tsx:38–44, 70–96`: focus the first invalid control, top error summary for several errors (`design-system/patterns.md:19–22`); on a server past-time error focus Time.
8. **P3 — S5 copy.** `applicants/model.ts:94–99` says "No applicants" for a closed vacancy; S5 says "No applicants yet" for all statuses (keep the closed description).

## Checklist

| Item | Result |
|---|---|
| 1. Archetype and structure | Pass |
| 2. Kit and components | Pass (no kit changes) |
| 3. Tokens and static gates | Pass (build, lint, lint:css) |
| 4. Copy and states | Pass with notes (#8) |
| 5. State reachability | Fail (#1, #5) |
| 6. Responsive and touch | Fail (#1, #2, #6) |
| 7. Primary and destructive actions | Mixed (#1 duplicate Apply) |
| 8. Accessibility and keyboard | Fail (#3, #7); axe passed |
| 9. Screenshot fidelity | Pass with notes |

## Evidence

Screenshots under `design/qa/` (e.g. `details-no-skills-default.390.png`, `details-scored-ready.390.png`, `applicant-edit-refused.390.png`, `interview-local-date.390.png`, `interview-empty-validation.390.png`) vs approved `design/screens/details--default.mobile.png`, `details--applied-paused.mobile.png`. 16 selected Playwright tests passed. Note: one vacancy-page test lets unmatched Applicants/Candidates requests fall through to the proxy (connection refused).
