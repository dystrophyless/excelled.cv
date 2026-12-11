# Research: Work experience in the student profile (015)

All spec decisions came from the owner (spec Clarifications). This file records the technical decisions.

## R1. Storage: a child table like `student_projects`

**Decision**: New table `student_experiences` (model `StudentExperience` in `src/profiles/models.py`), one row per
entry, `profile_id` FK with `ON DELETE CASCADE`, relationship `StudentProfile.experiences` with
`cascade="all, delete-orphan"`, `lazy="selectin"`. New Postgres enum `experience_kind`
(`job`, `internship`, `part_time`, `volunteering`, `freelance`). Months are stored as `DATE` set to the first day of the
month (`start_month`, `end_month`; `end_month IS NULL` means "present").

A `position` column keeps the order the student entered entries (the last tie-break of FR-003); it is not exposed.

**Rationale**: Same shape as projects and languages, so the profile write, the employer projection and the AI readers
follow existing code. `DATE` on the first of the month gives ordering, comparison and CHECK constraints for free; a
pair of small ints would need composite comparisons everywhere.

**Alternatives**: JSONB column on `student_profiles` (no constraints, every reader reparses it; rejected);
`(year, month)` ints (harder ordering and checks; rejected).

**Constraints** (database, besides the API validation): `end_month IS NULL OR end_month >= start_month`;
`EXTRACT(DAY FROM start_month) = 1` and the same for `end_month`. "Not in the future" is checked in the API only (it
depends on the clock).

## R2. One canonical order (FR-003)

**Decision**: Order = `end_month IS NULL DESC, end_month DESC, start_month DESC, position ASC`. One SQL helper
(`experience_order()` in `src/profiles/models.py`) and one Python sort key are used by every reader: the relationship
`order_by`, the profile response, the employer projection, and the three AI readers.

**Rationale**: Employers, the student and the AI must see the same order (SC-005); the AI fingerprints must not depend
on insert order when dates differ.

## R3. Profile write keeps the whole-profile PUT, and a missing key leaves experience alone

**Decision**: `experiences: list[ExperienceIn] | None = None` (max 10) on `StudentProfileIn` / `StudentProfileUpdate`.
On create, `None` means none. On update, `None` (key absent) keeps the stored entries; a list (also `[]`) replaces them.
Projects and languages keep their current behaviour.

**Rationale**: A browser tab still running the 0.14 SPA during and after the rollout sends a PUT without the key; with a
default `[]` it would silently delete the student's experience. Omitted = unchanged closes that hole at no cost.
The SPA mirrors it: it sends `experiences` only when the profile it loaded (GET or the 409 reload) carried the key,
and the onboarding POST never sends it.

**Alternatives**: Separate CRUD endpoints for entries (a second write path outside the profile's version check and
error reporting; rejected); default `[]` (data loss window; rejected).

## R4. Validation and error locations

**Decision**: `ExperienceIn`: `role` Required(2, 80), `organisation` Required(2, 120), `kind` ExperienceKind,
`start` and `end` as `"YYYY-MM"` strings (`end` null = present), `description` Optional(1500). Field validators put the
error on the field: an end before the start → `["body","experiences",i,"end"]`; a start in the future →
`[..., "start"]`; an end in the future → `[..., "end"]`. The server's "current month" is the month of now in
UTC+14 (the latest time zone), so a student whose local month has already turned is never refused; the SPA checks
against the browser's local month and offers no later month in its pickers. There is no product-wide time zone helper
to reuse (limits elsewhere are rolling windows).

**Rationale**: The SPA maps 422 locations to fields (003); a model-level error would land in the summary only.

## R5. Profile Analysis (008)

**Decision**:
- `AnalysisPayload` gets `experience: list[ExperienceInput]` with `{role, organisation, kind (label), period
  ("Jun 2026 – Aug 2026" / "Sep 2025 – present"), description}`, all text masked with the analysis masker.
