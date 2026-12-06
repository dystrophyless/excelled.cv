# Cross-review: the Sol advisor draft, reviewed by Opus

Inputs: [advisor-prompt-sol.md](./advisor-prompt-sol.md), [advisor-runs-2026-12-01.md](./advisor-runs-2026-12-01.md), the
working-tree diff of `src/profile_analysis/{client,answer,schemas,inputs}.py` (read only), and my own draft
[advisor-prompt-opus.md](./advisor-prompt-opus.md). The owner's rule, received after my draft: **bad output is fixed in the
prompt, the schema or the model choice, not by server filters on content.** Schema constraints built from the data (the
area enum, my per-request skill enum) are allowed.

## 0. Verdict

Sol has the better **implementation**: legacy readers, server ordering by priority, and a bound on request size for long
texts. Sol also has several **prompt ideas** I would adopt. Its **schema is too loose for this model**. Free-text `skill`
and a free-text `evidence` that may be a paraphrase gave invented skills, invented evidence and few-shot text in the
answers in both comparison rounds. My round-6 draft had the opposite problem: it leaned on server filters (G3, G4, G6) that
the owner rejects. The revised draft **r7**, described in § 3, replaces those filters with constraints built from the data
plus changes to the prompt. It was the cleanest of the three in both comparison rounds.

## 1. Comparison: 2 rounds × 5 invented profiles × 3 drafts

Same model (`toolcall`), the same payloads (built with `build_inputs`), and `tool_choice` forced. Profiles:
- `opus-fullstack-bot`: invented, owner-like; a Russian feature-list project and an English About.
- `opus-research-ru`: invented, new; Research and Internship, a Russian BERT project and a Russian About.
- `backend-no-docker`, `fe-weak-text`, `data-mid`: fixtures.

`sol` is the working-tree `client.SYSTEM_MESSAGE` and `_tool`. Mechanical checks are in the scratch script `compare_eval.py`.
Raw answers are in `compare_c1.json` and `compare_c2.json` in the session scratchpad.

| Answers with the problem (of 10) | sol | opus r6 | opus r7 |
|---|---|---|---|
| No mechanical finding | 3 | 3 | **8** |
| Example contains a number not in the data | 3 (20, 85, 10, 3, 50) | 1 | **0** |
| Skill step names a listed skill | 2 (PostgreSQL, FastAPI, React) | 0 | 0 |
| Skill step names something outside demand | 3 ("Ruby", null, …) | 0 | 0 |
| Skill step has an example (writes future work as done) | 5 | 6 | **0** |
| Few-shot text in the answer | 2 (Ruby/SQLite, a prompt sentence) | 0 | 0 |
| First step is not a profile step | 1 | 0 | 0 |
| A note says "the student" | 2 | 0 | 0 |
| More than 2 skill steps | 0 | 1 | 1 |
| Russian project rewritten in Russian (`opus-fullstack-bot`, judged against the source text) | 0 / 2 | 0 / 2 | **2 / 2** |

One run per draft per round, so this is a sample, not a proof. Sol's own run file shows the same patterns: Ruby/SQLite in
the Backend note of `backend-no-docker`, "Testing" and "Deployment" as skills, an English example for the Russian bot, and
"200+ problems" where the data says 200.

### The worst cases, quoted

- **Sol, `backend-no-docker`, round 2, the whole answer:** note shown "Built a site with Ruby and SQLite."; note missing "The
  example is a template for the existing work, not a sample of future achievements." (a sentence from the prompt); the only
  strength "Built a site with Ruby and SQLite."; the only step `kind: skill, section: projects`, "Add Ruby to skills". This
  profile's answer is built from the few-shot examples and the prompt text, not from the data. The same leak is in Sol's own
  "Final" run.
- **Sol, `fe-weak-text`, round 2:** evidence "Used HTML, CSS, and JavaScript to build the project website." and a strength
  "Designed interactive prototypes in Figma…". Neither is in the data; this is the result of `evidence: quote or
  paraphrase`. Three steps share the same text ("e.g., 'The website increased user engagement by 20%.'"). The server's
  dedupe by target keeps one of them, but the action still invents 20%.
- **Sol, `opus-fullstack-bot`, round 1:** example "…reducing scheduling conflicts by 20%", and the project rewrite filed
  under `section: about`. The step's button would open the wrong section.
- **r7, `opus-fullstack-bot`, round 2:** 4 skill steps (Docker, REST APIs, JavaScript, HTML) for a FastAPI and React +
  TypeScript student. JavaScript and HTML are implied by TypeScript and React, so these steps are trivial. Both r7 Russian
  examples on that profile copy the feature list almost word for word, with no placeholders and no result first. That is
  over-correction from "a template for work already done" (fix in § 3).

