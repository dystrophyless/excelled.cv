# UI spec: CV Skills

**Feature**: `007-cv-skills` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-11-28)
**Designer**: ui-designer (S2 rounds 7 and 8 by design-architect) · **Prototype**: `/prototypes/007-cv-skills/profile` · `/prototypes/007-cv-skills/skills`

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference template | User stories |
|---|---|---|---|---|---|---|
| S1 | Skills section on My profile (changes 003 S2) | `/app/profile` | Student / StudentLayout | Detail (own profile) | `/styleguide/templates/profile` | US3 |
| S2 | Skills: find, review, edit | `/app/profile/skills` | Student / StudentLayout | Detail (own profile) structure | `/styleguide/templates/profile` | US1, US2, US3 |
| S2a | Leave / discard with unsaved changes | dialog on S2 | Student | Modal | — | US2 |
| S2b | Dismiss suggestions | dialog on S2 | Student | Modal | — | US2 |
| S3 | CV block, PDF only (changes 006 S1) | `/app/profile` | Student | Detail (own profile) | `/styleguide/templates/profile` | FR-024 |

## 2. Screen details

### S1 — Skills section on My profile

**Goal**: show the confirmed skills on the profile, and lead to the Skills page when there are none or when suggestions wait.

**Layout**: the approved two-column profile is unchanged. One new `Section` "Skills" in the profile card between Education and
Projects. In the owner panel the "Coming soon: Skills" row is removed (with its divider); nothing else moves.
```
Card (profile) …Education
  Section "Skills"                  actions: ghost sm "Edit skills" (only when there are skills)
    chips: SkillChip (neutral), wrapping, same chip as vacancy skills
    [Alert info "12 skills found in your CV" + secondary sm "Review skills"]   when suggestions wait
    [empty prompt + secondary sm "Add skills"]                                  when nothing at all
…Projects
```
Why here: skills are a fact on the profile, so they belong in the card (the CV, a private file, stays in the panel). Suggestions
are never chips in the card: only a pointer, so nothing looks saved before it is. One nudge at most (patterns §15).

**Copy** (exact):
| Element | Text |
|---|---|
| Section title / action | Skills / Edit skills |
| Empty, with a CV | Add the skills you'd be happy to use at work. Type them yourself, or let Novio suggest some from your CV. |
| Empty, no CV | Add the skills you'd be happy to use at work. There are no levels, just yes or no. |
| Empty action | Add skills |
| Waiting | title "12 skills found in your CV" (1 skill / n skills) · "They aren't on your profile until you review and save them." · [Review skills] |
| Load error | title "Couldn't load your skills" · "Check your connection and try again." · [Try again] |

**States** (`/prototypes/007-cv-skills/profile?state=`):
| State | What the user sees | Real page trigger |
|---|---|---|
| skills (default) | 6 chips | skills loaded |
| loading | 6 pill skeletons; the rest of the page real | skills query pending |
| load-error | inline Alert + Try again; never says "no skills" | skills query failed |
| none | empty prompt (with CV) | `skills: []`, `cv` set |
| none-no-cv | empty prompt (no CV) | `skills: []`, `cv: null` |
| few | 3 chips | — |
| thirty | 30 chips | — |
| long-names | names up to 40 characters, Cyrillic, wrapping | — |
| waiting | chips + info Alert | `suggestions.length > 0` |
| waiting-none | only the info Alert | no skills, suggestions wait |
| cv-pdf-only / cv-docx-refused | S3, see below | — |

**Interactions**: Edit skills / Add skills / Review skills → S2. Try again re-runs the query.
**Responsive**: chips wrap; the Alert action wraps under the text below 640. The owner panel follows the card as before.
**Test hooks**: `profile-skills-section`, `profile-skills` (the list), `profile-skills-loading`, `profile-skills-error`,
`profile-skills-waiting`, `profile-skills-empty`; roles `Review skills`, `Edit skills`, `Add skills`, `Try again`.

### S2 — Skills: find, review, edit

**Goal**: let the student build the list of skills on the profile: type skills, find some in the CV and choose the right ones, then save once.

