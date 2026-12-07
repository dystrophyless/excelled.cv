# Design QA 011 — FAIL (round 1, 2026-12-08)

Main screens match the approved templates; vacancy page order Applicants → Candidates → About this vacancy holds.
Screenshots: `design/qa/` (80 PNG: 76 states at 1440×900 and 390×844 + 4 pagination footers).

## Findings

| Severity | Finding | Fix |
|---|---|---|
| High | S4/S6: after Esc on the notice (nothing saved, `visibility_notice: true`) the profile panel says "Visible to employers" and that the profile and contacts are seen, though the server does not list the student yet (`src/candidates/repository.py:69`). Approved S6 background shows the private state (`design/screens/notice_default.desktop.png` vs `design/qa/notice_default.desktop.png`). | `features/profiles/StudentProfilePage.tsx:63–75`, `views/StudentProfileView.tsx:107–113`: while `visibilityNotice` is set, show the private state as in S6; after OK → Visible, after Hide → Hidden. Regression test for the status after Esc/X. |
| Medium | S2: Download CV is 32 px high at 390 (checklist: mobile primary ≥ 40 px). | `features/candidates/views/CandidateView.tsx:128–130`, `candidates.module.css:190–197`: keep `sm` on desktop, kit `md` (or ≥ 40 px target) in the mobile layout; do not change the global Button. |
| Medium | S2: the Contacts jump link shows on the phone; ui-spec.md:104–105 says "no mobile jump link" (the approved PNG shows it). | `CandidateView.tsx:113–117, 170–190`, `candidates.module.css:212–223`: remove the link from the mobile layout and Tab order, keep the Contacts section. |
| Low | S4 loading shows "Only you can see your profile for now" before the status is known (`design/qa/profile_loading.mobile.png`). | `StudentProfileView.tsx:107–113`: neutral skeleton for the panel heading while loading. |
| Low | S1: a failed Show more moves focus to BODY (no trap; Tab reaches Try again). | `features/candidates/views/CandidatesView.tsx:111–121`: keep the same button node Show more → Try again, or focus Try again only if the action had focus; keep `role=alert`. |

## Checklist

| Item | Result |
|---|---|
| 1. Archetypes | PASS |
| 2. Components (no kit changes) | PASS |
| 3. Tokens, build, lint, lint:css | PASS (2 React Compiler warnings in the prototype file only) |
| 4. Copy | FAIL (findings 1, 4) |
| 5. States (38 states shot through real routes + mocked API) | PASS |
| 6. Responsive and touch | FAIL (findings 2, 3); no horizontal overflow at 1440/1024/390 |
| 7. Primary / reversibility | PASS |
| 8. Axe and keyboard | FAIL on focus (finding 5); 168 passed, 62 skipped, 0 failed, axe clean |
| 9. Compare with approved PNG | FAIL (S6 background status, S4 loading heading, Contacts link) |

---

# Design QA 011 — FAIL, round 2 (2026-12-08)

All five round-1 findings fixed (checked live; screenshots in `design/qa/` overwritten). Checklist items 1–7 and 9
PASS; candidates + `011 visibility` e2e 63 passed, axe clean.

New finding (Medium) — S1 focus restore after paging is too eager:
- Show more → Enter → slow 500; the user Shift+Tabs to row 20 before the answer; on the answer focus jumps to Try again.
- Try again succeeds on the last page: the button disappears and focus falls to BODY.

Fix: `frontend/src/features/candidates/views/CandidatesView.tsx:42–53,125–134` — move focus only if the button still
had focus at the moment of the swap (or keep one button node for Show more / Try again); when the last page removes the
button and it had focus, focus the first added row. Two e2e near `frontend/e2e/candidates.spec.ts:57–73`.

---

# Design QA 011 — PASS, round 3 (2026-12-08)

S1 paging focus fixed (`CandidatesView.tsx:42–61,133–142`): (a) focus stays where the user moved it; (b) after the last
page focus goes to the first added row, Back restores rows and focus. 22 S1 tests passed; axe clean at 1440/390;
build, lint, lint:css exit 0. 28 S1 PNGs refreshed. No new findings.