- **Fingerprint stability (FR-012, SC-004)**: `profile_snapshot()` adds the `experience` key to
  `student_data.profile` **only when the list is non-empty**. A profile without experience produces byte-identical
  requests and the same fingerprint as 0.14.1, so no saved analysis goes out of date on release. A test pins the
  fingerprint of a fixed profile to its 0.14.1 value.
- **Readiness**: an analysis needs `MIN_SKILLS` skills and at least one project **or** experience entry
  (`projects_count + experiences_count >= 1`); `LimitsOut.min_projects` keeps its name and value, the UI copy for the
  gate says "a project or work experience". Without this a student with an internship and no side projects could not
  use the writing coach at all, which contradicts FR-009 (equal evidence).
- **Response schema**: `text_path` pattern gains `experience/<i>/description` (not role or organisation: those are
  facts, rewritten only by the student); the manual-edit `path` pattern gains `/student_data/profile/experience` and
  `/student_data/profile/experience/<i>`; the card `section` enum gains `experience`. `evidence.source_field` already
  accepts any profile pointer.
- **Prompt (Sol, with prompt-critic before each round)**: replace "There is no Experience section ... Never require or
  request work experience ..." with rules for an optional Experience section: experience is evidence of practical work
  equal to projects and coursework; absence is normal and never mentioned, never a gap, never a suggestion; never ask
  to name a confidential employer or client; an entry and a project describing the same work are one piece of work;
  role and organisation are facts, not rewrite targets. Worked examples get one experience case. Recommendation and
  refinement rules that say "project" are generalised to "project or experience description" where they apply to both.
- **Refinement (guided steps)**: placement and wording work on any `text_path`; the server resolves
  `experience/<i>/description` against the current inputs like project descriptions. The wording prompt needs no
  change beyond what the critic finds.
- **Frontend**: `AnalysisSection` gains `"experience"` (anchor `experience`, action "Edit work experience"); the
  apply-to-editor path parser maps `experience/<i>/description` to the i-th entry **in canonical order** (R2), which is
  the order the editor shows.

**Live verification (SC-002)**: invented profiles only — 4 with experience (2 IT, 2 non-IT; at least 2 vague
descriptions), 4 without (2 IT, 2 non-IT). Cost estimate and call count go to the owner before each paid run.

## R6. Career recommendations (013)

**Decision**: New evidence source `experience` with fields `role`, `organisation`, `description` in records (kind
label and period go along as context fields, not citable). `done` may cite `experience.description` or
`experience.role`; `related` may cite the same. Records are appended after projects **only when present**, so
`profile_fp` for a profile without experience is unchanged (pinned by a test). Grounding (`src/career/grounding.py`)
accepts `experience` for `done` and `related`. The frontend evidence label for an experience source is
"<role>, <organisation>".

## R7. Match reasons (010 only)

**Decision**: `build_ai_input` (snapshot read in the reason worker's repeatable-read transaction, with
`row_private_values`) reads entries in canonical order; `build_ai_payload` adds one student record per entry, kind
`experience`, citable fields `role` and `description` (masked with the same full-name/private sidecar masker), after
projects. Grounding `_STUDENT_KINDS` and the field map gain `experience`. Staleness needs no change: saving the profile
bumps `profile_version`, already a match marker; the release bumps nothing, so stored reasons stay current.

**011 is out of scope** (spec review): Candidates deliberately shows employers no AI reason
(`src/candidates/schemas.py` `candidate_match`), and the 010 reason is the student's private text. Nothing in 011
changes; a negative test pins that the candidate list and detail still carry no reason.

## R8. Employer views (011/012)

**Decision**: `profile_detail_fields()` in `src/candidates/profile_fields.py` adds `experiences: list[ExperienceOut]`
in canonical order; the candidate detail and applicant detail schemas gain the field. Each place keeps its own access
rules (Candidates: visible + notice acknowledged + open vacancy + passing match + no active application; Applicants:
own vacancy + active application, a withdrawn one returns the short object without projects or experience). List
endpoints and short objects get no experience.

## R9. Rollout and rollback