**Archetype**: Detail (own profile) structure, as the approved profile page: `TwoColumn` (sticky aside 420), `PageHeader` with a back link. No new archetype.

**Layout** (Container `page` 1120).
```
PageHeader: eyebrow BackLink "My profile" · h1 "Skills"
PageBody  (gap 16, bottom padding 16)
  TwoColumn sticky, aside 420      (one column below 1024: the list first, then the CV panel)
    main:  Card (lg padding), height = --skills-h on desktop; on a phone it grows with its chips
             h2 "Your skills"
             [Alert: changed elsewhere (warning) / save failed (error), dismissible]
             field  Combobox "Add a skill" + one hint line (its list floats over the card)
             head   "6 of 100 skills" ............ dot "Not saved yet" (only while something is unsaved)
             chips  whole rows; scrolls inside on desktop when 30 long names do not fit; or the empty text
    aside: Tray "From your CV"  height = --skills-h (400 to 480), foot 88 (phone: 124)
             file row (CvFileRow) + divider, then one of
               still document + "Choose which skills to keep..." (ready) · the same document alive + timer + phases (reading) ·
               outcome / limit / not available Alert · "Found in your CV" with the suggestion chips · EmptyState (no CV)
             foot: notice + Find skills (+ Cancel) · Search again (alone) · Replace CV ·
                   reset time · "You can still add skills yourself." (not available) · leave line (running) · Upload a CV
  Save bar slot (56 + safe area, always reserved): StickyBar "Unsaved changes · adding 3, removing 1" · Discard · Save changes
Modal S2a · Modal S2b
```

**One height, no jumps (round 8: the 6b look restored)**
- `--skills-h` = `clamp(400px, 100dvh - 270px, 480px)` on desktop (the list card has the same height), `clamp(460px, 100dvh - 270px, 540px)` below 1024. The panel never changes size between states: file row, a flexible middle, a fixed foot. At 1440x900, 1366x768 and 1280x720 the document is exactly as tall as the viewport (measured: no page scroll). On a phone the page scrolls; the list card grows with its chips.
- Overflow is ordinary scrolling inside the same space, never a new row, page or "n more" text: a `role="region"` with a label ("Your skills, scrollable" / "Skills found in your CV, scrollable"), `tabindex=0` (the keyboard scrolls it), `overflow-y: auto`, `scroll-snap-type: y mandatory`. Its height is a whole number of chip rows, so no row is cut at rest (measured). No hairline edges, no fade. The scrollbar has a stable gutter outside the chips. The "Your skills" region scrolls on desktop only (e.g. 30 long names); on a phone it does not. The suggestions region scrolls on both (28 or 50 suggestions).
- The "Add a skill" list floats (single `Combobox`, not `inFlow`, list at most 200 px high): opening, typing and closing it moves nothing, and nothing says "n more". On a phone the hint keeps two lines of room, so the chips do not move when a message replaces it.
- Leaving the field never adds half-typed text: it stays, and the hint says "“kub” isn't added yet. Press Enter here to add it." Enter in the field adds it.
- Exceptional states do not add rows to the panel: "changed elsewhere" and "save failed" are Alerts at the top of the list card.
- Phone: when a search starts, and again when its result arrives, the CV panel is scrolled into view once (instantly with reduced motion).

**How suggestions and saved skills stay apart**: saved = plain grey chip with ✕. Not saved yet (typed, or taken from the CV) = the same chip with a small accent dot and an accent tint, and the legend "Not saved yet" in the head. Suggested = dashed "+ Docker" chip in the CV panel under "Found in your CV" with the tag "Not saved". Pressing one moves it from the panel into the list as an unsaved chip; the chip's ✕ puts it back into the panel. When every suggestion is in the list the panel shows "All 12 are in your list, not saved yet. Remove one with ✕ to put it back here." Nothing is preselected; "Select all" takes as many as there are free places ("Add n" when only n are left). With a full list the suggestions are disabled.

**Counts**: the list head counts what the list holds ("8 of 100 skills", the number in ink); the panel counts what moved from the CV ("3 of 12 in your list", plus " · room for 3 more" when more suggestions exist than free places, or " · list full"); the save bar counts what Save will do ("adding 3, removing 1").

