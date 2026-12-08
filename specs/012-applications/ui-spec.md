# UI spec: Applications

**Feature**: `012-applications` · **Spec**: [spec.md](./spec.md) · **Plan**: [plan.md](./plan.md)
**Status**: Approved (2026-12-08)
**Designer**: ui-designer · **Prototype**: `/prototypes/012-applications/<screen>?state=<state>`

## 1. Screens

| # | Screen | Route | Role / layout | Archetype | Reference | Stories |
|---|---|---|---|---|---|---|
| S1 | Catalogue and Matches: status tag | `/app/opportunities`, `/app/matches` | Student | Browse / Split view (changed) | `/styleguide/templates/browse`, `split` | US1, US2 |
| S2 | Opportunity details: Apply, status | `/app/opportunities/:id` | Student | Detail (changed) | `detail` | US1, US2 |
| S3 | Apply dialog | on S2 | Student | Modal | patterns §2 | US1 |
| S4 | Applications | `/app/applications` | Student | Tracker | `tracker` | US2 |
| S5 | Applicants section | on `/company/vacancies/:id`, above Candidates | Employer | Tracker inside the vacancy page | `tracker` | US3 |
| S6 | Applicant | `/company/vacancies/:id/applicants/:applicationId` | Employer | Detail (employer) | `candidate` | US3 |
| S7 | Interview dialog | on S6 | Employer | Modal | patterns §2 | US3 |
| S8 | Vacancies list and vacancy page: Delete | `/company/vacancies`, `/company/vacancies/:id` | Employer | Table / Pipeline-page (changed) | `table` | US5 |

No archetype is missing. Nav: student nav gains "Applications" (last).

## 2. Screen details

### S1 Catalogue and Matches
The card footer corner shows the `StatusTag` (student words) instead of the bookmark slot when an application is live (`applied(id)` prop). Matches: the tag sits in the pane footer beside "Open opportunity" (and in the phone dialog footer). Withdrawn = no tag (Apply again is possible).

### S2 Details
Decision tray footer: not applied = deadline + primary **Apply** (also in the mobile StickyBar). Applied = check icon + "Applied on 5 Dec" + the status tag; with a paused or closed vacancy a second muted line ("Not accepting applications right now" / "This vacancy is closed"), no button. Not applied and paused or closed = the same line instead of the deadline, no button. Rejected shows "Not selected" and no button; withdrawn shows the usual Apply (a new application). Deleted = existing "unavailable" state.

### S3 Apply dialog
Title "Apply", description "<title> · <company>". CV row (file name, "PDF · 482 KB · uploaded 25 Nov", ghost **View** = own CV in a new tab). Note: "Note to the employer" (optional), 500, counter "0 / 500". Footer: ghost Cancel, primary **Send application**.
| State | What |
|---|---|
| apply-dialog | ready |
| apply-no-cv | Alert warning "Upload your CV first": "Employers need your CV to review an application. Upload it on My profile, then come back." Footer: Cancel, primary "Go to My profile" |
| apply-sending | note locked, button "Sending…" spinner, Close disabled |
| apply-error | Alert error "Couldn't send your application": "Check your connection and try again. Your note is kept." Button "Try again" |
| apply-paused / apply-closed | Alert warning "Not accepting applications right now" / "This vacancy is closed", note kept, only Close |
| apply-already | Alert info "You already applied", footer Close + primary "View applications" |
cv-changed (409 `cv_changed`, the CV was replaced in another tab): the CV row shows the new file, Alert info "Your CV was updated" / "Check the CV below, then send again.", note kept, Send enabled.
Success: dialog closes, toast "Application sent" ("<company> will see it in their applicants.", action "View applications").