## 2. Where Sol is better: what I would adopt

1. **Implementation.** The R6 parser orders steps by priority (stable within a priority); this reorders, it does not filter
   content. Old stored analyses keep working through legacy readers (`reason` → `evidence`, the new step fields default to
   null). `answer.py` requires all the new step keys to be present. My draft had no code.
2. **A bound on payload size for 1500/2000-character texts (`_bound_project_descriptions`).** My draft ignored request size,
   even though T035 raises the text limits, and my prompt plus tool is larger (8.5k + about 5k characters). This is needed
   whichever prompt wins. It shortens the input, not the output, so the owner's rule does not apply.
3. **Skill steps have `example = null`.** A skill example ("Containerized the FastAPI backend with Docker…") is future work
   written as an accomplishment. That breaks the brief's "never invent", and my r6 did it in 6 of 10 answers. r7 adopts
   Sol's idea as a schema type (`example: {type: null}` in the skill variant). Sol states it only in the prompt, which was
   followed in 5 of 10 answers.
4. **The first step is a profile step about a real project or About fragment.** This is right for the owner's main
   complaint. r7 adopts it as `prefixItems: [profile variant]`. ScaleDown accepted it, and the first step was a profile step
   in 10 of 10 r7 answers.
5. **"Do not insert tests, deployment, results or other features unless they are already stated"** for examples, and "do not
   turn a demand skill into an accomplishment". Both adopted.
6. **A Russian few-shot example.** Showing the language rule works better than stating it. r7 adds a Russian bad/good pair.
7. **A minimum of 1 step, not 2.** With a project that is already strong (`backend-no-docker`), both drafts invent a filler
   "show impact" step. My `minItems: 2` makes this worse. Adopt `minItems: 1` with "only as many as you can ground".
8. **Details worth keeping:** part-time roles weigh a focused contribution; "don't try to reconstruct contacts"; "coach
   wording that would also read well in a CV"; strengths 1–5. Sol's prompt (7.6k characters, no worksheet) is also about
   1–2 s faster per call.

## 3. Where Sol is weaker or wrong

1. **`skill` is free text (40 characters).** The model wrote "Ruby", "Testing", "Deployment", null-like values, and listed
   skills. The server removes listed skills only. Anything else reaches Skills as a prefilled draft ("Testing", "Deployment").
   The fix is allowed under the owner's rule: a per-request enum of the demand skills the student doesn't list, with no
   `skill` kind when that enum is empty. In my runs this gave 0 out-of-demand and 0 listed suggestions in 34 + 20 answers.
2. **A flat step object.** It allows `kind: skill, section: projects` (seen) and `kind: profile` with a skill. An `anyOf` of
   a profile variant and a skill variant makes these impossible. ScaleDown accepted it in every call except one transient 502.
3. **`evidence` may be "a quote or a paraphrase".** The brief asks for "a concrete fragment of the given data". Paraphrase is
   where the invented evidence comes from. It should be a quote, and the schema description should say so. r7 still
   sometimes paraphrases (an English summary of a Russian fragment), so this is not fully solved in either draft.
4. **Examples have no protection against invented numbers.** The prompt says "never invent" and the answers still had 20%,
   85%, 10% and 50. See § 4 for a schema-level fix.
5. **The example language follows a prompt sentence only.** It failed on both Russian project runs. r7's `example_language`
   enum, built from the data, worked in 2 of 2.
6. **Few-shot domain overlap.** "A site with Ruby and SQLite" is close enough to a backend profile that the model copied it
   into one, twice. Sol's examples also have no visual separation from the rules. Use pairs from clearly different domains,
   with a "never reuse their tools" line that names those tools.
7. **The note limit was moved to 100** (prompt, schema, `NoteOut`) against spec FR-009 (≤ 80). This needs the owner's
   decision. My round 4 showed that with this model a 100 limit produces lines of 96–100 characters, not more headroom.
8. **No record of the three-way gap.** The prompt asks to separate missing competence, missing evidence and weak
   presentation, but nothing in the output records it, so it cannot be checked. r7 types it by variant: skill variant →
   `missing_skill`; profile variant → `missing_evidence | weak_presentation`.
9. **The live evidence in the Sol file is one unchecked run.** The "Final" block contains the Ruby/SQLite leak, a skill step on
   `no-fields` (whose fields are empty) with the example "Skills: Python, SQL, …", and an English example for the Russian
   project, and the document does not flag any of them.
10. **Small code points:** `answer.py` drops a step with a missing or misspelled `priority` without a trace. That is fine
    with an enum, but worth a counter in `dropped`. The `assert` in a request path disappears under `python -O`.

## 4. My rejected filters, redone without server filtering

