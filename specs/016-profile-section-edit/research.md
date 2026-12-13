# Research: Edit the student profile by section

All facts below were read from the code at `4cc0d13`.

## R1. One typed write per section

**Decision**: `PUT /api/student/profile/sections/<section>` with its own body for About you, Studies, Looking for,
Languages and Contacts. Every key of a section is required; `null` or `[]` clears.

**Rationale**: The whole-profile `PUT` cannot be sent partially: it refuses a missing required field and treats a missing
`projects`, `languages` or `contacts` as empty, which deletes data (`src/profiles/schemas.py`, defaults). With required
keys a forgotten field is a 422, never a silent delete. Validation runs only for the section (FR-011).

**Alternatives**: a `PATCH` with any subset of keys (absent and null are easy to confuse, degree and study year could be
sent apart, errors are harder to place); sending the whole profile built from a fresh read (still overwrites, breaks FR-010).

## R2. Entries addressed by their database id

**Decision**: `POST …/projects`, `PUT …/projects/{id}`, `DELETE …/projects/{id}?version=`, the same for `experiences`. The
student's own profile answer gains `id` on projects and experiences. Writes update the row in place.

**Rationale**: Both tables already have a sequence primary key, and a sequence value is never reused, so an old id can
only miss, never reach another entry (FR-014). A position would point at a different entry after a removal elsewhere.

**Limits**: the old whole-profile `PUT` deletes and re-inserts rows, so ids change after it. Only pages opened before the
release call it. A new tab then gets the conflict, finds its entry gone and offers to add it as new: no loss.

**Alternatives**: positions (wrong entry after a concurrent removal); a new public uuid (a migration with no gain, every
lookup is also filtered by the owner's profile).

## R3. Entry ids stay out of employer answers

**Decision**: new shapes for the own profile (`OwnProjectOut`, `OwnExperienceOut` = today's shape + `id`). `ProjectOut` and
`ExperienceOut` stay as they are, because `src/candidates` and `src/applications` use them. Tests pin the employer answers.

## R4. One transaction: version first, then the content

**Decision**: every write starts with `UPDATE student_profiles … WHERE user_id = :u AND version = :v` setting
`version + 1`, which locks the row until commit. Then the entry is looked up by `id` and `profile_id`, or the count is
checked, and changed. If that check fails the whole transaction is rolled back, so the version does not move.

**Rationale**: the same lock order as today's `PUT` and the other features (profile row first). Two saves from one copy cannot
both pass (FR-012), and the limit of 10 is counted under the lock (FR-009).

**Note**: a rollback expires objects loaded in the session, including the account. The user id is read before the write.

**Order of refusals**: body 422 → no profile 404 → stale version 409 → no such entry 404 → limit 409. Version comes before
the entry so that "removed elsewhere" arrives with the current profile.

## R5. Conflict handling in a section

**Decision**: keep `useEditForm`. The base becomes the 409's profile and typed values stay. Saving again sends this section
(or entry) with the new version. For an entry missing from the 409's profile the form goes to the "gone" state: save as new, or
back to the list.

**Rationale**: the data loss of today comes only from the body being the whole profile; the version rule itself is right.

**Repeated add**: if an add was stored but the answer was lost, the retry carries the old version and gets 409, not a second copy.

## R6. Nothing changed, nothing sent

**Decision**: the SPA compares trimmed values with the base, as `sameValues` does today; equal values mean Save returns without
a request. A direct API call with equal values still moves the version.

**Rationale**: match reasons are tied to `profile.version` (`src/matching/repository.py`), so a needless write would make them
out of date. Analysis and career use fingerprints of the content and would not change.

## R7. Form data and a cached profile

**Decision**: a form follows a newer profile read while it is untouched; once something is typed the base stays fixed.

**Rationale**: the profile is cached for 30 s. Without this, a form opened from the cache meets a conflict the student
did not cause.

## R8. Addresses and old links

**Decision**: section and entry pages are real paths; a field inside a section stays a hash (`about-you#city`,
`about-you#about`, `studies#gpa`). The base address is only a redirect: an old hash
goes to the new address with `replace`, keeping `?back=`; anything else goes to My profile.
Map in [contracts/edit-routes.md](contracts/edit-routes.md).

**Rationale**: the leave guard compares paths, so each section is guarded without changes. Back and forward work.

## R9. Returning

**Decision**: `?back=` is carried through lists and entries. Edit pages accept the two paths `validBack` accepts
today plus `/app/profile`, which My profile's "Add" actions send. `edited=<section>` is added from the page's own section, not the hash, and
only after a stored change. The Skills page keeps today's `validBack` unchanged.

**Consequence**: an analysis step without a section opens My profile, with no way back to the step other than My profile's own
link to the analysis.

## R10. Old whole-profile PUT

**Decision**: keep the endpoint and its tests; the new SPA does not call it. Its removal goes to the backlog tech-debt list.

**Rationale**: a page opened before the release must still save. It keeps its old behaviour, including overwriting on a repeated
save after a conflict.

## R11. Fixes from the spec review (2026-12-13)

- **Account**: the server takes the account from the cookie, and every new profile starts at version 1, so a tab left open for student A
  could write into student B's profile after a sign-in in another tab. Every new write carries `account_id`, as Career and Profile
  Analysis do; a mismatch is 409 `account_changed`, and the SPA re-reads `me`.
- **Form lifecycle**: the form is keyed by account + section or entry id. "Not found" and "10 entries → list" are decided once, when the
  page opens. Afterwards fresh data only updates an untouched form; a missing entry means "gone", a full list means "limit" on save.
  "Gone" is a state of its own, not an alert that typing clears. While a save or removal runs, fields are inert and one synchronous
  flag stops a second request.
- **Cache**: a profile read started before a write can arrive after it. Every write cancels running reads first and never puts an older
  `version` over a newer one, for success and for the profile inside a 409.
- **Old whole-profile `PUT`**: keeps unchanged lists and their ids (contract). Its overwrite on a second save stays and is stated in the spec:
  changing it would need the old page to understand a new answer.
