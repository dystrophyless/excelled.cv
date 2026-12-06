import type { Page, Route } from "@playwright/test";
import { opportunityFixture, type ApiMatch, type ApiOpportunity } from "./opportunities-api";

/*
 * page.route mock for GET /api/student/matches — body follows specs/010-opportunity-matching/contracts/matching-api.md.
 * `mockMatches` answers from a controller the test changes while the page is open (a re-read, a failure, a slow answer).
 * Call before page.goto(); later registrations win.
 */

export type { ApiMatch };
export type ApiMatchRow = ApiOpportunity & { match: ApiMatch; reason_text: string; reason_source: "ai" | "skills"; rev: string };
export type MatchesBody = { state: "matched" | "no_matches" | "no_skills"; items: ApiMatchRow[]; sentences_pending: boolean };

/** One row. The skill sentence is the default; `ai: "..."` makes it the AI one. */
export function matchRow(id: number, percent: number, { ai, rev, ...overrides }: Partial<ApiOpportunity> & { ai?: string; rev?: string } = {}): ApiMatchRow {
  return {
    ...opportunityFixture({ id, title: `Match role ${id}`, company: { name: `Company ${id}` }, ...overrides }),
    match: {
      status: "scored", percent, field_match: true,
      required: { have: ["Python", "SQL"], lack: ["Docker"] }, nice: { have: [], lack: ["Redis"] },
      reason: ai ?? null,
    },
    reason_text: ai ?? `Python and SQL are on your profile; Docker is not. (${id})`,
    reason_source: ai ? "ai" : "skills",
    rev: rev ?? `rev-${id}`,
  };
}

/** Ten rows, best first: 90, 84, … 36 % (ids 1 … 10). */
export const tenRows = (): ApiMatchRow[] => Array.from({ length: 10 }, (_, i) => matchRow(i + 1, 90 - i * 6));

export const matched = (items: ApiMatchRow[] = tenRows(), sentencesPending = false): MatchesBody => ({ state: "matched", items, sentences_pending: sentencesPending });
export const noMatches = (): MatchesBody => ({ state: "no_matches", items: [], sentences_pending: false });
export const noSkills = (): MatchesBody => ({ state: "no_skills", items: [], sentences_pending: false });

export type MatchesController = {
  /** The body served next */
  body: MatchesBody;
  /** Number of requests seen */
  requests: number;
  /** Answer with this failure while it is set */
  fail: "server" | "network" | null;
  /** Hold every answer back by this many ms */
  delayMs: number;
};

const LIST = /\/api\/student\/matches(\?.*)?$/;
const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

export async function mockMatches(page: Page, init: Partial<MatchesController> = {}): Promise<MatchesController> {
  const ctl: MatchesController = { body: matched(), requests: 0, fail: null, delayMs: 0, ...init };
  await page.route(LIST, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    ctl.requests += 1;
    if (ctl.delayMs) await new Promise((resolve) => setTimeout(resolve, ctl.delayMs));
    if (ctl.fail === "network") return route.abort("failed").catch(() => undefined);
    if (ctl.fail === "server") return json(route, 500, { detail: { code: "server_error", message: "mock" } }).catch(() => undefined);
    return json(route, 200, ctl.body).catch(() => undefined);
  });
  return ctl;
}
