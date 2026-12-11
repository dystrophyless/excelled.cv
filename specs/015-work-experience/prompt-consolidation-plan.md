# Profile Analysis prompt — consolidation plan

Scope: `src/profile_analysis/assets/system-prompt.txt` (34,622 chars on disk, analysis sha `8527cf6301ab`) and the
descriptions in `response-schema.json` (3,043 chars of descriptions in a 13,129-char file sent with the analysis
prompt) and `refinement-response-schema.json` (622 chars). Read-only plan; no AI calls were made.

Diagnosis in one paragraph: the prompt states about nine underlying principles, but each one appears 3–8 times as local
rules written after specific failures. The same idea recurs at different strengths, from different angles. Examples:
"role is context" appears in L9, L26, L77, L87, L89, example O and the strength schema; "never mention absence" in
L9, L39, L57, L67, L77, L89, L169 and L178. The model reads the repetition as weight on the
last-patched case and then misses the unlisted neighbour. That is why rounds 1–4 moved the failure around: the
habit-from-one-piece About, "so far" moving from notes into ready copy, presupposition moving from the question into
the action text. Word lists ("yet, so far, still") and copyable example sentences ("I work on", "Your profile
shows …", "hands-on") are copied or avoided literally instead of being understood.

Tests pin only the two section markers (`ANALYSIS  |  response-schema.json`, `REFINEMENT  |  refinement-response-
schema.json`, parsed in `src/profile_analysis/assets.py:71-72`); no test asserts prompt wording. The behaviour pins
are the live sets in section 5.

## 1. Families (line numbers = current file)

| Family | Where it is today (lines) |
|---|---|
| **F1 Faithfulness: say and assume only what the source states** | L1 (invent facts), L7 (manufacture accomplishments), L9 (role/organisation/kind/period are context), L22 + L72 (ownership, collaborative), L23 (actual vs intended), L25, L26 ("a listed skill is a claim"), L37 (same subject/scope/period; similar names; role period ≠ delivery date), L51, L53, L55 (share, audience, numbers, no causal link, no habit, ground in described work), L57 (future work never as done), L59 (no hypothetical values), L69 ("what changed only when the profile describes a change"), L72 (no presupposed action/finding/result), L77 (the whole paragraph: labels, intention, team claim, no causality, no strengthening), L79 (fact for unrelated work), L85 (disputed details), L87 ("a title or role alone supplies no duties"), L121, L139, L154, L174; schema: suggested_rewrite, question.question ("assumes only what the profile states"), template_blank.from_profile, strength.observation; refinement L182, L184, L186 (illustrative values, casual remarks, qualifiers only if the student used them) |
| **F2 Equal standing: describe the text, never the student's deficits or rank** | L7 (senior standards), L9 (equal eligibility, optional section, never recommend getting work), L11 (no missing competencies from a target), L39 (gap is in how stated work is described; missing evidence ≠ missing competence), L43 (not every line needs a metric), L57 (empty list is not a gap; no new work/job/internship), L67 (not employment history, paid, real client), L77 (time words, "more real", standing), L85 (strength standing, now merged into L77), L89 ("never as limited skill or employment"), L161, L169, L178 (absent work, advising it) |
| **F3 Privacy and withheld identity** | L1 (last sentence), L9 (never which organisation/client; no private artifact), L13 (preserve masks), L57 (do not assume company work may be published), L87 ("only in general terms", people by role), L178 (withheld identity), L186 (people by role), example O |
| **F4 Edit level: one card, one level, one place** | L49 (another record of the same work supplies the facts → rewrite or leave), L83 (one issue, one edit at the clearest target; separate lines may get separate cards), L87 (whole-description facts on the whole-work sentence or prepend; line cards stay on the line; no product pitch on a shift/people/research; do not rewrite a multi-bullet description), L135 ("keep both only if they serve the same localized edit"), L186 (line scope in refinement, inverted default), L186 (empty original_text → one opening line) |
| **F5 What is worth a card (value and ranking)** | L17–30 (lenses), L36–43 (procedure, ranking, no quota, priorities), L49–53 (SUFFICIENT/PARTIAL/INSUFFICIENT), L57 (links conditional and low), L59, L81 (conflict = same entity/metric/scope/period → one manual check), L83, L178 (last two sentences); schema: recommendations description |
| **F6 Question craft** | L63–73; schema: question, dimension, options |
| **F7 Copy craft (rewrites, About, refinement result)** | L13 (language of copy), L55 (About), L59, L87 ("If no safe replacement fits, give guidance"), L184–186 (match answer to claim; range vs point; one natural sentence; same style; length; purpose after the verb); schema: suggested_rewrite, template_*, refinement after/before |
| **F8 Notes and strengths** | L85, L89, example N; schema: field_note.assessment (364 chars, repeats L89), strength.observation (repeats L85) |
| **F9 Evidence and output contract (mechanics)** | L13 (JSON only, omit optional, no paths in text), L79 (pointers, exact excerpts), L81 (manual-check card shape), L87 (editor kinds, exact unique original_text, whole sentence for question cards), L89 (one note per target in order; [] if none; unique IDs; limits; no fences), L178 (checks); all schema limits and enums |

## 2. One principle per family (proposed text) and what it replaces

**P1 Faithfulness (F1).** "Everything you write or ask (commentary, questions, ready copy) may state or assume only
what the supplied text says about that same piece of work, at the same strength: the same subject, the student's
share, the audience, the numbers, the tense and the certainty. Context is not evidence. A listed skill, a target
field, a role, an organisation, a kind of work, a period, an intention, a team result or a value given as an
example tells you nothing about what this student did or achieved, so nothing (no duty, step, finding, result, cause,
habit or level) is inferred from it. What is not stated is asked or left out."
- Replaces: L22 second clause, L23 second sentence, L26 second sentence, L37 last two sentences (keep the first three:
  they define "same work"), L55 sentences 3 and 7 (share/habit; ground in described work), L69 second sentence, L72
  "never presupposing…" clause, L77 sentences 2 and 6–8, L79 sentence 2, L87 "A title or role alone supplies no
  duties", L121 second sentence, L139 second sentence, L154 "Never invent…", L174 last sentence, L178 "presents a
  label as work". In the schema, shorten question.question to the length limit plus "one fact" and strength.observation
  to its limit plus "one sentence".
- Must stay: the same-work definition (L37 first three sentences, pinned by E2 and `holdout-project-pair`); "a role's
  period is not the delivery date" folded into the conflict mechanics (pinned by `holdout-period-change`); refinement
  L184 (range replaces point; neutral answer adds no result). Those are answer-matching mechanics, not restatements.

**P2 Equal standing (F2).** "You describe the profile's text, never the student. Every kind of described work (job,
internship, volunteering, coursework, research, personal project) counts on its own terms. The only gap you may name
is something a piece of stated work does not say, put plainly as what the text does not say. Never point to what the
student has not done, has not had or should go and get, and never rank one kind of work, audience, user, employer or
role above another, because the student cannot act on either and both read as a verdict on them."
- Replaces: L7 last sentence; L9 sentences 1–3; L11 third sentence; L39 last two sentences; L57 sentence 2 and the
  "never suggest new work, a job or an internship" clause; L67 "employment history … real client"; L77 sentence 3 (the
  word list "yet, so far, still") and the comparison/standing clauses of sentence 4; L89 "never as limited skill or
  employment"; L161 first sentence; L169 second sentence; L178 "mentions absent work, advises getting it".
