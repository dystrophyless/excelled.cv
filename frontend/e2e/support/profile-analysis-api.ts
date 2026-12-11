import type { Page, Route } from "@playwright/test";

/*
 * page.route mocks for /api/student/profile-analysis — bodies follow specs/008-profile-analysis/contracts/profile-analysis-api.md.
 * Call before page.goto(); later registrations win (Playwright semantics). `analysisServer` behaves like the real endpoint
 * (the lifecycle of a run, 409 / 429 / 503 refusals, hidden steps) and records every write. The real AI service is never called:
 * a run lasts until the test calls `markSent` / `finish`. Invented data only.
 */

export type ApiOutcome = "done" | "incomplete" | "unavailable" | "failed";
export type ApiSection = "about" | "projects" | "languages" | "studies" | "looking_for";

/** New analyses fill `assessment` and leave shown / missing null; legacy ones are the other way round. */
export type ApiNote = { field: string; assessment: string | null; shown: string | null; missing: string | null };
export type ApiPriority = "high" | "medium" | "low";
export type ApiTemplatePart = { text: string } | { hint: string; example: string; from_profile: boolean };
export type ApiQuestion = { question: string; dimension: string; options: string[] };
/** `placement`: start (prepend) / end (append) = the wording is added, `original_text` is then null; null = it replaces (as the real API: always present). */
export type ApiRefinement = { topic: string | null; original_text: string | null; placement?: "start" | "end" | null; questions: ApiQuestion[] };
/** Format 2 (revision 2026-12-04): `template` and `refinement` are null where the step has none; `evidence` / `example` are null on skill steps. */
export type ApiImprovement = {
  id: string; kind: "skill" | "profile"; title: string; reason: string; section: ApiSection | null; skill: string | null;
  priority: ApiPriority; category: string | null; evidence: string | null; issue: string | null; action: string | null; example: string | null;
  template: { parts: ApiTemplatePart[] } | null;
  refinement: ApiRefinement | null;
};
/** A step with only the fields a test names; everything else is null. */
export const step = (s: Partial<ApiImprovement> & Pick<ApiImprovement, "id" | "kind" | "title" | "reason" | "section" | "skill">): ApiImprovement =>
  ({ priority: "medium", category: null, evidence: null, issue: null, action: null, example: null, template: null, refinement: null, ...s });

export const QUESTIONS: ApiQuestion[] = [
  { question: "How many city sensors does the dashboard read?", dimension: "scale", options: ["Fewer than 10", "10–30", "More than 30"] },
  { question: "Who uses the dashboard?", dimension: "impact", options: ["Only me, for study", "My team or class", "A city office or company"] },
  { question: "Compared with checking the sensors by hand, how did the time change?", dimension: "quantification", options: ["Less time", "About the same", "More time"] },
];
export const ORIGINAL_S1 = "Air quality dashboard: shows readings from city sensors";
export const ORIGINAL_S2 = "I build APIs for students";
export type ApiAnalysis = {
  made_at: string;
  out_of_date: boolean;
  notes: ApiNote[];
  strengths: { title: string; evidence: string | null }[];
  improvements: ApiImprovement[];
  hidden: string[];
};

export type ApiAnalysisState = {
  account_id: number;
  complete: boolean;
  skills_count: number;
  projects_count: number;
  experiences_count?: number;
  has_saved: boolean;
  fields: string[];
  analysis: ApiAnalysis | null;
  run: {
    available: boolean;
    running: { id: string; started_at: string; sent_at: string | null } | null;
    last: { id: string; outcome: ApiOutcome; finished_at: string } | null;
    remaining: number;
    resets_at: string | null;
  };
  refinements: { remaining: number; resets_at: string | null };
  limits: { min_skills: number; min_projects: number; daily_analyses: number; daily_refinements: number };
  now: string;
};

const json = (route: Route, status: number, body?: unknown, headers: Record<string, string> = { "Cache-Control": "no-store" }) =>
  route.fulfill(body === undefined ? { status, headers } : { status, headers, contentType: "application/json", body: JSON.stringify(body) });

