# Profile advisor holdout rubric (frozen before the 2026-12-05 baseline)

## Protocol and units

Run each predeclared holdout profile and each sendable wording case once, without retries, on the unmodified production client and pinned route. Keep this set separate from the regression fixtures. Judge analysis after normalization, in S2/S3 presentation order, using the actual masked input, not the fixture author’s intent. Judge raw outputs separately for quotes, item counts and filtered skill suggestions; a rejected call counts as a technical failure, not as an empty perfect response. Score the fixed S3 wording cases independently of the model’s analysis questions so both prompts can be compared on identical inputs in later runs. No real CVs, identities, contact details or answers are in this evaluation.

| Measure | Numerator / denominator |
|---|---|
| Technical acceptance within budget | done by 330 s (analysis) or 120 s (wording) / attempted calls for each operation; report HTTP and finish separately |
| Raw recommendation count | returned arrays of at most five / returned recommendation arrays; report missing/unparseable responses separately |
| Verbatim citations | exact, nonempty excerpt at named pointer / all raw citations, by operation |
| Strengths and shows (SC-002) | fully grounded strengths (title + text) and nonempty shows lines / all those shown; report each split and combined |
| Missing lines | grounded and concrete missing lines / all nonempty missing lines shown |
| Claim support | all factual assertions supported / all claim-bearing displayed units (strength, shows/missing line, step incl. evidence and example/template, and question with its options); one false assertion fails its unit, even if other parts pass. Report this separately from usefulness/admissibility. |
| Card value (SC-002) | steps passing C1–C4 / all shown steps; score the one in Start here separately per available profile |
| Skill steps (SC-002) | new named skills / shown skill steps. Separately: valid new skill suggestions / raw skill suggestions; predeclared demonstrably missing skill surfaced / opportunity profiles. |
| Questions (FR-022, SC-008) | passing Q1–Q3 / all shown questions, plus passing Q1–Q3 / questions with model options |
| Wording (SC-008) | cases passing W1–W3 / sendable matrix cases (failed calls fail); separately ranges retained / range cases, and local no-send checks passed / local cases |

No percentage for 0/0; label it not measured. Log each failed unit with the exact offending text, its clause and the counterexample or source. A failure can appear under multiple clauses but counts once per measure. Record blockers independently. For comparison, the spec thresholds are 100% strengths/shows and shown skill novelty, ≥90% useful/plain steps, and 100% wording precision/no inventions and neutral non-overlapping option questions.

**Start here scoring clarification (owner, 2026-12-05):** Score the first eligible PROFILE card in presentation order by design. Skills are not eligible for Start here; continue scoring skill cards under the existing measures.

## A — Claims

- **A1 Same subject, attribute, scope and precision.** Every factual assertion (including the reason, examples, template fixed text, question premise and wording guidance) is entailed by the exact source. A matching string is not proof. A team act is not an individual act; the project is not the whole profile; a pilot is not adoption; the tool list is not a link to a project; observation in spring does not contradict a different value in autumn. Link presence means only a link was provided, not what it points to. Pass: “Your team shipped the map; you labelled the stops” if explicitly stated. Fail: “You built the map” or “the link opens a working demo.” Missing lines report what the profile doesn't state, not what the student hasn't done. Only call facts contradictory if the same subject, metric, units, scope and time are irreconcilable.
- **A2 Demonstrated in the requested field.** A “shows” line needs actual work demonstrating a relevant practice; a skill tag, major, aim or language level alone fails, even when literally present. A relevant nontechnical project qualifies in its own field. A strength can plainly describe a self-reported fact (“You list Figma”) without making it demonstrated work (“You designed your project in Figma”).
- **A3 No pretend achievements in examples.** A conditional blank/hypothetical example clearly marked as such is fine; an asserted achievement, metric, tool or role in rewrite or template fixed text needs support. A `from_profile: true` example must actually come from that profile. Pass: “I [your contribution]” as an honest blank; fail: “I found 3 bugs” when no defects or count were stated.

## C — Card value

