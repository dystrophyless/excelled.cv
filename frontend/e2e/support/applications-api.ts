import type { Page, Route } from "@playwright/test";
import { detailFixture, opportunityFixture, type ApiOpportunity, type ApiOpportunityDetail } from "./opportunities-api";
import { matchRow, matched } from "./matching-api";

/*
 * page.route mocks for the student side of specs/012-applications/contracts/applications-api.md: POST
 * /api/student/opportunities/{id}/application and the `application` / `state` fields of details, catalogue and Matches.
 * Errors use the envelope {"detail": {code, message, ...}}. Call before page.goto(); later registrations win.
 */

export type ApiBrief = { id: number; stage: string; applied_at: string };
export const brief = (stage = "new", id = 41): ApiBrief => ({ id, stage, applied_at: "2026-12-05T09:12:00Z" });

export type ApplyRefusal =
  | { kind: "paused" | "closed" }
  | { kind: "cv_required" }
  | { kind: "cv_changed"; cv: { id: string; file_name: string; size_bytes: number; uploaded_at: string } }
  | { kind: "already_applied"; application: ApiBrief | null }
  | { kind: "network" | "server" | "not_found" | "unauthorized" };

export type ApplyBody = { note: string | null; cv_id: string };

const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const err = (route: Route, status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(route, status, { detail: { code, message: `mock ${code}`, ...extra } });

export type ApplyServer = {
  /** every POST body, in order */
  posts: ApplyBody[];
  /** what the next POSTs answer instead of 201 (consumed in order) */
  refuse: ApplyRefusal[];
  /** hold the answer back (ms) */
  delayMs: number;
  /** hold the answer until released */
  gate: Promise<void> | null;
  /** the live application the details / catalogue / Matches answer with */
  application: ApiBrief | null;
  /** state of the vacancy in the details answer */
  state: "accepting" | "paused" | "closed";
  detail: ApiOpportunityDetail;
  items: ApiOpportunity[];
  detailGets: number;
  listGets: number;
};

/** A stateful mock of one opportunity (id 1): details, the catalogue list, Matches and the apply POST. */
export async function mockApplyServer(page: Page, init: Partial<Pick<ApplyServer, "application" | "state" | "detail">> = {}): Promise<ApplyServer> {
  const s: ApplyServer = {
    posts: [], refuse: [], delayMs: 0, gate: null, application: null, state: "accepting", detail: detailFixture(), items: [opportunityFixture()],
    detailGets: 0, listGets: 0, ...init,
  };
  await page.route(/\/api\/student\/opportunities\/1(\?.*)?$/, (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    s.detailGets += 1;
    return json(route, 200, { ...s.detail, state: s.state, application: s.application });
  });
  await page.route(/\/api\/student\/opportunities(\?.*)?$/, (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    s.listGets += 1;
    return json(route, 200, { items: s.items.map((o) => ({ ...o, application: s.application })), total: s.items.length, page: 1, page_size: 10 });
  });
  await page.route(/\/api\/student\/matches(\?.*)?$/, (route) =>
    json(route, 200, { ...matched([{ ...matchRow(1, 90), application: s.application } as never]) }));
  await page.route(/\/api\/student\/opportunities\/1\/application$/, async (route) => {
    const body = route.request().postDataJSON() as ApplyBody;
    s.posts.push(body);
    if (s.delayMs) await new Promise((r) => setTimeout(r, s.delayMs));
    if (s.gate) await s.gate;
    const r = s.refuse.shift();
    if (r) {
      switch (r.kind) {
        case "network": return route.abort("failed");
        case "server": return err(route, 500, "server_error");
        case "not_found": return err(route, 404, "opportunity_not_found");
        case "unauthorized": return err(route, 401, "not_signed_in");
        case "paused": case "closed": s.state = r.kind; return err(route, 409, "vacancy_not_accepting", { status: r.kind });
        case "cv_required": return err(route, 409, "cv_required");
        case "cv_changed": return err(route, 409, "cv_changed", { cv: r.cv });
        case "already_applied": s.application = r.application; return err(route, 409, "already_applied", { application: r.application });
      }
    }
    s.application = brief("new");
    return json(route, 201, {
      id: 41, version: 1, stage: "new", applied_at: s.application.applied_at, stage_changed_at: s.application.applied_at, withdrawn_at: null,
      note: body.note, cv: { file_name: "Maya_Akhmetova_CV.pdf", size_bytes: 482 * 1024 }, interview: null,
      opportunity: { id: 1, title: s.detail.title, company: s.detail.company.name, state: "accepting" },
    });
  });
  return s;
}

/* ── The student's Applications list (S4): GET /applications, POST …/withdraw, POST …/undo-withdraw ───────────── */

export type ApiApp = {
  id: number; version: number; stage: string; applied_at: string; stage_changed_at: string; withdrawn_at: string | null; note: string | null;
  cv: { file_name: string; size_bytes: number };
  interview: { at: string; location: string; note: string | null } | null;
  opportunity: { id: number; title: string; company: string; state: "accepting" | "paused" | "closed" };
};

export const appFixture = (id: number, stage: string, over: Partial<ApiApp> & { state?: "accepting" | "paused" | "closed" } = {}): ApiApp => {
  const { state, ...rest } = over;
  return {
    id, version: 2, stage, applied_at: `2026-12-0${Math.min(9, 9 - id)}T10:15:00Z`, stage_changed_at: "2026-12-07T10:00:00Z", withdrawn_at: null, note: null,
    cv: { file_name: "Maya_Akhmetova_CV.pdf", size_bytes: 482 * 1024 }, interview: null,
    opportunity: { id: 100 + id, title: `Role ${id}`, company: `Company ${id}`, state: state ?? "accepting" },
    ...rest,
  };
};

export type ListServer = {
  rows: ApiApp[];
  gets: number;
  withdraws: { id: string; version: number }[];
  undos: { id: string; version: number }[];
  /** the next GETs fail while set */
  fail: "server" | "network" | null;
  /** hold the withdraw answer back until released */
  gate: Promise<void> | null;
  /** the next withdraw / undo answers with this 409 code */
  refuseWithdraw: string[];
  refuseUndo: string[];
  delayMs: number;
};

/** Serves the list from `rows` (newest first) and applies withdraw / undo to it like the real routes (undo needs the returned version). */
export async function mockApplicationsList(page: Page, rows: ApiApp[]): Promise<ListServer> {
  const s: ListServer = { rows, gets: 0, withdraws: [], undos: [], fail: null, gate: null, refuseWithdraw: [], refuseUndo: [], delayMs: 0 };
  const withdrawnFrom = new Map<number, string>();
  await page.route(/\/api\/student\/applications(\?.*)?$/, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    s.gets += 1;
    if (s.fail === "network") return route.abort("failed");
    if (s.fail === "server") return err(route, 500, "server_error");
    return json(route, 200, { items: s.rows });
  });
  await page.route(/\/api\/student\/applications\/\d+\/(withdraw|undo-withdraw)$/, async (route) => {
    const [, id, action] = /applications\/(\d+)\/(withdraw|undo-withdraw)$/.exec(route.request().url())!;
    const { version } = route.request().postDataJSON() as { version: number };
    const withdraw = action === "withdraw";
    (withdraw ? s.withdraws : s.undos).push({ id, version });
    if (withdraw && s.gate) await s.gate;
    if (s.delayMs) await new Promise((r) => setTimeout(r, s.delayMs));
    const code = (withdraw ? s.refuseWithdraw : s.refuseUndo).shift();
    if (code) return err(route, 409, code);
    const row = s.rows.find((r) => String(r.id) === id)!;
    if (withdraw) {
      withdrawnFrom.set(row.id, row.stage);
      Object.assign(row, { stage: "withdrawn", version: row.version + 1, withdrawn_at: "2026-12-08T10:00:00Z", interview: null });
    } else {
      Object.assign(row, { stage: withdrawnFrom.get(row.id) ?? "new", version: row.version + 1, withdrawn_at: null });
    }
    return json(route, 200, row);
  });
  return s;
}
