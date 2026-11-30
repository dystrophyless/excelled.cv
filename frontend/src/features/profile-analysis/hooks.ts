import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "@/components/ui";
import { meKey } from "@/features/auth/api";
import { useMe } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api";
import { analysisKey, getAnalysis, putHidden, stateOf, type AnalysisSnapshot } from "./api";

/** The page polls the state every 1.5 s while an analysis runs (research R7). */
export const POLL_MS = 1500;

/**
 * The student's profile analysis, one snapshot. Scoped to the account, always fresh on mount, polled while a run is active
 * (also in a background tab). Every snapshot is checked by account (research R10): another account's is dropped and the
 * account is read again. A snapshot older than the cached one (by the server's clock) never replaces it.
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
      const next = await getAnalysis(signal);
      if (next.accountId !== accountId) {
        void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
        throw new ApiError({ status: 0, code: "account_mismatch", message: "The state belongs to another account." });
      }
      const cached = queryClient.getQueryData<AnalysisSnapshot>(key);
      return cached && Date.parse(cached.now) > Date.parse(next.now) ? cached : next;
    },
    staleTime: 0,
    refetchIntervalInBackground: true,
    refetchInterval: (q) => {
      const failed = q.state.error;
      if (failed instanceof ApiError && failed.status === 401) return false;
      return q.state.data?.run.running ? POLL_MS : false;
    },
    retry: (count, error) => !(error instanceof ApiError && error.status < 500 && error.status > 0) && count < 1,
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
  const resetsAt = data && data.run.remaining <= 0 ? data.run.resetsAt : null;
  const serverNow = data?.now;
  useEffect(() => {
    if (!resetsAt || !serverNow) return;
    const wait = Math.max(0, Date.parse(resetsAt) - Date.parse(serverNow) - (Date.now() - dataUpdatedAt));
    const id = window.setTimeout(() => void refetch(), wait);
    return () => window.clearTimeout(id);
    // one timer per limit: a new state with the same reset time must not push it back
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetsAt, refetch]);
  return query;
}

/** Our own result goes into the cache after a check by account; a refetch that started earlier must not overwrite it. */
export function usePutAnalysis() {
  const queryClient = useQueryClient();
  const accountId = useMe().data?.id;
  const key = analysisKey(accountId);
  return useCallback(async (next: AnalysisSnapshot): Promise<boolean> => {
    if (next.accountId !== accountId) {
      void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      return false;
    }
    const cached = queryClient.getQueryData<AnalysisSnapshot>(key);
    if (cached && Date.parse(cached.now) > Date.parse(next.now)) return true; // older than what we hold: ignored
    await queryClient.cancelQueries({ queryKey: key });
    queryClient.setQueryData<AnalysisSnapshot>(key, next);
    return true;
  }, [queryClient, key, accountId]);
}

/* ── Hidden steps (research R11) ──────────────────────────────────────────── */

export const HIDDEN_TOASTS = { hidden: "Suggestion hidden", failed: "Couldn't save that change. Try again." } as const;

type Desired = { madeAt: string; ids: string[] };

/**
 * The hidden set of the shown analysis. A change is applied at once (optimistic overlay) and sent as the full set; writes are
 * serialized: the next PUT carries the latest local set after the previous one settled. While anything is pending the overlay
 * overrides polled snapshots; on an error the tab rolls back to the server's `state`. Client-only state is bound to the
 * analysis's `made_at` and dropped when it changes.
 */
export function useHiddenSteps(
  data: AnalysisSnapshot | undefined,
  handled: (e: unknown) => boolean,
) {
  const queryClient = useQueryClient();
  const accountId = useMe().data?.id;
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
  // an overlay of another analysis is not ours any more
  const overlay = desired && madeAt && desired.madeAt === madeAt ? desired : null;
  const hidden = overlay ? overlay.ids : data?.analysis?.hidden ?? [];

  const drain = useCallback(async () => {
    if (running.current || accountId === undefined) return;
    running.current = true;
    try {
      while (latest.current) {
        const sent = latest.current;
        try {
          const next = await putHidden(accountId, sent.madeAt, sent.ids);
          if (latest.current === sent) {
            latest.current = null;
            await put(next);
            // a newer set may have arrived while the answer was stored: it stays and is sent next
            if (mounted.current && latest.current === null) setDesired(null);
          } else {
            await put(next); // a newer set is waiting: it is sent next
          }
        } catch (e) {
          latest.current = null;
          if (mounted.current) setDesired(null);
          if (!mounted.current || handled(e)) return;
          const body = e instanceof ApiError ? stateOf(e.detail) : undefined;
          if (body && await put(body)) return; // analysis_changed / profile_incomplete: the server's state is the truth
          void queryClient.invalidateQueries({ queryKey: analysisKey(accountId), exact: true });
          toast.error(HIDDEN_TOASTS.failed);
          return;
        }
      }
    } finally {
      running.current = false;
    }
  }, [accountId, put, handled, queryClient]);

  const setHidden = useCallback((forMadeAt: string, ids: string[]) => {
    const next = { madeAt: forMadeAt, ids };
    latest.current = next;
    setDesired(next);
    void drain();
  }, [drain]);

  return { hidden, pending: overlay !== null, setHidden, madeAt };
}
