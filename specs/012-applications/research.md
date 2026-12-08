# Research: Applications

## R1. One table, a status column, a version

- **Decision**: one `applications` table (student profile, vacancy, stage, note, timestamps, interview fields,
  `version`); `profile_id`, `vacancy_id` and `stage` are NOT NULL so nothing can bypass the partial index. Stages `new`, `shortlisted`, `interview`, `offer`, `hired`, `rejected`, `withdrawn` as a PostgreSQL enum.
  A partial unique index `UNIQUE (profile_id, vacancy_id) WHERE stage <> 'withdrawn'` makes "one live application per
  pair" a database fact (FR-001, FR-003, SC-006): a second send in a race fails on the index and is answered 409
  `already_applied`. A rejected application stays live for the index, so a rejected student cannot apply again.
- **Rationale**: the index closes the double-send race without locks; withdrawal frees the pair for a new application
  (owner, 2026-12-08) while the old row stays for the employer.
- **Alternatives**: a stage-history table (not needed — the spec shows only the current stage and its time); an
  application per pair forever with re-activation (loses the Withdrawn row the owner wants kept).

## R2. Sent CV copy

- **Decision**: `application_cvs` (application_id PK/FK cascade, file_name, format, size_bytes, content bytea deferred,
  copied_at) written in the same transaction as the application by `INSERT … SELECT` from the student's `student_cvs`
  row, so the copy is exactly what was stored at that instant. No CV → 409 `cv_required`, nothing written.
- **Rationale**: owner answer (copy at apply time). Same storage as 006 (bytea, PDF only since 0.9.x), so the download
  code and headers are reused. Size is bounded by 006's 5 MB limit.
- **Alternatives**: referencing `student_cvs` (changes when the student replaces it); object storage (none in the stack).

## R3. Optimistic concurrency for stage changes

- **Decision**: every employer change sends the `version` it saw; `UPDATE … SET stage=…, version=version+1 WHERE id=:id
  AND version=:v AND stage <> 'withdrawn'` and the access condition; 0 rows → re-read: missing/not allowed → the uniform
  404, otherwise 409 `application_changed` (FR-011, US3-8). The student's withdraw and Undo use the same mechanism:
  Undo sends the version the withdrawal returned and restores the previous stage only if nothing changed since
  (US2-3); the previous stage is kept in `withdrawn_from`.
- **Withdraw and Undo** first lock the caller's row (`SELECT … WHERE id=:id AND profile_id=:me FOR UPDATE`; none →
  404 `application_not_found`, one body for unknown and foreign), then sample wall time with `clock_timestamp()` (not
  `now()`, which is frozen at transaction start) and classify in this order: **stage** first, then **version**, then
  time. Withdraw: hired / rejected / withdrawn → 409 `not_withdrawable`; stale version → 409 `application_changed`;
  else set `withdrawn`, `withdrawn_from`, `withdrawn_at = clock_timestamp()`, version +1. Undo: not withdrawn → 409
  `application_changed`; stale version → 409 `application_changed`; `clock_timestamp() - withdrawn_at > 10 s` → 409
  `undo_expired` (so an Undo that waited on the lock past expiry is refused); else restore `withdrawn_from`, clear the
  withdrawal fields, version +1. A unique violation on
  `uq_applications_live` (the student applied again meanwhile) → rollback, 409 `already_applied`. A withdrawn row
  cannot be moved by the employer (their UPDATE requires `stage <> 'withdrawn'`); an employer write that wins before
  the withdrawal makes the withdrawal stale (409). Forced-order tests cover: withdraw wins → stage write 409; stage
  write wins → withdraw 409; re-apply vs Undo; Undo twice; an Undo that waits on the lock past expiry; a withdrawal of
  a hired row with a stale version (→ `not_withdrawable`, stage wins).
- **Every unique / FK violation** is caught after a rollback of that transaction, mapped by constraint name only
  (`uq_applications_live`, `fk_applications_vacancy`); any other integrity error is a 500.
- **Rationale**: same pattern as vacancies (`version`) and profiles; no lost updates, no locks held across requests.

## R4. Access rule

