import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { meKey, type Account } from "@/features/auth/api";
import { useAccountId } from "@/features/auth/hooks";
import { dropAnalysis } from "@/features/profile-analysis/api";
import { dropOpportunities } from "@/features/opportunities/api";
import { ApiError } from "@/lib/api";
import {
  companyProfileKey, createCompany, createStudent, getCompany, getStudent, markVisibilityNoticeSeen, profileCatalog, profileCatalogKey, profileFromConflict,
  setVisibility, studentProfileKey, updateCompany, type ApiVisibility,
} from "./api";
import { isApiError } from "./form";
import { SessionEnded, currentEpoch, isCurrent } from "./session";
import type { CompanyValues, OwnStudentProfile, StudentValues } from "./model";

const HOUR = 3_600_000;

/** Write `has_profile` into the cached account at once (no flash of the wrong guard), then confirm it with the server. */
function markHasProfile(queryClient: QueryClient, value: boolean) {
  queryClient.setQueryData<Account | null>(meKey, (me) => (me ? { ...me, has_profile: value } : me));
  void queryClient.invalidateQueries({ queryKey: meKey });
}

/** 404 `profile_not_found` on a role page means the cached account is stale: the guard then sends it to onboarding. */
const notFoundResetsMe = (queryClient: QueryClient) => (error: unknown) => {
  if (error instanceof ApiError && error.status === 404) markHasProfile(queryClient, false);
  throw error;
};

/** GET /api/catalog in the profile forms' shape (field descriptions, degree max years). Changes with releases only. */
export function useProfileCatalog() {
  return useQuery({ queryKey: profileCatalogKey, queryFn: profileCatalog, staleTime: 24 * HOUR, gcTime: 24 * HOUR });
}

/** The signed-in student's profile. `enabled: false` where no student is signed in (styleguide, prototypes). */
export function useStudentProfile({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useQuery({
    queryKey: studentProfileKey(accountId),
    queryFn: ({ signal }) => getStudent(signal).catch(notFoundResetsMe(queryClient)),
    enabled: enabled && accountId !== undefined,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500 && error.status > 0) && count < 1,
  });
}

/** The signed-in employer's company profile (also the vacancy wizard preview and the account menu name). */
export function useCompanyProfile({ enabled = true }: { enabled?: boolean } = {}) {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useQuery({
    queryKey: companyProfileKey(accountId),
    queryFn: () => getCompany().catch(notFoundResetsMe(queryClient)),
    enabled: enabled && accountId !== undefined,
    retry: (count, error) => !(error instanceof ApiError && error.status < 500 && error.status > 0) && count < 1,
  });
}

/** POST: the new profile goes into the cache and the account now has a profile. */
export function useCreateStudentProfile() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: (values: StudentValues) => createStudent(values),
    onSuccess: (profile) => {
      queryClient.setQueryData(studentProfileKey(accountId), profile);
      markHasProfile(queryClient, true);
    },
  });
}

/** Bumped when a visibility request starts and when its answer is merged: a profile write that saw it move keeps the cached visibility. */
let visibilityTick = 0;

/**
 * 016: the one place every write of the student's profile (a section, an entry) puts its answer in the cache.
 * A profile read that started before the write may still arrive after it, so the running reads are cancelled first; and a copy
 * is never replaced by an older `version` (an answer that took long, a 409 that carries what another tab stored). The visibility
 * (011) does not move `version`: when a Hide / Show or the notice was written after this write started, the cached visibility stays.
 * Then what is computed from the profile is dropped: the analysis (008) and the matches (010). Returns false when the session ended
 * meanwhile: nothing was written.
 */
async function storeProfile(queryClient: QueryClient, accountId: number | undefined, profile: OwnStudentProfile, started: { epoch: number; tick: number }) {
  const key = studentProfileKey(accountId);
  await queryClient.cancelQueries({ queryKey: key });
  if (!isCurrent(started.epoch)) return false;
  queryClient.setQueryData<OwnStudentProfile>(key, (old) => {
    if (old && old.version > profile.version) return old;
    if (old && visibilityTick !== started.tick) {
      return { ...profile, visibleToEmployers: old.visibleToEmployers, visibilityChangedAt: old.visibilityChangedAt, visibilityNotice: old.visibilityNotice };
    }
    return profile;
  });
  dropAnalysis(queryClient, accountId); // 008: completeness may have changed
  dropOpportunities(queryClient); // 010: the matches are computed from the profile
  return true;
}

