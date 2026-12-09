# Design QA: 013 Career recommendations (round 1, 2026-12-09)

**FAIL.** The core screens match the approved layouts. Four problems stop it: failure announcements are wrong, a reachable state has two primary actions, the related-evidence ring does not match the approved image, and the account-switch e2e test fails in its setup.

## Fixes

1. **Run outcomes are announced wrongly.** `CareerView.tsx:59–69`:
   - after a first run fails and the page returns to S1, the live region still says "Getting your directions.";
   - when an update on S2 ends unavailable, the page announces "Directions ready." and focuses the heading.

   Handle each terminal outcome once per run. Announce readiness and move focus only on success.
2. **Two primary actions on an out-of-date empty result.** `CareerView.tsx:97–124` shows both Update and Change answers as primary. Make Change answers secondary while the status tray offers Update or Try again. Evidence: `design/qa/live/stale-empty.desktop.png`.
3. **The related ring is heavier than approved.** The cause is `strokeWidth 2.25` at `parts.tsx:19–23`, with the glyph at `icons.tsx:23–24`. Restore a ring of about 10 px outside diameter with a 1 px stroke, and verify it against the approved PNG at DPR 1. Evidence: `design/qa/markers-comparison.png`.
4. **The mobile cap hint and the nudge button width.** The ui-spec text asks for a visible "Uncheck one to swap" line and full-width nudge buttons. The approved PNGs show neither, and the shipped UI matches the PNGs. Resolution: the approved images win, and the ui-spec text was corrected.
5. **The account-switch e2e test** (`career.spec.ts:374–391`) mocks `/me` as signed in before the sign-in form loads, so the form is never shown. Keep `/me` signed out until the token POST succeeds.

## Checklist

| Item | Result |
|---|---|
| Archetype and structure | Pass |
| Kit, layout and domain components | Pass |
| Tokens and static gates | Pass with note: lint warning at `CareerView.tsx:67` |
| Copy | Pass with notes |
| Reachable states and skeleton | Pass with an issue (fix 1) |
| Responsive layout | Pass with notes |
| One primary action | Fail (fix 2) |
| Accessibility and keyboard | Fail (fix 1). Axe found no violations |
| Screenshot parity | Fail on the ring. The heart matches pixel for pixel |

## Evidence

- `design/qa/live/`: 60 screenshots of the real route.
- `design/qa/parity/`: 70 screenshots of the prototype on the same data as the approved images.
- Career e2e: 50 passed, 1 failed (the account-switch setup).

## Round 2 (narrow re-check): PASS

- **Announcements**:
  - a failed first run says "Couldn't get your directions.";
  - a failed update says "Update failed.";
  - an unavailable update says "Updating isn't available right now.".

  Focus is not moved in any of these cases.
- **Out-of-date empty result**: Update is the only primary action.
- **Related ring**: at DPR 1 it matches the approved PNG pixel for pixel (0 pixels differ, down from 56). See `design/qa/markers-comparison-recheck.png`.
- **Mobile cap hint and nudge width**: resolved in favour of the approved images. The ui-spec text was corrected.