const err = (route: Route, status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(route, status, { detail: { code, message: `mock ${code}`, ...extra } });

/** The mock account (support/auth-api.ts `account()`) has id 42. */
export const ACCOUNT_ID = 42;
export const T0 = "2026-12-02T09:20:00Z"; // 14:20 in Almaty
export const MADE_AT = "2026-12-02T09:05:00Z";
export const RESETS_AT = "2026-12-03T04:40:00Z"; // 3 Dec at 09:40 in Almaty
export const REFINEMENTS_RESET = "2026-12-03T05:10:00Z"; // 3 Dec at 10:10 in Almaty
export const LIMITS_API = { min_skills: 5, min_projects: 1, daily_analyses: 5, daily_refinements: 20 };

export const analysisFixture = (overrides: Partial<ApiAnalysis> = {}): ApiAnalysis => ({
  made_at: MADE_AT,
  out_of_date: false,
  hidden: [],
  notes: [
    { field: "backend", assessment: null, shown: "A Telegram bot with about 900 users, built with Python, FastAPI and PostgreSQL", missing: "None of your projects says how it runs on a server (for example with Docker)" },
    { field: "data_engineering", assessment: null, shown: "You list SQL and PostgreSQL, and your bot keeps its data in PostgreSQL", missing: "No project that collects data and moves it somewhere on a schedule" },
  ],
  improvements: [
    {
      id: "s1", kind: "profile", section: "projects", skill: null, priority: "high", category: "evidence_gap", template: null,
      refinement: { topic: "what you built", original_text: ORIGINAL_S1, placement: null, questions: QUESTIONS },
      title: "Add a result to your air quality dashboard",
      evidence: "Air quality dashboard: shows readings from city sensors",
      issue: "It says what the project does, not how well.",
      reason: "One number, such as how many sensors it reads, shows the result.",
      action: "Add how many sensors the dashboard reads or how often it updates.",
      example: "Air quality dashboard: shows readings from [number] city sensors, updated every [interval].",
    },
    {
      id: "s2", kind: "profile", section: "about", skill: null, priority: "medium", category: "ownership_gap", template: null,
      refinement: { topic: null, original_text: ORIGINAL_S2, placement: null, questions: [{ question: "Which tools do you build your APIs with?", dimension: "methodology", options: [] }] },
      title: "Say in About what you build with",
      evidence: "I build APIs for students",
      issue: "Your About says you build APIs but not with what.",
      reason: "One line naming Python, FastAPI and PostgreSQL tells a reader.",
      action: "Name the main tools in your first sentence.",
      example: "I build APIs for students with Python, FastAPI and PostgreSQL.",
    },
    {
      id: "s3", kind: "skill", section: null, skill: "Docker", priority: "medium", evidence: null, issue: null, example: null, category: null, template: null, refinement: null,
      title: "Docker isn't listed in your skills",
      reason: "Your bot runs on a server, but nothing says how you put it there. If you've used Docker for that, list it.",
      action: "Add Docker to your skills if you have used it.",
    },
    {
      id: "s4", kind: "skill", section: null, skill: "Apache Airflow", priority: "low", evidence: null, issue: null, example: null, category: null, template: null, refinement: null,
      title: "Apache Airflow isn't listed in your skills",
      reason: "None of your projects collects or moves data on a schedule. Airflow is a tool for that, used in Data Engineering.",
      action: "Add Apache Airflow only if you have used it.",
    },
  ],
  strengths: [
    { title: "A project with real users", evidence: "Timetable bot for about 900 students" },
    { title: "Python, FastAPI and PostgreSQL in one project", evidence: "Built with Python, FastAPI and PostgreSQL" },
  ],
  ...overrides,
});

/** Revision 18: an analysis with `count` steps (up to 10): four profile steps from the base fixture's kind, then skill steps. Ids s1..s{count}. */
export const manyStepsFixture = (count: number, overrides: Partial<ApiAnalysis> = {}): ApiAnalysis => {
  const profileSteps = ["projects", "about", "studies", "languages"] as const;
  const improvements: ApiImprovement[] = Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const base = { id: `s${n}`, priority: "medium" as const, category: null, template: null, refinement: null, evidence: null, example: null };
    if (i < profileSteps.length) {
      return { ...base, kind: "profile" as const, section: profileSteps[i], skill: null, title: `Profile step ${n}: add detail to ${profileSteps[i]}`, issue: `Step ${n} is thin.`, reason: `A reader needs more about ${profileSteps[i]}.`, action: "Add one concrete line." };
    }
    return { ...base, kind: "skill" as const, section: null, skill: `Skill ${n}`, title: `Skill ${n} isn't listed in your skills`, issue: null, reason: `Nothing shows Skill ${n} yet.`, action: `Add Skill ${n} if you have used it.` };
  });
  return analysisFixture({ improvements, ...overrides });
};

