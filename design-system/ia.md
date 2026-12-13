# Novio — information architecture

Status: **approved** · 2026-10-30 · amended 2026-12-09 (004: student section "Opportunities"; 005: one public landing; 013: Career), 2026-12-12 (016: Edit profile by section). Page archetypes (right column) are defined in `templates/`.

## Roles

| Role | Who | Goal |
|---|---|---|
| Guest | not signed in | understand Novio, browse public vacancies, sign up |
| Student | university student / recent graduate | build a skill profile, find matching internships/jobs, apply, track applications |
| Employer | recruiter / team member of a company | describe the company, post vacancies, review applicants ranked by skill match, move them through a pipeline |

One account has one role, chosen at sign-up. Employers belong to a company (several recruiters per company later; MVP = one).

## Sitemap

### Public (guest)
| Route | Page | Archetype |
|---|---|---|
| `/` | One landing for students and HR (career matching shown as a capability); signed-in users go to their home | Landing |
| `/employers`, `/vacancies`, `/vacancies/:id` | Removed as public pages: lead to `/` (signed in: `/`, then the role's home) | — |
| `/companies/:id` | Company page | Detail |
| `/sign-up` | Choose role (nothing preselected) → email + password | Auth |
| `/sign-up/verify` | 6-digit email code (affect otp-input) | Auth |
| `/sign-in` | Email + password | Auth |
| `/reset-password` | Request + set new password | Auth |

### Student (`/app/…` after sign-in)
| Route | Page | Archetype |
|---|---|---|
| `/onboarding` | University → skills → preferences (skippable steps; no CV step, the CV is added on `/app/profile`); accepts `?next=/app/career` to return to Career after profile creation | Wizard |
| `/app/matches` | 010: the student's ten best matches, ranked index + reading pane; `?selected=` keeps the row; nav "Matches" before "Opportunities"; details opened from here show "← Matches" | Split view |
| `/app/opportunities` | Active internships, vacancies and research: search, type, Format / City / Field filters, Newest / Closing soon, 10 per page | Browse |
| `/app/career` | Career recommendations: answer what kind of work you would enjoy; see up to three evidence-backed directions and matching openings; `?answers=edit` opens S3 Change answers | Detail (own profile) |
| `/app/opportunities/:id` | Everything the employer published + company; Back keeps the list's search. Later: "your match" + Apply + Save | Detail |
| `/app` | Home (hidden until real; redirects to `/app/opportunities`) | Dashboard |
| `/app/applications` | My applications by status (hidden until real; redirects to Opportunities) | Tracker |
| `/app/saved` | Saved opportunities (hidden until real; redirects to Opportunities) | Browse |
| `/app/profile` | My profile as employers see it, with an Edit button at the right of every section title and beside the name (016; no general "Edit profile" button) + “Visible to employers” block (hide / show), one-time notice for students from before 011, and owner-only CV block (upload, replace, download, remove); employers cannot see the CV except through a matching vacancy while visible | Detail |
| `/app/profile/edit` | Edit profile (016): no page of its own, it redirects to `/app/profile` (old `#section` hashes go to the section below). Every section is a short form with Cancel and Save in the flow of the page (no floating bar), opened by the Edit button of that section on My profile: `/about-you` (name, city, About), `/studies`, `/looking-for`, `/languages`, `/contacts`. `/projects` and `/experience` list their entries (10 at most) and open one at `/projects/:entryId`, `/experience/:entryId` or `/new`, with Remove below the form. A field hash (`#city`, `#about`, `#gpa`) sets the focus. Accepts `?back=` for `/app/profile/analysis`, `/app/career` and `/app/profile`; without it Save and Cancel return to My profile (an entry to its list, the list to My profile). The CV is managed on `/app/profile`, skills on `/app/profile/skills`; neither is edited here | Form |
| `/app/profile/skills` | Skills: analyse the stored PDF CV, review and save suggestions, add and remove skills by hand; accepts `?back=` for `/app/profile/analysis` and `/app/career`, and `?add=` to seed a skill | Detail (own profile) |
| `/app/profile/analysis` | Profile analysis: AI feedback by field, "Start here" + next steps with deep links, what already works; started and updated by the student; reached from the "Profile analysis" header button on My profile (text link under the title on phones); guarded by the student profile; first entry uses `?start=1` with router state; the page uses `?step=&made=` for round trips | Detail (own profile), one column |
| `/app/settings` | Account (sign-in email read-only, password), notifications, privacy, delete account; until the page ships, this address leads to the student profile | Settings |

Old addresses `/app/vacancies` and `/app/vacancies/:id` redirect to `/app/opportunities` and `/app/opportunities/:id`. Employers keep "Vacancies" (`/company/vacancies`); students call the same records "opportunities" because the list also holds research.

### Employer (`/company/…` after sign-in)
| Route | Page | Archetype |
|---|---|---|
| `/company/onboarding` | Company basics → first vacancy (skippable) | Wizard |
| `/company` | Home: open vacancies, new applicants, pipeline summary | Dashboard |
| `/company/vacancies` | My vacancies (draft / open / paused / closed — see Vacancy lifecycle) | Browse (table) |
| `/company/vacancies/new` | Post a vacancy: basics → skills (Required / Nice to have) → details → preview | Wizard |
| `/company/vacancies/:id/edit` | Edit vacancy | Form |
| `/company/vacancies/:id` | Applicants pipeline for one vacancy (New → Shortlisted → Interview → Offer → Hired / Rejected) | Tracker |
| `/company/vacancies/:id/applicants/:applicationId` | Applicant profile, contacts and the CV sent with the application | Detail (employer) |
| `/company/vacancies/:id/candidates` | Students who match one open vacancy, ranked by candidate match, 20 at a time | Browse (results-only variant) |
| `/company/vacancies/:id/candidates/:profileId` | Full profile, match for that vacancy, contacts with sign-in email, Download CV; no status actions | Detail (employer) |
| `/company/profile` | Company profile edit (logo, about, links, locations) | Form |
| `/company/settings` | Account, team (later), notifications; until the page ships, this address leads to the company profile | Settings |

## Vacancy lifecycle (employer)

Every vacancy has one status. HR changes it from the vacancy's "⋯" menu (in `/company/vacancies` and on
`/company/vacancies/:id`); every change shows a toast, closing asks for confirmation.

