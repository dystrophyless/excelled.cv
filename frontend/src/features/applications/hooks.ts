import { useQuery, type QueryClient } from "@tanstack/react-query";
import { useAccountId } from "@/features/auth/hooks";
import { handleSessionError } from "@/features/cv/hooks";
import { matchesKey } from "@/features/matches/api";
import { dropOpportunities } from "@/features/opportunities/api";
import { applicationsKey, listApplications } from "./api";

/** The student's applications, newest first. Always fresh on mount (the answer is no-store); failures are an answer, not a retry loop. */
export function useApplications() {
  const accountId = useAccountId();
  return useQuery({
    queryKey: applicationsKey(accountId),
    enabled: accountId !== undefined,
    queryFn: ({ signal }) => listApplications(signal),
    staleTime: 0,
    refetchOnMount: "always",
    retry: false,
  });
}

/** A withdrawal or an Undo changes what the list, the details, the catalogue tags and Matches show. */
export function refreshAfterChange(queryClient: QueryClient, accountId: number | undefined) {
  void queryClient.invalidateQueries({ queryKey: applicationsKey(accountId) });
  dropOpportunities(queryClient);
  void queryClient.invalidateQueries({ queryKey: matchesKey(accountId) });
}

export { handleSessionError };
