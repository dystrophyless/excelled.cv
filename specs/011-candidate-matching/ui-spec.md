# UI spec: Recommended candidates

**Feature**: `011-candidate-matching` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-07, round 1 + revisions 1a, 1b)
**Designer**: ui-designer · **Prototype**: `/prototypes/011-candidate-matching/{candidates,candidate,vacancy,profile,onboarding}`

## 1. Screens
| # | Screen | Route | Role / layout | Archetype | Reference | Stories |
|---|---|---|---|---|---|---|
| S1 | Candidates (new) | `/company/vacancies/:id/candidates` | Employer / EmployerLayout | Browse, results-only variant (no toolbar, filters, sort) | `/styleguide/templates/browse` + Saved/Tracker body (one Card of rows) | US1 |
| S2 | Candidate (new) | `/company/vacancies/:id/candidates/:profileId` | Employer | Detail (employer) | `/styleguide/templates/candidate` | US2 |
| S3 | Vacancy page (changed): "Candidates" section, open vacancies only | `/company/vacancies/:id` | Employer | existing | 002 `VacancyPageView` | US1 |
| S4 | My profile (changed): "Visible to employers" | `/app/profile` | Student | Detail (own profile) | `/styleguide/templates/profile` | US3 |
| S5 | Onboarding last step (changed): one line | `/onboarding` | Student | Wizard | `/styleguide/templates/wizard` | US3 |
| S6 | One-time visibility notice (new, rev 1a): students who existed before 011 | any student page after sign-in | Student / StudentLayout | Modal over the current page | kit `Modal` | US3 |

Vocabulary: employer copy says "vacancy" and "candidate" (glossary), never "opportunity" or "student" as the noun; the percent is "candidate match".

## 2. Screen details

### S1 — Candidates
Container `content` (760) · PageHeader (eyebrow `BackLink` to the vacancy titled with the vacancy title · h1 "Candidates" · description "28 candidates") → one `Card padding=sm` of rows → "Show more".
- **Row** (whole row is a link to S2; hover tint; chevron): `MatchBars` + percent (`--text-title`, tabular, graded as 010: >= 75 ink semibold, 50-74 `--color-text`, < 50 muted) · name (`--text-body` ink, regular) over studies (`--text-sm` muted, one line, ellipsis): "Information Systems · Bachelor's, 4th year · Almaty · Kazakh-British Technical University" · right: "4 of 4 required skills" (`--text-body` `--color-text`). Optional-only vacancy: "No required skills listed · 1 of 2 nice to have".
- **< 640**: percent + name/studies (2 lines max), the skills line under them, no chevron.
- **Show more**: secondary button below the card, centred; loading while the next 20 load; on failure the loaded rows stay and "Couldn't load more candidates" + "Try again" replace the button. Loaded pages live in the address (`loaded`), Back from S2 restores them and focuses/scrolls to the row (`from`).
- Not a split view: the list is long (all >= 25 %, 20 at a time) and the profile is a page; no pane.

| State (`?state=`) | What the user sees |
|---|---|
| `default` | 20 rows of 28, "Show more" |
| `loading` | 8 skeleton rows in the same card, header count skeleton |
| `more-loading` / `more-error` | Show more loading / inline error under the loaded rows |
| `optional-only` | vacancy without Required skills, summary line variant |
| `no-candidates` | EmptyState "No candidates yet" · "Students appear here when their skills match the ones you list for this vacancy." · primary "Edit vacancy" |
| `not-enough-data` | "Not enough data to match" · "Add Required and Nice to have skills to this vacancy to see candidates." · "Edit vacancy" |
| `draft` | "Candidates appear once the vacancy is open" · "Publish it to see the students who match." · "Go to vacancy" |
| `paused` | "This vacancy is paused" · "Resume it to see the students who match." · "Go to vacancy" |
| `closed` / `closed-deadline` | "This vacancy is closed" / "This vacancy closed on its deadline" · "Candidates are shown only for open vacancies. Reopen it with a new deadline to see them." · "Go to vacancy" |
| `error` | EmptyState error "Couldn't load candidates" · "Check your connection and try again." · "Try again" (loading while retrying) |

Test hooks: `candidate-list`, `candidate-row` (data-id), `candidate-percent` (data-score), `candidate-skills`, `candidates-total`, `candidates-show-more`, `candidates-more-error`, `candidates-loading`, `candidates-none`, `candidates-not-enough-data`, `candidates-not-open` (data-status), `candidates-error`.

