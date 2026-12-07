import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { useVacancyRefusal as useVacancyAnswer } from "@/features/company-vacancies/hooks";
import { meKey, type Account } from "@/features/auth/api";
import { useAccountId } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { toast } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { endDownload, startDownload } from "./downloads";
import {
  candidateKey, candidatesBase, candidatesEntryKey, candidatesListKey, downloadCandidateCv, ENTRY_SIZE, getCandidate, getCandidates, PAGE_SIZE,
  type CandidatesPage,
} from "./api";
import type { CandidateItem, CandidateProfile, CandidatesState, CandidatesVacancy } from "./model";

/*
 * 011 client rules (research R3, R10): candidate answers are private to the account, so the keys carry it, nothing is
 * considered fresh (`staleTime: 0`), an unused answer is dropped after 60 s, and coming back always asks again.
 */
const PRIVATE_CACHE = { staleTime: 0, gcTime: 60_000, refetchOnMount: "always", refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false } as const;
/** An upper bound for `loaded` in the address, so a hand-edited address cannot start a long chain of requests. */
const MAX_LOADED = 50;

const isNotFound = (e: unknown) => e instanceof ApiError && e.status === 404;

/** 401 ends the session; 403 `company_profile_required` means the cached account is stale (003: the guard sends it to onboarding). */
function reportError(queryClient: QueryClient, error: unknown) {
  if (handleSessionError(queryClient, error)) return;
  if (error instanceof ApiError && error.code === "company_profile_required") {
    queryClient.setQueryData<Account | null>(meKey, (me) => (me ? { ...me, has_profile: false } : me));
  }
}

/** Drops every cached candidate answer of the vacancy except the query that stays on screen (`keep`). */
function dropOthers(queryClient: QueryClient, base: readonly unknown[], keep: readonly unknown[]) {
  queryClient.removeQueries({ queryKey: base, predicate: (q) => q.queryKey[3] !== keep[3] });
}

/** Appends only the `profileId`s not shown yet: ranks move between requests (R3). */
export function uniqueItems(pages: CandidatesPage[]): CandidateItem[] {
  const seen = new Set<string>();
  const out: CandidateItem[] = [];
  for (const page of pages) {
    for (const item of page.items) {
      if (seen.has(item.profileId)) continue;
      seen.add(item.profileId);
      out.push(item);
    }
  }
  return out;
}

/**
 * The candidates API is the authority for the list and the card. The vacancy API only adds a refusal when its answer is
 * fresh and successful (not older cached data, not an error): not open (`closed`) or missing (`gone`).
 */
function useVacancyRefusal(vacancyId: string) {
  const { status, title, closedBy, gone } = useVacancyAnswer(vacancyId);
  const closed = useMemo<CandidatesVacancy | null>(
    () => (status ? { id: vacancyId, title: title ?? "Vacancy", status, closedBy } : null),
    [status, closedBy, title, vacancyId],
  );
  return { closed, gone };
}

const PLACEHOLDER = (id: string): CandidatesVacancy => ({ id, title: "Vacancy", status: "open", closedBy: null });

/**
 * S1: the ranked list, 20 a page. `loaded` (from the address) is how many pages to hold: after a Back with a cold cache the
 * missing pages are fetched one after another. A `not_open` answer or a 404 removes the candidates of this vacancy.
 */