**Waiting** (real facts only): the document is the anchor of the panel's middle in every state without suggestions or alert, so nothing moves when a search starts.
- Ready: the drawn document (scaled to the middle, about 120 px wide on a phone) stands still beside "Choose which skills to keep. Nothing is added to your profile until you save." Reading: the same document comes alive. While the file is checked (`running.sent_at` null) its lines wake up in turn; once sent, a flat band sweeps down and back. Nothing fills, counts or promises a result.
- Beside it: "Elapsed 0:39" (display type), then the two real phases. "Sent to the AI service, reading your CV" (+ "This can take up to 3 minutes.") appears only after `sent_at`; before that the phase reads "Read your CV".
- Elapsed counts from `running.started_at` against the server clock (`now`), so a reload continues it.
- The notice is shown before starting, not while waiting; the list stays usable. Suggestions fade up once, as a block.
- Screen readers: one `role=status` line per phase; the number is hidden from them; the result is announced ("12 skills found in your CV. Nothing is saved yet.").
- `prefers-reduced-motion`: no animation runs (measured: no animated element in running-early, running-late, suggestions).

**Outcomes** (nothing found, protected, unreadable, too long, CV changed, service down, failed, limit, not available) are an `Alert` under the file row in the panel (tone by outcome; `role=alert` for errors, else status); the document is not shown with them. Each has one next step in the foot: protected, unreadable, too long: Replace CV. Limit: the reset time. Not available: "You can still add skills yourself." Failed, service down, CV changed, nothing found: notice + Find skills.

**Search again**: while suggestions wait, the foot holds "Searching again replaces these suggestions." and Search again. Search again swaps in the notice, Cancel and Find skills in the same foot; opening focuses Find skills, Cancel returns focus to Search again. After Dismiss all focus goes to Find skills.

**Focus** (measured in a browser at 1440 and 390): after an add the field keeps focus. A pressed suggestion moves focus to the one that took its place (or to the "All n are in your list" line); after Select all it goes to that line. After a ✕ focus moves to the ✕ in its place (or the one before, or the field). When a bulk add ("Add n") fills the list, focus goes to the count that says so. Focus is kept clear of the sticky bar by `scroll-margin-bottom`. Known gap: after Save, and after Discard changes, the pressed buttons disappear and focus falls to the page body (see 5).

