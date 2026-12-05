import type { Page, Route } from "@playwright/test";

/*
 * page.route mocks for /api/student/skills and /api/skills — bodies follow specs/007-cv-skills/contracts/skills-api.md.
 * Call before page.goto(); later registrations win (Playwright semantics). `skillsServer` behaves like the real endpoint
 * (versions, 409s, 422s, the analysis life cycle) and records every write. Invented data only.
 */

export type ApiOutcome = "found" | "nothing_found" | "protected" | "unreadable" | "too_long" | "cv_changed" | "unavailable" | "failed";

export type ApiSkillsCv = { id: string; file_name: string; size_bytes: number; uploaded_at: string };

export type ApiSkillsState = {
  account_id: number;
  skills_version: number;
  suggestions_version: number;
  skills: string[];
  suggestions: string[];
  cv: ApiSkillsCv | null;
  analysis: {
    available: boolean;
    running: { id: string; started_at: string; sent_at: string | null } | null;
    last: { id: string; cv_id: string; outcome: ApiOutcome; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  limits: { max_skills: number; max_length: number; max_pages: number; daily_analyses: number };
  now: string;
};

const json = (route: Route, status: number, body?: unknown, headers: Record<string, string> = { "Cache-Control": "no-store" }) =>
  route.fulfill(body === undefined ? { status, headers } : { status, headers, contentType: "application/json", body: JSON.stringify(body) });

const err = (route: Route, status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(route, status, { detail: { code, message: `mock ${code}`, ...extra } });

export const T0 = "2026-11-25T09:20:00Z"; // 14:20 in Almaty
export const LIMITS_API = { max_skills: 100, max_length: 40, max_pages: 10, daily_analyses: 5 };

export const skillsCvFixture = (overrides: Partial<ApiSkillsCv> = {}): ApiSkillsCv => ({
  id: "cv-1", file_name: "Maya_Akhmetova_CV.pdf", size_bytes: 482 * 1024, uploaded_at: "2026-11-25T09:00:00Z", ...overrides,
});

/** The shared list: more than the ten an empty query returns, so a match beyond the first ten needs the typed text. */
export const KNOWN = [
  "Python", "FastAPI", "Django", "Docker", "SQL", "Git", "Figma", "Excel", "Linux", "Bash", "Kafka", "Kotlin", "Kubernetes", "Keras",
];

/** The mock account (support/auth-api.ts `account()`) has id 42. */
export const ACCOUNT_ID = 42;

export const stateFixture = (overrides: Partial<ApiSkillsState> = {}): ApiSkillsState => ({
  account_id: ACCOUNT_ID,
  skills_version: 1,
  suggestions_version: 1,
  skills: [],
  suggestions: [],
  cv: skillsCvFixture(),
  analysis: { available: true, running: null, last: null, remaining: 5, resets_at: null },
  limits: LIMITS_API,
  now: T0,
  ...overrides,
});

const secondsAfter = (iso: string, s: number) => new Date(Date.parse(iso) + s * 1000).toISOString().replace(".000Z", "Z");

/** What the next requests do instead of answering normally. */
export type Failure = "server" | "network" | "unauthorized" | "no-profile" | "account-changed";
export type StartFailure = "unavailable" | "busy" | "limit" | "running" | "cv-changed" | "network" | "server" | "unauthorized" | "account-changed" | "lose-answer";

/**
 * A skills server: GET returns the snapshot; PUT replaces the list (409 `skills_changed` for a stale version, 422 for bad
 * names); DELETE clears the suggestions; POST /analysis starts one (it then runs until the test calls `markSent` / `finish`).
 * The clock moves one second after every write, so a later response always carries a later `now`.
 */
export async function skillsServer(page: Page, initial: Partial<ApiSkillsState> = {}) {
  const state = stateFixture(initial);
  const control = {
    getFailures: [] as Failure[],
    writeFailures: [] as Failure[],
    startFailures: [] as StartFailure[],
    gate: null as Promise<void> | null,
    heldGet: null as { release: () => void } | null,
    nextRun: 1,
    rejections: [] as { reason: string; name?: string }[],
  };
  const puts: { account_id: number; skills_version: number; suggestions_version: number; skills: string[]; keep_suggestions?: boolean }[] = [];
  const deletes: number[] = [];
  const posts: { account_id: number; cv_id: string }[] = [];
  const gets: number[] = [];
  const optionQueries: string[] = [];

  const tick = () => { state.now = secondsAfter(state.now, 1); };
  const snapshot = (): ApiSkillsState => structuredClone(state);

  const refuse = async (route: Route, failure: Failure | undefined): Promise<boolean> => {
    switch (failure) {
      case "network": await route.abort("failed"); return true;
      case "server": await err(route, 500, "server_error"); return true;
      case "unauthorized": await err(route, 401, "not_signed_in"); return true;
      case "no-profile": await err(route, 403, "student_profile_required"); return true;
      case "account-changed": await err(route, 409, "account_changed"); return true;
      default: return false;
    }
  };

  await page.route("**/api/skills**", (route) => {
    const q = new URL(route.request().url()).searchParams.get("q") ?? "";
    optionQueries.push(q);
    return json(route, 200, { skills: KNOWN.filter((s) => s.toLowerCase().includes(q.toLowerCase())).slice(0, 10) });
  });

  await page.route(/\/api\/student\/skills(\/[^?]*)?(\?.*)?$/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname.replace(/^\/api\/student\/skills/, "");
    const method = request.method();

    if (method === "GET" && path === "") {
      gets.push(Date.now());
      const failure = control.getFailures.shift();
      if (await refuse(route, failure)) return;
      const body = snapshot();
      if (control.heldGet) {
        // answers later with what the server said now (an older snapshot by then)
        const held = control.heldGet;
        control.heldGet = null;
        await new Promise<void>((resolve) => { held.release = resolve; });
      }
      return json(route, 200, body);
    }

    if (control.gate) await control.gate;

    if (method === "PUT" && path === "") {
      const body = request.postDataJSON() as { account_id: number; skills_version: number; suggestions_version: number; skills: string[]; keep_suggestions?: boolean };
      puts.push(body);
      if (body.account_id !== undefined && body.account_id !== state.account_id) return err(route, 409, "account_changed");
      if (await refuse(route, control.writeFailures.shift())) return;
      const rejection = control.rejections.shift();
      if (rejection) return err(route, 422, "skills_invalid", rejection);
      if (body.skills_version !== state.skills_version) return err(route, 409, "skills_changed", { state: snapshot() });
      const seen = new Set<string>();
      for (const raw of body.skills) {
        const name = raw.trim().replace(/\s+/g, " ");
        if (!name) return err(route, 422, "skills_invalid", { reason: "empty", name });
        if ([...name].length > 40) return err(route, 422, "skills_invalid", { reason: "too_long", name });
        if (seen.has(name.toLowerCase())) return err(route, 422, "skills_invalid", { reason: "duplicate", name });
        seen.add(name.toLowerCase());
      }
      state.skills = body.skills.map((s) => s.trim().replace(/\s+/g, " "));
      state.skills_version += 1;
      if (body.keep_suggestions !== true && body.suggestions_version === state.suggestions_version) {
        if (state.suggestions.length > 0) state.suggestions_version += 1;
        state.suggestions = [];
      } else {
        // a stale version, or `keep_suggestions` (008): only the suggestions now saved are deleted; the version bumps only if some were
        const kept = state.suggestions.filter((s) => !seen.has(s.toLowerCase()));
        if (kept.length !== state.suggestions.length) state.suggestions_version += 1;
        state.suggestions = kept;
      }
      tick();
      return json(route, 200, snapshot());
    }

    if (method === "DELETE" && path === "/suggestions") {
      const version = Number(url.searchParams.get("suggestions_version"));
      deletes.push(version);
      if (Number(url.searchParams.get("account_id")) !== state.account_id) return err(route, 409, "account_changed");
      if (await refuse(route, control.writeFailures.shift())) return;
      if (version !== state.suggestions_version) return err(route, 409, "suggestions_changed", { state: snapshot() });
      state.suggestions = [];
      state.suggestions_version += 1;
      tick();
      return json(route, 200, snapshot());
    }

    if (method === "POST" && path === "/analysis") {
      const body = request.postDataJSON() as { account_id: number; cv_id: string };
      posts.push(body);
      if (body.account_id !== state.account_id) return err(route, 409, "account_changed");
      const failure = control.startFailures.shift();
      switch (failure) {
        case "network": return route.abort("failed");
        case "server": return err(route, 500, "server_error");
        case "unauthorized": return err(route, 401, "not_signed_in");
        case "account-changed": return err(route, 409, "account_changed");
        case "lose-answer": {
          // the start happened, the answer is lost
          if (state.cv && !state.analysis.running) state.analysis.running = { id: `run-${control.nextRun++}`, started_at: state.now, sent_at: null };
          tick();
          return route.abort("failed");
        }
        case "unavailable": return err(route, 503, "analysis_unavailable");
        case "busy": return err(route, 503, "analysis_busy");
        case "limit": {
          state.analysis.remaining = 0;
          state.analysis.resets_at = "2026-11-26T04:40:00Z"; // 26 Nov, 09:40 in Almaty
          return err(route, 429, "analysis_limit", { resets_at: state.analysis.resets_at, state: snapshot() });
        }
        case "running": {
          state.analysis.running = { id: `run-${control.nextRun++}`, started_at: secondsAfter(state.now, -3), sent_at: null };
          return err(route, 409, "analysis_running", { state: snapshot() });
        }
        case "cv-changed": return err(route, 409, "cv_changed", { state: snapshot() });
        default:
      }
      if (!state.cv || state.cv.id !== body.cv_id) return err(route, 409, "cv_changed", { state: snapshot() });
      if (state.analysis.running) return err(route, 409, "analysis_running", { state: snapshot() });
      state.analysis.running = { id: `run-${control.nextRun++}`, started_at: state.now, sent_at: null };
      tick();
      return json(route, 202, snapshot());
    }

    return route.fallback();
  });

  return {
    state,
    puts,
    deletes,
    posts,
    gets,
    optionQueries,
    failGet: (...kinds: Failure[]) => { control.getFailures.push(...kinds); },
    failWrite: (...kinds: Failure[]) => { control.writeFailures.push(...kinds); },
    /** The next save is refused with 422 `skills_invalid` (the server checks again, FR-016). */
    rejectSave: (reason: string, name?: string) => { control.rejections.push({ reason, name }); },
    failStart: (...kinds: StartFailure[]) => { control.startFailures.push(...kinds); },
    /** Holds every PUT / DELETE / POST answer until `release()`. */
    hold: () => {
      let release!: () => void;
      control.gate = new Promise<void>((r) => { release = r; });
      return () => { control.gate = null; release(); };
    },
    /** The next GET answers with the state of that moment, but only after `release()` (a slow, older response). */
    holdNextGet: () => {
      const held = { release: () => {} };
      control.heldGet = held;
      return () => held.release();
    },
    /** The analysis has left the server for the AI service (the second phase). */
    markSent: () => {
      if (state.analysis.running) state.analysis.running.sent_at = secondsAfter(state.now, 0);
      tick();
    },
    /** The analysis ends. `found` replaces the suggestions (and bumps their version); other outcomes leave them. */
    finish: (outcome: ApiOutcome, suggestions: string[] = []) => {
      const run = state.analysis.running;
      state.analysis.running = null;
      state.analysis.last = { id: run?.id ?? "run-x", cv_id: state.cv?.id ?? "cv-1", outcome, finished_at: state.now };
      if (outcome === "found") {
        state.suggestions = suggestions;
        state.suggestions_version += 1;
      } else if (outcome === "nothing_found") {
        state.suggestions = [];
        state.suggestions_version += 1;
      }
      tick();
    },
    /** Another tab changed the state. */
    elsewhere: (patch: Partial<ApiSkillsState>) => { Object.assign(state, patch); tick(); },
  };
}

export const mockSkills = {
  /** Default for every page that shows My profile: no skills, no suggestions, and the CV the spec's own mock decides on. */
  none: (page: Page, overrides: Partial<ApiSkillsState> = {}) =>
    page.route(/\/api\/student\/skills(\?.*)?$/, (r) => (r.request().method() === "GET" ? json(r, 200, stateFixture({ cv: null, ...overrides })) : r.fallback())),
  serverError: (page: Page) => page.route(/\/api\/student\/skills(\?.*)?$/, (r) => err(r, 500, "server_error")),
};
