# Design QA: 014-non-it-fields

**Date**: 2026-12-10
**Reviewer**: `design-qa` agent on Sonnet. Sol returned HTTP 429; the owner chose Sonnet for this run.
**Verdict**: PASS WITH NOTES. No blockers, and no differences from the approved screens S1–S5.

## Fixes
All of them are minor.

1. **The `filters-loading` skeleton has no e2e test.** Add a case to `frontend/e2e/opportunities.spec.ts`:
   - delay the catalog and the list;
   - the skeleton is visible while they load;
   - after load, the menu shows Format, City, "IT fields" and "Non-IT fields";
   - a deep link `?field=finance` opens "Non-IT fields".

   → Fixed after QA.
2. **The prototype differs from the real page in the loading state.** In the real page the aside shows kit Skeleton
   bars until the catalog arrives. The prototype's loading state passes a catalog, so it shows the menu.

   → Documented in ui-spec §S4.
3. **The aside skeleton has no `aria-hidden`.** The busy state is already announced by the results count and by
   `aria-busy`.

   → Fixed after QA.
4. **The picked-chip e2e screenshot caught the fade-in mid-animation.** This comes from when the screenshot was taken.
   It is not a defect.
5. **After a failed first load, the menu mounts with empty groups.** This is pre-existing behaviour and not a
   regression.

## Post-approval changes
- **Skeleton instead of mounting `FilterMenu` early.** It is consistent with the design system: kit Skeleton inside
  Stack, no spinner, no raw values. `defaultOpen` stays correct.
- **Career, old 0.13.1 response shape.** The direction has no openings section and does not crash. This is covered by
  `career.spec.ts:300`.

## Static checks
| Check | Result |
|---|---|
| `lint:css` | PASS |
| `oxlint` | PASS. Two warnings, both pre-existing, in the 011 prototype. |
| `tsc -b` | PASS |
| Raw hex values or inline styles in the diff | none |
| Kit edits | Only the approved Combobox `group` and `tall` extension. The styleguide and `components.md` were updated. |
| Feature e2e (`opportunities`, `career`, `profiles`, `company-vacancies`, desktop) | 357 passed, 3 skipped, 0 failed (axe included) |

## Visual check
Prototype routes, headless, at 1440 and 390 px.

| Screen | Result |
|---|---|
| S1 onboarding | Matches the approved screen. |
| S2 profile | Matches. Long labels wrap and are not cut. |
| S3 vacancy Field | Matches. The full label "Sales and Business Development" shows. |
| S4 filters | Matches the approved screen. The only difference is the chip fade-in (fix 4). |
| S5 career | Pixel-identical. The link wording follows §S5. |

Screenshots are in `design/qa/`.