- **Decision**: employer routes live under `/api/company/vacancies/{vacancy_id}/applicants…` behind 002's `vacancy_db`
  guard. Each request reads the application joined to the vacancy with `vacancies.employer_id = :me` and
  `applications.vacancy_id = :vacancy_id`; anything else → one 404 `applicant_not_available` body (FR-013, SC-003).
  Vacancy status does not matter (ia.md: applicants are never touched by a status change). The 011 visibility setting
  is not read (owner). Student routes read only `applications.profile_id = my profile`; another student's id → the
  same 404 `application_not_found`. Ids outside 1..2147483647 → the normal 404 (011 review lesson).
- **Withdrawn rows**: the employer read model returns only `{id, full_name, applied_at, withdrawn_at, stage}` for them; the
  CV route answers 404 (FR-012).

## R5. Applying

- **Decision**: `POST /api/student/opportunities/{id}/application {note?, cv_id}` in one transaction: `SELECT … FOR
  SHARE` the vacancy row (blocks a concurrent status / deadline UPDATE and DELETE until commit), then check
  `rules.accepting_applications(vacancy, now)` with `now` read **after** the lock (otherwise 409 `vacancy_not_accepting`
  with `status`, as 002 prepared); the student's CV must exist (409 `cv_required`) and its id must equal `cv_id` — the CV
  the dialog showed (409 `cv_changed` with the current CV metadata, so the dialog shows it and asks again); insert the
  application and `INSERT … SELECT … FROM student_cvs WHERE profile_id = :me AND id = :cv_id` (the copy itself is
  bound to the reviewed CV); zero rows copied → rollback, then a fresh read decides 409 `cv_required` (no CV now) or
  409 `cv_changed` (another CV now) — the unreviewed file is never copied. A unique violation →
  rollback, then read the live application in a new transaction for the 409 `already_applied` brief (if it has been
  withdrawn meanwhile, answer 409 `already_applied` with `application: null` — the client refetches). The note is
  trimmed, ≤ 500 characters, no NUL characters (422 otherwise), stored as plain text. The copy keeps the CV store's PDF
  and size rules because it copies a row that passed them; the download reuses 006's header helper.
- **Tests force both orders** of apply vs pause / close / delete with two connections and an advisory-lock or event
  hook between the lock and the insert, plus a deadline that passes while apply waits, and a CV replacement between
  the `cv_id` check and the copy.
- **Rationale**: matches 002's documented contract for the future applying feature.

## R6. Emails: an outbox with retries (owner: guaranteed delivery to the email service)

- **Decision**: the stage change (or interview edit) inserts one `application_emails` row **in the same transaction**,
  holding an immutable snapshot of what the email says: `application_id`, the application `version` it describes,
  `kind` (interview / interview_updated / offer / hired / rejected), recipient email, vacancy title, company name and,
  for interviews, `interview_at`, the employer's UTC offset in minutes (taken from the incoming ISO `at` before it is normalised; `timestamptz`
  keeps only the instant), location and note. A refused or no-op change writes nothing (US4-4).
- **Sender**: one asyncio loop started in the app lifespan (`src/applications/outbox.py`), every 5 s: in a short
  transaction claim due rows with `FOR UPDATE SKIP LOCKED` — only the oldest open row of each application (`NOT EXISTS`
  an earlier open row for the same application), so emails leave in change order per application even with several
  workers — set a fresh `claim_token` (uuid) and `locked_until = clock_timestamp() + 2 min`, commit; send with **no
  transaction open** through `src/auth/emailer._send_email` extended with an optional idempotency key, passing
  `application-email-<row id>` (Resend drops a repeat with the same key, so an accept-then-crash retry does not send
  twice) and a 30 s timeout (shorter than the lease); then finalize with `UPDATE … WHERE id = :id AND claim_token =
  :token` — a worker whose lease expired and whose row was re-claimed finalizes nothing.
- **Outcome**: accepted → `sent_at`, recipient and content cleared (metadata kept). A **temporary** failure (network,
  timeout, 429, 5xx) → attempt recorded, retried with backoff 30 s, 2 min, 10 min, 1 h, then every 6 h **without a
  limit**, and later emails of that application keep waiting behind it, so nothing is lost or reordered; after the 6th
  attempt and then daily, the log line `application_email_retrying application_id=<id> attempts=<n>` (no personal data)
  alerts the operator. A **permanent** rejection (4xx other than 429, e.g. an invalid recipient) → `failed_at`, log
  `application_email_failed application_id=<id>`, and the application's next email proceeds (retrying cannot help).
  Only sent or failed rows older than 30 days are deleted; open rows never expire. Inbox delivery and order are up to
  Resend.
