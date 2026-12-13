# Changelog

All notable changes to Novio are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and the project uses [Semantic Versioning](https://semver.org/) (pre-1.0: each delivered feature is a minor version).

## [Unreleased]

## [0.16.1] - 2026-12-13

### Upgrade order
1. Back up the database.
2. No database step is needed; there are no API, database, secret or configuration changes.
3. Switch traffic to the new API and SPA in one image.

### Rollback
Rollback to 0.16.0 with no data step. The demo settings page returns at `/app/settings` and `/company/settings`.

### Fixed
- Removed Settings from both account menus and Notification settings from the employer notification bell. The demo page used invented data and reported success for Update password and Delete account without changing anything. `/app/settings` now leads to the student profile and `/company/settings` to the company profile until the real settings page ships.

## [0.16.0] - 2026-12-13

### Upgrade order
1. Back up the database.
2. Run `uv run python -m src.scripts.create_tables` with the new image before it takes traffic. It has nothing to do; there are no table changes.
3. Switch traffic to the new API and SPA in one image. No new secret is needed.

### Rollback
Rollback to 0.15.0 with no data step. The new section addresses then open the home page. A page opened before the upgrade keeps the long form; its saves are still accepted. After a conflict, a second save from such a page replaces the whole profile with that page's copy.

### Added
- Every section of My profile has its own Edit button and short form, with Cancel and Save directly after the fields. Projects and work experience are edited one entry at a time, with add, change and confirmed removal.
- A profile change in another tab no longer costs either change: the conflict is explained, typed text stays, and saving again replaces only this section or entry. An entry removed elsewhere can be saved as a new one.
- API: `PUT /api/student/profile/sections/{about-you, studies, looking-for, languages, contacts}` and `POST`, `PUT` and `DELETE` under `/api/student/profile/projects` and `/experiences`; each request includes `version` and `account_id`.
- The student's own profile answer now has an `id` for each project and work experience entry; employer answers do not.

### Changed
- The long Edit profile form is gone; old links to it open the matching section. Profile Analysis steps, Career and the "Add" buttons open their section directly and return. A step without a section says "Open profile".
- Saving without changes sends nothing. Leaving during a save waits for the answer, so a failed save does not lose the text.
- The whole-profile PUT stays for pages opened before the upgrade and keeps the ids of unchanged lists.

### Fixed
- A non-finite GPA such as "NaN" and a web address that passes 200 characters only after `https://` is added answer 422 at the field instead of 500. The address rule also covers the company profile.

## [0.15.0] - 2026-12-12

### Upgrade order
1. Back up the database.
2. Run `uv run python -m src.scripts.create_tables` with the new image before it takes traffic (`deploy/pull-release.sh` does this, runs the smoke check, and rolls back to the previous image by itself if the smoke check fails). It adds the enum `experience_kind`, the table `student_experiences`, and relaxes `ck_profile_analyses_strengths_length` to `<= 5`. There is no backfill and no column changes.
3. Switch traffic to the new API and SPA. No new secret is needed.

### Rollback
Rollback to 0.14.1, after the database backup, with 0.14.1 running:

1. Count the analyses 0.14.1 cannot read (every such student gets a 500 on the analysis state until step 2):
   `SELECT count(*) FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';`
2. Delete them: `DELETE FROM profile_analyses WHERE improvements @> '[{"section":"experience"}]';`
3. Repeat step 1: expect 0. The rows of `profile_analysis_runs`, `profile_refinement_calls`, `career_results`, `match_reasons` and `student_experiences` are not changed.
4. `GET /api/student/profile-analysis` for an affected student now returns 200 with `has_saved: false` and `analysis: null`, and the daily quotas are unchanged; the student runs a new analysis.

Career results lose their experience evidence and show as out of date; stored match reasons still show. The relaxed strengths check stays, and 0.14.1 handles an analysis with no strengths. The table `student_experiences` stays unused. To upgrade again, start 0.15.0 and run `create_tables`; it changes nothing, and the experience entries come back.

### Added
- Students can add work experience in their profile: role, organisation, kind (job, internship, part-time, volunteering, freelance), start and end month or "current", and a description. Entries are ordered by dates automatically, current first. The section is optional: nothing in the product asks for it or penalises its absence. It is shown on My profile and, to employers, on candidate and active-applicant details.
- Profile Analysis reads work experience: readiness is five skills and one project or work experience, cards can improve an experience description, and guided steps open Edit profile at Work experience.
- Career recommendations and match reasons cite experience as evidence of the same standing as projects. Organisation and other private values are masked before any AI call.

### Changed
- The Profile Analysis prompt is rewritten from a rule list into a few principles, about half the length. An analysis with no strengths is now valid (empty improvements still fails). A card whose ready-made text is dropped as invalid is dropped whole.
- Career recommendations count as "done" only descriptions of what the student did; a project title or role is "related" at most. Matching wording names the opening's title rule precisely.
- Saving a profile without the `experiences` key keeps the stored entries; a list (including an empty one) replaces them.

## [0.14.1] - 2026-12-10

### Fixed
- Sign-up shows an email address the server refuses at the email field, with a clear message, instead of a password-length error. Sign-up and password reset now mark only the field the server names, and show the general error otherwise.
- The opportunities list keeps field, city and format filters from the address when a search or type change happens before the catalogue has loaded.

## [0.14.0] - 2026-12-10

### Upgrade order
1. Back up the database.
2. Run `uv run python -m src.scripts.create_tables` with the new image before it takes traffic. This adds 13 `vacancy_field` enum labels; 014 changes no rows.
3. Switch traffic to the new API and SPA. No new secret is needed.

### Rollback
0.13.1 cannot read the new field values, and they are stored in three places: `vacancies.field`,
`student_profiles.looking_for_fields`, and the `field` of each note in `profile_analyses.notes`. Check whether any
exist:

```sql
SELECT (SELECT count(*) FROM vacancies WHERE field::text IN ('finance','marketing','sales','hr','logistics','project_management','engineering','education','healthcare','law','media','graphic_design','translation'))
     + (SELECT count(*) FROM student_profiles WHERE looking_for_fields::text[] && ARRAY['finance','marketing','sales','hr','logistics','project_management','engineering','education','healthcare','law','media','graphic_design','translation'])
     + (SELECT count(*) FROM profile_analyses p, jsonb_array_elements(p.notes) n WHERE n->>'field' IN ('finance','marketing','sales','hr','logistics','project_management','engineering','education','healthcare','law','media','graphic_design','translation'));
```

- **Result 0** (nothing written yet): deploy the older image. The unused enum labels are harmless, because PostgreSQL
  cannot drop them.
- **Result above 0**: stop writes and restore the backup from step 1, then deploy the older image. Do not edit the
  rows by hand.

`deploy/pull-release.sh` rolls back to the previous image by itself when the smoke check fails. After such an
automatic rollback, run the same query and restore the backup if it is above 0.

### Added
- Students and employers can use 13 non-IT fields as well as the 11 IT fields and Other. Field pickers are grouped; students can choose up to three fields, and opportunities can be filtered by field.
- Career directions now have fields and show matching current opportunities, or say there are none right now. Saved recommendations remain current; the catalogue version stays 2 and no new AI run is needed.
- An idempotent demo seed is available with `ENVIRONMENT=development uv run python -m src.scripts.non_it_seed` (local `novio_qs*`, `novio_dev*` or `novio_test` databases only).

## [0.13.1] - 2026-12-10

### Fixed
- Career recommendations no longer fail when the AI returns malformed JSON, because the response shape is enforced by the provider.

## [0.13.0] - 2026-12-09

### Added
- Students can choose up to three kinds of work they would enjoy, or “Not sure yet”, and get up to three career directions from a catalogue of 43. Each direction shows checked profile evidence, a short reason and up to three open matching opportunities; answers or profile changes mark the result out of date. Limited to five successful runs per 24 hours.
- Career recommendations page at `/app/career`, after Opportunities in student navigation, with `GET`, `PUT /api/student/career/answers` and `POST /api/student/career/runs`.
- Career answers, results and runs are stored in three tables created idempotently by `create_tables`. The live AI release gate passed all 8 cases.
- Phone masking also catches numbers written with dots or mixed separators in profile analysis and matching.

## [0.12.0] - 2026-12-08

### Added
- Students can apply to an opportunity with their CV and an optional note, track applications on a new Applications page with tabs, and withdraw with a 10-second Undo. Application status appears on catalogue cards, opportunity details and Matches.
- Employers get an Applicants section above Candidates with stage counts, applicant pages with the CV sent at application time, and stage changes with interview details and stale-change protection. Applicants no longer appear among recommended candidates. The vacancy list and page now show the real number of applicants and new applicants (withdrawn ones are not counted).
- Status emails for Interview, Offer, Hired and Not selected are queued with changes and sent in order with retries. Set `EMAIL_CAPTURE_DIR` to capture emails locally; outside production without capture, nothing is sent.
- Vacancies with no applications can be deleted in any status. Seed applications with `python -m src.scripts.matching_seed --candidates --applications`.

## [0.11.0] - 2026-12-08

### Added
- Employers see students matching each open vacancy at 25% or more, ranked by the same match percent students see (Required 70 / Nice 20 / field 10), 20 at a time with “Show more”; the top three appear below Applicants on the vacancy page.
- Candidate pages show the full profile, vacancy match split, sign-in email, contacts and Download CV. Access is re-checked on every request; refusals share one “not available” response. Candidate and visibility routes are no-store, and candidate access logs omit query strings.
- Students can hide or show themselves to employers on My profile. New students see the visibility line during onboarding; existing students answer a one-time notice before becoming visible.
- Student profile visibility columns (`visible_to_employers`, `visibility_changed_at`, `visibility_told_at`) are added idempotently by `create_tables`.
- Sign-out in one tab ends the session in other tabs.

### Changed
- Seed candidate data with `python -m src.scripts.matching_seed --candidates` (isolated local databases only: `novio_test`, `novio_qs*`, `novio_dev*`); `--check-best-fit` checks the top-three best-fit result.

### Security
- Candidate access is checked for the employer’s own open vacancy and a visible student who matches it on every request; no AI is used.

## [0.10.0] - 2026-12-07

### Upgrade order
1. Back up the database.
2. Run `uv run python -m src.scripts.create_tables`. It creates `match_reasons` and `match_runs` with their enums and checks; existing rows are not changed. A second run changes nothing.
3. No new secret: matching sentences use the same `OPENROUTER_API_KEY` as profile analysis, already deployed since 0.9.1. An empty key turns the AI sentences off; percents and Matches still work.

### Added
- Matches page at `/app/matches`, first in the student navigation: up to 10 active opportunities with a match percent of at least 25, highest first (ties: newest first), no paging. A ranked list on the left and the selected match on the right; below 1024 px the match opens as a dialog. The selected row stays in the address, so Back from the details restores it. States: loading, matches, no matches, no skills, error with "Try again". New route `GET /api/student/matches`.
- Match percent on every opportunity: 70 points for the share of Required skills on the profile, 20 for Nice to have, 10 if the field is one the student looks for. It appears on catalogue cards with a one-line skills summary, in Matches and in the opportunity details, which split Required and Nice to have skills into "On your profile" and "Not on your profile" with counts. An opportunity with no skills shows "Not enough data to match" instead of a percent; a student with no saved skills sees no percents and a prompt to add skills.
- "Why it matches" sentence for each match. It is built from the skills at once; an AI sentence replaces it in place when ready, without moving or reordering rows, and also shows as "Why it fits" in the details. Sentences are written in the background when Matches is opened, usually within about a minute. They are stored in `match_reasons` and redone only when the profile, the skills or the opportunity change.
- Design system: Split view template (`/styleguide/templates/split`), the `MatchBars` styleguide section and patterns section 18, "A ranked set made for the user".

### Changed
- Catalogue cards keep their facts and sorts and gain the percent and the skills summary.
- AI sentences use OpenRouter with `deepseek/deepseek-v4.1-flash-1017` and a pinned zero-data-retention provider route. A sentence is shown only when it passes a mechanical check against the profile and opportunity text; the model returns none when it finds no real connection between a task in the opportunity and the student's About, projects or education.
- Limits: one run per student at a time, at most 12 runs per student per rolling 24 hours, each run up to 10 matches with a 150-second deadline, and a failed pair is retried at most 3 times. A failed or timed-out run never slows or breaks percents, Matches, the catalogue or the details.
- Privacy: only the student's education, About and project text and the opportunity description are sent to the provider. Name, contacts, CV file and account data are not sent; the same masking as profile analysis removes the student's name, emails, phone numbers, links, handles, city, CV file name and every stored contact value from the student and opportunity text first. Profile analysis now also masks the CV file name without its extension and keeps space-grouped round numbers such as "3 000 000". Students see only their own matches.

## [0.9.4] - 2026-12-07

### Fixed
- Find skills no longer drops a random line of listed skills on CVs with more than 30 technologies, because ScaleDown caps each skill type at 30; databases and cloud/DevOps platforms are now a separate type.

## [0.9.3] - 2026-12-07

### Changed
- CV upload pages are rendered in grayscale, lowering worker memory and upload size so long photo-heavy CVs no longer exceed the 25 MB cap.

## [0.9.2] - 2026-12-07

### Fixed
- Profile analysis no longer sends technology names such as Chart.js, Three.js or p5.js as `[link]`: a bare token ending in `.js` is never treated as a domain.
- ScaleDown no longer returns contact platforms (GitHub, LinkedIn, Telegram) from a CV header as skills, because they are removed before the upload.

### Changed
- "Find skills" redacts the CV before it leaves the server. Emails, phone numbers, links, domains, @handles and the student's name (also letter-spaced, plural or declined, e.g. Russian case endings) are blacked out, together with the email, phone, handles and links stored in the profile. Contact and profile links (`mailto:`, `tel:`, LinkedIn, Telegram, WhatsApp, Instagram, Facebook, VK, X/Twitter, Behance, Dribbble, Kaggle, LeetCode, Codeforces, Stack Overflow and Habr users, Medium authors, GitHub/GitLab profile pages) lose their visible label too, as do platform labels such as "GitHub | LinkedIn | Telegram" on a line that holds a contact. Repository, app and store links, technology names and ordinary words keep their text.
- The upload is a new image-only PDF (pages rendered at about 200 dpi, annotation appearances not drawn, output capped at 25 MB): it has no text layer, links or metadata. Redaction runs in the existing isolated PDF worker. If it fails, nothing is sent and the analysis ends as `failed`; the attempt counts against the daily allowance.
- A PDF with no text layer at all (a scan or photo) cannot be masked; it is sent as the same kind of image-only copy, with its content unchanged.

## [0.9.1] - 2026-12-07

### Upgrade order
1. Create the SecureString `/novio/production/scaledown-api-key` in the AWS console.
2. Add the `fetch-novio-scaledown-key` policy to `InstanceRole` through a change set, then install the updated scripts and run `refresh-openrouter.sh apply` on the host. Follow [deploy/README.md](deploy/README.md), section "ScaleDown key on an existing stack".

### Fixed
- CV skill search ("Find skills") no longer answers 503 `analysis_unavailable` in production: the API container now receives `SCALEDOWN_API_KEY`. `refresh-openrouter.sh apply` fetches both keys in one snapshot and one API recreate and fails before changing anything if the ScaleDown parameter is missing; `check` verifies both keys.

### Changed
- Fresh stacks take an explicit AMI ID (`Ami` is `AWS::EC2::Image::Id` with no default), so a newer AMI no longer replaces the server on its own.
- The instance role includes `AmazonSSMManagedInstanceCore` for Session Manager access (there is no SSH).

## [0.9.0] - 2026-12-06

### Upgrade order
1. Back up the database.
2. Run `uv run python -m src.scripts.create_tables`. This discards pre-release v1 profile analyses while keeping run history and quota, and widens the analysis card-count checks and the `student_skills` position check to 0..99.
3. Set `OPENROUTER_API_KEY` for profile analysis and wording. Production stores it in SSM at `/novio/production/openrouter-api-key`; follow the rollout, rotation and rollback steps in [deploy/README.md](deploy/README.md).

### Added
- Profile analysis page at `/app/profile/analysis` and a Profile analysis entry on My profile. It provides per-field feedback, strengths and steps that lead to Edit profile or Skills and back; students can hide a step.
- Analysis input includes studies, fields, position types, skills, projects, languages and About. Contacts in student text, including bare domains, are masked; name, contacts, links, city and CV are never sent. Demand skill labels that look like contacts are dropped.
- Analyses are marked out of date after profile or skill edits and can be updated manually. Limit: 5 per rolling 24 hours, counted separately from CV skills; at least 5 saved skills and 1 project are required. The page shows a checklist of missing requirements, and removing the last project hides a stored analysis until a project is added.
- Each target field gets one assessment paragraph in new analyses; older stored analyses continue to show their shown/missing lines. Up to 10 steps can be returned; the first five are shown, with “Show {n} more” and “Show fewer” controls. A step can offer a ready rewrite, a template with blanks, or AI questions in the “Improve with AI” dialog; wording is limited to 20 calls per rolling 24 hours.
- Empty field notes give a prompt to describe a relevant project, with a shared Edit projects action when multiple fields need feedback. Steps include evidence from the student's text, an issue, reason and action. Strengths cite evidence; old analyses still show their title and reason. AI lines slightly over their limit are shortened at a word boundary with an ellipsis; field notes match labels and keys without regard to case.

### Changed
- Profile analysis and “Improve with AI” wording use OpenRouter with `deepseek/deepseek-v4.1-flash-1017`, a pinned provider route and high reasoning effort. `OPENROUTER_API_KEY` is the provider setting; NeuralDeep settings and the ScaleDown analysis fallback are removed. ScaleDown remains responsible for CV skill extraction only.
- Prompt and JSON schemas are bundled assets; each generated item is validated against the bundled schema. `PROFILE_ANALYSIS_PROMPT_OVERRIDE` is available for development only.
- Skill profiles accept up to 100 skills. CV analysis has a 180-second deadline.
- Add-text steps (prepend or append) show no quote, and results say “Add at the start/end of …” rather than “Replaces”. Evidence matching ignores whitespace differences, including PDF line breaks.
- Stricter masking of names, phone numbers and profile handles in data sent to the provider changes the fingerprint of some profiles; their saved analyses must be re-run before “Improve with AI” works.
- Skills save accepts optional `keep_suggestions`.
- Skills aside is denser: no CV file line, compact waiting state, one action row and more room for suggestions.
- The stored CV panel omits format and size; CV dialogs omit the date, and the selected file is shown by name only. On phones, CV buttons are 40 px and the shortcut reads Manage CV or Add CV. Try again restores focus and remains available offline.
- Profile edit forms do not save on Enter when unchanged; focused fields stay clear of the sticky header and action bar. About supports 2,000 characters and project descriptions 1,500; paragraphs, line breaks and `- ` lists are shown, with project links on their own line as host and path.
- AI response strings are length-bounded before normalization.

### Fixed
- CV skill extraction now asks the provider to return only named skills written in the CV, excluding contact links, achievements, and inferred skills.
- CV skill extraction uses ScaleDown's current API host; the old host had become slow enough to time out.

## [0.8.0] - 2026-11-29

Feature `007-cv-skills`.

### Upgrade order
This release is breaking: the upgrade **deletes stored DOCX CVs** (the output says how many). Follow this order.
1. Stop the old backend.
2. Back up the database and check that the backup opens (`pg_restore --list` on it).
3. Run `uv run python -m src.scripts.create_tables`. It adds four tables and deletes stored DOCX CVs.
4. Uncomment `SCALEDOWN_API_KEY` in `.env` (it was commented out because 0.7.0 refuses unknown settings).
5. Start the backend and the frontend.

### Added
- CV skills: on `/app/profile/skills` a student starts an analysis of the stored PDF CV. The file is sent to the external
  ScaleDown Extract service. Found skills are only suggestions; they enter the profile after the student reviews and
  saves them.
- Skills can also be added and removed by hand: up to 30 skills, 40 characters each, with suggestions of known skills
  while typing.
- Limits: 5 analyses per rolling 24 hours and a CV of at most 10 pages. Password-protected, unreadable or too long PDFs
  are refused before anything is sent and are not counted.
- My profile shows a Skills section.
- `SCALEDOWN_API_KEY` setting (optional). Without it, analysis is unavailable and manual editing still works.
- New runtime dependencies: `httpx`, `pypdfium2`.

### Changed
- BREAKING: CV uploads are PDF only. Stored DOCX CVs are deleted by the upgrade.
- Replacing or removing the CV clears its suggestions; saved skills stay.
- The "Coming soon: Skills" placeholder on My profile is gone. Skills are not edited in Edit profile.

### Fixed
- Saving a student profile that kept one of its languages failed with a server error; it now saves.

## [0.7.0] - 2026-11-25

Feature `006-cv`.

### Added
- Student CV: upload, download, replace and remove one CV on the profile page. PDF and DOCX, 1 byte to 5 MB; the file
  type is checked by content as well as by name. Replace and remove ask for confirmation.
- CV API under `/api/student/cv` (read, upload, replace, remove, download). Only the owner can read or download the CV;
  employers cannot see it. Changes made in another tab are not overwritten silently.
- The CV is stored in the database (new `student_cvs` table, created by `create_tables`) and is deleted with the profile
  or account.
- Contract: `specs/006-cv/contracts/cv-api.md`.

### Changed
- The profile page no longer shows CV as "Coming soon"; the CV is not part of onboarding or the profile edit form.

## [0.6.0] - 2026-11-25

Feature `005-landing-role-choice`.

### Added
- Public landing page at `/`: the platform, its main capabilities and both roles, with Create account and Log in.
- Role step at the start of sign-up with nothing preselected; email and password follow. Going back keeps the role and
  the email.
- `POST /api/auth/verify-email` accepts an optional `role`, applied only when the code is correct.
- `main` landmark on the auth screens.

### Changed
- `/employers`, `/vacancies` and `/vacancies/:id` lead to `/`; signed-in users opening `/` go to their role's home.
- Auth wording is aligned to Log in / Create account; the Terms and Privacy line is removed.

### Fixed
- Changing the role and resubmitting sign-up within 60 seconds no longer creates the account with the first role.
- Row menus no longer close right after opening because of a late scroll event.

## [0.5.0] - 2026-11-24

Feature `004-student-opportunities` (backlog US-11 View Opportunities, US-12 View Opportunity Details, US-13 Search and
Filter Opportunities, and the research type of US-08).

### Added
- Student opportunities API: `GET /api/student/opportunities` (list) and `GET /api/student/opportunities/{id}`
  (details). Only vacancies that are open for applications are returned.
- Keyword search; filters by type (internship, vacancy, research), work format, city and field of work; sort by newest
  or closing soonest; 10 per page.
- "Research" opportunity type for employers when posting and editing, and among the position types in the student
  profile.
- Student Opportunities page (list with search, filters, sort and paging) and opportunity details page; search, filters,
  sort and page are kept in the address, and Back returns to the same list.
- Skill requirements show "x of y" only when at least one skill matches, never a bare count.
- Match, Apply and Save exist only in the design prototype; they arrive with later features.
- Salary as monthly amounts "from" and "to" (whole numbers 1 to 999 999 999) with a currency (KZT by default, also USD,
  EUR, RUB); `GET /api/catalog` lists `currencies` with their symbols.
- Contract: `specs/004-student-opportunities/contracts/opportunities-api.md`.
- 63 API tests and about 130 browser tests for the feature, plus 69 API tests and about 110 browser tests for the salary change.

### Changed
- The student menu has a single item, Opportunities. The demo pages Home, Applications and Saved redirect to it, and
  the demo notification bell is removed for students.
- Vacancy cards show the deadline and pass router state to the details page; work formats are exposed to the kit.
- Student browser scenarios moved from demo routes to the page templates.
- `salary` in the vacancy API and in both student endpoints is an object `{min, max, currency}` or `null` instead of free
  text; an amount outside the range, a non-integer or from above to is refused with 422 (from above to at `salary.max`).

### Upgrade
- Run `uv run python -m src.scripts.create_tables` to add the Research type and the salary columns. Old text salaries that
  are a plain amount become that amount in tenge; other texts stay in the old column and are printed. Safe to run again.

## [0.4.0] - 2026-11-23

Feature `003-profiles` (backlog US-05 Create Student Profile, US-06 Create HR Profile, US-07 Edit Profile).

### Added
- Student profile API (`/api/student/profile`): name, university, degree (College, Bachelor's, Master's, PhD,
  Residency), major, year of study or graduated, optional GPA (0.00–4.00), what the student is looking for (up to 3
  fields of work or "not sure yet", position types), city, about, projects, languages and contacts (phone, WhatsApp,
  Telegram, LinkedIn, GitHub, website).
- Company profile API (`/api/company/profile`): name, industry, size, website, city, description.
- `has_profile` on the account; students and employers without a profile are sent to a 5-step onboarding first.
- Employers need a company profile before any vacancy action (403 `company_profile_required`).
- Onboarding wizards with ready-made answers, a searchable university list (83 universities of Kazakhstan, short
  names such as KBTU or SDU), My profile, Edit profile and the company profile page; the vacancy preview shows the real
  company name.
- Kit: `ChoiceCard` / `ChoiceCardGroup`; Combobox with descriptions, alias search, "Use …" for typed values, no 50-item
  cap, clearable, in-flow single mode, Tab accepts the highlighted option; real brand logos for contact links.
- 60 API tests and about 100 browser tests for the feature.

### Changed
- Fields of work refined: "Data" split into Data Analytics, Data Science (incl. ML) and Data Engineering, plus
  Cybersecurity; every field has a one-line description. Existing `data` vacancies move to Data Analytics when
  `create_tables` runs.
- Stepper: done steps are faded, the current step is the only full-ink mark.
- Page header renders rich descriptions in a `<div>` (valid HTML).

## [0.3.0] - 2026-11-02

Feature `002-employer-vacancies`.

### Added
- Employer vacancies API under `/api/company/vacancies`: create, edit, list with status counts and title search, delete a
  draft, and the lifecycle actions publish, pause, resume, close and reopen (with a new deadline).
- A vacancy closes itself at the end of its *Apply by* day in Kazakhstan time (UTC+5) without a scheduler.
- Shared skills vocabulary (`GET /api/skills?q=`) and fixed catalogs (`GET /api/catalog`).
- Optimistic concurrency (`version`) so two tabs cannot overwrite each other; another employer's vacancy answers 404.
- `src/vacancies/rules.py` with the rules future student features reuse (`accepting_applications`, `visible_in_search`).
- Posting wizard, edit form, vacancy list (table on desktop, stacked rows and a status dropdown on phones), vacancy page,
  and close / reopen / delete / discard dialogs.
- 140 API tests and 148 browser tests for the feature.

### Changed
- Primary button no longer draws the outer dark ring (the single documented patch to the affect-ui button); the
  secondary button is affect-ui's original again.
- Combobox: in-flow list that never covers the primary action, server-driven suggestions without duplicates.
- DateField calendar passes the axe accessibility check; skill chip remove buttons are 24 px.
- Constitution 1.0.1: cookie sessions instead of JWT.

## [0.2.0] - 2026-10-30

Feature `001-user-auth`.

### Added
- Sign up for students and employers with email verification by a 6-digit code, sign in, sign out, and a three-step
  password reset that signs out other devices.
- 30-day revocable cookie sessions, Origin check for state-changing requests, `require_role` guard.
- Sign-in pause after 5 wrong passwords in a row; responses never reveal whether an email has an account.
- Six auth screens, route guards for `/app` and `/company`, session-aware API client.
- 55 API tests and 88 browser tests.

### Changed
- Replaced the 30-minute bearer-JWT login with server-side sessions (PyJWT removed).

### Fixed
- Resend cooldown crashed with a 500 (misspelled status constant), a recovery branch wrote nonexistent attributes, wrong
  `tokenUrl`, and error responses were free text without machine-readable codes.

## [0.1.0] - 2026-10-30

### Added
- Frontend foundation: Vite + React 19 + TypeScript SPA with React Router, TanStack Query and Zustand.
- Design system in affect-ui Light + Classic: tokens, ported components, own UI kit, layout primitives, domain
  components, 17 reference page templates with every state, Lucide icon wrapper.
- Quality gates: Stylelint tokens-only, oxlint, Playwright + axe on desktop and phone.
- SpecKit design workflow with agents `ui-designer`, `ui-builder`, `design-qa`, `design-architect`; constitution v1.0.0.

[Unreleased]: https://github.com/dystrophyless/excelled.cv/compare/v0.16.1...HEAD
[0.16.1]: https://github.com/dystrophyless/excelled.cv/compare/v0.16.0...v0.16.1
[0.16.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.14.1...v0.15.0
[0.14.1]: https://github.com/dystrophyless/excelled.cv/compare/v0.14.0...v0.14.1
[0.14.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.13.1...v0.14.0
[0.13.1]: https://github.com/dystrophyless/excelled.cv/compare/v0.13.0...v0.13.1
[0.13.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.9.4...v0.10.0
[0.9.4]: https://github.com/dystrophyless/excelled.cv/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/dystrophyless/excelled.cv/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/dystrophyless/excelled.cv/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/dystrophyless/excelled.cv/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dystrophyless/excelled.cv/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/dystrophyless/excelled.cv/releases/tag/v0.1.0
