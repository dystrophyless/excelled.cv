import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAccountId } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { getMatches, matchesKey, type ApiMatches } from "./api";
import { applyArrivals, hasSkillSentence } from "./model";

/** Quiet re-reads while sentences are pending: every 10 s, at most 3 minutes (FR-011b, research R8). */
const POLL_MS = 10_000;
const MAX_READS = 18;

type Snapshot = { accountId: number; state: ApiMatches["state"]; items: ApiMatches["items"]; pending: boolean };

/**
 * The student's matches as one frozen snapshot. On entry the page waits for a fresh network answer (a warm cache is never the
 * first answer shown); that answer fixes the rows and their order for the page's lifetime. While `sentences_pending` the
 * route is re-read quietly and an AI sentence is taken in place for a row with the same id and `rev` that still shows a skill
 * sentence (`applyArrivals`). Failed re-reads are ignored. The snapshot belongs to the account; another account or leaving the
 * page drops it and aborts pending reads.
 */
export function useMatches() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const [mountedAt] = useState(() => Date.now());
  const query = useQuery({
    queryKey: matchesKey(accountId),
    enabled: accountId !== undefined,
    queryFn: ({ signal }) =>
      getMatches(signal).catch((error: unknown) => {
        handleSessionError(queryClient, error);
        throw error;
      }),
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnReconnect: false,
    refetchOnWindowFocus: false,
    retry: false,
  });

  const [stored, setStored] = useState<Snapshot | null>(null);
  const fresh = query.data !== undefined && query.dataUpdatedAt >= mountedAt;
  if (fresh && accountId !== undefined && stored?.accountId !== accountId) {
    setStored({ accountId, state: query.data.state, items: query.data.items, pending: query.data.sentences_pending });
  }
  const snapshot = accountId !== undefined && stored?.accountId === accountId ? stored : null;

  const watching = snapshot?.pending === true;
  useEffect(() => {
    if (!watching || accountId === undefined) return;
    const reads = new AbortController();
    let count = 0;
    const timer = window.setInterval(() => {
      count += 1;
      if (count >= MAX_READS) window.clearInterval(timer);
      getMatches(reads.signal)
        .then((answer) => {
          if (reads.signal.aborted) return;
          setStored((s) => {
            if (!s || s.accountId !== accountId) return s;
            const items = applyArrivals(s.items, answer.items);
            return { ...s, items, pending: answer.sentences_pending && hasSkillSentence(items) };
          });
        })
        .catch(() => undefined); // a failed re-read is ignored
    }, POLL_MS);
    return () => {
      window.clearInterval(timer);
      reads.abort();
    };
  }, [watching, accountId]);

  const failed = !snapshot && query.errorUpdatedAt >= mountedAt;
  return { snapshot, failed, retrying: failed && query.isFetching, retry: () => void query.refetch() };
}
