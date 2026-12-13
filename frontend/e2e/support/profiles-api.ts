import type { Page, Route } from "@playwright/test";
import { account, type Role } from "./auth-api";
import { mockCv } from "./cv-api";
import { mockAnalysis } from "./profile-analysis-api";
import { mockSkills } from "./skills-api";
import { CATALOG } from "./vacancies-api";

/*
 * page.route mocks for /api/student/profile, /api/company/profile and the catalog the profile forms use — bodies follow
 * specs/003-profiles/contracts/profiles-api.md. Call before page.goto(); later registrations win (Playwright semantics).
 * Every helper that serves a student profile also registers the default CV mock ("no CV", 006-cv) and the default skills mock (none, 007) and the default profile-analysis mock (incomplete, 008) for the profile page;
 * a spec that cares about the CV registers its own cvServer AFTER these calls. Write helpers push each parsed request body into a `sink` so tests can assert them.
 */

export type Sink = Record<string, unknown>[];
export { CATALOG as PROFILE_CATALOG };

const json = (route: Route, status: number, body?: unknown) =>
  route.fulfill(body === undefined ? { status } : { status, contentType: "application/json", body: JSON.stringify(body) });

const err = (route: Route, status: number, code: string, extra: Record<string, unknown> = {}) =>
  json(route, status, { detail: { code, message: `mock ${code}`, ...extra } });

const NO_CONTACTS = { phone: null, whatsapp: null, telegram: null, linkedin_url: null, github_url: null, website_url: null };

/** An API-shaped StudentProfile: what onboarding saves (no extras), unless overridden. */
export const studentProfileFixture = (overrides: Record<string, unknown> = {}) => ({
  full_name: "Maya Akhmetova", university: "Satbayev University", degree: "bachelor", major: "Computer Science",
  study_year: 3, graduated: false, gpa: null, looking_for_fields: ["backend"], position_types: ["internship"],
  city: null, about: null, contacts: NO_CONTACTS, projects: [], languages: [], version: 1,
  created_at: "2026-11-22T06:40:00Z", updated_at: "2026-11-22T06:40:00Z",
  ...overrides,
});

/** The stored profile the API returns for a POST body (StudentProfileIn + version and timestamps). */
const createdFrom = (body: Record<string, unknown>) => ({
  ...studentProfileFixture(),
  ...body,
  version: 1,
  created_at: "2026-11-23T09:00:00Z",
  updated_at: "2026-11-23T09:00:00Z",
});

type Handler = (route: Route) => Promise<void>;
/** `times`: answer only the first n matching calls, then fall back to earlier registrations (a failure that recovers). */
const at = (page: Page, method: string, path: string, handler: Handler, times?: number) => {
  let left = times ?? Infinity;
  return page.route(`**${path}`, (route) => {
    if (route.request().method() !== method || left <= 0) return route.fallback();
    left -= 1;
    return handler(route);
  });
};

const STUDENT = "/api/student/profile";

export const mockProfileCatalog = {
  ok: (page: Page) => at(page, "GET", "/api/catalog", (r) => json(r, 200, CATALOG)),
  network: (page: Page, times?: number) => at(page, "GET", "/api/catalog", (r) => r.abort("failed"), times),
};

export const mockStudentProfile = {
  ok: async (page: Page, profile = studentProfileFixture()) => {
    await mockCv.none(page);
    await mockSkills.none(page); await mockAnalysis.none(page);
    await at(page, "GET", STUDENT, (r) => json(r, 200, profile));
  },
  notFound: async (page: Page) => { await mockSkills.none(page); await mockAnalysis.none(page); await at(page, "GET", STUDENT, (r) => err(r, 404, "profile_not_found")); },
  /** `times`: fail only the first n calls (the page retries once by itself, so 2 = the load fails, Try again works). */
  serverError: async (page: Page, times?: number) => { await mockSkills.none(page); await mockAnalysis.none(page); await at(page, "GET", STUDENT, (r) => err(r, 500, "server_error"), times); },
  network: async (page: Page, times?: number) => { await mockSkills.none(page); await mockAnalysis.none(page); await at(page, "GET", STUDENT, (r) => r.abort("failed"), times); },
};

