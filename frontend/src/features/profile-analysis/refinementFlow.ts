import { useCallback, useEffect, useRef, useState } from "react";
import type { RefinementQuestion } from "./model";

/*
 * The AI questions flow (008, revision 16): one question at a time, then one batch to
 * POST /api/student/profile-analysis/refinements. The state lives above the dialog, so closing it
 * keeps the answers and the result until the page is left. No fetching here: `send` is passed in.
 */

export const ANSWER_LIMIT = 4_000;

/**
 * pick: nothing yet | one of the model's tiles (`option`) | "Write your own" (`text`) | "I didn't measure this" (measurement questions only).
 * `from` = the choice that was set before "Write your own" opened, restored by "Show choices"; `text` is kept meanwhile.
 */
export type Draft = { pick: "none" | "option" | "own" | "not_measured"; option: string; text: string; from: "none" | "option" | "not_measured" };
export const EMPTY_DRAFT: Draft = { pick: "none", option: "", text: "", from: "none" };

export type RefinementAnswer =
  | { index: number; action: "answer"; answer: string }
  | { index: number; action: "not_measured" };

export type Placement = "start" | "end" | null;

export type RefinementResult =
  /** `placement` (revision 20): start / end = the wording is added to the text, not a replacement (`original_text` is then null); null = it replaces */
  | { action: "generate_rewrite"; before: string; after: string; explanation: string; placement: Placement }
  | { action: "preserve_original"; original_text: string; guidance: string };
/** Decided in the client, nothing sent: no answer holds a fact. `measured` = the student marked questions "not measured" (a deliberate answer), else everything was skipped */
export type LocalResult = { action: "nothing_to_add"; measured: boolean };
export type FlowResult = RefinementResult | LocalResult;

/**
 * question = asking; generating = request running; result = rewrite or preserve; unavailable = the saved recommendation is gone
 * (see `Unavailable`); limit = the daily wording limit is used up, shown on open (nothing to answer; revision 17)
 */
export type FlowStage = "question" | "generating" | "result" | "unavailable" | "limit";
/** failed = provider or network (Try again); limit = 429 mid-flow: the answers stay, the same line as on open, nothing to resend (revision 17) */
export type FlowFailure = "failed" | "limit" | null;
/** out_of_date = 404 refinement_unavailable (the profile changed after the analysis); replaced = 409 analysis_changed (a newer analysis exists) */
export type Unavailable = "out_of_date" | "replaced";
export type CopyState = "idle" | "copied" | "failed";

export type FlowState = {
  index: number;
  drafts: Draft[];
  stage: FlowStage;
  failure: FlowFailure;
  result: FlowResult | null;
  /** the result of the last request and the answers it was made from: the same answers reuse it */
  sent: { key: string; result: RefinementResult } | null;
  copy: CopyState;
  /** why the questions are gone, while stage = unavailable */
  unavailable: Unavailable;
  /** when the daily wording limit lifts (ISO), from `refinements.resets_at` or the 429 body */
  resetsAt: string | null;
};

/** Only a measurement question may be marked "not measured" (proposed: scale and quantification; the server rule must be widened from quantification only). */
export const canMeasure = (question: RefinementQuestion) => question.dimension === "quantification" || question.dimension === "scale";
export const isAnswered = (draft: Draft | undefined) =>
  Boolean(draft && (draft.pick === "option" || draft.pick === "not_measured" || (draft.pick === "own" && draft.text.trim())));

/** Skipped questions are left out of the batch; each saved question gets at most one answer. */
export function buildAnswers(questions: RefinementQuestion[], drafts: Draft[]): RefinementAnswer[] {
  return questions.flatMap<RefinementAnswer>((question, index) => {
    const draft = drafts[index] ?? EMPTY_DRAFT;
    if (draft.pick === "not_measured" && canMeasure(question)) return [{ index, action: "not_measured" }];
    if (draft.pick === "option" && draft.option) return [{ index, action: "answer", answer: draft.option }];
    const answer = draft.text.trim();
    return draft.pick === "own" && answer ? [{ index, action: "answer", answer }] : [];
  });
}

