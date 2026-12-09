import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { meKey } from "@/features/auth/api";
import { useMe } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { liveAccountId } from "@/features/profile-analysis/hooks";
import { ApiError } from "@/lib/api";
import { careerKey, getCareer, postRun, putAnswers, type ApiCareerState } from "./api";
import { toCareerState, type Answers } from "./model";

/** The page reads the state every 1.5 s while a run is going (research R10), as the profile analysis does. */
export const POLL_MS = 1500;

/**
 * The student's career state, one snapshot scoped to the account (research R14). Every answer is checked against the LIVE account:
 * a state of another account, or one that arrives after the account changed, is never written (the account is read again). The order
 * of states is kept by cancelling the reads in flight before a write of ours (`writeState`), never by comparing `now`. Polled while a run is going.
 */
export function useCareer({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const accountId = useMe().data?.id;
  const key = careerKey(accountId);
  return useQuery({
    queryKey: key,
    enabled: enabled && accountId !== undefined,
    queryFn: async ({ signal }): Promise<ApiCareerState> => {
      let next: ApiCareerState;
      try {
        next = await getCareer(signal);
      } catch (error) {
        // an error of a read sent by an older session does not touch the new one
        if (liveAccountId(queryClient) === accountId) handleSessionError(queryClient, error);
        throw error;
      }
      if (next.account_id !== accountId || liveAccountId(queryClient) !== accountId) {
        void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
        throw new ApiError({ status: 0, code: "account_mismatch", message: "The state belongs to another account." });
      }
      return next;
    },
    select: toCareerState,
    staleTime: 0,
    refetchOnMount: "always",
    refetchIntervalInBackground: true,
    refetchInterval: (q) => {
      const failed = q.state.error;
      if (failed instanceof ApiError && failed.status === 401) return false;
      return q.state.data?.run.running ? POLL_MS : false;
    },
    retry: (count, error) =>
      count < 1 && !(error instanceof ApiError && ((error.status < 500 && error.status > 0) || error.code === "account_mismatch")),
  });
}

/**
 * Our own answer goes into the cache, after the live account is checked at the final write; false = it was another account's.
 * The reads in flight for this account are cancelled first (one that was taken before our write would overwrite it), and the state is read again after.
 */
async function writeState(queryClient: QueryClient, next: ApiCareerState): Promise<boolean> {
  const live = liveAccountId(queryClient);
  if (live === undefined || next.account_id !== live) {
    void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
    return false;
  }
  const key = careerKey(live);
  await queryClient.cancelQueries({ queryKey: key, exact: true });
  if (liveAccountId(queryClient) !== live) return false;
  queryClient.setQueryData<ApiCareerState>(key, next);
  void queryClient.invalidateQueries({ queryKey: key, exact: true });
  return true;
}

export type Problem = "failed" | "unavailable";
/** What a submit did: `leave` = the page may go back to the result; `answers` = reload the draft from the saved answers */
export type SubmitOutcome = {
  leave: boolean;
  saved?: boolean;
  problem?: Problem;
  reloadAnswers?: boolean;
  /** The PUT found other answers than the editor was opened with: the state is reloaded, the draft stays. `revision` = the current one (undefined = not known) */
  conflict?: { revision: number | null | undefined };
};
/** What a response of an old session gets: nothing happens */
const STALE: SubmitOutcome = { leave: false };

/**
 * Get / Update my directions (PUT, then POST with the revision the PUT returned), Save answers (PUT only, at the limit) and Update
 * from the status tray (POST alone). Both actions are locked from the first click: a second click while one is on its way does nothing.
 */
export function useCareerActions(revision: number | null, madeAt: string | null) {
  const queryClient = useQueryClient();
  const accountId = useMe().data?.id;
  const locked = useRef(false);
  const mounted = useRef(true);
  const [starting, setStarting] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  /** `sent` = the account the request was sent as; an answer that arrives after the session changed is dropped before anything else */
  const fail = useCallback(async (error: unknown, sent: number | undefined, stage: "put" | "post"): Promise<SubmitOutcome> => {
    if (liveAccountId(queryClient) !== sent) return STALE;
    if (handleSessionError(queryClient, error)) return { leave: false };
    const refresh = () => void queryClient.invalidateQueries({ queryKey: careerKey(liveAccountId(queryClient)), exact: true });
    if (!(error instanceof ApiError)) {
      refresh();
      return { leave: false, problem: "failed" };
    }
    const state = error.detail?.state as ApiCareerState | undefined;
    if (state) await writeState(queryClient, state);
    else refresh();
    if (liveAccountId(queryClient) !== sent) return STALE;
    switch (error.code) {
      case "answers_changed":
        // PUT: the editor keeps its draft and learns the current revision; POST: another tab saved other answers, show them
        return stage === "put" ? { leave: false, conflict: { revision: state ? (state.answers?.revision ?? null) : undefined } } : { leave: false, reloadAnswers: true };
      case "career_changed": case "career_running": return { leave: false };
      case "career_limit": return { leave: true, saved: true }; // the answers are saved; the result is out of date and the tray names the limit
      case "account_changed": void queryClient.invalidateQueries({ queryKey: meKey, exact: true }); return { leave: false };
      case "career_unavailable": return { leave: false, problem: "unavailable" };
      default: return { leave: false, problem: "failed" };
    }
  }, [queryClient]);

  const guarded = useCallback(async (work: (sent: number | undefined) => Promise<SubmitOutcome>): Promise<SubmitOutcome> => {
    const sent = liveAccountId(queryClient);
    if (locked.current || accountId === undefined || sent !== accountId) return { leave: false };
    locked.current = true;
    setStarting(true);
    setProblem(null);
    try {
      const outcome = await work(sent);
      if (mounted.current && outcome.problem) setProblem(outcome.problem);
      return outcome;
    } finally {
      locked.current = false;
      if (mounted.current) setStarting(false);
    }
  }, [accountId, queryClient]);

  const submit = useCallback((draft: Answers, mode: "run" | "save", expectedRevision: number | null, onSaved?: (revision: number) => void) => guarded(async (sent) => {
    let stage: "put" | "post" = "put";
    try {
      const saved = await putAnswers({ account_id: accountId!, kinds: draft.notSure ? [] : draft.kinds, not_sure: draft.notSure, expected_revision: expectedRevision });
      if (liveAccountId(queryClient) !== sent) return STALE;
      // the editor's baseline moves with its own save, so a Try again after a failed POST is not a conflict with itself
      if (saved.answers) onSaved?.(saved.answers.revision);
      if (mode === "save") {
        if (!(await writeState(queryClient, saved)) || liveAccountId(queryClient) !== sent) return STALE;
        return { leave: true, saved: true };
      }
      stage = "post";
      const started = await postRun({ account_id: accountId!, expected_made_at: madeAt, answers_revision: saved.answers!.revision });
      if (liveAccountId(queryClient) !== sent) return STALE;
      if (!(await writeState(queryClient, started)) || liveAccountId(queryClient) !== sent) return STALE;
      return { leave: true };
    } catch (error) {
      return fail(error, sent, stage);
    }
  }), [guarded, accountId, queryClient, madeAt, fail]);

  const update = useCallback(() => guarded(async (sent) => {
    if (revision === null) return { leave: false };
    try {
      const started = await postRun({ account_id: accountId!, expected_made_at: madeAt, answers_revision: revision });
      if (liveAccountId(queryClient) !== sent) return STALE;
      if (!(await writeState(queryClient, started)) || liveAccountId(queryClient) !== sent) return STALE;
      return { leave: false };
    } catch (error) {
      return fail(error, sent, "post");
    }
  }), [guarded, accountId, queryClient, madeAt, revision, fail]);

  return { submit, update, starting, problem };
}
