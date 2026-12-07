# Research: Recommended Candidates

## R1. Same score, other side of the pair

- **Decision**: reuse `src/matching/score.py` unchanged (`score()`, `MIN_PERCENT = 25`). The student side's inputs are
  the saved skill keys and `looking_for_fields`; the opportunity side comes from `src/vacancies/repository.load_skill_rows`.
  A candidate's `match` object is 010's `MatchOut.from_score` with `reason` always null (FR-003, SC-001).
- **Rationale**: one function for both sides is the only way to guarantee the same number; inputs are small.
- **Alternatives**: a stored score table (stale windows, invalidation on four kinds of change); SQL scoring (a second
  implementation of the formula to keep in step).
- **010 is not changed**: Matches keeps its top ten and its frozen snapshot, so a candidate whose pair is outside their
  top ten does not see it in Matches; SC-001 compares the catalogue and the details always, Matches only for a pair in
  the fresh top ten.

## R2. Candidates query

- **Decision**: for one open vacancy, one SQL statement loads every student profile that (a) has
  `visible_to_employers` and a non-null `visibility_told_at`, (b) has at least one saved skill whose key is among the
  vacancy's skill keys (`EXISTS` on `student_skills`), with the profile's `looking_for_fields`, `updated_at` and the
  saved skill keys aggregated (`array_agg`). Score in Python, drop < 25, sort by percent desc, `updated_at` desc,
  `profile.id` desc (FR-004), then page (R3).
- **Rationale**: a student with no shared skill scores at most 10 (field only) < 25, so the pre-filter loses no one —
  the same argument as 010 R3. At the course-project scale (SC-004: 500 eligible students) scoring every pre-filtered
  student per request stays far below 300 ms; one query, no N+1.
- **Tie-break meaning**: `student_profiles.updated_at` changes only on a profile edit (003 `update_student`); skills
  (007), CV (006) and visibility (R4) do not touch it.
- **Alternatives**: computing in SQL to page in the database (duplicate formula); caching the ranked list (FR-019).

## R3. Paging

- **Decision**: keyset paging over the ranked list, 20 a page; `limit` (1–20, default 20) lets the vacancy page ask for
  its top three without loading 20 rows of personal data. `cursor` = base64url JSON of the last row's
  `(percent, updated_at, profile_id)` plus the `vacancy_id`, signed with HMAC (the app secret) so a client cannot forge
  or reuse it across vacancies; a bad signature, other vacancy or malformed value → 422 `invalid_cursor`. The next page
  is the rows strictly after the key in the same order. `next_cursor` is null on the last page; a page that comes back
  empty after a non-null cursor simply ends the list (state stays `candidates`, `items` empty, `next_cursor` null).
- **No repeats**: the server cannot know what an earlier page sent once ranks move (a student whose percent dropped
  can move behind the cursor), so the client appends only `profile_id`s it has not shown in this list. Skips are
  accepted (spec edge case); a reload starts over.
- **Tests**: percent falls and rises between pages, tie on percent with equal and different `updated_at`, the tail
  disappears, a cursor from another vacancy or with a broken signature, the empty last page.
- **Alternatives**: offset paging (more duplicates and skips); a server-held snapshot per list (state to store, against
  FR-019); returning everyone at once (unbounded personal data).

## R4. Visibility setting and the notice

- **Decision**: three columns on `student_profiles`: `visible_to_employers boolean NOT NULL DEFAULT true`,
  `visibility_changed_at timestamptz NULL`, `visibility_told_at timestamptz NULL`. `create_tables` adds them with
  `ADD COLUMN IF NOT EXISTS`; existing rows get `true` and `told_at = NULL`, so they are not candidates until they
  answer the notice (FR-015a). Profile creation (003 `POST /student/profile`) sets `visibility_told_at = now()` only when
  the body carries `visibility_line_shown: true`, which the current onboarding step (S5, the line shown above its submit)
  sends; any other client or a direct API call creates the profile untold, so that student gets the notice (S6).
- **Two writes** so a stale notice cannot undo a newer choice: `POST /api/student/profile/visibility/notice` ("OK")
  only sets `visibility_told_at = COALESCE(visibility_told_at, now())` and never changes `visible_to_employers`;
  "Hide from employers" in the notice and the profile toggle use the PUT below. A hide in one tab followed by "OK" on an
  older notice in another tab leaves the student hidden.