**Rollout**: DB backup → `deploy/pull-release.sh` (it runs `create_tables` with the new image **before** switching
traffic, then smoke; on a failed smoke it puts the previous image back automatically). `create_tables` creates
`experience_kind` and `student_experiences`, and replaces one check on an existing table: `ck_profile_analyses_strengths_length` becomes `jsonb_array_length(strengths) <= 5` (was 1..5; an analysis with no strengths is valid) via `widen_profile_analysis_card_checks`. No column changes. No new secret, no backfill.

**Automatic rollback (failed smoke)**: happens minutes after the DDL, before any student can save experience or get an
analysis card about it; 0.14.1 runs against the extra empty table unchanged.

**Manual rollback later** (0.14.1 after 0.15.0 was live) — expected behaviour per feature, verified in T024:
- Profiles: 0.14.1 does not read `student_experiences`; entries stay and come back on re-upgrade. A 0.15 SPA tab left
  open sends `experiences`; 0.14.1 ignores the unknown key. After re-upgrade, a 0.15 tab whose GET came from 0.14.1 had
  no `experiences` key and must not send `[]` (R3, frontend sends the key only if it was read).
- Profile Analysis: 0.14.1 `ImprovementOut.section` rejects `"experience"`, and `read_state` validates every saved
  improvement, so the state of an affected student fails. Hiding does not help. Rollback step: after the backup,
  delete only the saved analyses that contain such a card —
  `DELETE FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]'` (count with `SELECT count(*)`
  first); runs and daily quotas are other tables and stay; the students run a new analysis. T024 checks the column
  name and JSON shape against the model and tests the step.
- Strengths check: the relaxed `<= 5` check **stays** after rollback (0.14.1 `create_tables` does not restore 1..5, and
  rolling back the database is not needed). 0.14.1 reads and returns an analysis with `strengths: []` normally (see
  "Verified (T024b)"); no step is needed.
- Career: 0.14.1 cannot resolve `experience` evidence; T024 records what it shows (expected: the item is dropped or
  the result is stale) and whether a step is needed.
- Match reasons: a stored 010 reason that cites experience keeps showing until the profile or vacancy version changes;
  it is the student's own text, shown only to them. Accepted.

**Verified (T024, 2026-12-11)**: on a dedicated database (`novio_qs015rb`, built with the 0.15 code, invented data: a
student with two experience entries, a saved analysis with one `"section": "experience"` card, a career result with an
`experience` evidence item, a stored 010 reason citing experience, an applicant to a vacancy; a control student whose
analysis has no experience card), the 0.14.1 code (`git archive 514a265`) ran against it. Observed:
- `GET /api/student/profile`: 200 for both students; no `experiences` key (0.14.1 does not read the table).
- `GET /api/student/profile-analysis`: **500** for the affected student (pydantic `StateOut`:
  `analysis.improvements.1.section` must be one of about/projects/languages/studies/looking_for, got `experience`);
  200 for the control student.
- `GET /api/student/career`: 200 for the affected student. The direction stays, the experience evidence and the
  `why` text are dropped (`evidence: []`, `why: null`) and `stale` is `["answers","profile"]` (0.14.1 fingerprints
  differ). No step needed; the student refreshes the result.
- `GET /api/student/matches`: 200. The stored reason that cites experience is still shown to the student (the 0.14.1
  code does not re-check the cited source while the profile, skills and vacancy versions are unchanged), as accepted
  above. No step needed.
- Employer side: all 30 applicant details and all 26 candidate details returned 200; they simply have no experience.
- Note for the manual check: after the 500, the next request on the same keep-alive connection can fail in the proxy
  in front of the app (`ECONNRESET`); a fresh connection is fine. Not an app bug.

**Verified (T024b, 2026-12-12)**: on a scratch database (`novio_rollback_015b`, dropped afterwards), built with the 0.15
`create_tables`, invented data: student `empty` with a saved analysis with `strengths: []` and one improvement card, student
`normal` with one strength, both stored through the app's models with the same `INSERT ... ON CONFLICT DO UPDATE` the
service uses. Then the 0.14.1 code (temporary worktree of `514a265`) ran against it. Observed:
- 0.14.1 `create_tables`: runs without error and leaves the check at `CHECK ((jsonb_array_length(strengths) <= 5))`.
- `GET /api/student/profile-analysis` on 0.14.1: **200** for both students; `has_saved: true`, `analysis.strengths: []`
  for `empty` (one improvement), the one strength for `normal`. No 500: 0.14.1 `AnalysisOut.strengths` has no minimum.