export function useCandidatesList(vacancyId: string, loaded: number) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const base = candidatesBase(accountId, vacancyId);
  const key = candidatesListKey(accountId, vacancyId);
  const refusal = useVacancyRefusal(vacancyId);
  const query = useInfiniteQuery({
    queryKey: key,
    // not asked while a confirmed refusal is current; when it lifts, the list is asked again
    enabled: accountId !== undefined && !refusal.closed && !refusal.gone,
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam, signal }) =>
      getCandidates(vacancyId, { cursor: pageParam, limit: PAGE_SIZE }, signal).catch((error: unknown) => {
        reportError(queryClient, error);
        throw error;
      }),
    // an empty page after a cursor ends the list (R3)
    getNextPageParam: (last) => (last.items.length > 0 ? (last.nextCursor ?? undefined) : undefined),
    ...PRIVATE_CACHE,
  });

  const pages = query.data?.pages ?? [];
  const notFound = isNotFound(query.error) || refusal.gone;
  // a `not_open` answer, or the vacancy API saying so: either way no rows stay on screen
  const vacancyClosedPage = useMemo<CandidatesPage | undefined>(
    () => (refusal.closed ? { state: "not_open", vacancy: refusal.closed, total: null, items: [], nextCursor: null } : undefined),
    [refusal.closed],
  );
  const closedPage = vacancyClosedPage ?? pages.find((p) => p.state === "not_open");
  const nextFetchError = query.isFetchNextPageError;

  useEffect(() => {
    if (closedPage) {
      dropOthers(queryClient, base, key);
      queryClient.setQueryData(key, { pages: [closedPage], pageParams: [undefined] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closedPage, queryClient]);
  useEffect(() => {
    if (notFound) queryClient.removeQueries({ queryKey: base });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [notFound, queryClient]);

  // pages named in the address but not in the cache are fetched in order
  const wanted = Math.min(loaded, MAX_LOADED);
  const { fetchNextPage, hasNextPage, isFetching, isError } = query;
  // `idle`: not fetching and not waiting for the network either (a revalidation paused offline is still the older answer)
  const idle = query.fetchStatus === "idle";
  useEffect(() => {
    if (!closedPage && !isError && idle && hasNextPage && pages.length > 0 && pages.length < wanted) void fetchNextPage({ cancelRefetch: false });
  }, [closedPage, isError, idle, hasNextPage, pages.length, wanted, fetchNextPage]);

  const restoring = !closedPage && !isError && hasNextPage && pages.length > 0 && pages.length < wanted;
  const failed = query.isError && !nextFetchError && !notFound;
  const first = pages[0];
  const state: CandidatesState =
    notFound ? "loading"
      : failed ? "error"
        : closedPage ? "not-open"
          : !first || restoring ? "loading"
            : first.state === "not_enough_data" ? "not-enough-data"
              : first.state === "no_candidates" ? "no-candidates"
                : "ready";

  const items = state === "ready" ? uniqueItems(pages) : undefined;
  return {
    state,
    notFound,
    vacancy: (closedPage ?? first)?.vacancy ?? PLACEHOLDER(vacancyId),
    items,
    total: first?.total ?? undefined,
    pageCount: pages.length,
    hasMore: state === "ready" && hasNextPage,
    // also while the list is being asked again (Back): a page appended with an old cursor could keep a student who has since hidden
    loadingMore: !idle,
    moreError: state === "ready" && nextFetchError,
    retrying: failed && isFetching,
    /** the list is not being asked again: the row the employer came back from can take focus */
    settled: idle,
    showMore: () => void (idle && fetchNextPage({ cancelRefetch: false })),
    retry: () => void query.refetch(),
  };
}

export type EntryState = "loading" | "ready" | "no-candidates" | "not-enough-data" | "error" | "hidden";

/** S3: the best three of an open vacancy. Its own failure stays in the entry; `hidden` = not open (or gone): show nothing. */
export function useCandidatesEntry(vacancyId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const base = candidatesBase(accountId, vacancyId);
  const key = candidatesEntryKey(accountId, vacancyId);
  const query = useQuery({
    queryKey: key,
    enabled: enabled && accountId !== undefined,
    queryFn: ({ signal }) =>
      getCandidates(vacancyId, { limit: ENTRY_SIZE }, signal).catch((error: unknown) => {
        reportError(queryClient, error);
        throw error;
      }),
    ...PRIVATE_CACHE,
  });
  const page = query.data;
  const gone = isNotFound(query.error);
  const closed = page?.state === "not_open";

  useEffect(() => {
    if (closed) {
      dropOthers(queryClient, base, key);
      queryClient.setQueryData(key, page);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closed, queryClient]);
  useEffect(() => {
    if (gone) queryClient.removeQueries({ queryKey: base });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, queryClient]);

  const failed = query.isError && !gone;
  const state: EntryState =
    gone || closed ? "hidden"
      : failed ? "error"
        : !page ? "loading"
          : page.state === "not_enough_data" ? "not-enough-data"
            : page.state === "no_candidates" || page.items.length === 0 ? "no-candidates"
              : "ready";
  return { state, items: page?.items, total: page?.total ?? undefined, retry: () => void query.refetch() };
}

const currentAccountId = (queryClient: QueryClient) => queryClient.getQueryData<Account | null>(meKey)?.id;

/** Save a blob under `name` (the object URL is revoked right after the click). */
function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

/** The student is no longer available to this employer: take them out of the cached list and entry (research R10). */
function forgetCandidate(queryClient: QueryClient, accountId: number | undefined, vacancyId: string, profileId: string) {
  queryClient.setQueryData<InfiniteData<CandidatesPage, string | undefined>>(candidatesListKey(accountId, vacancyId), (d) =>
    d && { ...d, pages: d.pages.map((p) => ({ ...p, items: p.items.filter((x) => x.profileId !== profileId) })) });
  queryClient.setQueryData<CandidatesPage>(candidatesEntryKey(accountId, vacancyId), (p) => p && { ...p, items: p.items.filter((x) => x.profileId !== profileId) });
}

export type CandidateScreen = "loading" | "ready" | "not-available" | "error";

/**
 * S2: one candidate for one vacancy. Every 404 (rule failed, vacancy not open, hidden student …) is the same "not available",
 * and removes the candidate from the cached list and entry. Download CV: a 404 refetches this page, which then says
 * "not available" or "No CV uploaded".
 */
export function useCandidate(vacancyId: string, profileId: string) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  const key = candidateKey(accountId, vacancyId, profileId);
  const refusal = useVacancyRefusal(vacancyId);
  const query = useQuery({
    queryKey: key,
    // not asked while a confirmed refusal is current; when it lifts, the card is asked again
    enabled: accountId !== undefined && !refusal.closed && !refusal.gone,
    queryFn: ({ signal }) =>
      getCandidate(vacancyId, profileId, signal).catch((error: unknown) => {
        reportError(queryClient, error);
        throw error;
      }),
    ...PRIVATE_CACHE,
  });
  // the page's own 404, or the vacancy API saying the vacancy is not open / missing: the same "not available"
  const gone = isNotFound(query.error) || refusal.closed !== null || refusal.gone;
  useEffect(() => {
    if (!gone) return;
    forgetCandidate(queryClient, accountId, vacancyId, profileId);
    // the refusal is known: the earlier answer (contacts, CV) must not stay in the cache
    queryClient.getQueryCache().find({ queryKey: key, exact: true })?.setState({ data: undefined, dataUpdatedAt: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gone, queryClient]);

  const download = useMutation({
    mutationFn: async (cv: NonNullable<CandidateProfile["cv"]>) => {
      const asked = currentAccountId(queryClient);
      const request = startDownload();
      // the request, its answer and the save belong to the session that asked: sign-out or another account ends it silently
      const dropped = () => request.signal.aborted || currentAccountId(queryClient) !== asked;
      try {
        const file = await downloadCandidateCv(vacancyId, profileId, request.signal);
        if (dropped()) return;
        saveBlob(file.blob, file.fileName ?? cv.fileName);
      } catch (error) {
        if (dropped()) return;
        throw error;
      } finally {
        endDownload(request);
      }
    },
    onError: (error) => {
      reportError(queryClient, error);
      if (isNotFound(error)) void query.refetch();
      else toast.error("Couldn't download the CV", { description: "Try again in a moment." });
    },
  });

  const screen: CandidateScreen = gone ? "not-available" : query.isError ? "error" : query.data ? "ready" : "loading";
  return {
    screen,
    candidate: gone ? undefined : query.data,
    retry: () => void query.refetch(),
    download: () => query.data?.cv && download.mutate(query.data.cv),
    downloading: download.isPending,
  };
}