| Status | Students see it in search | Takes new applications | Moves to |
|---|---|---|---|
| **Draft** | no | no | Open ("Publish": needs all required fields and a deadline in the future) |
| **Open** | yes | yes | Paused ("Pause") · Closed ("Close vacancy", any time before the deadline) · Closed automatically when the deadline passes |
| **Paused** | no | no | Open ("Resume", deadline unchanged) · Closed ("Close vacancy") · Closed automatically when the deadline passes |
| **Closed** | no | no | Open ("Reopen": asks for a new deadline in the future) |

- **Applicants are never touched by a status change.** HR keeps working the pipeline (Shortlist, Interview, Offer,
  Reject) in every status; reopening keeps the same pipeline and new applications join it.
- **Students who saved or applied** can still open a Paused or Closed vacancy: Paused shows "Not accepting applications
  right now", Closed shows "This vacancy is closed" (greyed card with a "Closed" tag in Saved). Their application status
  does not change.
- Editing is allowed in every status; editing an Open vacancy keeps it Open.
- Any vacancy status can be deleted when it has no applications; applications in any stage, including withdrawn, block deletion.

## Navigation model

- **Signed-in app shell:** top header (logo · primary nav · search (student) · notifications · profile menu).
  Desktop ≥ 1024px: nav items inline in the header. Below: header shows logo + menu button → sheet with the nav.
- **Student primary nav:** Matches · Opportunities · Career · Applications. The demo notification bell is hidden for students. Profile, Settings, Log out live in the profile menu (affect profile-menu, with profile-setup progress).
- **Employer primary nav:** Home · Vacancies. Company profile, Settings, Log out in the profile menu.
  Applicants are reached through a vacancy (no cross-vacancy Candidates section in MVP).
- **Public header:** logo · Log in · Create account (primary).
- No sidebar in MVP — the app is shallow (≤ 5 sections per role); a sidebar is reserved for later depth.

## Core flows

1. **Student sign-up:** `/sign-up` (first step: choose Student, before the account is created) → `/sign-up/verify` → `/onboarding` (4 steps) → `/app/opportunities`.
2. **Apply:** `/app/opportunities` → card → `/app/opportunities/:id` (match breakdown) → Apply (modal: CV + optional note) → toast + status "Applied" in `/app/applications`. Students track applications at `/app/applications` (Tracker, tabs Active / Interviews / Offers / Closed); paused or closed opportunities they applied to remain openable in details.
3. **Employer sign-up:** `/sign-up` (first step: choose Employer) → verify → `/company/onboarding` → `/company/vacancies/new`.
4. **Review applicants:** Applicants section above Candidates on `/company/vacancies/:id` → `/company/vacancies/:id/applicants/:applicationId` → review the application and move it through the pipeline. The employer sees the applicant's full profile, contacts and the CV sent with the application regardless of the 011 visibility setting; applying is consent for that vacancy.
5. **Recommended candidates (011):** `/company/vacancies/:id` → Candidates section (top three, below Applicants) → “See all N” → `/company/vacancies/:id/candidates` → row → `/company/vacancies/:id/candidates/:profileId` → contacts / Download CV.

## Matching vocabulary (shared by both sides)

- **Match score** 0–100%, shown as a % with a 3-bar signal (affect smart-recommendation) at ≥ 75 · 50–74 · < 50. The student side (010) shows the percent and bars only, never the words Strong / Good / Partial; the employer side (011) decides its own copy.
- **Skills have no levels.** Students list skills; employers mark each vacancy skill **Required** or **Nice to have**.
- **Score:** required skills carry most of the weight, nice-to-have add less (exact formula is a backend decision).
- **Skill states** on a vacancy: matched ✓ (success tint) · missing required (hairline, ink text) · missing nice-to-have (hairline, muted text).
- **Breakdown copy:** "Required 3 of 4 · Nice to have 1 of 3" + the most valuable missing skill as a hint. Labels: "On the candidate's profile" / "Not on the candidate's profile".
- Students see "your match"; employers see "candidate match". Same component, different copy.
- A matching employer can download the student's CV through the candidate page (011 exception; the student's own CV routes stay owner-only), only for open vacancies and only while the student is visible.

## Out of scope for MVP (decided)

- **No in-app messaging.** Employer → student communication = status change (+ interview date/time/link on "Interview") shown in the student's Applications **and** sent by email. Further talk happens over email.
- **No cross-vacancy Candidates section** for employers.
- **No skill levels.**
- One account = one role (Student or Employer), chosen at sign-up. One recruiter per company.