**Copy** (exact):
| Element | Text |
|---|---|
| Headings | Skills (h1) · Your skills (h2) · From your CV (panel header) |
| Field label / placeholder | Add a skill / Python, SQL, Figma… |
| Field hint | Pick a known skill or type your own. Up to 100 skills, 40 characters each. · at 100: "You have 100 skills, the most a profile can hold. Remove one to add another." (field disabled) · text left in the field: "“kub” isn't added yet. Press Enter here to add it." |
| Create option / no known match | Add “Rust” as your own skill / No known skill matches. Keep typing to add your own. |
| List head | `6 of 100 skills` · legend "Not saved yet" |
| Empty list | No skills yet. Type one above, or find them in your CV. · without a CV, or after "nothing found": No skills yet. Type one above. |
| Add errors (under the field, text stays) | duplicate "Python is already in your list." (the existing spelling) · too long "Use 40 characters or fewer. This name has 71." · limit "A profile holds up to 100 skills. Remove one to add another." · empty "Enter a skill name." (server code only; the field never sends it) |
| CV in the panel | none — no file name, size or date (aside density, 2026-11-30; the CV is shown and managed on My profile) · `2 searches left today` on the panel header, right (only with 1 or 2 left, not while running) |
| **Notice** (beside the button) | Your CV will be sent to an external AI service to find your skills. By selecting Find skills, you agree. |
| Buttons | Find skills · Search again · Cancel · Replace CV · Upload a CV · Select all / Add 3 · Dismiss all · Discard · Save changes |
| No CV | EmptyState: CV icon · "No CV uploaded yet" · "PDF only, up to 5 MB." · foot [Upload a CV] |
| Waiting | Elapsed 0:39 (one secondary line, body-small) · Checking your file · Read your CV (pending) → Sent to the AI service, reading your CV (after sent) · This can take up to 3 minutes. |
| Ready (document beside it) | Choose which skills to keep. Nothing is added to your profile until you save. |
| Suggestions | one head row: `3 of 12 in your list` (+ ` · room for 3 more` / ` · list full`) · Select all / Add n · Dismiss all; then the chips · all in: "All 12 are in your list, not saved yet. Remove one with ✕ to put it back here." |
| CV foot | notice + Find skills (+ Cancel) · Search again (alone) · Replace CV · "You can find skills again after 26 Nov, 09:40." (or "…again tomorrow." without a time) · "You can still add skills yourself." (not available) · "You can leave this page, or keep adding skills. The suggestions wait here." (running) · Upload a CV (no CV) |
| Outcome: nothing found (info) | "No skills found in your CV" · "That isn't an error: some CVs name few skills. You can add yours yourself." |
| Outcome: protected (warning) | "Your CV is password-protected" · "It can't be read. Remove the password and upload the file again." · foot [Replace CV] |
| Outcome: unreadable (warning) | "Couldn't read your CV" · "The file has no readable text, or it is damaged. Upload a different PDF." · foot [Replace CV] |
| Outcome: too long (warning) | "Your CV has more than 10 pages" · "Upload a shorter version." · foot [Replace CV] |
| Outcome: CV changed (warning) | "Your CV changed while it was being read" · "The result was discarded. Select Find skills to read the current CV." |
| Outcome: service down (error) | "Couldn't reach the AI service" · "Nothing was changed. Try again later, or add skills yourself." |
| Outcome: failed (error) | "Couldn't find skills" · "Something went wrong and nothing was changed. Select Find skills to try again." |
| Daily limit (neutral, no button) | "You've used all 5 searches for today" · "Adding skills yourself still works." · foot "You can find skills again after 26 Nov, 09:40." |
| Not available (no key; neutral, no button) | Alert title "Finding skills isn't available right now" · foot "You can still add skills yourself." |
| Save bar | desktop: "Unsaved changes · adding 3, removing 1" · [Discard] [Save changes]; phone: the same on two lines (no separator), 40 px buttons |
| Save failed (Alert, top of the list card, dismissible) | "Couldn't save your skills" · "Your profile is unchanged and your choices are still here. Try again." |
| Changed elsewhere (Alert, top of the list card, dismissible) | "Your skills were changed in another tab" · "You are now seeing the current list. Your edits weren't saved, so nothing was overwritten." |
| Load error | "Couldn't load your skills" · "Check your connection and try again." · [Try again] |
| Session ended | "Your session ended" · "Sign in again to continue. Your saved skills are unchanged." · [Sign in] (the one primary) |
| S2a leave | "Leave without saving?" · "Your unsaved changes will be lost. Your saved skills and the suggestions stay as they are." · [Keep editing] (first focus) [Leave page] (destructive) |
| S2a discard | "Discard your changes?" · same text · [Keep editing] [Discard changes] |
| S2b dismiss | "Dismiss these suggestions?" · "The 12 skills found in your CV will be deleted. Your profile stays as it is, and you can find skills again later." · [Keep suggestions] (first focus) [Dismiss suggestions] (destructive) |
| S2b failed (in the dialog) | Couldn't dismiss the suggestions. They are still here. |
| Toasts | Skills saved · Suggestions dismissed |
| Screen-reader lines | "Docker added to your list, not saved yet." · "3 skills added to your list, not saved yet." · "Docker removed from your list." · "12 skills found in your CV. Nothing is saved yet." |

No sentence promises matching, employers or vacancies; no levels, scores, confidence or ranking; nothing claims the file is or is not shared or kept.