- 0.14.1 stores a new analysis with 2 strengths (replacing the empty one) under the relaxed check; GET returns it (200).
- Re-upgrade with the 0.15 `create_tables`: no error, check unchanged, both rows intact.
Conclusion: empty strengths need no rollback step; only `experience` cards (below) do.

**Rollback steps (exact)**, after the database backup, with 0.14.1 running:
1. `SELECT count(*) FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';` (the test run: 1 of 2
   saved analyses; every such student gets a 500 on the analysis state until step 2).
2. `DELETE FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';` (same WHERE; the test run: 1 row).
3. Repeat step 1: expect 0. `profile_analysis_runs`, `profile_refinement_calls`, `career_results`, `match_reasons` and
   `student_experiences` keep their row counts (test run: 2, 2, 1, 14, 2 before and after).
4. `GET /api/student/profile-analysis` for the affected student now returns 200 with `has_saved: false`,
   `analysis: null`, and the daily analysis and wording quotas unchanged (remaining 4 of 5 and 19 of 20 in the test);
   the student runs a new analysis.
Re-upgrade: start 0.15 and run `create_tables` (a no-op; "CV PDF upgrade: deleted 0 DOCX rows"). The experience entries
come back on `GET /api/student/profile` (`experiences` with both entries, in the canonical order), the career result
shows its experience evidence again, and the employer applicant and candidate details show the entries.

## R10. Spec-review fixes (2026-12-10)

- **Guided steps write nothing** (FR-011): the existing flow is copy the new wording → "Edit …" opens the editor
  section. Experience follows it: `text_path` only selects which description the questions are about; the server
  resolves it against the current snapshot (`refinement.py`) and refuses when the analysis is out of date. "Edit work
  experience" opens `/app/profile/edit#experience`. No auto-apply, so a moved index cannot overwrite the wrong entry.
- **Text paths**: only `/student_data/profile/experience/<i>/description` is a text target, enforced in the response
  schema for every text edit kind (`text_path` and editor paths), and in `_bind_editor` for append/prepend. `section`
  is derived by `_step` from the path (`_SECTIONS`), not by the model.
- **Readiness everywhere**: `meets_requirements(skills, projects + experiences)` at all three call sites:
  `repository.read_state` (payload counts), `repository.is_complete` (SQL counts, used by start/claim/hidden in
  `service.py`) and `refinement.py` admission. Test GET → start → refinement for 5 skills, 0 projects, 1 entry.
- **Fingerprint wording**: what stays identical without experience is the user data (`student_data`) and the three
  freshness keys (008 fingerprint, 013 `profile_fp`, 010 version markers), not the whole AI request (system prompts
  change). 008 freshness is judged on masked input, as for every section today.
- **Career API**: `EvidenceSource` in `src/career/schemas.py` gains `"experience"`; labels are built from masked
  values. The provider schemas get no new source enum where the source is resolved from `source_id`.
- **PII**: tests put an invented phone, email and the student's name in role, organisation and description and check
  all three outbound payloads (008 incl. refinement answers context, 013, 010). Masking is the existing one; it does
  not promise to remove third-party names or a confidential company name.
- **Order tie-break** = position in the list as last saved (FR-003 updated); no persistent entry ids.
- **DB safety**: `create_tables`, seeds and the rollback check do not go through pytest's conftest. Every such run sets
  `DATABASE_URL` itself to the target test database and prints `current_database()`/`current_schema()` before DDL;
  never against the dev database `novio`.
- **Dates**: `start`/`end` validated as real dates from 1950-01 on; `end` is a required key (null = present); the
  server accepts an already saved month outside the SPA's 15-year list. `loc=["body","experiences"]` (over 10) maps to
  a section-level message.
