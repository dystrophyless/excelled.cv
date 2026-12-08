import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/components/ui";
import { meKey, type Account } from "@/features/auth/api";
import { useAccountId } from "@/features/auth/hooks";
import { endDownload, startDownload } from "@/features/candidates/downloads";
import { handleSessionError } from "@/features/cv/hooks";
import { vacancyKey } from "@/features/company-vacancies/api";
import type { Stage } from "@/features/applications/model";
import { ApiError } from "@/lib/api";
import {
  applicantKey, applicantsBase, downloadApplicantCv, getApplicant, getApplicants, getSummary, listKey, putStage, summaryKey, type StageChange,
} from "./api";
import { currentEpoch, isCurrent } from "./session";
import { FIRST_PAGE, NEXT_PAGE, isWithdrawn, type Applicant, type ApplicantItem, type InterviewInput, STAGES, type StageCounts } from "./model";

/*
 * 012 client rules (research R10): applicant answers are private to the account and the vacancy, so the keys carry both, nothing
 * is considered fresh (`staleTime: 0`), an unused answer is dropped after 60 s, and coming back always asks again.
 */
const PRIVATE_CACHE = { staleTime: 0, gcTime: 60_000, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;
const currentAccountId = (queryClient: QueryClient) => queryClient.getQueryData<Account | null>(meKey)?.id;

type Page = { items: ApplicantItem[]; nextCursor: string | null };

/** The ids not shown yet only: a page can repeat an applicant that moved between two requests (the client dedupes by id). */
export function uniqueApplicants(pages: Page[]): ApplicantItem[] {
  const seen = new Set<string>();
  const out: ApplicantItem[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

/** An applicant that is gone or reduced (404, Withdrawn): take the row out of every cached list and the full detail out of the cache. */
function forgetApplicant(queryClient: QueryClient, accountId: number | undefined, vacancyId: string, id: string, { keepDetail }: { keepDetail?: boolean } = {}) {
  const base = applicantsBase(accountId, vacancyId);
  queryClient.setQueriesData<InfiniteData<Page, string | undefined>>({ queryKey: [...base, "list"] }, (d) =>
    d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.id !== id) })) });
  if (!keepDetail) queryClient.removeQueries({ queryKey: applicantKey(accountId, vacancyId, id), exact: true });
}

/** After a change: the summary and every list are read again (the detail is set from the answer). */
function refreshAfterStage(queryClient: QueryClient, accountId: number | undefined, vacancyId: string) {
  queryClient.invalidateQueries({ queryKey: applicantsBase(accountId, vacancyId), predicate: (q) => q.queryKey[3] !== "detail" });
  void queryClient.invalidateQueries({ queryKey: vacancyKey(vacancyId) });
  void queryClient.invalidateQueries({ queryKey: ["vacancies"] });
}

/** S5: the counts of every stage and the stage's list. The section's own failure never blocks the vacancy page. */
export function useApplicantsSection(vacancyId: string, stage: Stage) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const enabled = accountId !== undefined;
  const fail = (error: unknown): never => {
    handleSessionError(queryClient, error);
    throw error;
  };
  const summary = useQuery({ queryKey: summaryKey(accountId, vacancyId), enabled, queryFn: ({ signal }) => getSummary(vacancyId, signal).catch(fail), ...PRIVATE_CACHE });
  const list = useInfiniteQuery({
    queryKey: listKey(accountId, vacancyId, stage),
    enabled: enabled && !summary.isError,
    initialPageParam: undefined as string | undefined,
    // the first page is short so Candidates stays in reach; the cursor pages are 20
    queryFn: ({ pageParam, signal }) =>
      getApplicants(vacancyId, { stage, cursor: pageParam, limit: pageParam ? NEXT_PAGE : FIRST_PAGE }, signal).catch(fail),
    getNextPageParam: (last) => (last.items.length > 0 ? (last.nextCursor ?? undefined) : undefined),
    ...PRIVATE_CACHE,
  });
  const items = useMemo(() => uniqueApplicants(list.data?.pages ?? []), [list.data]);
  // a reduced Withdrawn row says the applicant withdrew: the full detail (contacts, note, CV) cached earlier must go
  useEffect(() => {
    for (const row of items) if (row.stage === "withdrawn") queryClient.removeQueries({ queryKey: applicantKey(accountId, vacancyId, row.id), exact: true });
  }, [items, queryClient, accountId, vacancyId]);
  const counts: StageCounts | undefined = summary.data?.counts;
  const failed = (summary.isError && !summary.data) || (list.isError && !list.isFetchNextPageError && !list.data);
  const state = failed ? "error" : !counts || !list.data ? "loading" : "ready";
  return {
    state: state as "loading" | "ready" | "error",
    counts: counts ?? (Object.fromEntries(STAGES.map((s) => [s, 0])) as StageCounts),
    items,
    hasMore: list.hasNextPage,
    loadingMore: list.isFetchingNextPage,
    moreError: list.isFetchNextPageError,
    showMore: () => void (!list.isFetchingNextPage && list.fetchNextPage({ cancelRefetch: false })),
    retry: () => {
      if (summary.isError) void summary.refetch();
      if (list.isError) void list.refetch();
    },
  };
}

