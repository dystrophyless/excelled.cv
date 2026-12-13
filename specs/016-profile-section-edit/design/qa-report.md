# Design QA: 016 Edit the profile by section

## Round 1 (2026-12-13): FAIL

Implemented routes, mocked API, Chromium headless, 1440 x 900 and 390 x 844.

| # | Severity | Screen | Finding | Decision |
|---|---|---|---|---|
| 1 | High | S6 `gone`, 390 (S4 `gone`: unequal buttons) | Long button labels widen the form: document 399 px at a 390 px viewport, Save ends at 399 px, the card at 374 px. S4: columns 139.6 / 165.7 px. | Fix: equal shrinking columns, labels wrap. `views/edit-sections.module.css`, `views/edit-parts.tsx` |
| 2 | Medium | S2 Languages, ten rows, 390 | 2112 px = 2.50 screens. | No change: the layout equals the approved frame, and SC-002 covers neither Languages nor phones. |
| 3 | Medium | S1 `no-analysis` | The header always has the Profile analysis action on the real page. | No change: every student has the entry point. ui-spec now says it is a state of the View only. |
| 4 | Low | S4 / S6 `loading`, `error` | Back link says "Profile" and becomes the list after loading. | Fix: the list in every phase of an existing entry. `ProfileEntryPage.tsx` |
| 5 | Low | S4 / S6 Remove | 56 px below the card, ui-spec said 24 px. | No change: equals the approved frame. ui-spec corrected. |

### Height of each page / viewport

Profile with 10 projects, 10 work experience entries and 10 languages.

| Editor | 1440 x 900 | 390 x 844 |
|---|---:|---:|
| About you | 1.00 | 1.00 |
| Studies | 1.00 | 1.00 |
| Looking for (three fields) | 1.00 | 1.00 |
| Languages (10) | 1.31 | 2.50 |
| Contacts | 1.00 | 1.00 |
| Edit project (also with 1,500 characters) | 1.00 | 1.00 |
| New project | 1.00 | 1.00 |
| Edit work experience (also with 1,500 characters) | 1.02 | 1.28 |
| New work experience | 1.00 | 1.17 |

**SC-002: PASS** (About you, Studies, Contacts and one project entry at 1440 x 900).

### Passed

- S1: placement of Edit, 24 px title gap, no general Edit button, invitations without a second Edit.
- S2-S6 in all states of the ui-spec at both widths, except the findings above.
- Cancel and Save directly after the fields, nothing sticky or fixed. Focus on arrival is clear of the header.
- "Open profile" in Profile Analysis (section 4a).
- Build, stylelint, oxlint; axe in the feature tests. `components/ui` unchanged.

### Not checked

Real backend, Safari and Firefox, a physical device, a screen reader.

## Round 2 (2026-12-13): PASS

Only the changed parts were checked, at 320, 390 and 1440.

- S4 / S6 `gone`: no sideways scroll; both buttons inside the card and equal (390: 150 x 40; 320: 115 x 40, work experience 115 x 44).
- The ordinary Cancel / Save row of all nine forms is where the approved frames have it, at 390 and 1440.
- `conflict` in all five sections and both entry forms: no sideways scroll at 390 and 320.
- Back link of an existing entry names its list in `loading` and `error`, `back` kept.
- `gone` from fresh data replaces an open `conflict`; the typed text stays and Save as new sends a POST.

Non-blocking remarks: one test read the requests too early, and one 40 px literal in the CSS; both sent to fix.