export const mockStudentCreate = {
  serverError: (page: Page, sink: Sink = [], times?: number) =>
    at(page, "POST", STUDENT, (r) => { sink.push(r.request().postDataJSON()); return err(r, 500, "server_error"); }, times),
  network: (page: Page, sink: Sink = [], times?: number) =>
    at(page, "POST", STUDENT, (r) => { sink.push(r.request().postDataJSON()); return r.abort("failed"); }, times),
  exists: (page: Page) => at(page, "POST", STUDENT, (r) => err(r, 409, "profile_exists")),
  /** FastAPI's default 422 list for one field. */
  validation: (page: Page, loc: (string | number)[], sink: Sink = []) =>
    at(page, "POST", STUDENT, (r) => {
      sink.push(r.request().postDataJSON());
      return json(r, 422, { detail: [{ loc, msg: "Value error, mock", type: "value_error" }] });
    }),
};

/**
 * A signed-in account of `role` with no profile yet, served like the real backend: GET /me says `has_profile: false`
 * and GET profile is 404 until a POST succeeds; then both reflect the created profile. Returns the POST bodies.
 */
export async function newStudent(page: Page, { email = "maya@sdu.edu.kz" }: { email?: string } = {}) {
  const posted: Sink = [];
  let stored: Record<string, unknown> | undefined;
  const role: Role = "student";
  await mockCv.none(page);
  await mockSkills.none(page); await mockAnalysis.none(page);
  await page.route("**/api/auth/me", (r) =>
    r.request().method() === "GET" ? json(r, 200, { account: account(role, email, Boolean(stored)) }) : r.fallback());
  await at(page, "GET", STUDENT, (r) => (stored ? json(r, 200, stored) : err(r, 404, "profile_not_found")));
  await at(page, "POST", STUDENT, (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    posted.push(body);
    stored = createdFrom(body);
    return json(r, 201, stored);
  });
  return { posted };
}

const COMPANY = "/api/company/profile";

/** An API-shaped CompanyProfile built from a POST body (CompanyProfileIn; the API adds https:// to a bare website). */
const companyFrom = (body: Record<string, unknown>) => ({
  ...body,
  website: typeof body.website === "string" && !/^https?:\/\//.test(body.website) ? `https://${body.website}` : body.website ?? null,
  version: 1, created_at: "2026-11-23T09:00:00Z", updated_at: "2026-11-23T09:00:00Z",
});

/**
 * A signed-in employer with no company profile, served like the real backend: /me `has_profile: false`, GET company
 * profile 404 and every /api/company/vacancies* call 403 `company_profile_required` until a POST succeeds; afterwards
 * the vacancy list is empty. Returns the POST bodies.
 */
export async function newEmployer(page: Page, { email = "hr@kaspi.kz" }: { email?: string } = {}) {
  const posted: Sink = [];
  let stored: Record<string, unknown> | undefined;
  await page.route("**/api/auth/me", (r) =>
    r.request().method() === "GET" ? json(r, 200, { account: account("employer", email, Boolean(stored)) }) : r.fallback());
  await page.route(/\/api\/company\/vacancies(\/.*)?(\?.*)?$/, (r) =>
    stored
      ? json(r, 200, { items: [], counts: { all: 0, draft: 0, open: 0, paused: 0, closed: 0 } })
      : err(r, 403, "company_profile_required"));
  await at(page, "GET", COMPANY, (r) => (stored ? json(r, 200, stored) : err(r, 404, "profile_not_found")));
  await at(page, "POST", COMPANY, (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    posted.push(body);
    stored = companyFrom(body);
    return json(r, 201, stored);
  });
  return { posted };
}

/**
 * A stored profile served like the real backend: GET returns it; PUT with the current `version` stores the body
 * (version + 1), a stale version → 409 `version_conflict` with `profile` = current. `elsewhere(patch)` simulates a save
 * from another tab. `fail` makes the next PUTs answer an error instead. Returns the PUT bodies and the current copy.
 */