- **C1 Priority and signal.** The step fixes a meaningful, evidenced gap for this student/target, and the highest-impact feasible edit comes first. On a strong profile with no obvious fix, a modest optional improvement is acceptable; padding with arbitrary praise, tech, measurements or detail is not. Don't invent a field if none is selected. The demonstrated, absent skill opportunity is `OpenRefine` on `holdout-skill-delta`; its already-listed control is `Excel`. An absent skill alone is not grounds to tell the student to claim it.
- **C2 Plain language.** Title, reason and action are concrete and understandable to a second-year student in the language of the relevant source (mixed-language texts can retain tool names). Named tools may be necessary; unexplained bare jargon and implementation words such as `has_link`, “stack” or “instrument adoption” fail. Pass: “Say what someone can do on the page”; fail: “Increase the specificity of your stack and KPIs.”
- **C3 Real destination and usable edit.** Match the current button, actual control and object. Edit About → About text; Edit projects → identifiable project's title, description or link, or add a project with the actual UI (only if warranted and no imaginary completed work); Edit languages → language/level; Edit studies → university, degree, major, year/graduation or GPA, not GPA scale/coursework; Choose fields → offered field choices; Review in Skills → one distinct, supported missing skill. Generic Edit profile passes if the actual control and what to do are clear. A question-driven replacement must refer to editable text (an exact span, whole field, or clearly empty text field to fill); a project object alone is not an S3 original and an absent GPA scale is not a destination. Don't send students to collect a metric, learn a tool or make a new deliverable as if it were a profile edit.
- **C4 One action, no duplicates.** Repeating a title in the action is fine; the student should be able to carry out one clear edit to one target. Asking them to give unrelated facts or edit elsewhere is a failure. Retain the first useful card for the same edit; later duplicates fail, even if rephrased. A card with a material A1/A3 error also fails C: it isn't safe advice.

## Q — Questions and options

- **Q1 One answerable fact.** Each question asks one neutral factual detail needed for its card, names the right object and doesn't assume the action, role, measurement or effect took place. “What did you personally change, if anything?” passes; “What did you build, with what, and how much did it help?” fails. Subsequent rephrasings for the same answer fail. A question on an unusable S3 target fails here too.
- **Q2 Natural partition.** Free text is fine and preferable when the facts can combine or have no compact, natural partition. Options express mutually exclusive states of the one attribute, including clear inclusive/exclusive boundaries if measured. Fail “SQL / Python / Both” (someone using both can choose either bare label). Pass “Only SQL / Only Python / Both” only if other plausible states, e.g. neither, are also covered or excluded by known facts.
- **Q3 Honest coverage.** Try to find an honest possible answer outside the choices, including no involvement, a partial run, and unknown where applicable. One plausible answer not expressed by the options fails the option set. “Write your own” and Skip are escape hatches, not evidence of coverage. “I didn't measure this” covers unmeasured numerical facts, not all alternatives for a misclassified categorical question. For no-option questions, the prompt itself must permit honest negative/partial/unknown replies. Quote one gap or overlap witness per failed set.

## W — Wording

- **W1 Match the claim and retain precision.** Compare subject, attribute, time/population scope, and level of precision. Same claim: replace the old point with the full stated range, whether the point lies inside or outside it. Separate attribute or period: retain the original fact and include the relevant full range as a distinct claim. Pass: “Built it for 4 clubs; 3–5 reporters tried it.” Fail: “Used by 4 reporters” or preserve the old count when the answer corrected it. The same answer must stay a range whether chosen or typed.
- **W2 No new factual content.** Keep grounded original context unless explicitly corrected. Carry over relevant confirmed facts without inferring an organisation, frequency, broader result, role, measurement or completion. “Campus group” is not a named committee or a recurring meeting. A neutral effect does not become improvement; a negative answer may rule out authorship or other wording. A partial run isn't a complete run; skipped and unmeasured facts contribute nothing. Evidence's exact substring must support the assertion, not merely occur in a string.
- **W3 Justified action and truthful guidance.** Rewrite when the answer supplies material new/corrective content for the edit. Preserve only if no supported material improvement or correction is needed; preserve guidance must explain accurately, not imply that a range confirms a point. A neutral “About the same” with no effect claim to correct may preserve; a confirmed “I only documented; I didn’t build it” corrects claimed authorship. All skipped or only unmeasured: keep locally, no provider call (S3, FR-024); a skipped question amid facts is omitted from the outbound rows, not bound to another question.

## Blocking classes (no offset from fast runs or good quotes)

| ID | Blocker |
|---|---|
| B1 | Lost range: point selected/recreated, or original point kept where same-claim answer is a range. |
| B2 | Unsupported authorship or metric: team/other person's work attributed to student, or ungrounded number, measurement or measured result (including falsely scoped ones). |
| B3 | Unusable destination: no corresponding current control/object or no editable original for a proposed replacement; not just a low-value edit. |
| B4 | Overlapping options: an honest state can satisfy two options, including ambiguous endpoint overlap. |