| Was (server filter) | Now (schema or prompt) | Status |
|---|---|---|
| G3: null an example that contains a number not in the data | **A `pattern` on `example`, built from the data:** `^(?:[^0-9]\|<numbers in the student's texts>)*$`, or `^[^0-9]*$` when there are none. Same kind of constraint as the skill enum. | Accepted by ScaleDown; 0 invented numbers in 10 r7 answers (Sol 3, r6 1). Whether the decoder enforces it or the model simply complied is not proven. |
| G4: null an example whose script differs from the evidence | **`example_language` enum built from the data** (scripts found in About and project texts), placed right before `example`, after `evidence`. Plus a Russian few-shot pair. | 2 / 2 correct on the owner-like profile, 2 / 2 on the research profile |
| G6: keep at most 2 skill steps | **Split the array:** `profile_steps` (1–3) and `skill_steps` (0–2), merged by priority on the server (Sol's ordering code). Prompt: skip a skill that the student's listed skills already imply (JavaScript for TypeScript, REST APIs for FastAPI). | Not tested. r7 still produced 4 skill steps once with a single array. |
| G5: treat a note line at exactly the limit as cut off | Prompt "at most 10 words" with the limit at 80 | Notes were cut mid-phrase twice in r7 ("…showing you can handle N."). Keep the spec's existing shortening rule (R6) and ask the owner whether a little more room is acceptable. |
| G7: one step per section | Already in R6 (spec). The structural alternative is `profile_steps` as an object keyed by section, which makes uniqueness part of the schema. | Optional |
| Examples that only copy the source text (new in r7) | `pattern` requiring at least one `[` (no lookahead needed: `^(?:[^0-9]\|n…)*\[(?:[^0-9]\|n…)*$`), and the prompt "reorder result first" | Not tested |
| Example quality in general | **A second pass for rewrites:** a short follow-up call per weak fragment with only the fragment, its language and the rules for placeholders. With 3–8 s per call this fits the 60 s budget. | Proposal |

**G2 (keep a demand skill only when its count is ≥ 0.4 × the area's top count)** is a constraint built from the data, so it
is in the allowed category. It encodes a relevance judgement, though, and it removes Jest 3/8 as well as Kubernetes. Gentler
options of the same kind: order the enum by count and put the counts in the enum's description, or keep the top N per area.
Owner's call. If the owner sees any fixed threshold as "hardcoded rules", drop it. Without it, rounds 3–6 and r7 still
suggested no Kubernetes, Terraform, Next.js or GraphQL to a Backend or Frontend student.

## 5. What both drafts missed against the brief

1. **Model choice.** The owner allows "fix the model". The alpha `toolcall` model copies few-shot text and prompt sentences
   into answers (both drafts saw it), ignores rules on counts, and varies a lot between runs even at `temperature: 0`. Neither
   draft tested another model. Next step: ask ScaleDown for a stronger tool-call model, or compare one directly on these
   invented profiles.
2. **Research positions.** No fixture had one until my `opus-research-ru`. Both drafts gave "add metric and baseline"
   (r7: "Дообучил BERT на [dataset] … повысило [metric] с [baseline] до [result]"). Neither asked for the research question
   or method, which the brief lists for research. Add a Research fixture to SC-002.
3. **A strong project gets a filler step.** On `backend-no-docker` both drafts write "show impact", "add Git and Docker to
   the project" or "highlight metrics you already have". The brief says quality over quantity: `minItems: 1`, plus the rule
   that a fully stated project gets no step about its text.
4. **About and order.** "Information hierarchy" and "professional positioning" (About consistent with the projects, the
   strongest project first) are almost never acted on when a weak project exists. Neither draft has a test case with 2+
   projects in the wrong order.
5. **Long texts.** No quality run with 1500-character descriptions or a 2000-character About (T035). The 240-character
   example limit cannot rewrite such a text; it should rework one sentence. The prompt should say so.
6. **Measuring.** Both drafts judged one run per profile. Use at least 3 runs per profile with the mechanical checks above,
   plus a short manual rubric: brief items, and contradictions between notes and steps.

## 6. Proposed merge

Sol's implementation (ordering by priority, legacy readers, payload bound) and its prompt ideas (§ 2), with my schema:
- a per-request skill enum and `anyOf` step variants;
- `prefixItems` for a first profile step;
- the `review` worksheet;
- `gap` typed by variant;
- a quoted `evidence`;
- `example_language` and a number `pattern`, both built from the data;
- skill `example: null`;
- notes kept at 80 unless the owner decides otherwise.

The r7 prompt and builder are in the session scratchpad as `opus_prompt_r7.py`. Then: one round of the § 4 untested items
(split arrays, a required placeholder), 3 runs per profile, and a model comparison.