### S4 Applications
PageHeader "Applications" · SegmentedControl underline **Active** (Applied, Shortlisted, Interview) · **Interviews** · **Offers** (Offer, Hired) · **Closed** (Not selected, Withdrawn), counts; one Card of rows newest first: logo · title link · "Company · Applied 2 Dec" ("· Withdrawn 29 Nov") · for Interview a warning-icon line "Thu, 10 Dec · 15:00 · <link or place>" and the employer's note · vacancy state line (info icon) for in-progress rows · StatusTag · "⋯" (Open opportunity · View application · separator · Withdraw application, only Applied/Shortlisted/Interview/Offer). Tab lives in `?group=`.
- View application (Modal "Your application"): CV sent (file name, size), "Your note" or "You didn't add a note."
- Undo / refusal toasts (written during implementation, for design QA): "Application restored"; refusals "Too late to undo", "This application changed", "This application can't be withdrawn", "You already applied again", "This application is no longer available".
- Withdraw (Modal): "Withdraw application?" / "<company> will no longer see your application for <title>. You can undo this for 10 seconds." [Keep it] [Withdraw]; toast "Application withdrawn" + "<company> will no longer see it.", Undo, 10 s.
- Empty tab titles: "Nothing in progress", "No interviews yet", "No offers yet", "Nothing closed" (+ one sentence). No applications: "No applications yet" / "When you apply, you'll follow each step here." [Browse opportunities]. Error: "Couldn't load your applications" [Try again].
States: default, interviews, offers, closed, tab-empty, empty, loading, error, view-application, withdraw-confirm, long-text.

### S5 Applicants section
`Section "Applicants"` above Candidates, every vacancy status (draft shows the empty state). SegmentedControl underline: New · Shortlisted · Interview · Offer · Hired · Not selected · Withdrawn, with counts (scrolls sideways on phones, active tab kept in view). Card of rows: match bars + percent · name over "Major · Bachelor's, 4th year · City · University" · "Applied 8 Dec" (Interview rows: warning icon + interview date) · chevron; row opens S6. Withdrawn rows: no percent, "Applied 3 Dec · withdrew 5 Dec". **First page 5**, then "Show more" adds **20 at a time** (owner, round 1): loading state, "Couldn't load more. Try again", "Showing 5 of 24". Tab lives in `?stage=`.
Empty (no applicants, by vacancy status): "No applicants yet" + draft/open/paused/closed sentences. Empty stage: "No new applicants", "No one shortlisted", "No interviews yet", "No offers yet", "No one hired yet", "No one marked Not selected", "No withdrawn applications". Error: "Couldn't load applicants" [Try again] in the section only.
States: default, show-more-loading, show-more-error, stage-interview, stage-hired, stage-withdrawn, stage-empty, loading, error, empty, paused, closed, draft, delete-confirm, delete-refused.

### S6 Applicant
BackLink "Applicants" · name · studies + city + Contacts jump. TwoColumn end 360 sticky, tray first below 1024.
- Aside tray: header "For <vacancy>" + StatusTag (employer words: New · Shortlisted · Interview · Offer · Hired · Not selected); card: percent lg "candidate match", caption, Required / Nice to have split, field note; when Interview: "Interview" + ghost "Edit details", date, link or place, note. Footer: "Waiting for you" / "Since 8 Dec"; "⋯" (secondary icon button "Move to another stage": Move to <other stages>, Invite to interview, separator, Move to Not selected, no red) + the one primary = next step: New "Shortlist", Shortlisted "Invite to interview" (opens S7), Interview "Make offer", Offer "Mark as hired"; Hired / Not selected have no primary.
- Main: Section "Application" (right: "Applied 6 Dec"): "Note from the student" (or "No note."), "CV sent on 6 Dec" row with file name, size, secondary **Download CV**; then the 011 profile Card (shared `CandidateProfileCard`).
- Stage change is immediate for Shortlisted, Offer and Hired; **Not selected asks first**: Modal "Mark as Not selected?" / "<name> will get an email saying they were not selected for <vacancy>. The email can't be taken back. You can still move them to another stage later." [Keep as <current stage>] [Mark as Not selected] (state `reject-confirm`). Toast "Moved to Offer" + "<name> will get an email." for Interview/Offer/Hired/Not selected (no Undo: the email cannot be recalled). Interview toast "Interview scheduled" / "Interview updated" + "<name> will get the details by email."
- Copy written during implementation (for design QA): no-match aside "No match percent: this vacancy lists no skills to compare."; toast "Couldn't change the stage"; interview dialog alerts "Check the details and try again." / "Check your connection and try again.".
- stale: Alert warning "This applicant was updated" / "Reload to see the current stage." [Reload]; stage controls disabled.
- withdrawn: Container content, name, Withdrawn tag, "Applied 3 Dec · withdrew 5 Dec", Card "This applicant withdrew" / "Their profile, contacts, CV and note are no longer shared. The row stays in Withdrawn so your counts add up." No actions.
- not-available: "This applicant is not available" [Back to applicants]; error: "Couldn't load this applicant" [Try again]; loading skeleton.
States: default, shortlisted, interview, offer, hired, rejected, withdrawn, no-note, long-text, invite-dialog, edit-interview, edit-refused, reject-confirm, moving, stale, loading, not-available, error.

