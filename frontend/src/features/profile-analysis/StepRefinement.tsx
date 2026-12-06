import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { analysisGeneration, analysisKey, postRefinement, stateOf, type AnalysisSnapshot } from "./api";
import { liveAccountId, usePutAnalysis } from "./hooks";
import { SECTION_TARGET, placementTarget, type AnalysisData, type RefinementQuestion, type ShownStep } from "./model";
import { loadFlow, saveFlow } from "./refinementStore";
import { useRefinementFlow, type RefinementAnswer, type RefinementResult } from "./refinementFlow";
import { RefinementDialog } from "./views/RefinementDialog";

/*
 * S3 on the real page (ui-spec revision 17): the AI questions of ONE step. The page keeps one of these mounted per step the student
 * opened, keyed by account + made_at + recommendation id, so closing and reopening keeps the answers and the result; a new analysis,
 * another account or the end of the session unmounts it, which discards the flow. A result that arrives after its analysis was
 * replaced is never shown: the dialog says "replaced" instead (the flow's 409).
 */

export type FlowScope = { accountId: number; madeAt: string; step: ShownStep & { refinementQuestions: RefinementQuestion[] } };
export const flowKey = (scope: Pick<FlowScope, "accountId" | "madeAt"> & { step: { id: string } }) => `${scope.accountId}/${scope.madeAt}/${scope.step.id}`;

/** What the flow's `send` rejects with (see `useRefinementFlow`): the status decides the stage. */
type Refusal = { status: 404 | 409 | 429 | 0; resetsAt?: string | null };

export const editLabelOf = (step: ShownStep) =>
  step.kind === "skill" ? "Review Skills" : step.section ? SECTION_TARGET[step.section].action : "Edit profile";

type Props = {
  scope: FlowScope;
  open: boolean;
  allowance: AnalysisData["refinements"];
  onClose: () => void;
  onEdit: (scope: FlowScope) => void;
  /** 401 / account change: the page handles it (true = handled) */
  onSessionError: (error: unknown) => boolean;
};

export function StepRefinement({ scope, open, allowance, onClose, onEdit, onSessionError }: Props) {
  const queryClient = useQueryClient();
  const put = usePutAnalysis();
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const { accountId, madeAt, step } = scope;
  const key = analysisKey(accountId);
  const cached = () => queryClient.getQueryData<AnalysisSnapshot>(key);

  const send = async (answers: RefinementAnswer[]): Promise<RefinementResult> => {
    const gen = analysisGeneration(accountId);
    try {
      const { result, refinements } = await postRefinement(accountId, madeAt, step.id, answers);
      // the allowance belongs to the account, not to this analysis: it is kept even when the result is dropped
      if (liveAccountId(queryClient) === accountId) {
        queryClient.setQueryData<AnalysisSnapshot>(key, (old) => (old && old.accountId === accountId ? { ...old, refinements } : old));
      }
      // a late result for a replaced analysis (or another session) is dropped, never replayed
      if (!mounted.current || liveAccountId(queryClient) !== accountId || cached()?.analysis?.madeAt !== madeAt) {
        throw { status: 409 } satisfies Refusal;
      }
      // the wording's own placement wins; the bound step's GET placement fills in when the answer has none
      if (result.action === "generate_rewrite" && !result.placement && step.refinementPlacement) {
        return { ...result, placement: step.refinementPlacement };
      }
      return result;
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      if (onSessionError(error)) throw error;
      const body = stateOf(error.detail);
      if (error.status === 404) {
        // the profile changed after the analysis: the page reads its state (it now says "Out of date")
        void queryClient.invalidateQueries({ queryKey: key, exact: true });
        throw { status: 404 } satisfies Refusal;
      }
      if (error.status === 409) {
        if (body) await put(body, gen);
        throw { status: 409 } satisfies Refusal;
      }
      if (error.status === 429) {
        if (body) await put(body, gen);
        const resets = typeof error.detail?.resets_at === "string" ? error.detail.resets_at : body?.refinements.resetsAt ?? null;
        throw { status: 429, resetsAt: resets } satisfies Refusal;
      }
      if (error.code === "analysis_unavailable") {
        // no key on the server: the page adopts that; the dialog shows its "failed" stage (answers kept)
        const now = cached();
        if (now && liveAccountId(queryClient) === accountId) queryClient.setQueryData<AnalysisSnapshot>(key, { ...now, run: { ...now.run, available: false } });
        throw error;
      }
      throw error; // 503 analysis_busy, 502, network: the flow says "failed" and keeps the answers
    }
  };

  const [stored] = useState(() => loadFlow(flowKey(scope)));
  const flow = useRefinementFlow(step.refinementQuestions, send, stored);
  // the flow outlives this component (Edit profile, Skills and back): kept in memory, per account + analysis + step
  useEffect(() => { saveFlow(flowKey(scope), accountId, madeAt, flow.state); }, [flow.state, accountId, madeAt, scope]);

  // "Limit on open": nothing is left today, so the dialog says so instead of asking. Decided when it opens, not while it is open.
  const [wasOpen, setWasOpen] = useState(false);
  const [limitedOnOpen, setLimitedOnOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setLimitedOnOpen(allowance.remaining <= 0);
  }

  // Opening a dialog that believes the limit is on reads the state: the quota may have come back since (the timer sleeps in a hidden tab)
  const limited = allowance.remaining <= 0 || flow.state.failure === "limit";
  useEffect(() => {
    if (open && limited) void queryClient.invalidateQueries({ queryKey: key, exact: true });
    // only when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // A fresh read confirms wording is available again: the stored limit goes, the answers stay
  const { clearLimit } = flow;
  useEffect(() => {
    if (allowance.remaining > 0) {
      setLimitedOnOpen(false);
      clearLimit();
    }
  }, [allowance.remaining, clearLimit]);
  const stage = limitedOnOpen && flow.state.stage === "question" ? "limit" : flow.state.stage;

  return (
    <RefinementDialog
      open={open}
      questions={step.refinementQuestions}
      drafts={flow.state.drafts}
      index={flow.state.index}
      stage={stage}
      failure={flow.state.failure}
      result={flow.state.result}
      original={step.refinementOriginal ?? null}
      target={placementTarget(step.section)}
      resetsAt={flow.state.resetsAt ?? allowance.resetsAt}
      unavailable={flow.state.unavailable}
      copy={flow.state.copy}
      editLabel={editLabelOf(step)}
      onDraftChange={flow.setDraft}
      onBack={flow.back}
      onNext={flow.next}
      onChangeAnswers={flow.changeAnswers}
      onCopy={(text) => void flow.copy(text)}
      onEdit={() => onEdit(scope)}
      onClose={onClose}
    />
  );
}
