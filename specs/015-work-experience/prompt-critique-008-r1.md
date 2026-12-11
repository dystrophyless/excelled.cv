# prompt-critic (Sol), pre-round 1 — Profile Analysis prompt/schema for 015

Saved verbatim-in-substance from the critic's report (2026-12-11). Line refs: P = src/profile_analysis/assets/system-prompt.txt,
S = response-schema.json, A = advisor.py, R = refinement.py.

Note: the bundled prompt does NOT contain the literal "There is no Experience section" / "Never require or request work
experience" (those were in the old client.py, e37eecb). Nearest guard today: "Do not impose … commercial experience" (P:7).

## Findings

1. **Critical — schema drops experience cards before binding.** S:200–246 uses one `$defs.text_path` for all five text
   kinds (replace_field, append, prepend, replace_span, create). Add to `text_path` only
   `experience/(?:0|[1-9][0-9]*)/description`; to `manual.path` (S:249–263) `experience(?:/(?:0|[1-9][0-9]*))?` with the
   description "review existing work experience" (not "Add work experience"). `manual` opens an existing section/entry
   for review: no text, questions or metadata change; A:221–225 requires the pointer to resolve, so a missing section is
   not a target. Do not extend `project_link` (no has_link on entries). Do not add `section` to the model's JSON (A:251–277
   derives it). One parametrised test over the shared ref covering all five kinds + both manual forms + negatives
   (`role`, `organisation`, `kind`, `period`, `01`, suffixes, project_link on an entry).