- **PUT**: `PUT /api/student/profile/visibility {visible}` runs one atomic `UPDATE student_profiles SET
  visible_to_employers = :v, visibility_changed_at = CASE WHEN visible_to_employers IS DISTINCT FROM :v THEN now() ELSE
  visibility_changed_at END, visibility_told_at = COALESCE(visibility_told_at, now()), updated_at = updated_at WHERE
  user_id = :me` — not 003's `update_student`, which bumps `version`. Both answers are partial (`{visible_to_employers,
  visibility_changed_at, visibility_notice}`); the SPA merges them into the cached profile and never calls the profile
  update hook (which would reset 010 data).
- **Rationale**: `version` is 010's AI marker (`profile_version`) and the profile form's optimistic lock; `updated_at`
  is the tie-break; setting it to itself defeats the ORM `onupdate`. Tests: repeated PUT keeps `changed_at`, a parallel
  form save still succeeds, rank, 010 `rev` and a ready AI sentence are unchanged.
- **Alternatives**: a separate table (extra join and a missing-row rule); a field in the profile form (lock conflicts,
  version bump); treating existing students as visible at once (owner rejected, 2026-12-07).

## R5. Access rule and one snapshot (FR-017)

- **Decision**: after 002's `vacancy_db` guard (role, company profile, deadline sweep — it commits), each employer
  request opens one new `REPEATABLE READ, READ ONLY` transaction (as 010 `read_matches`) and in it reads the vacancy,
  the candidate rows and, for the page or the CV, the profile, skills, email, contacts and CV — so the access decision
  and the data come from the same snapshot. `visible_in_search(now)` is applied as a SQL condition.
  `candidate_access(db, employer_id, vacancy_id, profile_id, now)` returns the scored candidate only when the vacancy is
  the employer's and open, the profile is visible and told, has saved skills and scores ≥ 25; otherwise one 404
  `candidate_not_available` body. The CV bytes are read in the same transaction, so a CV replaced or deleted after a
  hide commits is never served by a request whose snapshot shows the student hidden.
- **Rationale**: closing, hiding or losing the match cuts access on the next request (FR-016, FR-019); no probing.
- **Tests**: hide / close / skill edit / CV replace committed between the guard and the read; a different employer;
  an unknown id; a student without saved skills; 24 % vs 25 %.
- **Alternatives**: a stored "viewed" grant (keeps access after a hide); opaque candidate tokens (unnecessary with the
  per-request rule).

## R6. Contacts, email and links

- **Decision**: the page returns `email` (`users.email`) and the profile `contacts` as stored; the client renders
  `mailto:`, `tel:`, `https://wa.me/<digits>`, `https://t.me/<handle>` and the URLs as links with `rel="noopener
  noreferrer"`; no previews or prefetching (FR-020). Nothing else from `users` is read.
- **Rationale**: owner's answer (2026-12-07): every candidate is reachable through the email.

## R7. CV download

- **Decision**: `GET /api/company/vacancies/{id}/candidates/{profile_id}/cv` returns the stored PDF as 006's owner
  download does (a plain `Response`, the stored cleaned file name, `Content-Disposition: attachment`, `nosniff`,
  sandbox CSP, `Cache-Control: no-store`). No CV or a failed rule → the same 404. 006's owner-only routes are
  not widened; this is a separate employer route under the R5 rule.

## R8. What the candidate page leaves out (FR-012)

- Profile analysis (008), CV skill suggestions and analysis state (007), 010 AI sentences and `match_reasons`, the
  student's Matches, the visibility fields, and every account field except the email. `CandidateOut` lists its fields
  explicitly, never `StudentProfileOut` with extras.

## R9. No AI

- No AI call in 011 (FR-020): the percent and the skill split explain the match to the employer; 010's sentences are
  written to the student in the second person. 010's own AI processing is unchanged by hiding.

## R10. Caching, client memory and logs (FR-019)

- **Server**: `src/main.py` already marks private routes `Cache-Control: no-store` in the `check_origin` middleware
  and in the 500 handler (so 401, 403 incl. `origin_not_allowed`, 404, 422 and 500 are covered); `_is_private` is
  extended to match `/api/company/vacancies/{id}/candidates` and below and `/api/student/profile/visibility` and below.
  010's routes keep their headers.
- **Client**: S1, S2 and S3 share account-scoped query keys (`["candidates", accountId, vacancyId, …]`), `staleTime: 0`
  and a short `gcTime` (60 s), and are removed on sign-out / account switch (`features/auth/private-data.ts`). Back
  always revalidates (`refetchOnMount: "always"`); rows no longer returned disappear when it answers; a `not_open` or
  404 answer removes the list, the entry and the opened candidate from the cache and shows that state. Focus goes to
  the opened row if it is still there, else to the list heading. A 404 on Download CV refetches S2: the page then
  shows "not available" or "No CV uploaded". 010's empty `required` / `nice` groups (`{have: [], lack: []}`) are
  normalised to `null` in the 011 mapper so the optional-only line shows.
- **Logs**: Uvicorn's access log writes the query string too, which would hold the cursor. A logging filter on the
  `uvicorn.access` logger, installed at app start, drops the query string for the candidates routes only (method, path,
  status stay; other routes unchanged), checked by a test on a real log record. Application logs never write request
  or response bodies, cursors, names, emails or contacts. No view table.

## R11. Performance (SC-004)

- `tests/candidates/test_performance.py` seeds 500 visible, told students sharing skills with one vacancy of 6 skills
  and measures the first page and a candidate page through the HTTP API with the guard (p95 < 300 ms each, 30
  requests, development machine), like 010's `test_performance.py`. No new index unless the measurement needs one.

## R12. Test data

- Invented and realistic (owner, 2026-12-07), extending `src/scripts/matching_seed.py`: two employers; for the first,
  10 open opportunities with tasks, requirements and conditions (for SC-005, with the best-fit student per opportunity
  written into the seed file before the run), plus one paused, one draft, one closed and one legacy open opportunity
  without skills (inserted directly — normal publish requires a Required skill); at least 26 students matching the main
  opportunity (≥ 21 for "Show more"), one tie at the page edge, one exactly 24 % and one exactly 25 %, one hidden, one
  not yet told, one without saved skills, one without a CV and one without any profile contact. Every student has
  education, About, two or three projects, languages and an invented PDF CV. No real CVs or personal data.
