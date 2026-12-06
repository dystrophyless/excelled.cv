import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui";
import { meKey, type Account } from "@/features/auth/api";
import { useMe } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api";
import { analysisGeneration, analysisKey, getAnalysis, isNewer, putHidden, stateOf, type AnalysisSnapshot } from "./api";

/** The page polls the state every 1.5 s while an analysis runs (research R7). */
export const POLL_MS = 1500;

/** The signed-in account right now (not the one a callback captured earlier); undefined when nobody is signed in. */
export const liveAccountId = (queryClient: QueryClient): number | undefined => queryClient.getQueryData<Account | null>(meKey)?.id;

/** A snapshot marked as foreign: it stays in the cache only until the account is confirmed, and is never shown. */
export const FOREIGN = -1;

/**
 * The student's profile analysis, one snapshot. Scoped to the account, always fresh on mount, polled while a run is active
 * (also in a background tab). Every snapshot is checked against the LIVE account (research R10): another account's is
 * dropped, the account is read again and the content is hidden until it is confirmed. A snapshot older than the cached one
 * (exact comparison of the server's `now`, microseconds included) never replaces it.
 */
export function useProfileAnalysis(enabled = true) {
  const queryClient = useQueryClient();
  const me = useMe();
  const accountId = me.data?.id;
  const key = analysisKey(accountId);
  const query = useQuery({
    queryKey: key,
    enabled: enabled && accountId !== undefined,
    queryFn: async ({ signal }): Promise<AnalysisSnapshot> => {
      let gen = analysisGeneration(accountId);
      let next = await getAnalysis(signal);
      // a profile or skills save happened while this read was in flight: it may predate the save, read again
      for (let i = 0; i < 3 && analysisGeneration(accountId) !== gen; i++) {
        gen = analysisGeneration(accountId);
        next = await getAnalysis(signal);
      }
      if (next.accountId !== accountId || liveAccountId(queryClient) !== accountId) {
        // another account's state, or the account changed while this read was in flight: nothing is written under this key
        void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
        throw new ApiError({ status: 0, code: "account_mismatch", message: "The state belongs to another account." });
      }
      const cached = queryClient.getQueryData<AnalysisSnapshot>(key);
      return cached && isNewer(cached, next) ? cached : next;
    },
    staleTime: 0,
    refetchIntervalInBackground: true,
    refetchInterval: (q) => {
      const failed = q.state.error;
      if (failed instanceof ApiError && failed.status === 401) return false;
      return q.state.data?.run.running ? POLL_MS : false;
    },
    retry: (count, error) =>
      count < 1 && !(error instanceof ApiError && ((error.status < 500 && error.status > 0) || error.code === "account_mismatch")),
  });

  // Back on the tab (visible or focused): read the state now instead of waiting for a throttled timer
  const refetch = query.refetch;
  useEffect(() => {
    if (!enabled) return;
    const back = () => {
      if (document.visibilityState === "visible") void refetch();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, [enabled, refetch]);

  // The daily limit lifts at `resetsAt`: the state is read once more then, so the send button comes back without a reload
  const { data, dataUpdatedAt } = query;
  const serverNow = data?.now;
  // two independent allowances (analyses, wording), one timer each; a new state with the same reset time must not push it back
  const runResetsAt = data && data.run.remaining <= 0 ? data.run.resetsAt : null;
  const refinementResetsAt = data && data.refinements.remaining <= 0 ? data.refinements.resetsAt : null;
  useEffect(() => {
    if (!runResetsAt || !serverNow) return;
    const wait = Math.max(0, Date.parse(runResetsAt) - Date.parse(serverNow) - (Date.now() - dataUpdatedAt));
    const id = window.setTimeout(() => void refetch(), wait);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runResetsAt, refetch]);
  useEffect(() => {
    if (!refinementResetsAt || !serverNow) return;
    const wait = Math.max(0, Date.parse(refinementResetsAt) - Date.parse(serverNow) - (Date.now() - dataUpdatedAt));
    const id = window.setTimeout(() => void refetch(), wait);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refinementResetsAt, refetch]);
  return query;
}

/**
 * Our own result goes into the cache. The checks run at the final write — after `cancelQueries` has awaited — against the live
 * account and the cache as it is then: a delayed answer of another account is never written (the account is read again and the
 * cached content is hidden), and an older snapshot never replaces a newer one.
 */
export function usePutAnalysis() {
  const queryClient = useQueryClient();
  return useCallback(async (next: AnalysisSnapshot, sentGeneration?: number): Promise<boolean> => {
    const accountId = liveAccountId(queryClient);
    const key = analysisKey(next.accountId);
    // the cache was dropped after a save since this was sent: the answer is stale, nothing is cancelled or written
    const stale = () => sentGeneration !== undefined && analysisGeneration(next.accountId) !== sentGeneration;
    if (stale()) return true;
    await queryClient.cancelQueries({ queryKey: key });
    if (stale()) return true;
    if (accountId === undefined || next.accountId !== accountId || liveAccountId(queryClient) !== next.accountId) {
      void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      // hide what the live account's cache holds until /me confirms who is signed in
      const liveKey = analysisKey(accountId);
      queryClient.setQueryData<AnalysisSnapshot>(liveKey, (old) => (old ? { ...old, accountId: FOREIGN } : old));
      void queryClient.invalidateQueries({ queryKey: liveKey, exact: true }); // read it again for whoever is signed in
      return false;
    }
    if (isNewer(queryClient.getQueryData<AnalysisSnapshot>(key), next)) return true; // older than what we hold: ignored
    queryClient.setQueryData<AnalysisSnapshot>(key, next);
    return true;
  }, [queryClient]);
}

/* ── Hidden steps (research R11) ──────────────────────────────────────────── */

export const HIDDEN_TOASTS = { hidden: "Suggestion hidden", failed: "Couldn't save that change. Try again." } as const;

/** One write of the hidden set, bound to the account and the analysis it was made on. */
type Desired = { accountId: number; madeAt: string; ids: string[] };
const sameScope = (a: Desired, b: Desired) => a.accountId === b.accountId && a.madeAt === b.madeAt;

/**
 * The hidden set of the shown analysis. A change is applied at once (optimistic overlay) and sent as the full set; writes are
 * serialized: the next PUT carries the latest local set after the previous one settled. While anything is pending the overlay
 * overrides polled snapshots; on an error the tab rolls back to the server's `state`. Queue, overlay and rollback are scoped
 * to (account_id, made_at): a refusal of an old analysis never clears a hide made on its replacement.
 */
export function useHiddenSteps(
  data: AnalysisSnapshot | undefined,
  handled: (e: unknown) => boolean,
) {
  const queryClient = useQueryClient();
  const put = usePutAnalysis();
  const [desired, setDesired] = useState<Desired | null>(null);
  const latest = useRef<Desired | null>(null);
  const running = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const madeAt = data?.analysis?.madeAt ?? null;
  const accountId = data?.accountId;
  // an overlay of another analysis or account is not ours any more
  const overlay = desired && madeAt && desired.madeAt === madeAt && desired.accountId === accountId ? desired : null;
  const hidden = overlay ? overlay.ids : data?.analysis?.hidden ?? [];

  const drain = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (latest.current) {
        const sent = latest.current;
        if (liveAccountId(queryClient) !== sent.accountId) {
          // the account changed under this write: it is dropped, nothing is sent for the wrong account
          latest.current = null;
          if (mounted.current) setDesired(null);
          return;
        }
        const settle = () => {
          // only the scope that failed or finished is cleared; a newer write for the replacement analysis stays queued
          if (latest.current && sameScope(latest.current, sent)) {
            latest.current = null;
            if (mounted.current) setDesired(null);
          }
        };
        const gen = analysisGeneration(sent.accountId);
        try {
          const next = await putHidden(sent.accountId, sent.madeAt, sent.ids);
          if (latest.current === sent) latest.current = null; // nothing newer: this write is the last
          await put(next, gen);
          // a newer set may have arrived while the answer was stored: it stays and is sent next
          if (mounted.current && latest.current === null) setDesired(null);
        } catch (e) {
          settle();
          if (analysisGeneration(sent.accountId) !== gen) {
            // a save dropped the cache while this was in flight: its refusal is about the old profile; the page reads afresh
            if (mounted.current && latest.current === null) setDesired(null);
            return;
          }
          if (!mounted.current || handled(e)) return;
          const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
          if (body && await put(body, gen)) continue; // analysis_changed / profile_incomplete: the server's state is the truth
          void queryClient.invalidateQueries({ queryKey: analysisKey(sent.accountId), exact: true });
          toast.error(HIDDEN_TOASTS.failed);
        }
      }
    } finally {
      running.current = false;
    }
  }, [put, handled, queryClient]);

  const setHidden = useCallback((forAccount: number, forMadeAt: string, ids: string[]) => {
    const next = { accountId: forAccount, madeAt: forMadeAt, ids };
    latest.current = next;
    setDesired(next);
    void drain();
  }, [drain]);

  return { hidden, pending: overlay !== null, setHidden, madeAt, accountId };
}