export function initialFlow(questions: RefinementQuestion[], over: Partial<FlowState> = {}): FlowState {
  return { index: 0, drafts: questions.map(() => EMPTY_DRAFT), stage: "question", failure: null, result: null, copy: "idle", sent: null, unavailable: "out_of_date", resetsAt: null, ...over };
}

/**
 * `send` rejects with `{ status: 404 }` (out of date) or `{ status: 409 }` (replaced) when the recommendation is gone, with
 * `{ status: 429, resetsAt }` at the daily limit; any other rejection is a retryable failure.
 */
export function useRefinementFlow(
  questions: RefinementQuestion[],
  send: (answers: RefinementAnswer[]) => Promise<RefinementResult>,
  start?: Partial<FlowState>,
) {
  const [state, setState] = useState<FlowState>(() => initialFlow(questions, start));
  const inFlight = useRef(false);
  const copyTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(copyTimer.current), []);

  const patch = useCallback((change: Partial<FlowState>) => setState((previous) => ({ ...previous, ...change })), []);

  const setDraft = (index: number, change: Partial<Draft>) =>
    setState((previous) => ({
      ...previous,
      // the limit stays until the dialog is reopened after the reset: editing an answer does not lift it
      failure: previous.failure === "limit" ? "limit" : null,
      drafts: previous.drafts.map((draft, i) => (i === index ? { ...draft, ...change } : draft)),
    }));

  const submit = async () => {
    if (inFlight.current) return;
    const answers = buildAnswers(questions, state.drafts);
    // nothing but "not measured" or skips: no fact to write from, so nothing is sent
    if (!answers.some((answer) => answer.action === "answer")) {
      patch({ stage: "result", failure: null, result: { action: "nothing_to_add", measured: answers.length > 0 }, copy: "idle" });
      return;
    }
    const key = JSON.stringify(answers);
    if (state.sent?.key === key) {
      patch({ stage: "result", failure: null, result: state.sent.result, copy: "idle" });
      return;
    }
    inFlight.current = true;
    patch({ stage: "generating", failure: null });
    try {
      const result = await send(answers);
      patch({ stage: "result", result, sent: { key, result }, copy: "idle" });
    } catch (failure) {
      const { status, resetsAt } = (failure ?? {}) as { status?: number; resetsAt?: string | null };
      if (status === 404) patch({ stage: "unavailable", unavailable: "out_of_date" });
      else if (status === 409) patch({ stage: "unavailable", unavailable: "replaced" });
      else if (status === 429) patch({ stage: "question", failure: "limit", resetsAt: resetsAt ?? null });
      else patch({ stage: "question", failure: "failed" });
    } finally {
      inFlight.current = false;
    }
  };

  const unlessLimit: Partial<FlowState> = state.failure === "limit" ? {} : { failure: null };
  const next = () => {
    if (state.index < questions.length - 1) patch({ index: state.index + 1, ...unlessLimit });
    else if (state.failure !== "limit") void submit();
  };
  const back = () => patch({ index: Math.max(0, state.index - 1), ...unlessLimit });
  /** From a result: back to the last question with every answer kept */
  const changeAnswers = () => patch({ stage: "question", index: questions.length - 1, result: null, copy: "idle", failure: null });

  const copy = async (text: string) => {
    window.clearTimeout(copyTimer.current);
    try {
      await navigator.clipboard.writeText(text);
      patch({ copy: "copied" });
      copyTimer.current = window.setTimeout(() => patch({ copy: "idle" }), 3_000);
    } catch {
      patch({ copy: "failed" });
    }
  };

  /** A fresh read says wording is available again: the stored 429 goes, the answers stay */
  const clearLimit = useCallback(
    () => setState((previous) => (previous.failure === "limit" || previous.resetsAt ? { ...previous, failure: previous.failure === "limit" ? null : previous.failure, resetsAt: null } : previous)),
    [],
  );

  return { state, setDraft, next, back, submit, changeAnswers, copy, clearLimit };
}
