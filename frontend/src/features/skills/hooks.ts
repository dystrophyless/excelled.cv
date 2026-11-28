import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/features/auth/hooks";
import { ApiError } from "@/lib/api";
import { getSkillOptions, getSkills, skillOptionsKey, skillsKey, type SkillsState } from "./api";

/** The page polls the state every 1.5 s while an analysis runs (research R4). */
export const POLL_MS = 1500;

/**
 * The student's skills, suggestions and analysis, one snapshot. Scoped to the account, always fresh on mount, polled while
 * an analysis runs. A response older than what the cache already holds (by the server's clock) never replaces it, so a slow
 * poll cannot undo a save or a start that finished later.
 */
export function useSkills(enabled = true) {
  const queryClient = useQueryClient();
  const me = useMe();
  const accountId = me.data?.id;
  const key = skillsKey(accountId);
  return useQuery({
    queryKey: key,
    enabled: enabled && accountId !== undefined,
    queryFn: async ({ signal }): Promise<SkillsState> => {
      const next = await getSkills(signal);
      const cached = queryClient.getQueryData<SkillsState>(key);
      return cached && Date.parse(cached.now) > Date.parse(next.now) ? cached : next;
    },
    staleTime: 0,
    refetchInterval: (query) => {
      const failed = query.state.error;
      if (failed instanceof ApiError && failed.status === 401) return false;
      return query.state.data?.analysis.running ? POLL_MS : false;
    },
    retry: (count, error) => !(error instanceof ApiError && error.status < 500 && error.status > 0) && count < 1,
  });
}

/** Known skills offered by the "Add a skill" field. A failure only means an empty list: own values still work. */
export function useSkillOptions(): string[] {
  const me = useMe();
  const accountId = me.data?.id;
  const query = useQuery({
    queryKey: skillOptionsKey(accountId),
    enabled: accountId !== undefined,
    queryFn: ({ signal }) => getSkillOptions(signal),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return query.data ?? [];
}
