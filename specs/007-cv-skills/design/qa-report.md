# Design QA: 007-cv-skills

Date: 2026-11-29 · Agent: design-qa (Sonnet 5.5) · Screens: S1, S2 (+ S2a/S2b), S3

**Verdict: PASS WITH NOTES.** The build has no blocking drift from the approved design.

## Findings

1. **Low: the skills loading skeleton uses a different column split from the loaded page.**
   - Loading: main about 728 px wide, aside about 360 px. Loaded: main about 668 px, aside 420 px. The columns jump when the data
     arrives.
   - Cause: `frontend/src/features/skills/views/SkillsView.tsx:260` renders `<TwoColumn aside={...}>` without `asideWidth={420}`
     and `sticky`. The loaded layout at line 299 uses `<TwoColumn sticky asideWidth={420} …/>`.
   - Fix: give the loading layout the same widths. The approved loading screenshot has the same 360 split, so the build matches
     the approval, but ui-spec §2 asks for a 420 aside and "nothing jumps".
2. **Note: the ui-spec is out of date on two points.**
   - The comment at `SkillsView.tsx:19-20` still says "TwoColumn end 360".
   - ui-spec §3 still describes the optional `skills` prop with the "Coming soon: Skills" fallback, which was removed in T018.
3. **Note: the `onQuery` / `optionsLoading` field change (added after approval) looks right on screen.**
   - Typing "k" opens a floating list of known skills plus "Add “k” as your own skill".
   - Nothing moves (`qa/skills_dirty-open.desktop.png`).
4. **Note: the S3 copy after a refused DOCX was not captured.** It is covered by `cv.spec.ts`. Look at it by eye on `/app/profile`.
5. **Note: full-page mobile captures distort sticky elements** (header, save bar). This comes from the screenshot method, not the
   product.

## Static checks

| Check | Result |
|---|---|
| build, oxlint, stylelint | PASS |
| Raw values in features/skills, profiles, cv | PASS (only the 1023.98px media queries) |
| Kit untouched (`frontend/src/components/ui`) | PASS |
| "Coming soon" fallback removed | PASS |
| One primary button per view | PASS |
| e2e skills + profiles + cv (axe included) | 436 passed, 10 skipped, 0 failed |

## Visual comparison (1440 and 390, `design/qa/`)

| Screen / state | Result |
|---|---|
| S2 suggestions, dirty, dirty-open, running-late, limit, load-error, session-ended, skills-30-long | Match the approved screens |
| S2 loading | Skeletons match the content's shape; column widths differ (finding 1) |
| S2 other states | Captured, not individually compared |
| S1 profile (waiting, loading, empty, no CV) | Match. Differences come only from sparser mock profile data |
| S3 | "PDF only, up to 5 MB." hint present |