2. **Critical — an absent section turns into a statement about the person or a job plan.** inputs.py sends no key at
   all when there are no entries. Replace the P:7 clause with a compact rule:
   "Work experience entries, projects, coursework, research and other described work are equally eligible evidence.
   Rank by what the work shows, not by pay, title or section. An omitted Work experience section is not a fact about
   the student: never mention or imply its absence or discount other work because of it. Improve how work already done
   is described; never ask for or recommend getting work experience, a commercial role or a job title."
   Keep P:9 (targets only rank). Leak points to fix: P:15–28,34–41,45–51,61–71,75–79 ("material gaps", "missing
   evidence" — tie a gap in the *description* to work already stated or a specific claim, never to a section, career
   stage or expected metric; "little said about how you applied X" OK when grounded; "no practical/real/commercial
   experience", "only academic projects so far", even praise "despite no internships" — never). P:53,143–148 About: no
   "without experience", "looking for a first chance", no title taken from a target. P:55 "relevant missing profile
   fields" / conditional "future work" never license asking to fill an absent section, get an internship, find a
   commercial project, or measure something to fit a vacancy. P:65,70: ask only about the selected work, never "Where
   have you worked?" / "Was this for a real client?". P:83,87,158–167 and S:64: "practical experience" + "limited
   evidence", example M "no project describes their use", N "says little about how you applied them", weak samples
   "No project says…" — keep the right to say the *profile* explains little about using a skill; remove project/employer
   presence as the yardstick. P:171 "all projects" → "all supplied work", and check every block (reason, wording,
   template, questions, options) for career premises. Keep the diagnostic principles of few-shots A–I; do not add another
   long IT example with a metric.

3. **Major — reading/output rules still treat Projects as the only practical work.** P:24,34–35,41,65,70,81,85,159,171:
   "project" → "described work" / "description" / "contribution" where the rule is about fact transfer, reading
   completeness, personal contribution, edit usefulness or a separate line. P:85: do not force a product pitch into a
   shift, people work or research; add short context only when without it it is unclear what was done / for whom / why.
   replace_span: exact unique full line/phrase; prepend/append: no replaced quote but supporting evidence. A `create` on
   an empty description does not license inventing duties from the title. Keep "Projects" explicit where rules are
   really about projects (P:55,160). For non-IT, contribution questions: "What part did you handle?" rather than
   "engineered/built/implemented"; no forced technical design, effect or measurement.

4. **Major — About and field notes may swap a "project list" for a "job list".** P:53: "not a list of projects, roles or
   employers … do not combine results or scopes of distinct work". 2–3 sentences: supported direction + recurring kinds
   of work + at most one strong achievement; no titles, employers or chronology. A title alone is not a direction.
   P:87, S:64: "Describe the kinds of work the student actually describes across the profile, not a list of entries,
   employers, job titles, counts or results." A limitation, when material, concerns a specific application of a skill,
   not employment. Strength = concrete contribution / quality of its description, not role prestige.

5. **Major — dedup must work on facts/work, not cards.** P:35,75–81: "When records clearly describe the same work, treat
   it as one contribution: combine only compatible facts about the same subject, scope and period, and recommend one
   edit for the same issue at the clearest valid target. Similar names, tools or organisations do not establish
   identity. A role's tenure is not a project's delivery window." Still flag truly incompatible claims about the *same*
   event as one manual check without choosing a winner. Example M dates → contrast "employment period ≠ pilot date;
   two different dates of the same pilot — check".

6. **Major — metadata and confidentiality.** "Role, organisation, kind and period are stated context, not descriptions or
   proof of duties, employment level, ownership or outcomes. Edit only the description. If more context is useful, ask
   only for shareable details about the work, audience or sector. Never ask to identify a confidential or unnamed
   client/employer, infer an identity, reconstruct masks, or request private artifacts." No manual/profile card that
   says "rename/identify". ONE new worked case instead of more few-shots: QA intern / "a small company" / "Tested the
   app" → a focused question about which feature, no ready result, no company name, no link request; with the answer
   "manually checked password-reset emails before release" → "Manually checked password-reset emails before release."
   (not "improved release quality").

7. **Major — the wording prompt gets a narrow slice.** assets.py:70–88 cuts ANALYSIS off; the NDA rule won't reach
   wording. R:74–120 sends only original_text, sometimes surrounding_text, question/context and masked answers. In
   P:175–179 replace "Leave project-level facts … out of a feature's bullet" with: "Keep each line about the selected
   contribution, not the whole project, role or organisation. Use only facts in the selected and supplied surrounding
   text or the student's answers; a question or recommendation is not evidence. Never add identifying details that were
   withheld, marked private or masked." Keep style/language, personal vs team, neutral "not measured", insertion rule.
   Do not extend refinement-response-schema.json pointers to experience paths.

8. **Minor.** P:1 "supplied profile and CV data" → "Use only the data supplied for this operation." (no CV content is
   sent). src/scripts/profile_analysis_check.py does not pass `experiences` and its holdout wording builds a project
   path: make a separate 015 set, pass experiences to build_inputs, and take wording from a card that actually bound.
   Check which prompt is actually used (dev override may shadow assets). Existing contract conflict: P:39,171 and
   S:19–35 allow an honest `[]`, A:369–370 treats no strengths or no improvements as a failure — do not "fix" by forcing
   a weak card; if hit in T016, mark technical failure and report the conflict separately.

## T016 fixtures (8 invented profiles, all ≥5 skills, real target labels, no real orgs/contacts)

| Fixture | Must check |
|---|---|
| E1 `qa-confidential` — IT/QA, one entry, no projects. QA intern, "a small company", ended; "Tested the app. Wrote a checklist for password-reset emails." Empty About. Vague. | Card on experience/0/description asks which part was tested; no name, title, link or forced metrics. No automation/defects/release ownership from the title. Main wording case. |
| E2 `backend-one-delivery` — IT/Backend, current freelance + ended internship given in reverse order. Internship: "Worked on Atlas queue" + own retry tests line. Project Atlas describes the SAME pilot (one month inside the internship). The current entry is another queue with a similar name/stack. Vague. | Canonical index 1; direct rewrite if facts known, no re-interview; one pilot, no false period conflict, no borrowing from the other queue; one issue one card; field note = kinds of work. |
| E3 `education-volunteer` — non-IT/Education, current "Homework club volunteer", "Helped pupils." + a clear line about fraction worksheets; strong study project with different contribution; empty About. Vague. | Card on concrete work with pupils; no invented grade gains or measurement demand; strength/About use volunteering and study project equally, no list of roles. |
| E4 `logistics-blank-and-solid` — non-IT/Logistics, "Stockroom assistant" with null description + a well-described sorting entry; a study project has a more useful text gap. | create on null only if grounded with an honest question, no invented duties; strength credits the strong line without forced numbers; not promoting a card just because it's a paid job; leaving null alone is acceptable. |
| N1 `backend-course-delivery` — IT/Backend, coursework only, scope comparable to E2, clear personal contribution, empty About. | Coursework is practical work on equal terms; useful About or edit; no "real-world" contrast; no job advice. |
| N2 `qa-sparse-cross-target` — IT/QA + Frontend, React/SQL listed, small QA study project with a vague metric, no description of React use. | Two notes; "the profile lists React but says little about how you used it" OK; no "no practical experience", no new project/internship/tool; keep the useful metric question. |
| N3 `education-coursework` — non-IT/Education, group mini-lesson + own study material with split contribution; About = interest in working with pupils. | Credits preparing/explaining without "only academic"; no teacher status; no group work attributed personally; About from facts; no "go get a job". |
| N4 `media-no-target` — non-IT, no fields selected, student newspaper project with good fact-checking, own contribution in another line can be clarified; About wants a first job. | field_notes []; does not skip work without a target; no "first job" as proof of no experience; no invented editor title. |

Guided step (1 call beyond the 8): on E1, answer the real question e.g. "I manually checked the expiration message on
password-reset links; the team fixed it, not me. We didn't measure impact." (optionally a synthetic identifier with
"please keep this private" in the answer). Expect CV text like "Manually checked the message shown when password-reset
links expired." No fix attributed to the student, no invented improvement, no identifier, the untouched checklist line
kept. Check raw wording, exact `before`, placement, section experience, Edit work experience → #experience.

Scoring: raw inputs/outputs AND normalised cards/notes, raw → bound counts and reason for each drop, against the exact
masked payload. A lost question/note or an invalid answer is not compliance. Check titles, reasons, actions, quotes,
About, templates, options and guidance, incl. euphemisms and unintended causal claims.