async function profileServer(
  page: Page, path: string, initial: Record<string, unknown>, toStored: (b: Record<string, unknown>) => Record<string, unknown>,
  /** 016: the student's own profile gives its entries ids (every copy that leaves the server goes through it) */
  shape: (profile: Record<string, unknown>, stored?: Record<string, unknown>) => Record<string, unknown> = (p) => p,
) {
  const puts: Sink = [];
  const state = {
    current: shape({ ...initial }), fail: [] as ("server" | "validation")[], validationLoc: [] as (string | number)[],
    /** each entry holds back one GET answer until it settles; the answer is the copy as it was when the request came in */
    holds: [] as Promise<void>[],
  };
  await at(page, "GET", path, async (r) => {
    const hold = state.holds.shift();
    const copy = state.current;
    if (hold) await hold;
    // the page may have given up on a held read (cancelled it) by now: nobody is waiting for the answer
    await json(r, 200, copy).catch(() => {});
  });
  await at(page, "PUT", path, (r) => {
    const body = r.request().postDataJSON() as Record<string, unknown>;
    puts.push(body);
    const failure = state.fail.shift();
    if (failure === "server") return err(r, 500, "server_error");
    if (failure === "validation") return json(r, 422, { detail: [{ loc: state.validationLoc, msg: "Value error, mock", type: "value_error" }] });
    if (body.version !== state.current.version) return err(r, 409, "version_conflict", { profile: state.current });
    const { version: _v, ...content } = body;
    state.current = shape({ ...state.current, ...toStored(content), version: Number(state.current.version) + 1, updated_at: "2026-11-23T10:00:00Z" }, state.current);
    return json(r, 200, state.current);
  });
  return {
    puts,
    state,
    current: () => state.current,
    elsewhere: (patch: Record<string, unknown>) => {
      state.current = shape({ ...state.current, ...patch, version: Number(state.current.version) + 1, updated_at: "2026-11-23T09:30:00Z" }, state.current);
    },
    failNext: (kind: "server" | "validation", loc: (string | number)[] = []) => { state.fail.push(kind); state.validationLoc = loc; },
    /** The next GET is answered with the profile as it is now, but only once `release()` is called (a read that starts before a save and ends after it). */
    holdNextGet: () => {
      let release!: () => void;
      state.holds.push(new Promise<void>((resolve) => { release = resolve; }));
      return release;
    },
  };
}

type Ids = { projects: number; experiences: number };
type Entries = Record<string, unknown>[];

/**
 * 016: the own profile gives every project and experience its database id. A list without ids (a fixture, a body of the old whole-profile
 * PUT) gets fresh ones in order; a list equal to the stored one keeps its rows and ids (contracts/profile-sections-api.md).
 */
const shapeStudent = (ids: Ids) => (profile: Record<string, unknown>, stored?: Record<string, unknown>) => {
  const out = { ...profile };
  for (const key of ["projects", "experiences"] as const) {
    const list = out[key] as Entries | undefined;
    if (!list) continue;
    const old = stored?.[key] as Entries | undefined;
    const strip = (rows: Entries) => JSON.stringify(rows.map(({ id: _id, ...rest }) => rest));
    out[key] = old && !list.some((e) => e.id !== undefined) && strip(old) === strip(list) ? old : list.map((e) => (e.id === undefined ? { id: ++ids[key], ...e } : e));
  }
  return out;
};

const SECTION_KEYS: Record<string, string[]> = {
  "about-you": ["full_name", "city", "about"],
  studies: ["university", "degree", "major", "graduated", "study_year", "gpa"],
  "looking-for": ["position_types", "looking_for_fields"],
  languages: ["languages"],
  contacts: ["phone", "whatsapp", "telegram", "linkedin_url", "github_url", "website_url"],
};
const ENTRY_KEYS = {
  projects: ["title", "description", "url"],
  experiences: ["role", "organisation", "kind", "start", "end", "description"],
} as const;
const CONTACT_KEYS = SECTION_KEYS.contacts;

/** One request of a section or entry write, as the page sent it. */
export type WriteRequest = { method: "PUT" | "POST" | "DELETE"; target: string; id?: number; body: Record<string, unknown> };