export const stateFixture = (overrides: Partial<ApiAnalysisState> = {}): ApiAnalysisState => ({
  account_id: ACCOUNT_ID,
  complete: true,
  skills_count: 6,
  projects_count: 2,
  experiences_count: 0,
  has_saved: false,
  fields: ["backend", "data_engineering"],
  analysis: null,
  run: { available: true, running: null, last: null, remaining: 5, resets_at: null },
  refinements: { remaining: 20, resets_at: null },
  limits: LIMITS_API,
  now: T0,
  ...overrides,
});

const secondsAfter = (iso: string, s: number) => new Date(Date.parse(iso) + s * 1000).toISOString().replace(".000Z", "Z");

export type StartFailure =
  | "unavailable" | "busy" | "limit" | "running" | "changed" | "incomplete" | "network" | "server" | "unauthorized" | "account-changed" | "lose-answer";
export type RefineFailure = "limit" | "changed" | "unavailable" | "no-key" | "busy" | "bad-gateway" | "network" | "server" | "unauthorized";
export type RefinementPost = { account_id: number; made_at: string; recommendation_id: string; answers: ({ index: number; action: "answer"; answer: string } | { index: number; action: "not_measured" })[] };
export type Failure = "server" | "network" | "unauthorized" | "no-profile" | "account-changed";

/**
 * A profile analysis server: GET returns the snapshot; POST /runs starts one (it then runs until the test calls `markSent` /
 * `finish`); PUT /hidden replaces the hidden set. The clock moves one second after every write, so a later response always
 * carries a later `now`.
 */
