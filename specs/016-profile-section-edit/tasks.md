---
description: "Tasks for 016 edit the student profile by section"
---

# Tasks: Edit the student profile by section

**Input**: `specs/016-profile-section-edit/`: spec.md, plan.md, research.md, data-model.md, contracts/, quickstart.md,
ui-spec.md (**Approved 2026-12-13**)

**Tests**: required by the project (constitution IV). A test must catch a bug no other test catches: rules and
concurrency in pytest; e2e = one path per story plus UI states, axe once per new screen or state. No task runs the full
pytest or the full e2e suite; T027 runs them once.

**Organization**: by user story. US1 = one section (P1), US2 = one entry (P1), US3 = arriving and returning (P2),
US4 = two tabs (P2).

## Rules for these tasks

- Work only in `D:\Program\python\Novio-016`. Never change `D:\Program\python\Novio`; the one thing read there is DATABASE_URL in `.env`,
  by the wrapper scripts, never printed or copied.
- **(sol)** → `implementer-sol`; **(ui-builder)** → `ui-builder`; the rest → the agent named in the task.
- The designer has **already built the views**: `frontend/src/features/profiles/sections.ts`, `section-mocks.ts`,
  `views/{ProfileSectionView,ProfileEntriesView,ProfileEntryView,edit-parts}.tsx`, `views/edit-sections.module.css`,
  `StudentProfileView.tsx` (Edit buttons) and `prototypes/016-profile-section-edit.tsx`. Wire them; do not redesign them.
  Keep the prototypes working.
- pytest only through the wrapper of T001, one process at a time. Playwright: `--project=desktop`, one worker, the named
  file or `--grep` only. One heavy command at a time, in the foreground, headless and hidden.
- Any server an agent starts gets dummy AI keys. No AI call is needed anywhere in this feature. Invented data only.
- Agents do not commit and do not stage.

## Format: `[ID] [P?] [Story] Description`

---

## Phase 1: Setup

- [X] T001 (sol) Create schema `w016` in `novio_test` and the wrapper `pytest-w016.ps1` in the session scratchpad, a copy of
  `pytest-w015.ps1` with the root `D:\Program\python\Novio-016`, schema `w016`, its own `--basetemp`, and DATABASE_URL read from
  `D:\Program\python\Novio\.env` (read only, never printed or copied into the worktree). Print `current_database()` and
  `current_schema()` before the first DDL; both must be `novio_test` / `w016`. Confirm with `tests/profiles/test_edit.py`.

---

## Phase 2: Foundational (blocks every story)

- [X] T002 (sol) In `src/profiles/schemas.py` move the shared field rules out of `_StudentProfileFields` so a section body
  and the whole-profile body use the same types, validators and messages. Add `OwnProjectOut` and `OwnExperienceOut` (today's
  shape + `id: int`) and use them in `StudentProfileOut` only. `ProjectOut` / `ExperienceOut` stay unchanged: `src/candidates` and
  `src/applications` use them. Keep the shape of 422 errors of the existing endpoints.