### S2 — Candidate
PageHeader (BackLink "Candidates" · h1 name · `FactList`: "Information Systems · Bachelor's, 4th year", city, jump link "Contacts") → `TwoColumn` end 360 sticky, tray first below 1024.
- **Main** `Card padding=lg`, sections divided by hairlines, empty ones omitted, same blocks as the student's own profile: Looking for · About · Education (GPA) · Skills (neutral chips) · Projects (links) · Languages · Contacts (hairline list: **Email first**, then filled contacts; phone `tel:`, email `mailto:`, others external).
- **Aside Tray**: header "For Junior Data Analyst" · card: "93% candidate match" (`MatchPercent lg`, label "candidate match") + caption "Based on the skills the student saved and the fields they look for. Not an assessment of the student." · hairline · `MatchBreakdown subject="candidate"` ("Required 4 of 4", "On the candidate's profile" / "Not on the candidate's profile", Nice to have, counts also "0 of 3") · field line "In a field the candidate looks for" / "Not in a field the candidate looks for" · footer: "PDF · 390 KB" + the one primary sm "Download CV"; without CV the footer reads "No CV uploaded".
- No status actions, no AI sentence, no analysis (FR-012).
- States: `default`, `minimal` (no about, projects, languages, city, GPA; only email), `long-text` (long name, major, university, 13 skills, list text, long URL), `no-cv`, `low-match` (35 %, 0 of 3), `loading` (skeleton in shape), `not-available` (EmptyState "This candidate is not available" · "Go back to the list to see who you can open." · "Back to candidates"), `error` ("Couldn't load this candidate" + Try again).
- Test hooks: `decision-panel`, `match-percent`, `match-caption`, `match-breakdown`, `breakdown-required`, `breakdown-nice`, `field-match`, `candidate-profile`, `candidate-skills`, `contact-email`, `contacts-jump`, `candidate-cv`, `candidate-no-cv`, `candidate-loading`, `candidate-not-available`, `candidate-error`.

### S3 — Vacancy page entry
Open vacancy only: a `Section` "Candidates" below "Applicants" (applicants matter more) and above "About this vacancy" in the main column: `Card padding=sm` with the best three rows (same row as S1) and the section action "See all 28" (`TextLink`). Draft, paused and closed show nothing (the page already says so; S1 says it when opened by link).
States (`vacancy?state=`): `default`, `loading` (3 skeleton rows), `no-candidates` ("No candidates yet. Students appear when their skills match the ones listed here."), `not-enough-data` ("Add skills to this vacancy to see candidates." + secondary "Edit vacancy"), `error` ("Couldn't load candidates." + "Try again"; the page stays usable), `draft`, `paused`, `closed` (no section).
Hooks: `candidates-entry`, `entry-none`, `entry-not-enough-data`, `entry-error`.

### S4 — My profile: Visible to employers
Owner-panel Tray: header (replaces "Only you can see your profile for now") = eye icon + "Visible to employers" / eye-off + "Hidden from employers"; the card starts with one sentence and one button, then a hairline, then the existing checklist and CV.
- Visible: "Employers whose open vacancies you match see your profile, contacts, sign-in email and CV." + secondary sm "Hide from employers".
- Hidden: "Employers can't see your profile, contacts, email or CV. Your matches stay the same." + secondary sm "Show to employers".
- Saved at once: the button shows loading, then the header and sentence flip and a toast says "Hidden from employers" / "Visible to employers". Failure: toast "Couldn't save" + "Your setting didn't change. Try again."; nothing flips.
- No switch, no settings row. On phones the panel follows the profile card as before.
States: `default`, `hidden`, `saving`, `save-fails`, `loading`. Hooks: `visibility-status` (data-visible), `visibility-block`, `visibility-toggle`.

### S5 — Onboarding
Last step's tray footer (it replaced "Optional · you can leave this step empty", which repeated the subtitle): "Employers whose open vacancies you match see your profile, contacts, email and CV. You can hide it on My profile." No new element.

