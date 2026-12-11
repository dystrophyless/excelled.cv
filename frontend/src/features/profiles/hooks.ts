import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { meKey, type Account } from "@/features/auth/api";
import { useAccountId } from "@/features/auth/hooks";
import { dropAnalysis } from "@/features/profile-analysis/api";
import { dropOpportunities } from "@/features/opportunities/api";
import { ApiError } from "@/lib/api";
import {
  companyProfileKey, createCompany, createStudent, getCompany, getStudent, markVisibilityNoticeSeen, profileCatalog, profileCatalogKey, setVisibility,
  studentProfileKey, updateCompany, updateStudent, type ApiVisibility,
} from "./api";
import type { CompanyValues, StudentProfile, StudentValues } from "./model";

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

export function useUpdateStudentProfile() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: ({ values, version, base }: { values: StudentValues; version: number; base?: StudentProfile }) => updateStudent(values, version, base?.experiencesLoaded),
    onSuccess: (profile) => {
      queryClient.setQueryData(studentProfileKey(accountId), profile);
      dropAnalysis(queryClient, accountId); // 008: completeness may have changed
      dropOpportunities(queryClient); // 010: the matches are computed from the profile
    },
  });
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
  queryClient.setQueryData<StudentProfile>(studentProfileKey(accountId), (p) =>
    p && { ...p, visibleToEmployers: v.visible_to_employers, visibilityChangedAt: v.visibility_changed_at, visibilityNotice: v.visibility_notice });
}

/** PUT /api/student/profile/visibility — the profile toggle and "Hide from employers" in the notice. */
export function useSetVisibility() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: (visible: boolean) => setVisibility(visible),
    onSuccess: (v) => mergeVisibility(queryClient, accountId, v),
  });
}

/** POST /api/student/profile/visibility/notice — "OK": marks the notice seen and changes nothing else. */
export function useVisibilityNoticeSeen() {
  const queryClient = useQueryClient();
  const accountId = useAccountId();
  return useMutation({
    mutationFn: markVisibilityNoticeSeen,
    onSuccess: (v) => mergeVisibility(queryClient, accountId, v),
  });
}
