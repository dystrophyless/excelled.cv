# Product backlog — status by iteration

Source: the team's Google Sheet "Smart Internship and Career Matching Platform — Product Backlog" (sheet `main`, plus one
`User Story N` and one `USNQATest` sheet per story with responsibilities, constraints, test scripts and Given/When/Then
acceptance criteria). The QA sheets are the acceptance tests for each story. Last checked: 2026-11-25.

| Iteration (deadline) | Story | Status | Feature |
|---|---|---|---|
| 1 (18.09.2026) | US-01 Learn About the Platform | ✅ one public landing at `/` for students and HR with Create account / Log in; `/employers`, `/vacancies`, `/vacancies/:id` lead to `/`; signed-in users go to their home | 005-landing-role-choice |
| 1 | US-02 Create an Account | ✅ | 001-user-auth |
| 1 | US-03 Choose User Role | ✅ the role is chosen on the first registration step, before the account is created (owner's decision), with nothing preselected, so the QA case "continue without selecting a role → message" is covered | 005-landing-role-choice |
| 1 | US-04 Log In | ✅ | 001-user-auth |
| 2 (02.10.2026) | US-05 Create Student Profile | ✅ | 003-profiles |
| 2 | US-06 Create HR Profile | ✅ | 003-profiles |
| 2 | US-07 Edit Profile | ✅ | 003-profiles |
| 3 (16.10.2026) | US-08 Create Opportunity | ✅ the "research" type was added in 004; the "has an HR profile" pre-requirement is enforced since 003 | 002 + 004 |
| 3 | US-09 Edit Opportunity | ✅ (students see the update in Opportunities since 004) | 002-employer-vacancies |
| 3 | US-10 Close Opportunity | ✅ (closed vacancies are hidden from students since 004) | 002-employer-vacancies |
| 4 (30.10.2026) | US-11 View Opportunities | ✅ | 004-student-opportunities |
| 4 | US-12 View Opportunity Details | ✅ | 004-student-opportunities |
| 4 | US-13 Search and Filter Opportunities | ✅ (filter by type internship / vacancy / research) | 004-student-opportunities |
| 5 (13.11.2026) | US-14 Upload CV | ✅ | 006-cv |
| 5 | US-15 Replace Uploaded CV | ✅ | 006-cv |
| 5 | US-16 Remove Uploaded CV | ✅ | 006-cv |
| 6 (27.11.2026) | US-17 Extract Skills from CV | ✅ | 007-cv-skills |
| 6 | US-18 Review Extracted Skills | ✅ | 007-cv-skills |
| 6 | US-19 View Profile Analysis | ✅ | 008-profile-analysis (0.9.0) |
| 7 (11.12.2026) | US-20 AI-Matched Opportunities | ✅ Matches page, up to 10 by percent, with a checked AI sentence | 010-opportunity-matching (0.10.0) |
| 7 | US-21 Match Score | ✅ percent on every opportunity, in Matches and in the details | 010-opportunity-matching (0.10.0) |
| 7 | US-23 Recommended Candidates | ✅ recommended candidates for employers | 011-candidate-matching (0.11.0) |
| 7 | Applications (owner, not in the sheet) | ✅ students apply and track applications; employers review applicants and update stages | 012-applications |
| 7 | US-22 Career Recommendations | ✅ career directions with checked evidence, reasons and matching opportunities (0.13.0) | 013-career-recommendations |

Not in the sheet, added by the owner on 2026-11-29: a Work experience section in the student profile, and an AI writing
coach that rates project, About and experience texts, asks the student questions and suggests a stronger text (009).
Done: the Work experience section shipped in 015-work-experience (0.15.0). The "AI Writing Coach" is 008 Profile Analysis plus this feature.

Added by the owner on 2026-12-07: applications as their own feature after 011 (and 012): Apply on an opportunity (CV +
optional note), My applications for the student, the applicants pipeline for the employer (New → Shortlisted →
Interview → Offer → Hired / Rejected), status emails (`design-system/ia.md` flows 2 and 4). Until then the vacancy
page's Applicants section stays empty.
A clickable mock of the student side exists on branch `prototype/apply-flow` (worktree `Novio-apply`, 2026-12-07):
catalogue → details → Apply modal (CV + optional note ≤ 500) → "Applied on …" → My applications (Active / Interviews /
Offers / Closed, withdraw with Undo). Decided for the spec (owner: "как лучше"): "View" opens the student's own CV in a
new tab (006 download), no PDF viewer; the status tag on the catalogue card stays in the footer corner; the student nav
gains "Applications" when the feature ships; an Interview row shows the employer's date, time and link.

Added by the owner on 2026-12-01: edit the student profile by section. Done in 016 (0.16.0): every section of My profile has its own Edit button; Projects and work experience are edited one entry at a time. The short menu of sections was dropped by the owner. Company profile and vacancy editing are unchanged.

Added by the owner on 2026-12-09 (done in 014, 0.14.0): Novio is not only for IT students. Opportunity fields and the profile's "looking for" fields now include non-IT fields, and non-IT career directions show matching opportunities.

Client cache edge cases (011 review, deferred): data already shown in a tab can stay on screen briefly in rare cross-tab / in-flight races; the server re-checks access on every request.

Order of work: 008 US-19 (profile analysis), then 009 (work experience and writing coach), then iteration 7. (Done: 003
profiles, 004 student opportunities with the research type, 005 landing and role choice, 006 CV, 007 CV skills, and 016
profile section editing.)

## Tech debt

- Remove the whole-profile `PUT /api/student/profile` once no page opened before 0.16.0 can still be in use.
- A raw `NaN` token in a JSON body of any endpoint using the default 422 handler gives a 500 instead of 422 (`src/main.py` validation handler echoes the input); browsers cannot send it, and nothing is stored.
- **Test suite cleanup** (after 012): ✅ audited all 13 frontend/e2e specs; removed 8 tests and merged 9 groups; mobile runs only `@mobile` tests. Desktop: 956 → 939 tests; mobile: 956 → 58.

## AI residue (found by the AI checks, not fixed in 0.15.0)

- Match and career sentences can repeat an employer name the student wrote in About or in a project.
- Matching quote-copy failures: about 3 of 64 bridges are hidden by grounding.
- Weak neighbouring match links.
- Career recommendations sometimes have an empty second sentence.
- Profile Analysis questions and actions sometimes presuppose findings (about 1 run in 2).