**States** (`/prototypes/007-cv-skills/skills?state=`; 40 states, each at desktop and mobile in `design/screens/`):
| State | What the user sees | Real page trigger |
|---|---|---|
| suggestions (default) | 6 saved skills; 12 suggestions; "Search again" folded | `suggestions` and `skills` |
| loading | both containers with skeletons in the shape of the content; `aria-busy` | query pending |
| load-error | EmptyState error + Try again | query failed |
| no-cv-empty / no-cv-skills | "No CV uploaded yet" + Upload a CV; list empty / with skills | `cv: null` |
| cv-ready / cv-ready-skills | CV row, the still document with the ready line, notice + Find skills; list empty / with skills | CV, no suggestions |
| suggestions-only | suggestions, no saved skills | |
| suggestions-many | 28 suggestions: the panel's region scrolls by whole rows; "Add 24"; "room for 24 more" | |
| suggestions-50 | 50 suggestions, long names among them: the same region scrolls | |
| skills-30-long | 30 long skills (limit 100): the list's region scrolls by whole rows on desktop (the card grows on a phone) | 30 skills |
| search-again | suggestions waiting and "Search again" opened: notice + Cancel + Find skills | |
| long-names | 40-character and Cyrillic names; chips truncate with a title | |
| running-early | waiting, the file is being checked (lines wake), timer near 0:02 | `running` with `sent_at: null` |
| running-late | waiting, sent and being read (band sweeps), timer 0:39 | `running` with `sent_at` |
| running-reload | the same view after a reload, the timer continues from `started_at` | `running` on first load |
| nothing-found / nothing-found-empty | info outcome; list with skills / empty list | `last.outcome: nothing_found` |
| protected · unreadable · too-long | outcome; foot Replace CV; CV and skills untouched | `last.outcome` |
| cv-changed · service-down · failed | outcome; foot notice + Find skills; CV and skills untouched | `last.outcome` |
| limit | neutral outcome; foot with the reset time, no button | `remaining: 0` |
| not-available | neutral outcome; foot hint, no button | `available: false` |
| invalid-duplicate / invalid-too-long | error under the field | client check or 422 `skills_invalid` |
| full-list | 100 chips, field disabled with hint | 100 skills |
| overflow | 24 saved, 14 suggestions, 3 picked; "Add n" adds exactly the free places, then the count reads "list full" | |
| dirty | save bar with counts; accent-dot chips; "Not saved yet" legend | draft ≠ saved or selections |
| saving | Save changes loading; controls disabled | PUT pending |
| save-failed / changed-elsewhere | Alert at the top of the list card; choices kept / current list shown | PUT failed / 409 `skills_changed` |
| leave-confirm / discard-confirm | S2a | back link while unsaved / Discard |
| dismiss-confirm / dismissing / dismiss-failed | S2b | DELETE |
| session-ended | EmptyState + Sign in | 401 |

Not a `?state=`: the open dropdown. `dirty-open` in `design/screens/viewport/` is `dirty` with the field focused and "s" typed.

**Interactions**:
- Find skills starts the search (checking, then sent and reading, then the suggestions fade in). The fifth search of a day shows the limit. A new search replaces the suggestions and the selection. Pressing the button is the agreement; the notice is always on screen beside it.
- Suggestion chips: a press puts the skill into the list as an unsaved chip. Select all takes up to the free places. Dismiss all asks first (S2b).
- Add a skill: Enter or a click on an option adds an unsaved chip, empties the field and keeps focus. A refusal keeps the typed text and shows the message under the field (cleared by typing). Leaving the field adds nothing; Enter in the field adds the text left there. ✕ removes a chip (a taken suggestion goes back to the panel).
- Save changes saves saved skills minus removed plus added plus taken suggestions (in that order), clears all suggestions, toast. Discard and the back link ask first. Esc and the backdrop cancel dialogs; while saving or dismissing everything is disabled.
- Real page: block navigation while unsaved (router blocker, `beforeunload` as an extra).

**Responsive**: 1440 / 1366 / 1280: two columns (aside 420), no page scroll. Below 1024: one column, the list first, then the CV panel (460 to 540 high, foot 124); 40 px buttons in the foot and the save bar, whose room is always reserved.

