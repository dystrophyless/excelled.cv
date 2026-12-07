import type { OpportunityMatch } from "../model";

/* Small mapping helpers for the matching bits of the list, the picks and the details. */

export const percentOf = (m: OpportunityMatch | undefined): number | undefined => (m && m.status === "scored" ? (m.percent ?? undefined) : undefined);

/**
 * The card's one-line summary in words (not colour): "3 of 4 required skills on your profile". Optional-only roles say that no
 * Required skills are listed. Nothing when there is no comparison (no saved skills, no skills listed).
 */
export function matchSummary(m: OpportunityMatch | undefined): string | undefined {
  if (!m || m.status !== "scored" || !m.required || !m.nice) return undefined;
  const nReq = m.required.have.length + m.required.lack.length;
  const nNice = m.nice.have.length + m.nice.lack.length;
  if (nReq === 0) return `No required skills listed · ${m.nice.have.length} of ${nNice} nice to have on your profile`;
  return `${m.required.have.length} of ${nReq} required skills on your profile`;
}