export async function analysisServer(page: Page, initial: Partial<ApiAnalysisState> = {}) {
  const state = stateFixture(initial);
  const control = {
    getFailures: [] as Failure[],
    startFailures: [] as StartFailure[],
    hiddenFailures: [] as ("server" | "network" | "changed")[],
    refineFailures: [] as RefineFailure[],
    /** The next wording answer is "keep the original" (preserve_original). */
    preserveNext: false,
    /** The next rewrite answer leaves `placement` out (an older server): the page falls back to the step's GET placement. */
    omitPlacement: false,
    /** Holds the wording answer AFTER the server computed it. */
    refineAnswerGate: null as Promise<void> | null,
    gate: null as Promise<void> | null,
    /** Holds the hidden-steps answer AFTER the server computed it (the body is the state of that moment). */
    answerGate: null as Promise<void> | null,
    nextRun: 1,
    nextMade: 1,
    /** The next 202 answers with the state of another account (a late answer of a previous session). */
    foreignAnswer: null as number | null,
  };
  const posts: { account_id: number; expected_made_at: string | null; auto: boolean }[] = [];
  const puts: { account_id: number; made_at: string; ids: string[] }[] = [];
  const gets: number[] = [];
  const refinementPosts: RefinementPost[] = [];

  const tick = () => { state.now = secondsAfter(state.now, 1); };
  const snapshot = (): ApiAnalysisState => structuredClone(state);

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

  await page.route(/\/api\/student\/profile-analysis(\/[^?]*)?(\?.*)?$/, async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/student\/profile-analysis/, "");
    const method = request.method();

    if (method === "GET" && path === "") {
      gets.push(Date.now());
      if (await refuse(route, control.getFailures.shift())) return;
      return json(route, 200, snapshot());
    }

    if (control.gate) await control.gate;

    if (method === "POST" && path === "/runs") {
      const body = request.postDataJSON() as { account_id: number; expected_made_at: string | null; auto: boolean };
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
          if (!state.run.running) state.run.running = { id: `run-${control.nextRun++}`, started_at: state.now, sent_at: null };
          tick();
          return route.abort("failed");
        }
        case "unavailable": return err(route, 503, "analysis_unavailable");
        case "busy": return err(route, 503, "analysis_busy");
        case "limit":
          state.run.remaining = 0;
          state.run.resets_at = RESETS_AT;
          return err(route, 429, "analysis_limit", { resets_at: RESETS_AT, state: snapshot() });
        case "running":
          state.run.running = { id: `run-${control.nextRun++}`, started_at: secondsAfter(state.now, -3), sent_at: null };
          return err(route, 409, "analysis_running", { state: snapshot() });
        case "changed": return err(route, 409, "analysis_changed", { state: snapshot() });
        case "incomplete": return err(route, 409, "profile_incomplete", { state: snapshot() });
        default:
      }
      if (!state.run.available) return err(route, 503, "analysis_unavailable");
      if (!state.complete) return err(route, 409, "profile_incomplete", { state: snapshot() });
      if (state.run.running) return err(route, 409, "analysis_running", { state: snapshot() });
      if ((state.analysis?.made_at ?? null) !== body.expected_made_at) return err(route, 409, "analysis_changed", { state: snapshot() });
      if (state.run.remaining <= 0) return err(route, 429, "analysis_limit", { resets_at: state.run.resets_at, state: snapshot() });
      state.run.running = { id: `run-${control.nextRun++}`, started_at: state.now, sent_at: null };
      tick();
      const answer = snapshot();
      if (control.foreignAnswer !== null) {
        answer.account_id = control.foreignAnswer;
        answer.analysis = analysisFixture({ strengths: [{ title: "FOREIGN-ONLY strength", evidence: "Belongs to another account." }] });
        control.foreignAnswer = null;
      }
      return json(route, 202, answer);
    }

    if (method === "PUT" && path === "/hidden") {
      const body = request.postDataJSON() as { account_id: number; made_at: string; ids: string[] };
      puts.push(body);
      if (body.account_id !== state.account_id) return err(route, 409, "account_changed");
      const failure = control.hiddenFailures.shift();
      if (failure === "network") return route.abort("failed");
      if (failure === "server") return err(route, 500, "server_error");
      if (failure === "changed" || !state.analysis || state.analysis.made_at !== body.made_at) return err(route, 409, "analysis_changed", { state: snapshot() });
      const known = state.analysis.improvements.map((i) => i.id);
      if (body.ids.some((id) => !known.includes(id))) return err(route, 422, "malformed");
      state.analysis.hidden = [...body.ids];
      tick();
      const answer = snapshot();
      if (control.answerGate) await control.answerGate;
      return json(route, 200, answer);
    }

    if (method === "POST" && path === "/refinements") {
      const body = request.postDataJSON() as RefinementPost;
      refinementPosts.push(body);
      if (body.account_id !== state.account_id) return err(route, 409, "account_changed");
      const failure = control.refineFailures.shift();
      switch (failure) {
        case "network": return route.abort("failed");
        case "server": return err(route, 500, "server_error");
        case "unauthorized": return err(route, 401, "not_signed_in");
        case "no-key": return err(route, 503, "analysis_unavailable");
        case "busy": return err(route, 503, "analysis_busy");
        case "bad-gateway": return err(route, 502, "refinement_failed");
        case "unavailable": return err(route, 404, "refinement_unavailable");
        case "changed": return err(route, 409, "analysis_changed", { state: snapshot() });
        case "limit":
          state.refinements = { remaining: 0, resets_at: REFINEMENTS_RESET };
          return err(route, 429, "refinement_limit", { resets_at: REFINEMENTS_RESET, state: snapshot() });
        default:
      }
      if (!state.analysis || state.analysis.made_at !== body.made_at) return err(route, 409, "analysis_changed", { state: snapshot() });
      const target = state.analysis.improvements.find((i) => i.id === body.recommendation_id);
      if (state.analysis.out_of_date || !target?.refinement) return err(route, 404, "refinement_unavailable");
      if (state.refinements.remaining <= 0) return err(route, 429, "refinement_limit", { resets_at: state.refinements.resets_at, state: snapshot() });
      state.refinements = { remaining: state.refinements.remaining - 1, resets_at: state.refinements.remaining - 1 <= 0 ? REFINEMENTS_RESET : null };
      tick();
      const original = target.refinement.original_text ?? "";
      const given = body.answers.flatMap((a) => (a.action === "answer" ? [a.answer] : []));
      // as the real API: the placement is the bound step's, the same as in GET; an added text carries no original
      const placement = target.refinement.placement ?? null;
      const answer = control.preserveNext || given.length === 0
        ? { action: "preserve_original", original_text: original, guidance: "Your answers give no fact to add yet.", refinements: state.refinements }
        : placement
          ? { action: "generate_rewrite", before: "", after: `Built with ${given.join("; ")}.`, explanation: "Added what you answered.", ...(control.omitPlacement ? {} : { placement }), refinements: state.refinements }
          : { action: "generate_rewrite", before: original, after: `${original} (${given.join("; ")})`, explanation: "Added what you answered.", placement: null, refinements: state.refinements };
      control.preserveNext = false;
      control.omitPlacement = false;
      if (control.refineAnswerGate) await control.refineAnswerGate;
      return json(route, 200, answer);
    }

    return route.fallback();
  });

  return {
    state,
    posts,
    refinementPosts,
    failRefine: (...kinds: RefineFailure[]) => { control.refineFailures.push(...kinds); },
    preserveNext: () => { control.preserveNext = true; },
    omitPlacementNext: () => { control.omitPlacement = true; },
    /** The wording is computed (and counted) at once but its answer is held until `release()`. */
    holdRefineAnswer: () => {
      let release!: () => void;
      control.refineAnswerGate = new Promise<void>((r) => { release = r; });
      return () => { control.refineAnswerGate = null; release(); };
    },
    puts,
    gets,
    answerAs: (accountId: number) => { control.foreignAnswer = accountId; },
    failGet: (...kinds: Failure[]) => { control.getFailures.push(...kinds); },
    failStart: (...kinds: StartFailure[]) => { control.startFailures.push(...kinds); },
    failHidden: (...kinds: ("server" | "network" | "changed")[]) => { control.hiddenFailures.push(...kinds); },
    /** Holds every POST / PUT answer until `release()`. */
    hold: () => {
      let release!: () => void;
      control.gate = new Promise<void>((r) => { release = r; });
      return () => { control.gate = null; release(); };
    },
    /** The hidden-steps PUT is applied at once but its answer (as it was then) is held until `release()`. */
    holdHiddenAnswer: () => {
      let release!: () => void;
      control.answerGate = new Promise<void>((r) => { release = r; });
      return () => { control.answerGate = null; release(); };
    },
    /** The run has left the server for the AI service (the second phase). */
    markSent: () => {
      if (state.run.running) state.run.running.sent_at = secondsAfter(state.now, 0);
      tick();
    },
    /** The run ends. `done` stores `analysis` (a new made_at, nothing hidden); other outcomes leave the stored analysis as it is. */
    finish: (outcome: ApiOutcome, analysis?: Partial<ApiAnalysis>) => {
      const run = state.run.running;
      state.run.running = null;
      tick();
      state.run.last = { id: run?.id ?? "run-x", outcome, finished_at: state.now };
      if (outcome === "done") {
        const made = secondsAfter(MADE_AT, 60 * control.nextMade++);
        state.analysis = analysisFixture({ ...analysis, made_at: made, out_of_date: false, hidden: [] });
        state.has_saved = true;
        state.run.last.finished_at = secondsAfter(made, 1);
        state.run.remaining = Math.max(0, state.run.remaining - 1);
      }
      tick();
    },
    /** Another tab changed the state. */
    elsewhere: (patch: Partial<ApiAnalysisState>) => { Object.assign(state, patch); tick(); },
  };
}

export const mockAnalysis = {
  /** Default for every page that shows My profile: an incomplete profile, no analysis (the entry still works). */
  none: (page: Page, overrides: Partial<ApiAnalysisState> = {}) =>
    page.route(/\/api\/student\/profile-analysis(\?.*)?$/, (r) =>
      r.request().method() === "GET" ? json(r, 200, stateFixture({ complete: false, skills_count: 0, fields: [], ...overrides })) : r.fallback()),
  serverError: (page: Page) => page.route(/\/api\/student\/profile-analysis(\?.*)?$/, (r) => err(r, 500, "server_error")),
};
