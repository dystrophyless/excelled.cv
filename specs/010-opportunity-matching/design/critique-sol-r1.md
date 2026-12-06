# UX critique of ui-spec round 1 (Sol, high effort, 2026-12-04)

Adversarial review requested by the owner; not design QA. Verdict: do not approve round 1. Screenshot names refer to
`design/screens/`.

## Findings (most severe first)

1. **Blocker — For you makes the student browse twice.** (for-you default, desktop + mobile) Same heading and
   description as All, then ten full-size cards; desktop 1120 px stack hugs the left edge; mobile page one ≈ 3 084 px.
   A student who needs a remote internship must scan everything or go back to All. FR-010 keeps search, R3 and the
   page-only contract remove it. Fix: decide what For you does that All doesn't (shortlist, personalized browse mode
   with the same controls, or exploring gaps); prototype against "find a remote internship I can realistically pursue".
2. **Blocker — Two verdicts compete; the less legible one controls the list.** "90% Strong match" and "Strong fit" look
   like one judgment but aren't. 35% Partial sits above 70% Good because one has an AI rating and the other is pending;
   under FR-009 43%/Good can outrank 90%/Partial and 80%/Weak vanishes. Fix: one named numeric signal everywhere
   ("Profile overlap"); AI reason as supplementary evidence ("From your projects: Your Library API used FastAPI"); do
   not reuse Strong/Good/Partial for the formula; amend FR-009 so an AI opinion cannot silently veto a role (or label
   "AI-reviewed roles first" and separate unreviewed ones).
3. **Blocker — A background check can move or remove the job being read.** Polling + score/AI sorting + offset paging
   can shift cards, duplicate/skip across pages, remove a newly Weak item; "Updating…" keeps stale advice looking
   current. Fix: update evidence in place but freeze order and page membership until "Refresh recommendations" or a new
   visit; label or suppress stale evidence; test page 2, page-count shrink, pending→Weak, focus/scroll, Back.
4. **Major — The percent reads like a chance of success but is saved-key overlap + field bonus.** 0% for a qualified
   student whose work is only in a project; 100% for an optional-only role; Product Design Intern 20% with no visible
   checked chip. Fix: same percent everywhere but explained ("Based on your saved skills and preferred fields — not a
   hiring or eligibility estimate"); auditable detail "3 of 4 required skills on your profile · 1 of 2 nice-to-have ·
   preferred field"; show weight shift when a group is absent; approve real 0 / 100 / optional-only examples.
5. **Major — "No opportunity fits your skills yet" is a verdict the system can't make.** Near misses are excluded,
   AI only sees the top formula scores, all-Weak can also empty the list. Fix: "No recommendations from your saved
   skills right now. You can still browse and apply to open roles." Lead with Browse all, offer Review your skills; test
   all-Weak, no open roles, project-only fit; narrow the AI promise or spend part of the budget on transferable fits.
6. **Major — Processing status outweighs advice; silence looks broken.** Ten "Checking fit…" strips look stalled;
   per-card live regions spam; page 2 blank dividers; Details `none` renders nothing; polling stops at 4 min with no
   message; contract flag vs visible-item rule may disagree. Fix: one calm list status and one announcement per batch;
   neutral "No AI review for this role" in Details; distinguish processing / not selected / waiting to retry /
   unavailable in the contract.
7. **Major — All/For you hides personalization and doesn't define the way back.** "For you" is a small label above a
   second control that also says "All"; no-skills offers only Add skills; details Back doesn't restore page/query/scroll;
   no-skills notice inferred from returned rows disappears on zero-result search. Fix: keep All as the safe entry,
   expose "Recommended for you" in plain language; preserve query/page/anchor; both Add skills and Browse all; drive the
   notice from eligibility.
8. **Major — 390 px Details puts the assessment before the job.** "About this opportunity" starts ≈ y 850; location,
   pay, deadline at the bottom; Copy link in prime space. Fix: compact decision summary first (role, company, place and
   format, deadline), one line of match evidence + "See match breakdown"; split practical facts from match evidence on
   desktop; move Copy link down.
9. **Major — Chips confuse "not on your profile" with "you lack this skill".** Miss = outline only; no-skills tags look
   the same but mean no comparison; `0 of 1` suppressed; lists show only Required so optional-only scores have no visible
   evidence. Fix: card summary "3 of 4 required skills on your profile"; in Details "On your profile / Not on your
   profile", always `0 of N`; "No required skills listed" for optional-only roles.
10. **Major — The Docker tip teaches badge-optimizing.** Not in the spec; inert; picks the first missing Required, not
    the biggest gain; "the two main Required skills" claims employer priority nobody stated. Fix: remove score advice;
    verifiable evidence ("Python and SQL appear in your Library API project; Docker is required and not on your
    profile"); a real "Review profile skills" link that returns to the job.
11. **Minor — Missing-data copy sounds like a profile problem; scoring hides "Posted …".** Fix: "Not enough data to
    match — no skills listed by the employer"; keep posted freshness under Newest sort.

## Alternative directions for For you

1. **One catalogue, personalized browse mode.** Same search and filters; "Recommended for me" as a mode beside the sort;
   constraints apply before pagination on the server.
2. **A three-role shortlist, not a feed (Sol's pick).** "Start with these": at most three compact opportunities above the
   full catalogue, each with role, company, format, deadline and one concrete sentence of evidence; overlap percent
   secondary; deterministic skill evidence when AI isn't ready; then Browse all with normal controls; no empty
   destination when there are no picks.
3. **Browse by the gap you're willing to take on.** Groups "All listed required skills on your profile" / "Some required
   skills not on your profile" (optional-only roles separate); compact rows with recorded skills and 1–2 gaps; needs new
   grouping rules and an FR-009 revision.
