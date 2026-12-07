import { api } from "@/lib/api";
import type { ApiMatch, ApiOpportunity, ApiSkillSplit } from "@/features/opportunities/api";

/* Typed call for specs/010-opportunity-matching/contracts/matching-api.md (GET /api/student/matches). */

export type { ApiMatch, ApiSkillSplit };

export type ApiMatchItem = ApiOpportunity & {
  match: ApiMatch;
  reason_text: string;
  reason_source: "ai" | "skills";
  rev: string;
};

export type ApiMatches = {
  state: "matched" | "no_matches" | "no_skills";
  items: ApiMatchItem[];
  sentences_pending: boolean;
};

/** Private to the account: scoped by it, so another account never reads this one's answer (research R11). */
export const matchesKey = (accountId: number | undefined) => ["me", accountId ?? null, "matches"] as const;

export const getMatches = (signal?: AbortSignal) => api<ApiMatches>("/api/student/matches", { signal });
