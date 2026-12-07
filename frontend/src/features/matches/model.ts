import { optionLabel } from "@/features/company-vacancies/model";
import { toOpportunityItem, toOpportunityMatch } from "@/features/opportunities/api";
import { deadlineInfo, type OpportunityCatalog, type OpportunityItem, type OpportunityMatch } from "@/features/opportunities/model";
import { formatSalary } from "@/lib/money";
import type { ApiMatchItem } from "./api";

/*
 * View-model of the Matches page (ui-spec §4). The container maps the API (contracts/matching-api.md) onto these types;
 * the helpers are pure, so the freezing rule (FR-011b) can be read and tested without a page.
 */

export type MatchesState = "loading" | "ready" | "no-skills" | "no-matches" | "error";

export type MatchItem = {
  opportunity: OpportunityItem;
  match: OpportunityMatch & { percent: number };
  /** The one sentence shown (`reason_text`): the AI one when ready, otherwise the one built from skills */
  reason: string;
  /** True when `reason` is the AI one (the details show the same sentence) */
  aiReason: boolean;
  /** Opaque revision of the row's inputs: equal `rev` means the same percent, split and facts */
  rev: string;
  typeLabel: string;
  /** "Almaty · Hybrid" or "Remote" */
  place: string;
  salary: string | null;
  deadline: { label: string; soon: boolean };
};

/** One API row → what the view renders. `today` is passed in (YYYY-MM-DD, Kazakhstan) so the deadline is deterministic. */
export function toMatchItem(o: ApiMatchItem, catalog: OpportunityCatalog, today: string): MatchItem {
  const opportunity = toOpportunityItem(o);
  return {
    opportunity,
    match: { ...toOpportunityMatch(o.match), percent: o.match.percent ?? 0 },
    reason: o.reason_text,
    aiReason: o.reason_source === "ai",
    rev: o.rev,
    typeLabel: optionLabel(catalog.types, o.type) ?? "",
    place: o.format === "remote" ? "Remote" : [optionLabel(catalog.cities, o.city), optionLabel(catalog.formats, o.format)].filter(Boolean).join(" · "),
    salary: formatSalary(o.salary, catalog.currencies),
    deadline: deadlineInfo(o.apply_by, today),
  };
}

/**
 * A re-read answer applied to the rows on screen (FR-011b). Only a row that still shows a skill sentence, whose id and `rev`
 * both match a re-read row that now carries an AI sentence, takes that sentence — in place. Nothing else changes: no rows
 * added, removed or reordered, an AI sentence is never replaced, a row with another `rev` keeps what it shows.
 */
export function applyArrivals(shown: ApiMatchItem[], reread: ApiMatchItem[]): ApiMatchItem[] {
  const byId = new Map(reread.map((x) => [x.id, x]));
  return shown.map((row) => {
    if (row.reason_source !== "skills") return row;
    const next = byId.get(row.id);
    if (!next || next.rev !== row.rev || next.reason_source !== "ai") return row;
    return { ...row, reason_text: next.reason_text, reason_source: "ai", match: { ...row.match, reason: next.match.reason ?? next.reason_text } };
  });
}

/** Does any shown row still wait for its sentence? */
export const hasSkillSentence = (rows: ApiMatchItem[]) => rows.some((x) => x.reason_source === "skills");