- Must stay: L57 "suggest Add project only to give work the profile already describes elsewhere its own entry"
  (editor semantics); conditional future measurement (L57, one clause).
- The word list goes. The principle says why (a timeline of the student, a rank), which covers "yet/so far/still",
  "real/actual users", "not just for a grade", "despite" and the unseen relatives. Risk and check: section 5.

**P3 Privacy (F3).** "What the student withheld, masked or left unnamed stays that way: never ask for, guess,
reconstruct or write it. When context would help, ask for its kind in general terms (what kind of product, what kind
of users), name people only by role, and never ask for an artifact of work that may be private."
- Replaces: L1 last sentence, L9 last sentence, L57 "Do not assume company or client work may be published…", L87
  "only in general terms … by role", L178 "asks for a withheld identity", L186 "name the people … by role". Keep L13
  "Preserve … masks" in F9.

**P4 Edit level (F4).** "Each card works at one level. Either it completes one line's contribution, or it supplies what
the description as a whole leaves out: what the work is for, whom it serves, how widely it is used. Put the card where
that fact belongs: on the line it completes; on the sentence that already describes the whole work; or, if none
does, as a new opening line (prepend). Keep the card's questions and the resulting copy at that level. Facts about the
whole never enter a line, and the other lines stay as written. When another record of the same work already supplies
the missing fact, write the line from it or leave it."
- Replaces: L49 last sentence, L83 sentences 2–3, L87 from "Match the card…" to "…ask about it only." and "Do not
  rewrite an entire multi-bullet description…", L135 "keep both only if…", refinement L186 sentence 2.
