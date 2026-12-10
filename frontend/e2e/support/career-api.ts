import type { Page, Route } from "@playwright/test";

/*
 * page.route mocks for /api/student/career — bodies follow specs/013-career-recommendations/contracts/career-api.md (State, PUT /answers,
 * POST /runs, and the `{"detail": {...}}` errors). Call before page.goto(); later registrations win (Playwright semantics).
 * `careerServer` behaves like the real endpoint (answers with a revision, a run that lasts until the test calls `finish`, the 409 / 429 /
 * 503 refusals) and records every write. The real AI service is never called. Invented data only.
 */

export const ACCOUNT_ID = 42; // support/auth-api.ts `account()`
export const T0 = "2026-12-02T09:20:00Z";
export const MADE_AT = "2026-12-02T09:05:00Z";
export const RESETS_AT = "2026-12-03T04:40:00Z"; // 3 Dec at 09:40 in Almaty

export type ApiEvidence = { source: "answers" | "project" | "studies" | "skill" | "about"; label: string; quote: string; kind: "picked" | "done" | "related" };
export type ApiOpenings = {
  state: "listed" | "none_now" | "no_field";
  field: { value: string; label: string; group?: "it" | "non_it" | "other" } | null;
  shared?: boolean;
  all_link: boolean;
  items: { id: number; title: string; company: string; type: string; work_format: string; city: string | null; percent: number | null }[];
};
export type ApiDirection = {
  id: string; name: string; summary: string; is_group: boolean; group: string | null; worth_exploring: boolean; why: string | null; evidence: ApiEvidence[]; openings: ApiOpenings;
};
export type ApiCareerState = {
  account_id: number;
  kinds: { id: string; label: string; description: string; icon: string }[];
  answers: { kinds: string[]; not_sure: boolean; saved_at: string; revision: number } | null;
  prefill: string[];
  result: { made_at: string; stale: ("answers" | "profile")[]; empty: boolean; not_sure: boolean; directions: ApiDirection[] } | null;
  run: {
    available: boolean;
    running: { id: string; started_at: string } | null;
    last: { id: string; outcome: "done" | "unavailable" | "failed"; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  limits: { daily_runs: number };
  now: string;
};

export const KINDS: ApiCareerState["kinds"] = [
  { id: "build-software", label: "Write code", description: "Websites, apps and the services behind them", icon: "industryIt" },
  { id: "design", label: "Design screens and visuals", description: "App screens, logos, posters", icon: "industryOther" },
  { id: "data", label: "Work with data", description: "Tables, charts, finding patterns in numbers", icon: "analytics" },
  { id: "quality", label: "Test software", description: "Try apps and catch bugs before users do", icon: "success" },
  { id: "systems", label: "Run computers and networks", description: "Servers, cloud, office IT, security", icon: "settings" },
  { id: "product", label: "Plan products and projects", description: "Talk to users, write requirements, keep a team on schedule", icon: "pipeline" },
  { id: "money", label: "Count and manage money", description: "Accounting, budgets, investments, prices and markets", icon: "salary" },
  { id: "customers", label: "Sell and promote", description: "Ads, social media, finding clients", icon: "postVacancy" },
  { id: "people", label: "Hire and teach people", description: "Recruiting, teaching, helping newcomers", icon: "candidates" },
  { id: "engineering", label: "Build and move real things", description: "Machines, buildings, power, oil and gas, deliveries", icon: "industryManufacturing" },
  { id: "words", label: "Write, translate, draft contracts", description: "Articles, translation, legal documents", icon: "language" },
  { id: "health", label: "Treat patients", description: "Diagnose, treat and look after people", icon: "industryHealthcare" },
];

const none: ApiOpenings = { state: "none_now", field: { value: "product", label: "Product" }, all_link: true, items: [] };
const listed = (field: ApiOpenings["field"], items: ApiOpenings["items"], shared = false): ApiOpenings => ({ state: "listed", field, shared, all_link: field.value !== "other", items });
const item = (id: number, title: string, company: string, percent: number | null) =>
  ({ id, title, company, type: "internship", work_format: "hybrid", city: "almaty", percent });

/** Invented directions of an invented student (a design + product pick, React project). */
export const UIUX: ApiDirection = {
  id: "ui-ux-designer", name: "UI/UX designer", summary: "Designs how an app looks and works for its users.", is_group: false, group: null, worth_exploring: false,
  why: "You picked design, and you built the interface of a campus events app.",
  evidence: [
    { source: "answers", label: "You picked", quote: "Design screens and visuals", kind: "picked" },
    { source: "project", label: "Campus events app", quote: "Designed and built the screens of a campus events app in React", kind: "done" },
    { source: "skill", label: "Skill", quote: "Figma", kind: "related" },
  ],
  openings: listed({ value: "design", label: "Design" }, [item(11, "UI designer intern", "Northwind Labs", 82), item(12, "Product designer", "Bluefin Studio", null)]),
};
export const PM: ApiDirection = {
  id: "product-manager", name: "Product manager", summary: "Decides what the team builds and why.", is_group: false, group: null, worth_exploring: true,
  why: "You picked product planning; you study Software Engineering.",
  evidence: [
    { source: "answers", label: "You picked", quote: "Plan products and projects", kind: "picked" },
    { source: "studies", label: "Studies", quote: "Software Engineering, 3rd year", kind: "related" },
  ],
  openings: none,
};
export const FRONTEND: ApiDirection = {
  id: "frontend-react", name: "Frontend developer · React", summary: "Builds the part of a website people see and use, with React.", is_group: false, group: null, worth_exploring: false,
  why: "You built a React app.",
  evidence: [{ source: "project", label: "Campus events app", quote: "Built with React and TypeScript", kind: "done" }],
  openings: listed({ value: "frontend", label: "Frontend" }, [item(21, "Frontend intern", "Harbor Software", 64)]),
};
export const ACCOUNTANT: ApiDirection = {
  id: "accountant-auditor", name: "Accountant", summary: "Keeps a company's books and checks its numbers.", is_group: false, group: null, worth_exploring: true,
  why: null, evidence: [{ source: "studies", label: "Studies", quote: "Accounting and Audit, 4th year", kind: "related" }],
  openings: listed({ value: "finance", label: "Finance and Accounting", group: "non_it" }, [item(31, "Junior accountant", "Steppe Audit", 71)], true),
};
/** The same non-IT direction when nothing is open now */
export const ACCOUNTANT_NONE: ApiDirection = {
  ...ACCOUNTANT,
  openings: { state: "none_now", field: { value: "finance", label: "Finance and Accounting", group: "non_it" }, shared: true, all_link: true, items: [] },
};
/** A direction on a shared IT field (it has markers, so the real API sends shared: true): still "See all …", never "any specialty" */
export const QA: ApiDirection = {
  id: "qa-automation", name: "QA automation engineer", summary: "Writes tests that check an app by itself.", is_group: false, group: null, worth_exploring: true,
  why: null, evidence: [{ source: "skill", label: "Skill", quote: "Playwright", kind: "related" }],
  openings: listed({ value: "qa", label: "QA", group: "it" }, [item(41, "QA intern", "Harbor Software", null)], true),
};

/** The 0.13.1 wire shape after a rollback: no field at all (the SPA must show no openings section) */
export const OLD_NO_FIELD: ApiDirection = {
  ...PM,
  openings: { state: "no_field", field: null, all_link: false, items: [] },
};

export const DIRECTIONS = { uiux: UIUX, pm: PM, frontend: FRONTEND, accountant: ACCOUNTANT };

export const stateFixture = (over: Partial<ApiCareerState> = {}): ApiCareerState => ({
  account_id: ACCOUNT_ID,
  kinds: KINDS,
  answers: null,
  prefill: [],
  result: null,
  run: { available: true, running: null, last: null, remaining: 5, resets_at: null },
  limits: { daily_runs: 5 },
  now: T0,
  ...over,
});

export const answers = (kinds: string[], notSure = false, revision = 1): NonNullable<ApiCareerState["answers"]> =>
  ({ kinds, not_sure: notSure, saved_at: "2026-12-02T09:00:00Z", revision });

export const resultOf = (directions: ApiDirection[], over: Partial<NonNullable<ApiCareerState["result"]>> = {}): NonNullable<ApiCareerState["result"]> =>
  ({ made_at: MADE_AT, stale: [], empty: directions.length === 0, not_sure: false, directions, ...over });

/** A first visit's state with a finished result: the answers saved, the result current. */
export const withResult = (directions: ApiDirection[], over: Partial<ApiCareerState> = {}): ApiCareerState =>
  stateFixture({ answers: answers(["design", "product"]), result: resultOf(directions), ...over });

const json = (route: Route, status: number, body?: unknown, headers: Record<string, string> = { "Cache-Control": "no-store" }) =>
  route.fulfill(body === undefined ? { status, headers } : { status, headers, contentType: "application/json", body: JSON.stringify(body) });
const err = (route: Route, status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(route, status, { detail: { code, message: `mock ${code}`, ...extra } });

const secondsAfter = (iso: string, s: number) => new Date(Date.parse(iso) + s * 1000).toISOString().replace(".000Z", "Z");

export type PostFailure = "unavailable" | "busy" | "limit" | "running" | "changed" | "answers-changed" | "network" | "server";
export type Failure = "server" | "network";

/**
 * A career server. GET returns the snapshot; PUT /answers saves them (revision + 1, as RETURNING); POST /runs starts a run that lasts
 * until the test calls `finish(directions)` (or `fail()`). The clock moves one second after every write, so a later answer always has a
 * later `now`.
 */
export async function careerServer(page: Page, initial: Partial<ApiCareerState> = {}) {
  const state = stateFixture(initial);
  const control = {
    getFailures: [] as Failure[],
    postFailures: [] as PostFailure[],
    /** Holds the next GET until released; its answer is `elsewhere` (another account's) when set. */
    getGate: null as Promise<void> | null,
    foreignGet: null as number | null,
    nextRun: 1,
  };
  const puts: { account_id: number; kinds: string[]; not_sure: boolean; expected_revision: number | null }[] = [];
  const posts: { account_id: number; expected_made_at: string | null; answers_revision: number }[] = [];
  const gets: number[] = [];
  const tick = () => { state.now = secondsAfter(state.now, 1); };
  const snapshot = (): ApiCareerState => structuredClone(state);

  await page.route(/\/api\/student\/career(\/[^?]*)?(\?.*)?$/, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/student\/career/, "");
    const method = request.method();

    if (method === "GET" && path === "") {
      gets.push(Date.now());
      const failure = control.getFailures.shift();
      if (failure === "network") return route.abort("failed");
      if (failure === "server") return err(route, 500, "server_error");
      const gate = control.getGate;
      if (gate) {
        control.getGate = null;
        const body = control.foreignGet === null ? snapshot() : { ...snapshot(), account_id: control.foreignGet };
        await gate;
        return json(route, 200, body);
      }
      return json(route, 200, snapshot());
    }

    if (method === "PUT" && path === "/answers") {
      const body = request.postDataJSON() as { account_id: number; kinds: string[]; not_sure: boolean; expected_revision?: number | null };
      puts.push(body as (typeof puts)[number]);
      if (body.account_id !== state.account_id) return err(route, 409, "account_changed");
      if (state.run.running) return err(route, 409, "career_running");
      // the contract's compare-and-set: `expected_revision` is required, null only while no answers exist
      if (body.expected_revision === undefined) return json(route, 422, { detail: [{ loc: ["body", "expected_revision"], msg: "Field required", type: "missing" }] });
      if ((state.answers?.revision ?? null) !== body.expected_revision) return err(route, 409, "answers_changed", { state: snapshot() });
      if ((body.not_sure && body.kinds.length > 0) || (!body.not_sure && (body.kinds.length < 1 || body.kinds.length > 3))) return err(route, 422, "malformed");
      tick();
      const revision = (state.answers?.revision ?? 0) + 1;
      state.answers = { kinds: [...body.kinds].sort(), not_sure: body.not_sure, saved_at: state.now, revision };
      if (state.result && !state.result.stale.includes("answers")) state.result.stale = [...state.result.stale, "answers"];
      return json(route, 200, snapshot());
    }

    if (method === "POST" && path === "/runs") {
      const body = request.postDataJSON() as { account_id: number; expected_made_at: string | null; answers_revision: number };
      posts.push(body);
      if (body.account_id !== state.account_id) return err(route, 409, "account_changed");
      const failure = control.postFailures.shift();
      switch (failure) {
        case "network": return route.abort("failed");
        case "server": return err(route, 500, "server_error");
        case "unavailable": return err(route, 503, "career_unavailable");
        case "busy": return err(route, 503, "career_busy");
        case "limit":
          state.run.remaining = 0;
          state.run.resets_at = RESETS_AT;
          return err(route, 429, "career_limit", { resets_at: RESETS_AT, state: snapshot() });
        case "running":
          state.run.running = { id: `run-${control.nextRun++}`, started_at: secondsAfter(state.now, -3) };
          return err(route, 409, "career_running", { state: snapshot() });
        case "changed": return err(route, 409, "career_changed", { state: snapshot() });
        case "answers-changed": {
          state.answers = answers(["data"], false, (state.answers?.revision ?? 0) + 1);
          return err(route, 409, "answers_changed", { state: snapshot() });
        }
        default:
      }
      if (!state.answers) return err(route, 409, "answers_required", { state: snapshot() });
      if (state.answers.revision !== body.answers_revision) return err(route, 409, "answers_changed", { state: snapshot() });
      if (state.run.running) return err(route, 409, "career_running", { state: snapshot() });
      if ((state.result?.made_at ?? null) !== body.expected_made_at) return err(route, 409, "career_changed", { state: snapshot() });
      if (state.run.remaining <= 0) return err(route, 429, "career_limit", { resets_at: state.run.resets_at, state: snapshot() });
      state.run.running = { id: `run-${control.nextRun++}`, started_at: state.now };
      tick();
      return json(route, 202, snapshot());
    }
    return route.fallback();
  });

  const settle = (outcome: "done" | "failed" | "unavailable") => {
    tick();
    const running = state.run.running;
    state.run.last = { id: running?.id ?? "run-x", outcome, finished_at: state.now };
    state.run.running = null;
  };

  return {
    state, puts, posts, gets, control,
    /** The running run ends well: the result is made from the saved answers. */
    finish(directions: ApiDirection[], over: Partial<NonNullable<ApiCareerState["result"]>> = {}) {
      settle("done");
      state.result = resultOf(directions, { made_at: state.now, not_sure: state.answers?.not_sure ?? false, ...over });
    },
    /** The running run ends badly (a failed or unavailable run is not counted). */
    fail(outcome: "failed" | "unavailable" = "failed") { settle(outcome); },
    /** A state read of another tab: replace parts of the state. */
    elsewhere(over: Partial<ApiCareerState>) { tick(); Object.assign(state, over); },
    /** Holds the next GET; the returned function releases it. */
    hold(foreignAccount: number | null = null) {
      let release!: () => void;
      control.getGate = new Promise<void>((r) => { release = r; });
      control.foreignGet = foreignAccount;
      return release;
    },
  };
}
