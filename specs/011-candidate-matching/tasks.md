---

description: "Task list for 011 Recommended Candidates"
---

# Tasks: Recommended Candidates

**Input**: Design documents from `/specs/011-candidate-matching/` — [spec.md](./spec.md), [plan.md](./plan.md),
[research.md](./research.md), [data-model.md](./data-model.md), [contracts/candidates-api.md](./contracts/candidates-api.md),
[ui-spec.md](./ui-spec.md) (Approved 2026-12-07, round 1 + 1a + 1b), [quickstart.md](./quickstart.md).

**Tests**: Included. pytest on `novio_test` only, in schema `w011` (`PGOPTIONS='-c search_path=w011'`,
`TEST_DATABASE_URL` = the main `.env` `DATABASE_URL` with the database name replaced by `novio_test` — never print it;
`--basetemp` in the session scratchpad; never two pytest runs at once). Playwright + axe with a mocked API that returns
the real JSON shapes (010's `match` included), one spec per user story (`design-system/quality.md`). A test task
written before its code is expected to fail first; it is finished only when its code task makes it pass.

**Agents**: **(ui-builder)** → `ui-builder`; **(sol)** → `implementer-sol` (access, privacy, concurrency, database
upgrades); **(docs-sync)** → `docs-sync`; **(verifier)**, **(design-qa)**, **(quickstart-runner)**, **(code-reviewer)**
→ those agents; **(main)** → the main session; every other task → `implementer`. Invented data only — never real CVs
or personal data.

**Format**: `[ID] [P?] [Story] Description` — [P] = can run in parallel (different files, no open dependency).

## Phase 1: Setup

- [X] T001 (sol) Test schema and skeleton: create schema `w011` in `novio_test` if missing (never touch `public` or
  another worktree's schema), `src/candidates/__init__.py`, `tests/candidates/__init__.py`; run `uv run pytest
  tests/matching -q` in `w011` with the recipe above and record the command (no secrets) in `tests/candidates/README.md`

---

## Phase 2: Foundational (blocks all stories)

- [X] T002 (sol) Visibility columns on `StudentProfile` in `src/profiles/models.py` — `visible_to_employers` "boolean
  NOT NULL DEFAULT true", `visibility_changed_at` "timestamptz, nullable", `visibility_told_at` "timestamptz, nullable"
  (data-model) — and the idempotent upgrade in `src/scripts/create_tables.py` (one `ALTER TABLE student_profiles ADD
  COLUMN IF NOT EXISTS …` for the three; existing rows `true` / NULL / NULL, so existing students stay untold, FR-015a);
  test `tests/scripts/test_visibility_upgrade.py`: every profile row, `version` and `updated_at` kept; a second run
  changes nothing
- [X] T003 (sol) Signed keyset cursor in `src/candidates/cursor.py` (research R3): `encode(vacancy_id, percent,
  updated_at, profile_id) -> str` = base64url JSON + HMAC-SHA256 keyed by `settings.secret_key` (`src/config.py`, never
  logged); `decode(token, vacancy_id)` raises `InvalidCursor` on a bad signature, another vacancy, malformed JSON or wrong
  types; tests `tests/candidates/test_cursor.py`
- [X] T004 (sol) Read model in `src/candidates/repository.py` (research R2, R5): `read_candidates(employer_id,
  vacancy_id, now, after: CursorKey | None, limit)` and `read_candidate(employer_id, vacancy_id, profile_id, now,
  with_cv_bytes: bool)`, each in ONE new `SessionMaker.begin()` transaction with `SET TRANSACTION ISOLATION LEVEL
  REPEATABLE READ, READ ONLY` (as `src/matching/repository.read_matches`), opened after 002's guard. The vacancy must be
  the employer's (else `VacancyNotFound`); state `not_open` unless `rules.visible_in_search(now)` holds as a SQL
  condition; `not_enough_data` when it lists no skills. Candidates: one statement selecting profiles with
  `visible_to_employers AND visibility_told_at IS NOT NULL` and an `EXISTS` on `student_skills` sharing a key with the
  vacancy, aggregating saved keys (`array_agg`), `looking_for_fields`, `updated_at`; score with
  `src.matching.score.score` (reuse, do not copy), keep ≥ `MIN_PERCENT`, order `(percent desc, updated_at desc, id desc)`,
  return `total`, the slice strictly after `after`, at most `limit` rows, and the next key. `read_candidate` applies the
  same rule to one profile (FR-017) and loads in the same transaction the profile, projects, languages, saved skill names
  in saved order, `users.email`, contacts, CV metadata and, when asked, the CV bytes; any failed condition → `None`.
  Tests `tests/candidates/test_repository.py` with realistic invented profiles, including races committed between the
  guard and the read (hide, close, skill edit, CV replace / delete) never returning data the snapshot forbids
- [X] T005 [P] Response schemas in `src/candidates/schemas.py` per the contract: `CandidateItem`, `CandidatesOut`
  (`state`, `vacancy {id, title, status, closed_by}`, `total`, `items`, `next_cursor`), `CandidateOut` with explicit
  fields only (data-model "Candidate profile", research R8 — no `StudentProfileOut` reuse, no visibility, analysis,
  suggestion or AI fields); `match` = 010's `MatchOut.from_score(...)` with `reason = None` (010 unchanged)
- [X] T006 (sol) Headers and logs (research R10): extend `_is_private` in `src/main.py` to match
  `/api/company/vacancies/{id}/candidates` and below and `/api/student/profile/visibility` and below (010's bases and
  headers unchanged), so the `check_origin` middleware and the 500 handler set `Cache-Control: no-store`; add a filter on
  the `uvicorn.access` logger, installed at app start, that removes the query string from records for the candidates
  routes only. Tests `tests/candidates/test_headers_logs.py`: no-store on 200, 401, 403 (role and `origin_not_allowed`),
  404, 422 and a forced 500 for every new route; a real `uvicorn.access` record for a cursor request has no query string;
  other routes' records unchanged

**Checkpoint**: columns, cursor, read model, headers and log filter exist and are tested.

---

## Phase 3: User Story 1 — See the students who match my opportunity (P1) 🎯 MVP

**Goal**: an employer sees the ranked candidates of an open vacancy, 20 at a time, and the top three on the vacancy page.

**Independent test**: spec US1 — hidden, untold, no-skills and 24 % students absent; percents equal the student's.

- [X] T007 (sol) [US1] Contract tests `tests/candidates/test_candidates_api.py` (fail first): each state (`candidates`,
  `no_candidates`, `not_enough_data` with a legacy open vacancy without skills inserted directly, `not_open` for draft /
  paused / closed / past deadline); a legacy optional-only vacancy (only Nice skills, inserted directly) returns `required`
  as 010 does; ordering with ties on percent (equal and different `updated_at`); exactly 24 % absent and 25 % present;
  hidden and untold absent; `limit` 3 and 20, 0 and 21 → 422; paging (R3): percent falls and rises between pages, an
  empty page after a cursor (state `candidates`, `items: []`, `next_cursor: null`), a cursor from another vacancy or
  tampered → 422 `invalid_cursor`; another employer's vacancy → 404 `vacancy_not_found`; anonymous → 401; a student →
  403; an employer without company profile → 403; SC-001: for the same invented student, the percent equals
  `GET /api/student/opportunities` (catalogue item) and `GET /api/student/opportunities/{id}`, and `GET
  /api/student/matches` when the vacancy is in their fresh top ten (AI off / stand-in transport — never a live call)
- [X] T008 (sol) [US1] `GET /api/company/vacancies/{vacancy_id}/candidates` in `src/candidates/router.py` (002's
  `vacancy_db` guard from `src/vacancies/router.py`, then `read_candidates`; `cursor`, `limit` 1–20 default 20; no
  logging of cursors, names or bodies); include the router in `src/main.py` (after T006)
- [X] T009 (ui-builder) [US1] Wire S1 and S3 (ui-spec §2 S1, S3): `frontend/src/features/candidates/api.ts`, `hooks.ts`,
  `model.ts` (map the contract to `CandidateItem`; normalise 010's empty `required` / `nice` groups `{have: [], lack: []}`
  to `null` so the optional-only line shows), `CandidatesPage.tsx` rendering the approved `views/CandidatesView.tsx`;
  route `/company/vacancies/:id/candidates` under the employer layout in `frontend/src/app/router.tsx`;
  `useInfiniteQuery` with account-scoped keys shared with S2 / S3 (`["candidates", accountId, vacancyId, …]`),
  `staleTime: 0`, `gcTime` 60 s, `refetchOnMount: "always"`; append only `profileId`s not yet shown (R3); an empty cursor
  page ends the list; `loaded` / `from` in the address so Back restores the pages and focuses the row (or the heading if
  it is gone) after revalidation; `not_open` or 404 removes the list, the entry and cached candidates of that vacancy;
  candidate queries removed on sign-out / account switch in `frontend/src/features/auth/private-data.ts`. S3: render
  `views/CandidatesEntry.tsx` in the `candidates` slot of `VacancyPageView` from `VacancyPage.tsx` with `limit=3`, open
  vacancies only, below Applicants (approved 1b). Remove the old demo route `/company/candidates/:id`
  (`CandidateTemplate`) from `frontend/src/app/router.tsx` and every in-app link or demo notification pointing to it;
  keep the template in the styleguide and move its e2e to the styleguide path
- [X] T010 (ui-builder) [US1] `frontend/e2e/candidates.spec.ts` (mocked API with real JSON shapes): S1 states (default,
  loading, Show more + more-error, optional-only from a 010-shaped `match`, no candidates, not enough data, draft,
  paused, closed, closed-deadline, error + Try again), no repeated row after a page whose ranks moved, empty last page,
  account switch drops the list; S3 entry (top three, "See all N", nothing for draft / paused / closed, error keeps the
  page usable); axe on S1 and S3 at 1440 and 390

**Checkpoint**: US1 works on its own (list + entry).

---

## Phase 4: User Story 2 — Open a candidate's full profile, contacts and CV (P1)

**Goal**: the candidate page and the CV download, reachable only through the rule (FR-017).

**Independent test**: spec US2 — the same address by another employer or after a hide → "This candidate is not available".

- [X] T011 (sol) [US2] Tests `tests/candidates/test_access.py` and `tests/candidates/test_cv.py` (fail first): page
  fields exactly as the contract (FR-008–FR-011) and none of FR-012's (no analysis, suggestions, AI sentence, visibility
  fields, other account fields); email and only filled contacts; one 404 `candidate_not_available` body, byte-identical,
  for another employer, unknown vacancy or profile, hidden, untold, no saved skills, 24 %, vacancy not open; anonymous
  → 401 and a student → 403 on the page and the CV; CV download headers as 006 (`Content-Disposition` with the stored
  cleaned name, `nosniff`, sandbox CSP, `Cache-Control: no-store`), no CV → the same 404; 006's owner routes unchanged
- [X] T012 (sol) [US2] `GET …/candidates/{profile_id}` and `GET …/candidates/{profile_id}/cv` in
  `src/candidates/router.py` (after T008) using `read_candidate` (CV bytes read in the same snapshot, a plain `Response`
  as `src/cv/router.download_cv`, research R7)
- [X] T013 [US2] `tests/candidates/test_performance.py` (SC-004, research R11, after T012): 500 invented students that are
  visible, told and each score ≥ 25 % on one vacancy of 6 skills (asserted before measuring); through the HTTP API with
  the guard, 30 requests each for the first page and a candidate page; p95 < 300 ms each; marked like 010's
  `tests/matching/test_performance.py`
- [X] T014 (ui-builder) [US2] Wire S2 (ui-spec §2 S2): `CandidatePage.tsx` rendering the approved `views/CandidateView.tsx`;
  route `/company/vacancies/:id/candidates/:profileId`; same key family, `staleTime: 0`, `refetchOnMount: "always"`;
  "Download CV" via `apiBlob` saving with the stored name — a 404 refetches S2, which then shows "not available" or
  "No CV uploaded"; a 404 page answer removes this candidate from the cached list and entry; contact links `mailto:` /
  `tel:` / `wa.me` / `t.me` / URLs with `rel="noopener noreferrer"`, no previews (research R6); "← Candidates" returns
  with `from`
- [X] T015 (ui-builder) [US2] Extend `frontend/e2e/candidates.spec.ts`: S2 states (default, minimal, long-text, no CV,
  low match, loading, not available, error + Try again), Download CV request and the 404-on-download path, email first,
  links carry `noreferrer`, Back from S2 restores the list pages and focus (or the heading when the row is gone after
  revalidation), axe at 1440 and 390

**Checkpoint**: US1 + US2 give the employer the whole flow.

---

## Phase 5: User Story 3 — Know that employers see me, and hide myself (P1)

**Goal**: the setting, the onboarding line and the one-time notice (FR-013–FR-016, FR-015a).

**Independent test**: spec US3 — hide → gone from the employer's next load; untold student absent until the notice is answered.

- [X] T016 (sol) [US3] Tests `tests/profiles/test_visibility.py` (fail first; candidate checks through T004's read model):
  `StudentProfileOut` from GET, POST, PUT and the PUT 409 payload carries `visible_to_employers`,
  `visibility_changed_at`, `visibility_notice`; profile POST with `visibility_line_shown: true` creates a told profile
  (a candidate once a matching skill is saved, never a notice), without it or `false` an untold one (notice, not a
  candidate); a pre-011 row (told NULL) is not a candidate; `PUT /api/student/profile/visibility` true / false marks
  told, `visibility_changed_at` changes only when the value changes, repeat is idempotent, `version` and `updated_at`
  unchanged, a profile form PUT with the old version still succeeds afterwards, 010 `rev` and a ready `match_reasons`
  sentence unchanged; `POST /api/student/profile/visibility/notice` marks told only — a PUT false followed by a notice
  POST leaves the student hidden; 403 without a profile and for an employer; profile PUT rejects or ignores visibility
  fields
- [X] T017 (sol) [US3] Implement: schemas in `src/profiles/schemas.py` (`visibility_notice = visibility_told_at is None`;
  `StudentProfileIn` for POST gains optional `visibility_line_shown: bool = False`, PUT does not), POST sets
  `visibility_told_at = now()` only when the flag is true (`src/profiles/repository.py`), and in `src/profiles/router.py`
  `PUT /api/student/profile/visibility` (the single atomic UPDATE of research R4 — `updated_at = updated_at`, no
  `version` bump, never `update_student`) and `POST /api/student/profile/visibility/notice` (`visibility_told_at =
  COALESCE(visibility_told_at, now())` only); both return the partial object of the contract
- [X] T018 (ui-builder) [US3] Wire S4, S5, S6 (ui-spec §2): the `visibility` prop of `StudentProfileView` from
  `StudentProfilePage.tsx` with the PUT; the answer is merged into the cached profile (never via the profile update hook,
  which resets 010 data); toast on success, nothing flips on failure; S5 onboarding POST sends `visibility_line_shown:
  true` (the line is above the submit in `StudentOnboardingView`); S6 `VisibilityNoticeView` mounted once in the student
  layout (`frontend/src/app/layouts/layouts.tsx`) when `visibility_notice` is true — OK calls the notice POST, Hide calls
  the PUT with `false`, Esc / X close without a request and it returns on the next visit
- [X] T019 (ui-builder) [US3] Extend `frontend/e2e/profiles.spec.ts`: visibility block visible / hidden / saving / save
  fails; the setting's button is in the first viewport at 1440 on the profile page (SC-006); onboarding line and the
  POST flag; notice OK, Hide, Esc returns next visit, save fails stays open; axe on the notice and the profile at 1440 and
  390

**Checkpoint**: all three stories done.

---

## Phase 6: Data, docs and checks

- [X] T020 Realistic invented candidates set in `src/scripts/matching_seed.py`, new flag `--candidates` only (existing
  modes unchanged), research R12: two employers; ten open opportunities with tasks, requirements and conditions plus
  paused, draft, closed, a legacy open one without skills and a legacy optional-only one (inserted directly); ≥ 26
  students matching the main opportunity with a tie at the page edge, exactly 24 % and 25 %, one hidden, two untold, one
  without saved skills, one without a CV (every other student has an invented PDF CV), one without profile contacts;
  every student with education, About, two or three projects, languages; the reviewer's best-fit student per opportunity
  in `specs/011-candidate-matching/reference/best-fit.json`, written before any run; a `--check-best-fit` mode that
  ranks through `src/candidates/repository.read_candidates` (no second sort) and prints, for each of the 10, whether the
  best fit is in the first three and the total out of 10; accounts and passwords printed; tests in
  `tests/scripts/test_matching_seed.py`
- [X] T021 (docs-sync) Apply ui-spec §5 to `design-system/ia.md` (a separate 011 flow for recommended candidates with
  `/company/vacancies/:id/candidates` and `/:profileId`, keeping the future applications flow 4 from the backlog;
  `/app/profile` visibility block; "candidate match" vocabulary; CV readable by a matching employer as an 011 exception)
  and `design-system/templates.md` (Browse results-only variant; Detail (employer) without status actions)
- [X] T022 (main) Run SC-005 (`--check-best-fit`) on an isolated local database seeded by T020 and record the result in
  `specs/011-candidate-matching/reference/sc005.md`
- [X] T023 (verifier) Full checks: `uv run pytest` (schema `w011`), `npm run build`, `npm run lint`, `npm run lint:css`,
  `npx playwright test` — real output
- [X] T024 (design-qa) Design QA (`/speckit-design-qa`, after_implement hook); the main session saves the report to
  `specs/011-candidate-matching/design/qa-report.md`
- [X] T025 (quickstart-runner) Walk `quickstart.md` in a headless browser against servers the main session starts hidden
  on the isolated seeded database
- [X] T026 (docs-sync) README, CHANGELOG, `specs/backlog.md` (US-23 ✅), quickstart and these checkboxes; the version
  (0.11.0) and `pyproject.toml` / `uv.lock` / `frontend/package.json` / `package-lock.json` at the PR, after the owner's
  word
- [X] T027 (code-reviewer) Review the diff before the PR is proposed; findings fixed as a class

---

## Dependencies

- T001 → T002–T006. T002 before T004. T003, T005 [P] with T004. T006 before T008.
- US1: T007 → T008; T009 may start on the mocked API after T005; T010 after T009.
- US2: T004 and T008 → T011 → T012 → T013; T014 after T012 (and T009 for the shared keys); T015 after T014.
- US3: T002 and T004 → T016 → T017 → T018 → T019. Independent of US1/US2 on the student side.
- T020 after T017 and T008 (`--check-best-fit` uses the read model; the seed sets told / untold). T022 after T020.
- T023–T027 last, in that order. One heavy run at a time (pytest, build, Playwright) across all agents.

## Parallel examples

- After Phase 2: backend US2 and US3 by implementer-sol, one agent at a time on pytest; ui-builder takes T009–T010
  meanwhile on the mocked API.
- T005 alongside T003 / T004; T021 any time.

## Implementation strategy

MVP = Phase 1–3 (employer sees ranked candidates). US2 completes the employer flow; US3 is required before release
(owner: visibility needs the notice and the opt-out) — 011 ships only with all three.