### S7 Interview dialog
"Invite to interview" (desc "<name> sees these details in Applications and gets them by email.") / "Edit interview details" (updated email). Fields: Date (DateField, min today), Time (text, "14:00", hint "24-hour, in your local time", error "Enter a time like 14:00"), Link or place (required, ≤ 300, error "Add a link or a place"), Note (optional, 500, counter). Errors: "Choose a date", "Choose today or a later date"; server refusal of a past time shows "Choose a time in the future" on Time. Footer: ghost Cancel, primary "Send invitation" / "Save changes".

### S8 Delete
Menu: "Delete draft" (draft) / "Delete vacancy" (open, paused, closed), last, danger, after a separator, only when `hasApplications` is false. Dialog: "Delete this vacancy?" / "“<title>” will be deleted for good and disappear for students. This vacancy has no applications, so nothing is lost. This can't be undone." [Keep vacancy] [Delete vacancy] (draft keeps "Delete this draft?" copy). Toast "Vacancy deleted" ("Draft deleted"). Refusal (someone applied meanwhile): warning notice "Delete didn't apply" / "Students have applied to this vacancy. Close it instead." with [Close vacancy] (no button when the vacancy is already closed). Closing with applicants keeps today's copy.

## 3. Components
Existing: Modal, SegmentedControl, DropdownMenu, Tray, Card, Section, Alert, StatusTag, MatchBars/MatchPercent/MatchBreakdown, FactList, DateField, TextField, TextareaField. Changes to existing: `StatusTag` gains optional `label` (employer reads Applied as "New"); `VacancyPageView` gains `applicants` slot; `VacancyItem.hasApplications`; `actionsFor(status, hasApplications)`; 011's `CandidateView` exports `CandidateProfileCard`. **New components**: none.

## 4. Data contract for views
`features/applications/model.ts` (StudentApplication, Stage, Group), `features/applicants/model.ts` (ApplicantItem, ApplicantProfile, WithdrawnApplicant, StageCounts, InterviewInput), props in `views/ApplicationsView.tsx`, `ApplyModal.tsx`, `ApplicantsSection.tsx`, `ApplicantView.tsx`, `InterviewDialog.tsx`. The page builds the ISO instant from `InterviewInput.date + time` with the viewer's offset. All times are shown in the viewer's local zone.

## 5. Decisions (owner answers, round 1)
- **Applicants page size**: the first page shows **5** applicants, "Show more" adds **20** at a time (chosen: a short first page keeps Candidates in reach). API notes: `GET …/applicants?limit=` takes 5 for the first request, then 20 with the cursor (the contract allows 1–20, no change).
- **Not selected** asks for confirmation (the student is emailed and it can't be taken back); Offer and Hired apply at once.
- Tray with the primary next step plus "⋯"; Application card above the profile; interview time as a text field; stage tabs scroll sideways on phones; "Delete draft" / "Delete vacancy": accepted as designed.
- No "closed" application status: the vacancy state line carries it (decided in the spec).
- All company and university names in the prototype data are invented.

## 6. Revision log
| Round | Date | Feedback | Changes |
|---|---|---|---|
| 1 | 2026-12-08 | first review | — |
| 2 | 2026-12-08 | First 5 applicants then Show more; confirmation before Not selected; invented company names | Applicants first page 5 (then 20); `reject-confirm` dialog; mocks renamed |
| 2a | 2026-12-08 | Spec review after approval (owner chose queued emails with retries) | Toast copy "will get an email" (sent after the response); Apply `cv-changed` state. Copy-level only, layout unchanged |

## 7. Approval
Approved by the product owner on 2026-12-08 after round 2: first 5 applicants on the vacancy page, a confirmation before Not selected, invented company and university names; points 3–7 accepted as designed. Final screenshots: `design/screens/` (screen--state.desktop|mobile.png).