- [X] T003 (sol) In `src/profiles/repository.py` add one versioned write path (research R4): `UPDATE student_profiles … WHERE
  user_id AND version` with `version + 1` first (locks the row), then the caller's change, then commit; `None` when nothing matched,
  rollback when the change is refused. `updated_at` moves as today. Read the user id before the write: a rollback expires loaded objects.
  `student_out` returns entry ids. `update_student` keeps its behaviour except one thing: a projects or experiences list equal to the
  stored one keeps its rows and ids; test it in `tests/profiles/test_edit.py` (phone changed → same ids; one project changed → the others' content intact).
- [X] T004 [P] (sol) Pin that employer answers carry no entry `id`: extend one existing test each in `tests/candidates/` and
  `tests/applications/` that reads projects and experiences; assert the exact key set.
- [X] T005 (ui-builder) Data layer in `frontend/src/features/profiles/`: own-profile entry types with `id` in `api.ts` / `model.ts`, separate from the
  shared ones employer pages and onboarding use; update fixtures and the 016 prototype's `plain()`. In `hooks.ts` one
  shared cache update for every profile write (set the profile, `dropAnalysis`, `dropOpportunities`, as `useUpdateStudentProfile` does
  today), which first cancels running profile reads (as `mergeVisibility` does) and never replaces a newer `version` with an older one,
  also for the profile inside a 409; `account_id` in every new request, `account_changed` → re-read `me` (as Career); in `sections.ts` the addresses and return rules of `contracts/edit-routes.md` (pure functions: section address, entry
  address, accepted `back` incl. exactly `/app/profile`, label, return after save / unchanged save / remove / cancel / gone, the
  route → analysis section name map, dropping an incoming `edited`). `validBack` stays as it is
  for the Skills page.

**Checkpoint**: existing `tests/profiles` pass; the app behaves as before.

---

## Phase 3: User Story 1 - Change one section and leave (P1) 🎯 MVP

**Goal**: Edit in a section of My profile opens its short form; Save stores only that section and returns to My profile.

**Independent test**: edit and save each of the five single-form sections; the other sections stay identical.

- [X] T006 [US1] (sol) In `src/profiles/schemas.py`, `repository.py`, `router.py` add `PUT /api/student/profile/sections/` `about-you`,
  `studies`, `looking-for`, `languages`, `contacts` per `contracts/profile-sections-api.md`: every listed key required plus
  `version` and `account_id`, extra keys forbidden, `null` / `[]` clears. Limits from data-model.md: position_types 1–4, looking_for_fields 0–3
  distinct and only fields offered today, languages 0–10 each once ignoring case, study year fits the degree or graduated without a
  year. Refusals and `loc` exactly as in the contract, `account_changed` included.
- [X] T007 [US1] (sol) `tests/profiles/test_sections.py`: each section saves its fields and leaves every other section identical,
  including the entry ids; a missing key and a foreign key are 422 and store nothing; a section saves while another one holds data
  today's rules refuse (FR-011); studies cross-rule; employer and signed-out are refused as today; no profile → 404;
  invalid body + stale version → 422; another account's id with a matching version → 409 `account_changed` and that profile untouched.
- [X] T008 [US1] (ui-builder) `ProfileSectionPage.tsx` for ui-spec S2 wiring `ProfileSectionView`, with routes
  `/app/profile/edit/{about-you,studies,looking-for,languages,contacts}` in `frontend/src/app/router.tsx` (inside `RequireRole
  student`). Reuse `useEditForm` (`edit.ts`) with the section's own values; split validation by section in `form.ts` / `model.ts`.
  Follow research R7 and R11: keyed by account and section, an untouched form follows a newer read, fields inert and one request while saving;
  the company profile's use of the hook must not change. Map the flat 422 `loc`s, incl. the whole `languages` list. Save without changes sends nothing, shows no toast and returns (FR-006).
  A 422 lands on its field. Cancel uses the leave guard. Focus per "Focus on arrival" in `contracts/edit-routes.md`, clear of the sticky header (the old offset lives only under `.editForm`).
- [X] T009 [US1] (ui-builder) Wire S1 in `StudentProfilePage.tsx`: `sectionTo` for every Edit button per `contracts/edit-routes.md`.
  Entry sections keep their old link until T014. No general "Edit profile" button. The long form stays reachable until T018.
- [X] T010 [US1] (ui-builder) `frontend/e2e/profile-sections.spec.ts`; extend the existing stateful mock in `e2e/support/profiles-api.ts` with section and entry
  writes, ids, version and account checks (no separate fixtures): My profile → Edit contacts →
  Save → My profile shows it, and the request body holds only that section's keys; unchanged Save sends no request; two invalid
  fields → summary and focus; leave question by Cancel and by a link; save error keeps the text; Edit buttons have their
  accessible names; a profile read delayed past the save does not bring the old phone back; axe on S1, one section form and invalid. Tag one layout test `@mobile` (no sideways scroll, buttons
  visible after the fields).

**Checkpoint**: US1 works on its own.

---

## Phase 4: User Story 2 - Edit one project or work experience entry (P1)

**Goal**: one entry is added, changed or removed; the others are untouched.

**Independent test**: with several entries, add, edit and remove one in each section; compare the rest by id, content and order.

- [X] T011 [US2] (sol) In `src/profiles/` add `POST`, `PUT /{id}`, `DELETE /{id}?version=` for `/api/student/profile/projects` and
  `/experiences` per the contract. Look the entry up by `id` **and** the owner's `profile_id`, after the version bump, in the same
  transaction. New entry: `position` = highest + 1 (0 for the first). An edit updates the row in place and keeps `position`. The limit
  of 10 is counted under the lock. A refusal rolls back: `version` unchanged. Deletion must not reach other rows by ORM cascade.
- [X] T012 [US2] (sol) `tests/profiles/test_entries.py`: add / edit / remove keep other entries' ids, content and order; add after a
  removal in the middle goes last; work experience order by dates; 11th entry → 409 `entries_limit`, version unchanged; another
  student's id and an unknown id give the same 404 and change nothing; a stale version beats a missing entry and a full list (409 with
  the profile); `DELETE` without `version` → 422; `account_changed` on add and delete; every refusal leaves data and version as they were. **Concurrency on two real sessions**: two saves from one version → exactly one 200; two adds at 9 entries → at most 10.
