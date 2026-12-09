# 013 Career recommendations — product proposal, round 2 (not approved)

Round 1 (`proposal-r1.md`) was attacked; findings accepted: one shared skill does not identify a stack; thin posting
data; three contradicting fit numbers; skill keys are not a taxonomy; paid AI forced to pick three cannot abstain.

Owner's reply to "drop AI": **"How will you compute anything and give recommendations without AI? Think from the point
of view of a beginner developer: what gives them value, and how to build it."** So AI stays; the question is what it is
for.

## What a beginner developer actually needs (2nd–4th year student, first internship)

1. **"Which roles fit what I already did?"** Their strongest evidence is free text — a project ("Telegram bot on aiogram
   with PostgreSQL"), coursework, About, the major — not the skill tags. Tags are few, unnormalised ("Postgres" vs
   "PostgreSQL") and often generic (Git, SQL, English).
2. **"What stands between me and a junior/intern in that role — in order?"** Two or three skills to learn first, not
   twenty.
3. **"What do I do next week?"** One concrete step that turns a gap into evidence on the profile, anchored to something
   they already have ("Package your bot in Docker and describe it in the project") — not a course, not a roadmap.
4. **"Is anyone hiring for this here?"** Real open postings of that stack with the 010 percent; honesty when there are
   none.
5. **"Why this and not that?"** One line on the trade-off between the directions shown.

## Who does what

- **Catalogue (curated, versioned, in code):** 12–15 tracks at role + stack level (Backend · Python, Backend · Java,
  Backend · PHP, Frontend · React, Mobile · Flutter, Mobile · Android/Kotlin, Data analyst, Data scientist, Data
  engineer, QA · manual/automation, DevOps, Product/UI designer, …). Each: parent opportunity field (many-to-one), stack
  signal skills (role-specific; generic skills never count as signals), core skills for a junior, typical junior tasks
  (one line), aliases for its own skills only.
- **AI (one call, reasoning low):** reads the masked profile (studies, skills, projects, About, languages, looking-for —
  no name, contacts, links, CV; scrubbed as in 010 `facts.py`), the catalogue, and per-track demand counts when the
  sample is big enough. Returns **0–3 tracks** (catalogue ids; fewer is allowed), and per track:
  - `evidence`: 1–2 short quotes from the profile that support it (server checks each quote is in the profile text);
  - `rationale`: one sentence in second person built on that evidence;
  - `learn_first`: 2–3 skills from the track's core list that are not on the profile (server checks list membership
    and alias-aware absence);
  - `next_step`: one concrete action tied to an existing project or to the profile, or null.
  - one `tradeoff` line across the shown tracks, or null.
  Anything that fails the checks is dropped; if nothing survives, the student sees the deterministic fallback.
- **Deterministic, live on every open (free):** stack-signal match → postings per track (signal skill in the posting's
  required/nice skills or title, not generic skills), up to 3 named open postings with their 010 percent and a link;
  "Asked in N of M openings" per learn-first skill only when M ≥ 5 from ≥ 3 employers, else hidden; "See all in
  <field>" labelled as broader. No bars, no "+N at 50 %", no aggregate readiness grade.
- **Fallback without AI result:** tracks ranked by signal skills + looking-for fields + major keywords, sentence built
  from facts ("Python and FastAPI are on your profile").

## Lifecycle

- Stored result; a fingerprint of exactly the data sent. Opening the page when the fingerprint changed starts one
  background run (one in flight per student, per-student daily cap ~10, global concurrency cap); the old result stays,
  marked "Updating"; a result whose fingerprint no longer matches at finish is discarded. Live postings part is always
  current. Cost estimate ≈ 010 run (~$0.001), 10–25 s.
- Insufficient data: no student profile, or no skills and no project → prompt to add skills / a project; partial
  profile still gets the result with a "based on little" note.

## Out of scope

Courses, learning roadmaps, saving/following a direction, notifications, employer side.