- **Accepted risk**: Resend keeps an idempotency key for 24 h. If the provider accepted an email, the process died
  before recording it, and the sender stays down for more than 24 h, the retry may deliver a duplicate. A rare duplicate
  is preferred to a lost status email (owner chose guaranteed delivery); the retry log line makes it visible.
- **UI copy**: the employer toast says "<name> will get an email." (the response returns before the send).
- **Tests**: the sender function is replaced by a recorder; the loop is driven step by step (`run_once()`), never
  sleeping; overlapping changes with a delayed first send; temporary failures then success; a permanent rejection;
  accept-then-crash (same idempotency key on the retry); an expired worker finishing late (its finalize changes
  nothing).
- **SC-002 measurement**: `created_at` → `sent_at` is the metric; a test with a working recorder asserts it stays within
  one loop interval, and the quickstart walk checks each captured email appears within 10 s.
- **Cost**: Resend is already used for auth codes; a handful of emails per application. No paid AI.
- **Alternatives**: `BackgroundTasks` after commit (rejected: lost on failure or restart, wrong order across requests,
  content re-read later can describe a newer change).

## R7. Student list and catalogue status

- **Decision**: `GET /api/student/applications` returns all of the student's applications (newest first) with the
  vacancy title, company name, vacancy state for students (`accepting` / `paused` / `closed`), stage, dates, interview
  fields and the sent CV's file name; the client groups them into tabs. Count is small per student (dozens), so no
  paging. The catalogue list and details (004/010 read models) gain `application: {id, stage, applied_at} | null` for
  the signed-in student's live application, read with one extra left join (FR-004).
- **Rationale**: one request for the page; tab switching is instant.

## R8. Employer pipeline reads

- **Application-first**: the applicant read model starts from the application row (`vacancy_id` and owner checked) and
  joins the profile; it does NOT use 011's candidate eligibility (visibility, told, vacancy open, shared skill,
  threshold) and does not read the profile's current CV. Shared with 011: the profile-field mapping and
  `src/matching/score.py` only. `match` is 010's `MatchOut` shape, or `null` when the vacancy lists no skills
  (unscored). `ApplicantItem` also carries `degree` and, in the interview stage, `interview_at` (S5 needs both); the CV
  metadata is the sent copy's. Each read opens a fresh `REPEATABLE READ READ ONLY` transaction after the guard (011's
  pattern, not the guard's session). The student list orders by `(applied_at DESC, id DESC)` too.
- **Paging under change**: counts and pages are each a consistent snapshot; an applicant moved between two page requests
  may be skipped in the old stage or seen again in the new one — the client dedupes by id and refetches counts after
  each change.