**Test hooks**: roles / names `Find skills`, `Search again`, `Cancel`, `Add a skill`, `Add <skill>` (suggestion chip), `Select all` / `Add n`, `Dismiss all`, `Save changes`, `Discard`, `Keep editing`, `Leave page`, `Discard changes`, `Keep suggestions`, `Dismiss suggestions`, `Remove <skill>`, `Replace CV`, `Upload a CV`, regions `Your skills, scrollable` and `Skills found in your CV, scrollable`; `data-testid`: `skills-find`, `skills-notice`, `skills-no-cv`, `skills-waiting`, `skills-elapsed`, `skills-how`, `skills-outcome` (`data-outcome`), `skills-limit`, `skills-unavailable`, `skills-unavailable-hint`, `skills-reset`, `skills-leave-hint`, `skills-remaining`, `skills-suggestions`, `skills-picker`, `skills-all-in`, `skills-picked-count`, `skills-scroll`, `skills-list-scroll`, `skills-card`, `skills-input`, `skills-list` (items `data-skill`), `skills-count`, `skills-empty`, `skills-bar`, `skills-save-error`, `skills-notice-changed`, `skills-said`, `skills-load-error`, `skills-session-ended`, `skills-file`, `skills-leave-dialog`, `skills-dismiss-dialog`, `skills-dismiss-error`.

### S3 — CV block, PDF only (changes 006 S1)

Same block, same states. Only text and rules change; `CV_LIMITS.formats` is `["pdf"]`.
| Element | Before (006) | Now |
|---|---|---|
| Drop zone hint | PDF or DOCX, up to 5 MB. | PDF only, up to 5 MB. |
| Refused: format (also a DOCX) | This isn't a PDF or DOCX file. | This isn't a PDF. Save your CV as a PDF and upload that. |
| Refused: content | This file is damaged or not a real PDF or DOCX. | This file is damaged or not a real PDF. |
| Rule line after a refusal with a stored CV | PDF or DOCX, up to 5 MB. | PDF only, up to 5 MB. |
States `cv-pdf-only` (zone with the hint) and `cv-docx-refused` (a DOCX refused beside the zone; a stored CV stays unchanged)
are in the S1 prototype; the 006 prototype shows the rest. A student whose DOCX was deleted by the upgrade sees "No CV yet" and
the zone: no extra message. `cv_format_unsupported` from the server (content disagrees with the extension) keeps mapping to
"damaged or not a real PDF". Changed in code: `features/cv/model.ts` (limits, `cvHint`, texts), `features/cv/mocks.ts`.

## 3. Components

- Existing (kit / domain): `Tray`, `Button`, `Alert`, `Modal`, `Tag`, `Chip`, `Skeleton`, `EmptyState`, `Combobox` (single, floating list, `allowCreate`), `Card`, `BackLink`, `PageHeader`, `StickyBar`, `TwoColumn`, `SkillChip`, `SkillSuggestion`. Kit and domain components are unchanged by this feature.
- Reused feature view: `CvFileRow` (006).
- **Feature views** (not kit): `SkillsView`, `parts.tsx` (notice, field, chips, save bar, dialogs, `ScrollArea`), `waiting.tsx` (`DocumentHero`), `ProfileSkillsSection` (`ProfileSkills.tsx`), with `skills.module.css` and `waiting.module.css` (tokens only). If a second feature needs the waiting treatment or the row-snapped scroll region, promote them then.
- **New kit components**: none. **NEW-ARCHETYPE**: not needed.
- Changed existing views: `StudentProfileView` takes a required `skills` prop; the "Coming soon: Skills" fallback and `ProfileChecklist`'s `comingSoon` were removed in implementation (T018). `SkillField` got two optional props, `onQuery` and `optionsLoading`, so known skills are searched as the student types (FR-015); the look is unchanged.

## 4. Data contract for views