### S6 — One-time visibility notice (revision 1a)
Students who existed before 011 are not shown to employers until they have seen this notice. It opens on their next visit to any student page, once. New students never see it (they saw the S5 line).
- Kit `Modal` (md), title "Employers can now see your profile", one sentence "When you match one of their open vacancies, employers see your profile, contacts, sign-in email and CV.", footer: secondary "Hide from employers" · primary "OK" (first focus). No other text.
- Either button saves the choice and records that the notice was seen (OK = stay visible, Hide = hidden; toast "Hidden from employers"); it never shows again.
- Esc or the close button only close it and record nothing: it returns next visit. Backdrop clicks do nothing. While saving, both buttons wait and the pressed one shows loading.
- Save fails: stays open, an error Alert "Couldn't save" · "Your choice wasn't saved. Try again."
- States (`notice?state=`): `default`, `saving`, `save-fails`. Hooks: `visibility-notice`, `notice-ok`, `notice-hide`. View: `VisibilityNoticeView { open; busy?: "ok"|"hide"; error?; onOk; onHide; onDismiss }`.
- Mock data: vacancy deadlines in the 011 prototypes are after the mock today, 7 Dec 2026 (vacancy page "Closes 30 Dec").

## 3. Components
- Reused: Card, Tray, Section, PageHeader, BackLink, FactList, EmptyState, Skeleton, Button, TextLink, MatchBars, SkillChip, and the profile blocks (EducationEntry, LookingForEntry, ProjectList, LanguageList, ContactList, Prose).
- Changed (backwards compatible): `MatchPercent` + `label` ("match" / "candidate match"); `MatchBreakdown` + `subject` ("you" / "candidate"); `ContactList` + `email`; `StudentProfileView` + optional `visibility`; `VacancyPageView` + `candidates` slot; `StudentOnboardingView` last-step hint.
- New feature views (no styleguide section needed, composed only): `CandidatesView`, `CandidateView`, `CandidatesEntry`, `CandidateRow`.

## 4. Data contract for views
```ts
CandidateItem = { profileId; fullName; degree; major; university; studyYear: number|null; graduated; city: string|null; match: { percent; fieldMatch; required: {have,lack}|null; nice: {have,lack}|null } }
CandidatesViewProps = { state: "loading"|"ready"|"no-candidates"|"not-enough-data"|"not-open"|"error"; vacancy: {id,title,status,closedBy}; items?; total?; hasMore?; loadingMore?; moreError?;
  onShowMore; onRetry; retrying?; restoreId?; catalog: {degrees,cities}; routes: {vacancy, edit, candidate(id)} }
CandidateViewProps = { state: "loading"|"ready"|"not-available"|"error"; candidate?: CandidateProfile; catalog: ProfileCatalog; onDownloadCv; downloading?; onRetry?; routes: {list} }
CandidatesEntryProps = { state; items?; total?; onRetry?; catalog; routes: {list, edit, candidate(id)} }
VisibilityProps = { visible: boolean; busy?: boolean; onChange(visible: boolean) }
```
Types: `features/candidates/model.ts`. API: [contracts/candidates-api.md](./contracts/candidates-api.md).

## 5. Proposed design-system edits (for the orchestrator)
- `ia.md` Employer sitemap: replace `/company/candidates/:id` with `/company/vacancies/:id/candidates` (Browse, results-only) and `/company/vacancies/:id/candidates/:profileId` (Detail, employer); core flow 4 route; Student `/app/profile` row: mention the visibility block; employer-side match vocabulary: "candidate match", "On the candidate's profile".
- `templates.md`: add "Browse, results-only variant (ranked, no toolbar)" and note Detail (employer) without status actions.

## 6. Revision log
| Round | Date | Feedback | Changes |
|---|---|---|---|
| 1 | 2026-12-07 | first design | all screens |
| 1a | 2026-12-07 | owner decision: existing students see a one-time notice first | S6 added; mock deadlines moved after 7 Dec 2026 |
| 1b | 2026-12-07 | owner: Applicants matter more than candidates, so they go first | S3: "Applicants" above "Candidates"; nothing else changed |

## 7. Approval
- **Approved** by the owner on 2026-12-07: round 1 (all screens, the designer's defaults for the open questions: no
  mobile jump link, city before university, "Go to vacancy" for paused / closed, the match caption as written),
  revision 1b ("Applicants" above "Candidates" on the vacancy page) and revision 1a (one-time visibility notice for
  students from before 011, mock deadlines in the future). Screens: `design/screens/` (`<screen>_<state>.desktop|mobile.png`).
