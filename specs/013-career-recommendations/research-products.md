# Product research: how career platforms help students pick a direction (2026-12-09)

> **History note (2026-12-09).** This research informed design rounds 3–5. Its quiz, interests and 3-skill
> implications were superseded by design v2 ([spec.md](./spec.md), [ui-spec.md](./ui-spec.md)).

Asked by the owner after design round 2: "do research the way other services like Handshake do it, from the product
point of view". Desk research, public pages only.

## What others do

| Service | How the student states or finds a direction | What a role page shows | What we take |
|---|---|---|---|
| **Handshake** | Onboarding asks "What are you looking for?" — the student **picks career interests** (roles / industries); editable from the profile; a short re-onboarding every 6 months refreshes them. Schools add "career communities" incl. an **"Exploring" community for undecided students**. | Career paths section: each role shows **open jobs**, **similar roles** and **the majors that tend to pursue it**; an **Interested** button adds the role to "Your interests". | The student owns their interests and picks them first; majors → roles as a *suggestion*, never a verdict; "Interested" as the core action; similar roles; open jobs as a separate block. |
| **LinkedIn Career Explorer** | Starts from the current job; lists roles with a **skills-overlap score (0–100)**, "Skills overlap" vs "Skills to build", and a popularity of the transition. | Overlap, gaps, learning courses. | Only the idea of "similar roles". Scores, "skills to build" and courses are rejected for Novio (owner: we cannot know what a student knows; no scores). |
| **O\*NET Interest Profiler** (US Dept. of Labor) | **Activity statements** ("Build kitchen cabinets", "Develop a spreadsheet") answered like / unsure / dislike; 60 items (Short Form) or 30 (Mini-IP); scored on Holland's **RIASEC** six interest areas, then mapped to occupations. | Occupations grouped by interest area and preparation level. | Ask about **activities the student would enjoy**, not about skills or self-image; deterministic scoring; show interest areas, then roles. |
| **Forage / CareerFoundry / BCS tech quizzes** | **About 10 multiple-choice questions** on preferences and working style, no sign-up needed; result = 1–3 roles. | Job description, key skills, day-to-day; Forage then offers a **free job simulation** to "try the role". | Short (2–3 min), plain questions, result names a few roles with why ("you picked…"), and leads straight to trying / exploring the role. TripleTen gates results behind contacts to sell courses — avoid. |

## Implications for Novio 013

1. **Interests first, chosen by the student.** On first visit the student picks up to 3 directions that interest them.
   Directions matching their major are **pre-suggested** (Handshake's "majors that pursue this role", reversed) but
   nothing is forced: someone who left development for product design picks product design.
2. **"Not sure?" → a short quiz.** About 10 activity questions (O\*NET style, written for students in plain words),
   scored without AI over the catalogue; result: up to 3 directions with "because you chose …", each with an
   Interested action. Takes 2–3 minutes, no profile needed. Draft: [quiz.md](./quiz.md).
3. **Profile-based suggestions stay** (the AI run, ≥ 3 skills) as a second source: "Suggested from your profile",
   with evidence. A suggestion can be added to interests. A direction both chosen and suggested shows its evidence.
4. **A direction page is about the role, not about the student's gaps**: what people do, typical first-year tasks,
   what juniors usually work with (a fact about the role, not a claim about the student), similar directions, and — as
   a separate, compact block — open opportunities on Novio. No "learn first", no scores.
5. **Return reason**: interests are saved; the page opens on them with current openings; the student can change
   interests any time or retake the quiz.

## Sources

- [Handshake: explore career paths](https://joinhandshake.com/blog/students/explore-career-paths-for-college-students-on-handshake)
- [Mizzou Career Scoop: Explore career paths on Handshake](https://career.missouri.edu/career-scoop/explore-career-paths-on-handshake)
- [Emory: Handshake career interests](https://cpd.emory.edu/resources/handshake-career-interests/)
- [Handshake support: career interests](https://support.joinhandshake.com/hc/en-us/articles/360007528033)
- [TechCrunch: LinkedIn Career Explorer](https://techcrunch.com/2020/10/28/linkedins-career-explorer-helps-you-identify-new-kinds-of-jobs-based-on-the-skills-you-have)
- [U. Miami: LinkedIn Career Explorer](https://customcareer.miami.edu/resources/linkedin-career-explorer-tool-explore-job-transitions/)
- [O\*NET Interest Profiler Short Form](https://www.onetcenter.org/IPSF.html), [Mini-IP](https://www.onetcenter.org:443/dl_files/Mini-IP.pdf)
- [Forage: what tech job is right for me](https://www.theforage.com/blog/basics/what-tech-job-right-for-me)
- [CareerFoundry tech career quiz](https://careerfoundry.com/en/blog/career-change/tech-career-quiz/)
- [BCS tech careers quiz](https://resources.careersandenterprise.co.uk/resources/bcs-tech-careers-quiz)