```ts
type SkillsViewProps = {
  state: "loading" | "error" | "ready" | "session-ended";
  saved: string[];                    // as stored; the baseline of "unsaved"
  suggestions: string[];
  cv: { id: string; fileName: string; sizeBytes: number; uploadedAt: string } | null;
  analysis: {
    available: boolean;
    running: { startedAt: string; sentAt: string | null } | null;       // API: running { started_at, sent_at }
    last: { outcome: SkillsOutcome; finishedAt: string } | null;
    remaining: number; resetsAt: string | null;
  };
  serverNow: string;                  // API: now; the elapsed time counts against it
  defaultSearchOpen?: boolean;        // prototype only: start with "Search again" opened
  limits?: typeof SKILL_LIMITS;       // defaults to the product limits
  options: string[];                  // known skills for the field
  draft: string[]; picked: string[];  // the page owns the edits
  addError?: { reason: "empty" | "too_long" | "duplicate" | "too_many"; name: string } | null;
  inputKey?: number;                  // bump after a successful add
  busy?: "saving" | "dismissing"; error?: "save-failed" | "dismiss-failed"; notice?: "changed";
  confirm?: "leave" | "discard" | "dismiss" | null;
  routes: { profile: string; cv: string; signIn: string };
  onFind(); onAdd(name); onRemove(name); onPick(names); onSave(); onAskDiscard(); onAskLeave(); onAskDismiss();
  onConfirm(); onCancelConfirm(); onClearAddError?(); onRetryLoad?(); onDismissError?(); onDismissNotice?(); onGoTo(to);
};
type ProfileSkillsProps = {            // StudentProfileViewProps.skills
  state: "loading" | "error" | "ready"; skills: string[]; suggestionCount: number; hasCv: boolean;
  routes: { skills: string }; onRetry?(): void;
};
```
Types, `checkSkill`, texts (`FIND_NOTICE`, `outcomeCopy`, `skillAddErrorText`) and limits are in `features/skills/model.ts`; `skillChanges(saved, draft, picked)` in `views/types.ts` decides "unsaved". API mapping: `analysis.running` as is (the view derives the phase from `sentAt`); `now` to `serverNow`; 409 `skills_changed` to `notice: "changed"` with the current state; 429 to `remaining: 0` + `resetsAt`; 503 to `available: false`.

## 5. Open questions

Resolved by the owner: suggestions start unselected with "Select all"; "Find skills" stays secondary; the 10-page limit stands and appears only as the "too long" outcome; suggestions are not checked against the CV's text; the notice is the short wording; two columns. The prototype alternates two result sets and counts searches; real behaviour comes from the API.

Open for the build (found by the browser check, not changed because it would alter what the owner approved): after Save and after Discard changes the pressed button leaves the page, so focus falls to the page body. Suggested fix for the ui-builder: move focus to the list count (`skills-count`) after both.

## 6. Revision log

