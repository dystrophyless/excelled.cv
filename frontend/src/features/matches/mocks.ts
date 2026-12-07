import { optionLabel } from "@/features/company-vacancies/model";
import { AI_REASONS, matchOf, skillReason } from "@/features/opportunities/matchMocks";
import { CATALOG, MOCK_TODAY, OPPORTUNITIES } from "@/features/opportunities/mocks";
import { deadlineInfo } from "@/features/opportunities/model";
import { formatSalary } from "@/lib/money";
import type { MatchItem, MatchesState } from "./model";

/*
 * 010 — data for the Matches page prototype. Invented student: Python, FastAPI, SQL, Git, PostgreSQL, English; looking for
 * Backend and Data engineering; one project, "Library API" (FastAPI + PostgreSQL). The percent and the AI reasons come
 * from the same functions and table as the catalogue and the details, so every screen agrees.
 * Matches = the ten highest active opportunities at 25 % or more, ordered by percent, ties newest first.
 */

export type { MatchItem, MatchesState };

const num = (id: string) => Number(id.slice(1));

/**
 * The student's matches. `pending`: AI reviews not ready yet, every reason is the skill sentence. `limit`: fewer rows.
 */
export function buildMatches({ pending = false, limit = 10 }: { pending?: boolean; limit?: number } = {}): MatchItem[] {
  return OPPORTUNITIES.map((o) => ({ o, m: matchOf(o, { reason: false }) }))
    .filter(({ m }) => m.status === "scored" && (m.percent ?? 0) >= 25)
    .sort((a, b) => (b.m.percent ?? 0) - (a.m.percent ?? 0) || b.o.publishedOn.localeCompare(a.o.publishedOn) || num(b.o.id) - num(a.o.id))
    .slice(0, limit)
    .map(({ o, m }) => {
      const ai = pending ? undefined : AI_REASONS[o.id];
      return {
        opportunity: o,
        match: m as MatchItem["match"],
        reason: ai ?? skillReason(m),
        aiReason: Boolean(ai),
        typeLabel: optionLabel(CATALOG.types, o.type) ?? "",
        place: o.format === "remote" ? "Remote" : [optionLabel(CATALOG.cities, o.city), optionLabel(CATALOG.formats, o.format)].filter(Boolean).join(" · "),
        salary: formatSalary(o.salary, CATALOG.currencies),
        deadline: deadlineInfo(o.applyBy, MOCK_TODAY),
        rev: o.id,
      };
    });
}

export const MATCHES_BASE = "/prototypes/010-opportunity-matching";
export const MATCHES_PATH = `${MATCHES_BASE}/matches`;
export const CATALOGUE_PATH = `${MATCHES_BASE}/catalogue`;
export const SKILLS_HREF = "/prototypes/007-cv-skills/skills";