/**
 * `write(call)` runs one profile write and keeps the cache right whatever happens: the stored profile of a success, the current
 * profile inside a 409 `version_conflict` (the error is still thrown, the form decides what to show), and for a 409 `account_changed`
 * the account is read again, as Career does (the page is keyed by the account, so it is replaced). When the session ended before the
 * answer came (sign-out, another account), nothing is written and `SessionEnded` is thrown: the caller does nothing.
 */
export function useStudentProfileWrite() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useCallback(async (call: () => Promise<OwnStudentProfile>): Promise<OwnStudentProfile> => {
    const started = { epoch: currentEpoch(), tick: visibilityTick };
    let saved: OwnStudentProfile;
    try {
      saved = await call();
    } catch (error) {
      if (!isCurrent(started.epoch)) throw new SessionEnded();
      const current = profileFromConflict(error);
      if (current && !(await storeProfile(queryClient, accountId, current, started))) throw new SessionEnded();
      if (isApiError(error, "account_changed")) void queryClient.invalidateQueries({ queryKey: meKey, exact: true });
      throw error;
    }
    if (!(await storeProfile(queryClient, accountId, saved, started))) throw new SessionEnded();
    return saved;
  }, [queryClient, accountId]);
}

export function useCreateCompanyProfile() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: (values: CompanyValues) => createCompany(values),
    onSuccess: (profile) => {
      queryClient.setQueryData(companyProfileKey(accountId), profile);
      markHasProfile(queryClient, true);
    },
  });
}

/** PUT: the company name shows on the vacancy pages, so their queries refresh too. */
export function useUpdateCompanyProfile() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: ({ values, version }: { values: CompanyValues; version: number }) => updateCompany(values, version),
    onSuccess: (profile) => {
      queryClient.setQueryData(companyProfileKey(accountId), profile);
      void queryClient.invalidateQueries({ queryKey: ["vacancies"] });
      void queryClient.invalidateQueries({ queryKey: ["vacancy"] });
    },
  });
}

/** 409 `profile_exists` from a POST: the account has one already (another tab) — the guard then leaves onboarding. */
export function useProfileExists() {
  const queryClient = useQueryClient();
  return () => markHasProfile(queryClient, true);
}

/**
 * 011: both visibility routes answer with a partial object. It is merged into the cached profile; `version`, `updatedAt` and the
 * rest stay as they are, and nothing the 010 matches depend on is dropped (never the profile update hook).
 */
async function mergeVisibility(queryClient: QueryClient, accountId: number | undefined, v: ApiVisibility) {
  // a profile read that started before this write may still be in flight: it would put the old visibility back
  await queryClient.cancelQueries({ queryKey: studentProfileKey(accountId) });
  visibilityTick += 1;
  queryClient.setQueryData<OwnStudentProfile>(studentProfileKey(accountId), (p) =>
    p && { ...p, visibleToEmployers: v.visible_to_employers, visibilityChangedAt: v.visibility_changed_at, visibilityNotice: v.visibility_notice });
}

/** PUT /api/student/profile/visibility — the profile toggle and "Hide from employers" in the notice. */
export function useSetVisibility() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: (visible: boolean) => { visibilityTick += 1; return setVisibility(visible); },
    onSuccess: (v) => mergeVisibility(queryClient, accountId, v),
  });
}

/** POST /api/student/profile/visibility/notice — "OK": marks the notice seen and changes nothing else. */
export function useVisibilityNoticeSeen() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: () => { visibilityTick += 1; return markVisibilityNoticeSeen(); },
    onSuccess: (v) => mergeVisibility(queryClient, accountId, v),
  });
}