- [X] T013 [US2] (ui-builder) `ProfileEntriesPage.tsx` (S3, S5) and `ProfileEntryPage.tsx` (S4, S6) with routes `/projects`,
  `/projects/new`, `/projects/:entryId` and the same for `/experience`. Keep the entry in `useEditForm`, keyed by id. Remove: dialog →
  request → toast → return. Double press sends one request. 10 entries: no Add, `/new` opens the list. An unknown or malformed id opens
  the list with "not found". Both redirects are decided once, on opening (R11): a form already open never jumps to the list. Map a flat `end` 422. `entries_limit` shows the limit state with the text kept.
- [X] T014 [US2] (ui-builder) Point Edit of Projects and Work experience on My profile to the lists (`StudentProfilePage.tsx`).
- [X] T015 [US2] (ui-builder) In `profile-sections.spec.ts`: Projects → entry → Save → list in the same order, one request for that
  id; add a work experience entry; remove with confirmation (focus on "Keep it"); ten entries; not found; axe on list, entry form
  and remove dialog.

**Checkpoint**: US1 and US2 cover all seven sections.

---

## Phase 5: User Story 3 - Arrive from elsewhere and return (P2)

**Goal**: links from Profile Analysis, Career and "Add" open their section and come back.

**Independent test**: follow every section link; save and cancel from each.

- [X] T016 [US3] (ui-builder) Change the links per "Who links where": `profile-analysis/returnTo.ts` (`editUrl` → section address; no
  section → `/app/profile`), `ProfileAnalysisPage.tsx`, `career/CareerPage.tsx` (`/projects?back=/app/career`), `StudentProfilePage.tsx`
  (`addTo` with `back=/app/profile`; an empty list section opens `/new`), `app/layouts/layouts.tsx` (setup "Continue" → `/app/profile`), `features/auth/guards.tsx` (keep the hash in `next`, check `safeNext` still
  refuses foreign addresses).
- [X] T017 [US3] (ui-builder) Apply "Where each action goes" in the three pages: `back` is kept in the address inside editing;
  `edited=<section>` only for an analysis step and only after a stored change or removal, with the analysis's section name; an unchanged Save goes to `back` without the mark; Cancel in an entry goes to the list while the
  section has entries. `edited` comes from the page's section, not from the hash.
- [X] T018 [US3] (ui-builder) Replace the long form: `/app/profile/edit` becomes a redirect (`replace`, `?back=` kept) by the old-link
  table, anything else → `/app/profile`, plus its own fallback `/app/profile/edit/*` → `/app/profile`. First move the 003, 006, 007 and 008
  prototypes that open the old editor (`008-profile-analysis.tsx:288-306,465`) to the 016 screens, and fix the links in
  `pages/styleguide/templates/dashboard.tsx:168,242`. Then delete `StudentProfileEditPage.tsx`, `views/StudentProfileEditView.tsx` and what only they use
  (CSS, `updateStudent` in the SPA, `ProjectRows` / `ExperienceRows` if unused, their prototype screens). `UnsavedBar` stays for the
  company profile. Grep for every `profile/edit` and "Edit profile" left in `frontend/src`.