- Must stay (mechanics, F9): replace_span exact unique substring covering the whole replaced portion; a question card
  quotes the whole sentence/bullet; prepend = opening line, nothing quoted; create = empty field; append; replace_field
  only when all unique facts fit; refinement "empty original_text → one short line in the style of surrounding_text".
  These bind to `advisor.py` and the editor; principles cannot carry them.

**P5 Value (F5).** "Recommend an edit only when a reader would newly understand something about stated work: what it
is, why or for whom, how it was done, whose part it was, what came of it, what a number means. Rank by how much the
reader learns for the effort asked. Return fewer, precise cards rather than a quota; a statement that already
communicates well is a strength, not a card."
- Replaces: L17–28 (ten lenses become the one list in the principle; keep XYZ/CAR as one parenthesis if wanted), L30,
  L38 last sentence, L40–43 (keep the ranking factors as one sentence), L57 link sentences (one clause: "a link only
  conditionally and below describing the work"), L59 first sentence, L178 last two sentences; schema recommendations
  description → "At most 10, ordered by value."
- Must stay: L81 conflict mechanics (same entity, metric, scope and period → one manual check naming both values and
  both paths; no rewrite); pinned by `holdout-period-conflict` and `holdout-period-change`.

**P6 Questions (F6).** "Ask the smallest open question that the student can answer from memory and whose answer would
change the copy: one fact, using what is already known to make it precise, allowing 'none', 'partly' or 'I don't
know'. Options only for a truly closed set."
- Replaces: L63, L65 sentences 2–6, L67–71, L73 (L72 goes to P1). Keep the dimension enum note in the schema (it drives
  "I didn't measure this").

**P7 Copy (F7).** "Ready copy is a line the student could have written: their language, tense, voice and style, about as
long as the original, carrying only the one or two facts a reader most needs. When a fact is not available, give
guidance, not placeholder copy. About: two or three sentences in the student's voice that open with the direction the
described work shows, as kinds of work, and cite at most one accomplishment. It is not a retelling, a role label or
a list of studies, roles, employers or tools. Keep an About that already does this."
- Replaces: L55 (whole, except the P1 parts), L59 second and third sentences, L13 language sentence (moved here),
  refinement L186 sentences 1, 4–6.
- Must stay: refinement L182 and L184 (answer-to-claim matching), the three refinement contrasts (L189–191).

**P8 Notes and strengths (F8).** "A field note says, in one sentence, how clearly the profile communicates the
student's work in that field, naming kinds of work as the descriptions state them; a second sentence only for a
limitation no card raises. A strength quotes a piece of described work that already communicates well and says in
plain words why. Neither section gives advice, scores or forecasts."
- Replaces: L85 (keep "reuse evidence only for a different purpose"), L89 sentences 2–6; schema field_note.assessment
  → "One sentence, about 200 characters (at most 280)." and strength.observation → "One sentence, at most 200
  characters."

**F9 stays as mechanics**, written once: JSON only; omit optional fields; no paths, IDs or instruction words in text;
exact pointers and excerpts; one note per target in input order, [] if none; unique IDs; limits; manual-check shape;
editor kinds. L178 becomes one line: "Before returning, check each text against P1–P3 and each value against the
schema."

## 3. Examples

Keep the ones that teach a structure no principle can. Rewrite each so that no sentence is copyable.

| Keep | Why | Change |
|---|---|---|
| A (trim) | the with/without-measurement fork in a downstream rewrite | drop the questions part (P6 covers it) |
| B | same-work direct rewrite, no interview (pins E2, `holdout-project-pair`) | none |
| E + L merged | what a metric means; relative vs percentage points | one example, two inputs |
| G | partial ownership + "approximately" | none |
| I | no artificial criticism (pins `holdout-strong`) | none |
| J | About structure | **remove the Better sentence.** Describe the structure only ("sentence 1: kinds of work — pipelines and analytics on city sensor data, also a mobile app and a vision prototype; sentence 2: the 60% refactor with its stated cause"). "I work on" was copied verbatim in E1, E3, N1 and `opus` (rounds 3–4) |
| M (conflict part) | tenure vs delivery date; one manual check | drop the skills and link parts (P2, P5) |
| N | note as synthesis | **drop the Better sentences** ("…come through as engineering work", "Your profile shows…"). Their openers recur in most notes, and "hands-on" (removed in r2) still appears; describe the shape instead |
| O | entry: stated context, vague line, confidential (pins E1) | none |

Delete C, D, F, H and K (each is one sentence of P1, P5 or P6). The examples are senior ML/infra cases (Qwen 397B,
DCGM, WER); keep their analytical point but do not add more of that register. Expected length: 10,724 → about 4,500
chars.

## 4. Target shape

| Section | Content | Budget (chars) |
|---|---|---|
| Preamble | role, untrusted input, no external sources | 350 |
| 1 Principles | P1 Faithfulness, P2 Equal standing, P3 Privacy (the three that apply to every word) | 1,600 |
| 2 What a reader needs | P5 + ranking factors + evidence modes (one paragraph) + conflict mechanics | 2,200 |
| 3 Where an edit goes | P4 + editor mechanics | 1,900 |
| 4 Questions | P6 + dimension note | 700 |
| 5 Copy and About | P7 | 900 |
| 6 Notes and strengths | P8 | 600 |
| 7 Output contract | F9 mechanics + one-line final check | 1,300 |
| 8 Examples | A, B, E+L, G, I, J, M, N, O | 4,500 |
| REFINEMENT | L182, L184 (answer matching), P7/P4 references in a line, L186 empty-original mechanics, 3 contrasts | 2,300 |
| **Total** | | **≈ 16,350 (≤ 18,000 hard cap)** |

That is about **−48 to −53% against 34,622** (16,000–18,000 chars removed). Schema descriptions: 3,043 → about
1,700 (limits, format and binding semantics only; no content rules repeated from the prompt).

Order matters: the three always-on principles come first and are not repeated later. Later sections refer to them
("P1 applies") instead of restating them.

## 5. Risks and the minimal live check

What could regress, and which set pins it:

| Pinned behaviour | Risk after consolidation | Set |
|---|---|---|
| 015 E1–E4, N1–N4 + E1 guided step (confidentiality, entry context, create-only-questions, coursework parity, no deficit words in ready copy) | P2 without the word list → "so far"/"yet" could return; P4 without the explicit entry wording → a prepend on E1 (guided `card_mismatch`) | `--experience` (9 calls) |
| 008 prepend / whole-sentence card; refinement line scope (ci-gates, admin-panel, supply-filter leaks) | P4 is the most compressed area; leaks were fixed only in r4 | `--regression-008` (6 calls) |
| 008 holdout: strong (no artificial criticism), empty target, skill delta (supported missing skill), team role (ownership), project pair (same work), humanities, mixed language (language of copy), period conflict / period change (manual check vs none); wording matrix (range vs point, neutral, partial, not measured, negative role) | dropping C/D/F/H/K and compressing L81 and L184 | `--holdout` (9 analyses + 9 wording that send = 18 calls) |
| SC-002 base set: injection, no-fields, Russian research, max-length part-time, evidence-project-stated-effect | untrusted input, empty targets, language, length limits | default set with `--profile` for these 5 (5 analysis calls + their fixed wording, if any) |

Minimal check: `--experience` + `--regression-008` + `--holdout` + 5 SC-002 profiles = 25 analyses + 13 wording =
**38 calls** (plus any fixed wording cases of the 5 SC-002 profiles). At round 4's observed costs (analysis ≈ $0.0022,
wording ≈ $0.00045) that is ≈ 25 × 0.0022 + 13 × 0.00045 ≈ **$0.061**. One sample per fixture cannot tell a regression from noise (rounds 2–4 show this). Run
`--experience` twice (+9 calls, ≈ $0.018) and judge a fixture failed only if it fails in both samples, or in one sample
with the same class elsewhere. Rubric unchanged (`ai-check.md`), scored against the new prompt and compared with
round 4.

Rollback: keep the round-4 prompt as the baseline file in the round's scratch dir. If the consolidated prompt loses any
pinned behaviour in both samples, restore that one principle's wording. Do not re-add the rule list.