| Round | Date | Feedback (user) | Changes made |
|---|---|---|---|
| 1 | 2026-11-25 | — (first review) | — |
| 2 | 2026-11-25 | Owner: keep unselected suggestions, secondary Find skills, 10 pages; notice shortened; check the sticky bar | Notice now "Your CV will be sent to an external AI service to find your skills. By selecting Find skills, you agree."; open questions closed; bar checked live |
| 3 | 2026-11-25 | Owner: skills page and waiting state not liked | Two variants: A guided, B workspace, each with its own waiting treatment |
| 9 | 2026-11-28 | Owner approved the S2 prototype as it stands (round 8) | Documentation and screenshots brought in line with the code: ui-spec rewritten for the final S2, screenshots re-taken (80 + 40 viewport captures), browser checks run (keyboard, axe, reduced motion, scroll regions); no visual change |
| 10–11 | 2026-11-29 | Owner, after using the build: the flow of adding skills from the CV felt wrong; then: keep the approved flow | Explored and rejected: round 10 (Find skills in the CV block, preselected review grouped by type, autosave) and round 11 (design-architect critique: question wizard; one skill at a time). The approved S2 stays as built. Prototypes and screenshots are kept in the local branch `archive/007-skills-flow-variants` |
| 8 | 2026-11-28 | design-architect, after the rejection of round 7 | The 6b look restored 1:1 (list card and CV panel, "Not saved yet" chips, suggestion chips that leave the panel, save bar, aside 420, panel 400 to 480). Kept: the field's list floats (no `inFlow`, nothing moves, never "n more"); half-typed text is not silently added. Shared kit files reverted. The clipped scroll region replaced by ordinary scrolling inside the same fixed space: whole rows (`scroll-snap`), no hairline edges, no "n more" row, no pages, stable scrollbar gutter, focusable labelled regions |
| 7 | 2026-11-28 | Owner: opening the dropdown pushes the skills down and "6 more" appears; the scrollable space for CV skills is disliked; design-architect to redesign the page | Redesign by design-architect: no scroll regions, whole-row pages with a pager, toggles that stay in place, tray-styled "Your skills" with Save in its foot, outlined chip box, 564/524 columns. **Rejected by the owner**: "the visual block should not have been changed". Everything of it except the dropdown fix and the half-typed rule was removed in round 8 |
| 6b | 2026-11-25 | Coordinator check | "n more" counts measured items not fully inside the scrollport (was a wrong estimate: "1 more" with 20 hidden); the list's count-to-chips gap restored; phone foot content starts at the top; hero centred optically; not-available foot carries the hand-entry hint |
| 6 | 2026-11-25 | Owner: "fine, needs polish"; Sol's critique filtered by the coordinator | One anchor for ready and reading (the same 4:5 document, the timer and phases fade in); phone phases (document max 120x150, 12 gap, h2 timer, "Read your CV" while pending); consent and Find as one unit with the foot aligned to the file row and a 124 phone foot; "n more" is now its own row, never over chips; phone save bar (40 px buttons, change on line two, safe-area room); "Your skills" keeps the panel height with an inner scroll (also with 30 skills); h3 title, body-colour instruction and "Add n"; one next step per outcome (Replace CV, reset time, EmptyState for no CV); focus after Dismiss all |
| 5b | 2026-11-25 | Coordinator review before the owner: one height kept, composition fixed | The drawn document is the hero of the waiting state again (scaled to the middle, beside the timer and phases; works at 720); the file row has the normal icon in every state; panel 480 on desktop (450 only at 720), same for the list card; foot 88 with the notice beside the button; 12 suggestions fit at 1366x768; scroll cue = edge hairline + "n more" button cutting a chip; ready and outcome content centred; phone: panel scrolled into view once when a search starts and when results arrive |
| 5 | 2026-11-25 | Owner: the waiting idea is good, but it does not fit the screen and the card height changes | The panel has one height in every state (viewport-based, fixed file row and foot); the waiting is compact (the file row's document animates, timer beside it, phases below); suggestions scroll inside with edge hairlines and keyboard access; Search again swaps in the same foot; the list card matches the panel; the save bar's room is reserved; the page description is gone; aside 420; the panel no longer reorders on phones; measured at 1440x900, 1366x768, 1280x720, 390x844 |
| 4 | 2026-11-25 | Owner: "В хочу с доработками" | B is the only S2 design; variant A, the first version and the variant switch removed. Waiting: a taller panel with a drawn document (lines wake while checking, a band sweeps while reading), large elapsed time, real phases, honest copy; the timer continues after a reload (`started_at`, `sent_at`, `now`). Review: "Search again" folds Find skills and the notice while suggestions wait. Phone: panel count in list words, ticking bar count, screen-reader announcements, focus kept after taps and ✕. All plan.md states built |
| density | 2026-11-30 | Owner: aside density — "некоторые тексты огромные", "PDF с размером файла лишний", in suggestions "слишком много всего… на сами скиллы всего 1 строка"; then "убрать информацию о загруженном CV" | The panel shows no CV file name, size or upload date in any state (the CV lives on My profile; outcomes say "Your CV …", which needs no name). "2 searches left today" moved to the panel header. Waiting: elapsed and phases at body-small, no display-size timer; ready line body-small. Suggestions: the h3 "Found in your CV", the "Not saved" tag and the hint "Select to add…" removed; the count and both actions (Select all / Add n, Dismiss all) share one head row; the foot holds Search again alone (its sentence removed). The chips gain the space: 4 rows at the minimum panel height (1440×670), more on taller screens; 8 rows on a phone. Flow, components and the Find skills notice unchanged |

## 7. Approval

- Approved by the product owner on: 2026-11-28
- Approved screenshots: `design/screens/` (104 files: 24 for the profile page, 80 for the skills page = 40 states × 1440 / 390; the state bar is hidden) and `design/screens/viewport/` (40 captures: suggestions, cv-ready-skills, running-early, running-late, suggestions-many, search-again, overflow, skills-30-long, dirty and dirty-open (the open dropdown) at 1440x900, 1366x768, 1280x720, 390x844)