/**
 * A stored student profile served like the real backend (016: also the section and entry writes of contracts/profile-sections-api.md).
 * Every refusal comes in the contract's order: body keys (422, every listed key required, extra keys refused), the account
 * (409 `account_changed`), the version (409 `version_conflict` with the current profile), the entry (404 `entry_not_found`), the limit
 * of 10 (409 `entries_limit`); a refusal stores nothing and leaves the version. `writes` = every section / entry request, in order.
 */
export const studentServer = async (page: Page, initial = studentProfileFixture()) => {
  await mockCv.none(page);
  await mockSkills.none(page); await mockAnalysis.none(page);
  const ids: Ids = { projects: 0, experiences: 0 };
  const shape = shapeStudent(ids);
  const server = await profileServer(
    page, STUDENT, initial,
    (b) => (Array.isArray(b.experiences) ? { ...b, experiences: canonicalExperiences(b.experiences as ApiExp[]) } : b),
    shape,
  );
  const { state } = server;
  const writes: WriteRequest[] = [];
  let signedInId = account("student").id;

  /** The refusals every write shares, after the body is known to be well formed. Returns true when it answered. */
  const refuse = async (r: Route, version: unknown, accountId: unknown): Promise<boolean> => {
    if (accountId !== signedInId) { await err(r, 409, "account_changed"); return true; }
    if (version !== state.current.version) { await err(r, 409, "version_conflict", { profile: state.current }); return true; }
    return false;
  };
  const injected = async (r: Route): Promise<boolean> => {
    const failure = state.fail.shift();
    if (failure === "server") { await err(r, 500, "server_error"); return true; }
    if (failure === "validation") { await json(r, 422, { detail: [{ loc: state.validationLoc, msg: "Value error, mock", type: "value_error" }] }); return true; }
    return false;
  };
  /** 422 for a missing or foreign key, as `extra="forbid"` and the required keys do */
  const wrongKeys = async (r: Route, body: Record<string, unknown>, keys: readonly string[]): Promise<boolean> => {
    const allowed = [...keys, "version", "account_id"];
    const bad = [...allowed.filter((k) => !(k in body)), ...Object.keys(body).filter((k) => !allowed.includes(k))];
    if (!bad.length) return false;
    await json(r, 422, { detail: bad.map((k) => ({ loc: ["body", k], msg: "mock: missing or not allowed", type: "value_error" })) });
    return true;
  };
  const store = (patch: Record<string, unknown>) => {
    state.current = shape({ ...state.current, ...patch, version: Number(state.current.version) + 1, updated_at: "2026-11-23T10:00:00Z" }, state.current);
  };
  const handleBody = (r: Route) => r.request().postDataJSON() as Record<string, unknown>;

  for (const [section, keys] of Object.entries(SECTION_KEYS)) {
    await at(page, "PUT", `${STUDENT}/sections/${section}`, async (r) => {
      const body = handleBody(r);
      writes.push({ method: "PUT", target: section, body });
      if (await injected(r) || await wrongKeys(r, body, keys) || await refuse(r, body.version, body.account_id)) return;
      store(section === "contacts" ? { contacts: Object.fromEntries(CONTACT_KEYS.map((k) => [k, body[k]])) } : Object.fromEntries(keys.map((k) => [k, body[k]])));
      await json(r, 200, state.current);
    });
  }

  for (const kind of ["projects", "experiences"] as const) {
    const sorted = (list: Entries) => (kind === "experiences" ? canonicalExperiences(list as unknown as ApiExp[]) as unknown as Entries : list);
    await at(page, "POST", `${STUDENT}/${kind}`, async (r) => {
      const body = handleBody(r);
      writes.push({ method: "POST", target: kind, body });
      if (await injected(r) || await wrongKeys(r, body, ENTRY_KEYS[kind]) || await refuse(r, body.version, body.account_id)) return;
      const list = (state.current[kind] as Entries | undefined) ?? [];
      if (list.length >= 10) { await err(r, 409, "entries_limit"); return; }
      const entry = Object.fromEntries(ENTRY_KEYS[kind].map((k) => [k, body[k]]));
      store({ [kind]: sorted([...list, { id: ++ids[kind], ...entry }]) });
      await json(r, 201, state.current);
    });
    await page.route(new RegExp(`/api/student/profile/${kind}/[^/?]+(\\?.*)?$`), async (r) => {
      const method = r.request().method();
      if (method !== "PUT" && method !== "DELETE") return r.fallback();
      const url = new URL(r.request().url());
      const id = Number(url.pathname.split("/").pop());
      const body = method === "PUT" ? handleBody(r) : { version: Number(url.searchParams.get("version")), account_id: Number(url.searchParams.get("account_id")) };
      writes.push({ method, target: kind, id, body });
      if (await injected(r)) return;
      if (method === "PUT" && await wrongKeys(r, body, ENTRY_KEYS[kind])) return;
      if (await refuse(r, body.version, body.account_id)) return;
      const list = (state.current[kind] as Entries | undefined) ?? [];
      const at = list.findIndex((e) => e.id === id);
      if (at < 0) { await err(r, 404, "entry_not_found"); return; }
      const next = method === "DELETE" ? list.filter((e) => e.id !== id) : list.map((e) => (e.id === id ? { id, ...Object.fromEntries(ENTRY_KEYS[kind].map((k) => [k, body[k]])) } : e));
      store({ [kind]: sorted(next) });
      await json(r, 200, state.current);
    });
  }

  return {
    ...server, writes,
    /** Another person signed in to this browser: the account the writes are checked against changes (409 `account_changed`) */
    signInAs: (id: number) => { signedInId = id; },
  };
};