/** The mutation outcome the page shows. */
export type StageOutcome =
  | { kind: "done"; applicant: Applicant }
  | { kind: "stale" }
  | { kind: "gone" }
  | { kind: "refused"; field?: "time"; message: string }
  | { kind: "dropped" };

const REFUSED_PAST = "Choose a time in the future";

/** S6: one applicant, its stage change and the CV download. */
export function useApplicant(vacancyId: string, id: string) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const key = applicantKey(accountId, vacancyId, id);
  const query = useQuery({
    queryKey: key,
    enabled: accountId !== undefined,
    queryFn: ({ signal }) =>
      getApplicant(vacancyId, id, signal).catch((error: unknown) => {
        handleSessionError(queryClient, error);
        throw error;
      }),
    ...PRIVATE_CACHE,
  });
  // A cached detail is never shown before this visit has asked again: access may have ended since (withdrawn, hidden, deleted).
  const [visit, setVisit] = useState({ id, at: Date.now() });
  if (visit.id !== id) setVisit({ id, at: Date.now() });
  const fresh = query.data !== undefined && query.dataUpdatedAt >= visit.at ? query.data : undefined;
  const gone = isNotFound(query.error);
  const reduced = fresh !== undefined && isWithdrawn(fresh);
  useEffect(() => {
    // 404 or a reduced Withdrawn answer: the full detail and the row must not stay in the cache
    if (gone) forgetApplicant(queryClient, accountId, vacancyId, id);
    else if (reduced) {
      forgetApplicant(queryClient, accountId, vacancyId, id, { keepDetail: true });
      void queryClient.invalidateQueries({ queryKey: applicantsBase(accountId, vacancyId), predicate: (q) => q.queryKey[3] !== "detail" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, reduced]);

  const [moving, setMoving] = useState<Stage | undefined>();
  const [downloading, setDownloading] = useState(false);

  /** One PUT. A result that arrives after the session changed (sign-out, another account) is dropped: nothing shown, nothing cached. */
  const move = async (change: StageChange): Promise<StageOutcome> => {
    const epoch = currentEpoch();
    const asked = currentAccountId(queryClient);
    setMoving(change.stage);
    try {
      const applicant = await putStage(vacancyId, id, change);
      if (!isCurrent(epoch) || currentAccountId(queryClient) !== asked) return { kind: "dropped" };
      queryClient.setQueryData(key, applicant);
      refreshAfterStage(queryClient, accountId, vacancyId);
      return { kind: "done", applicant };
    } catch (error) {
      if (!isCurrent(epoch) || currentAccountId(queryClient) !== asked) return { kind: "dropped" };
      if (handleSessionError(queryClient, error)) return { kind: "dropped" };
      if (error instanceof ApiError) {
        if (error.code === "application_changed") return { kind: "stale" };
        if (error.status === 404) {
          forgetApplicant(queryClient, accountId, vacancyId, id);
          void queryClient.invalidateQueries({ queryKey: applicantsBase(accountId, vacancyId), predicate: (q) => q.queryKey[3] !== "detail" });
          return { kind: "gone" };
        }
        if (error.status === 422) {
          const atField = error.validation?.some((v) => v.loc.includes("at"));
          return atField ? { kind: "refused", field: "time", message: REFUSED_PAST } : { kind: "refused", message: "Check the details and try again." };
        }
      }
      return { kind: "refused", message: "Check your connection and try again." };
    } finally {
      if (isCurrent(epoch)) setMoving(undefined);
    }
  };

  /** Download CV: through 011's abort registry; the account is checked after the await, before anything is saved. */
  const download = async (fileName: string) => {
    if (downloading) return;
    const asked = currentAccountId(queryClient);
    const request = startDownload();
    const dropped = () => request.signal.aborted || currentAccountId(queryClient) !== asked;
    setDownloading(true);
    try {
      const file = await downloadApplicantCv(vacancyId, id, request.signal);
      if (dropped()) return;
      const url = URL.createObjectURL(file.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.fileName ?? fileName;
      a.hidden = true;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (error) {
      if (dropped()) return;
      handleSessionError(queryClient, error);
      if (isNotFound(error)) void query.refetch();
      else toast.error("Couldn't download the CV", { description: "Try again in a moment." });
    } finally {
      endDownload(request);
      setDownloading(false);
    }
  };

  return { query, data: fresh, gone, move, moving, download, downloading, refetch: () => query.refetch() };
}

export type { InterviewInput };