- **Decision**: `GET …/applicants/summary` → counts per stage (one `GROUP BY`); `GET …/applicants?stage=&cursor=` →
  20 per page, newest first, keyset `(applied_at, id)` with an unsigned cursor (no ranking to protect; the cursor only
  encodes the last row and is validated); each row carries name, studies, applied date and the current match percent
  computed with `src/matching/score.py` for that page's 20 rows only. `GET …/applicants/{id}` → the full read model
  (011's `CandidateOut` fields + note + stage + interview + version + sent CV meta), `GET …/applicants/{id}/cv` → the
  sent copy. Each read runs in one `REPEATABLE READ READ ONLY` transaction after the guard, as 011.
- **Performance (SC-005)**: indexes `(vacancy_id, stage, applied_at DESC, id DESC)` and `(profile_id, applied_at DESC)`;
  `tests/applications/test_performance.py` with 500 applicants, p95 < 300 ms for summary + first page + detail.

## R9. 011 interplay

- **Decision**: 011's candidates query, candidate page and candidate CV route exclude profiles that have a
  non-withdrawn application to that vacancy (`NOT EXISTS`), FR-014. After a withdrawal the student may qualify as a
  candidate again under 011's own rule. A candidate who applies while the employer views the candidates list disappears on the next
  request; their candidate page answers "not available" and the employer finds them in Applicants.

## R10. Privacy, caching, logs

- **Decision**: `_is_private` gains `/api/student/applications`, `/api/student/opportunities/{id}/application` and the
  `/api/company/vacancies/{id}/applicants` tree; the access-log query filter extends to the applicants routes (cursor).
  Notes and contacts are never logged. The SPA keeps applicant and application data under account-scoped keys removed
  by `private-data.ts` on sign-out (and cross-tab events, 011). Beyond removing queries: CV downloads use 011's abort
  registry and check the account after the await before saving; pending mutations, their results and the Undo toast
  callback are dropped; after a 404 or a Withdrawn answer the old detail is evicted. Revocation governs new reads, not
  files the employer already downloaded.
- **Envelope**: errors use the existing FastAPI shape `{"detail": {"code", "message", …}}`; 422 validation errors keep
  FastAPI's shape without echoing input values for these routes. Role guards keep their usual 401 / 403; the uniform
  404 applies within the employer role (another employer, wrong vacancy, unknown id) — `vacancy_not_found` for the
  collection routes, `applicant_not_available` for one applicant and its CV and stage.

## R11. Time

- **Decision**: the interview is one `timestamptz` (`interview_at`) entered as local date + time in the employer's
  browser and sent as ISO with offset; `interview_location` (text ≤ 300: a URL or a place) and `interview_note`
  (≤ 500). The student sees it in their local time; the email states the time with the employer's UTC offset.

## R12. Test data

- **Decision**: `matching_seed --applications` (isolated databases only, 011 guard) adds applications in every stage to
  the 011 candidates set: realistic invented notes, interview details, a withdrawn-and-reapplied pair, a rejected
  student, a student who hid themselves (011) but applied, and a student who replaced their CV after applying.

## R13. Deleting a vacancy without applications (FR-019 – FR-021)

- **Decision**: 002's `DELETE /api/company/vacancies/{id}?version=` drops its draft-only rule and deletes when
  `NOT EXISTS (SELECT 1 FROM applications WHERE vacancy_id = :id)` (any stage, withdrawn included) — "no applications
  now": after a student account is purged (its applications cascade), the vacancy becomes deletable (owner). The
  zero-row fallback is replaced by an explicit classification: missing / another employer's → 404 `vacancy_not_found`;
  other version → the existing version conflict; applications exist → 409 `has_applications` "Students have applied to
  this vacancy. Close it instead." (when the vacancy is already closed the UI shows the message without a Close
  button). `applications.vacancy_id` is `ON DELETE RESTRICT` with the named constraint `fk_applications_vacancy`: a
  race (an application committed after the delete's check) fails the delete on that FK → rollback → the same 409; an
  apply that waits on the `FOR SHARE` lock of a vacancy then deleted finds no row → 404 `opportunity_not_found`. Tests
  force both winners with two connections. `has_applications` is on every vacancy projection (list item, detail, write
  answers, conflict payload).
  `match_reasons` and `vacancy_skills` cascade as today.
- **Students**: after a delete the catalogue and Matches answer 200 without the item and details answer 404
  `opportunity_unavailable`; Matches rebuilds from active vacancies on each read, so a regression test on a fresh fetch
  (a vacancy that was ranked before) is enough. The FK race test pauses the DELETE statement itself after its
  `NOT EXISTS` snapshot (a hook or a lock the apply holds) so the apply commits in between and the FK path is exercised. The vacancy's 011 candidates and any open
  employer tabs get the existing "not available" / not-found states.
- **UI**: Delete moves into every status's "⋯" menu, shown only when `applications_count = 0` (the vacancy read model
  gains `has_applications`); confirmation dialog states it cannot be undone.
- **Alternatives**: soft delete (hidden rows, more states everywhere); cascading applications (owner rejected).

## R14. Details of a paused or closed opportunity the student applied to (US2-5)

- **Decision**: `GET /api/student/opportunities/{id}` answers for a vacancy that is not active (paused, closed, past
  deadline) **only** when the caller has an application to it in any stage (withdrawn included); drafts, deleted
  vacancies and other students' history stay 404. The answer gains `state: accepting | paused | closed` (computed from
  status and deadline) and `application` = the caller's live application brief or `null`. The catalogue list is
  unchanged (active only). Matches items inherit `application` from the catalogue item shape (`MatchItemOut` extends
  it), filled for the caller only.