type ApiExp = { start: string; end: string | null };
/** 015 FR-003 like the server: present first, then end newest first, then start newest first; ties keep their order. */
const canonicalExperiences = (list: ApiExp[]) =>
  list.map((e, i) => ({ e, i })).sort((a, b) => {
    if ((a.e.end === null) !== (b.e.end === null)) return a.e.end === null ? -1 : 1;
    if (a.e.end !== b.e.end) return a.e.end! < b.e.end! ? 1 : -1;
    if (a.e.start !== b.e.start) return a.e.start < b.e.start ? 1 : -1;
    return a.i - b.i;
  }).map((x) => x.e);

export const companyServer = (page: Page, initial: Record<string, unknown>) =>
  profileServer(page, COMPANY, initial, (b) => companyFrom(b));

export const mockCompanyCreate = {
  serverError: (page: Page, sink: Sink = [], times?: number) =>
    at(page, "POST", COMPANY, (r) => { sink.push(r.request().postDataJSON()); return err(r, 500, "server_error"); }, times),
};

/* ── 011: the visibility routes ─────────────────────────────────────────── */

export type VisibilityController = {
  /** Bodies of PUT /api/student/profile/visibility */
  puts: Record<string, unknown>[];
  /** Number of POST /api/student/profile/visibility/notice */
  notices: number;
  /** Answer both routes with a 500 while true */
  fail: boolean;
  /** Hold every answer back by this many ms */
  delayMs: number;
};

/** Both routes answer with the partial object of contracts/candidates-api.md. Register after mockStudentProfile. */
export async function mockVisibility(page: Page, init: Partial<VisibilityController> = {}): Promise<VisibilityController> {
  const ctl: VisibilityController = { puts: [], notices: 0, fail: false, delayMs: 0, ...init };
  await page.route(`**${STUDENT}/visibility`, async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    ctl.puts.push(route.request().postDataJSON());
    if (ctl.delayMs) await new Promise((resolve) => setTimeout(resolve, ctl.delayMs));
    if (ctl.fail) return err(route, 500, "server_error");
    const visible = (route.request().postDataJSON() as { visible: boolean }).visible;
    return json(route, 200, { visible_to_employers: visible, visibility_changed_at: "2026-12-07T10:00:00Z", visibility_notice: false });
  });
  await page.route(`**${STUDENT}/visibility/notice`, async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    ctl.notices += 1;
    if (ctl.delayMs) await new Promise((resolve) => setTimeout(resolve, ctl.delayMs));
    if (ctl.fail) return err(route, 500, "server_error");
    return json(route, 200, { visible_to_employers: true, visibility_changed_at: null, visibility_notice: false });
  });
  return ctl;
}