- [X] T019 [US3] (ui-builder) e2e: analysis step → Projects → entry → Save → the same step marked as edited; the same with Cancel: not
  marked; a step without a section → "Open profile" → My profile; Career round trip; "Add" opens the field with focus and returns;
  old `#projects`, `#gpa` links, one of them through sign-in; an unknown section; a foreign `back` is ignored. Update the assertions listed in ui-spec §4a in
  `profile-analysis.spec.ts`, `career.spec.ts`, `cv.spec.ts`, `design-system.spec.ts`. Also `profile-analysis.spec.ts:709,954,1164-1214,1424-1513,2453-2470` (old
  addresses and the whole PUT; keep the delayed read / Hide scenarios), `opportunities.spec.ts:1359-1371` (Research through the old bar)
  and the 015 long-form block `profiles.spec.ts:1586-1725`. In `profiles.spec.ts` move what still holds from "US3 edit (student)", the S2 "Edit profile" tests and the student Enter / sticky tests to the new pages; delete the rest, no copies.

**Checkpoint**: no link in the app points at the long form.

---

## Phase 6: User Story 4 - Two tabs do not overwrite each other (P2)

**Goal**: a conflict is told, and saving again replaces only this section or entry.

**Independent test**: two tabs, different sections, the same section, the same entry.

- [X] T020 [US4] (sol) In `test_sections.py` / `test_entries.py`: for pairs of different sections, a stale save is 409 with the
  current profile, and repeating it with the new version keeps both changes; the same for two different entries.
- [X] T021 [US4] (ui-builder) Conflict and "gone" in the section and entry pages: the base becomes the 409's profile, typed values
  stay, Save again sends this section or entry only, "Load latest version" loads stored data. When the entry is not in the 409's
  profile, or on 404 `entry_not_found`: the "gone" state, "Save as new", "Back to …"; never recreated silently. A removal that meets a
  conflict closes the dialog and shows the message. A conflict with a full list when saving as new shows the limit state. Typing does not clear "gone" or "limit";
  "Back to …" always opens the list.
- [X] T022 [US4] (ui-builder) e2e: conflict → Save again (the body has only this section and the new version); conflict → Load latest;
  entry removed elsewhere → Save as new; remove refused by a conflict; another account signed in → refused; axe on conflict and "gone".

**Checkpoint**: all stories done.

---

## Phase 7: Polish & checks

- [X] T023 [P] (ui-builder) One line in `design-system/templates.md`: student profile forms have no StickyBar, Cancel and Save follow the
  fields. Bring the reference template `frontend/src/pages/styleguide/templates/profile.tsx` in line (an Edit button per section, no
  "Edit profile").
- [X] T024 `code-reviewer` on the whole diff against `origin/main`; fix findings as a class.
- [X] T025 (ui-builder) `/speckit-design-qa` against ui-spec S1–S6 at 1440 and 390; measure SC-002 (fits two screen heights); fix findings.
- [X] T026 `quickstart-runner` walks quickstart.md on schema `qs016` of `novio_test` with dummy AI keys.
- [X] T027 `verifier`: full pytest, build, oxlint, stylelint, full Playwright desktop and `@mobile`, once.
- [X] T028 `docs-sync`: CHANGELOG, README version table and badge, `pyproject.toml`, `uv.lock`, `frontend/package.json`,
  `package-lock.json` → 0.16.0; `specs/backlog.md` (feature done; replace the old "menu of sections" wording of 2026-12-01 with what was built; tech debt: remove the
  old whole-profile `PUT`); checkboxes here.

---

## Dependencies & order

- T001 → T002 → T003 → T004; T005 after T003 (the answer's shape).
- US1: T006 → T007; T008 (needs T005, T006) → T009 → T010.
- US2: T011 → T012; T013 (needs T008, T011) → T014 → T015.
- US3 needs US1 and US2 (every target must exist before the long form goes). US4's API part needs T011; its UI part needs T013.
- T024 → T025 → T026 → T027 → T028. A fix after T027 repeats the affected checks.

**Agent runs** (one at a time, memory is low): `implementer-sol` T001–T004, T006–T007, T011–T012, T020 · `ui-builder` T005, T008–T010 ·
T013–T015 · T016–T019 · T021–T022 · T023.

**Parallel**: T004 and T023 touch separate files; nothing heavy runs in parallel.

## Strategy

MVP = US1: five sections edited on short forms while the long form still serves the rest. The feature ships only when all
four stories are done, in one PR.
