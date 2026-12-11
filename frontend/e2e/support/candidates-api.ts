import type { Page, Route } from "@playwright/test";

/*
 * page.route mock for GET /api/company/vacancies/{id}/candidates — bodies follow
 * specs/011-candidate-matching/contracts/candidates-api.md, `match` is 010's object exactly as the backend sends it
 * (empty groups as `{have: [], lack: []}`, `status: "scored"`, `reason: null`). Everything is invented. Call before page.goto().
 */

export type ApiSplit = { have: string[]; lack: string[] };
export type ApiMatch = { status: "scored"; percent: number; field_match: boolean; required: ApiSplit | null; nice: ApiSplit | null; reason: null };
export type ApiRow = {
  profile_id: number; full_name: string; degree: string; major: string; university: string; study_year: number | null;
  graduated: boolean; city: string | null; match: ApiMatch;
};
export type ApiVacancyRef = { id: number; title: string; status: "draft" | "open" | "paused" | "closed"; closed_by: "employer" | "deadline" | null };
export type CandidatesBody = {
  state: "candidates" | "no_candidates" | "not_enough_data" | "not_open";
  vacancy: ApiVacancyRef; total: number | null; items: ApiRow[]; next_cursor: string | null;
};

export const VACANCY_ID = 12;
export const vacancyRef = (overrides: Partial<ApiVacancyRef> = {}): ApiVacancyRef =>
  ({ id: VACANCY_ID, title: "Junior Data Analyst", status: "open", closed_by: null, ...overrides });

const FIRST = ["Aru", "Dana", "Timur", "Madina", "Alikhan", "Zhanna", "Nursultan", "Aigerim", "Bekzat", "Saule"];
const LAST = ["Example", "Sample", "Testov", "Demo", "Fiction", "Mock"];
const MAJORS = ["Information Systems", "Computer Science", "Statistics", "Applied Mathematics"];

/** A candidate row; ids start at 1. Percent defaults to a falling scale (98, 96, …, never below 25). */
export function row(id: number, percent = Math.max(25, 100 - id * 2), overrides: Partial<ApiRow> = {}): ApiRow {
  return {
    profile_id: id,
    full_name: `${FIRST[id % FIRST.length]} ${LAST[id % LAST.length]} ${id}`,
    degree: "bachelor", major: MAJORS[id % MAJORS.length], university: "Example University",
    study_year: 1 + (id % 4), graduated: false, city: "almaty",
    match: {
      status: "scored", percent, field_match: true,
      required: { have: ["Python", "SQL", "Power BI"], lack: ["Airflow"] },
      nice: { have: ["Excel"], lack: [] },
      reason: null,
    },
    ...overrides,
  };
}

/** `count` rows ranked best first. */
export const ranked = (count: number, from = 1): ApiRow[] => Array.from({ length: count }, (_, i) => row(from + i));

/** 010's match for a vacancy with only Nice to have skills: the empty Required group comes as `{have: [], lack: []}`. */
export const optionalOnlyRow = (id: number, percent = 70): ApiRow =>
  row(id, percent, { match: { status: "scored", percent, field_match: true, required: { have: [], lack: [] }, nice: { have: ["SQL"], lack: ["Tableau"] }, reason: null } });

export const body = (items: ApiRow[], overrides: Partial<CandidatesBody> = {}): CandidatesBody => ({
  state: items.length > 0 ? "candidates" : "no_candidates", vacancy: vacancyRef(), total: items.length, items, next_cursor: null, ...overrides,
});
/** Open vacancy without skills / not open (items empty, no candidate data). */
export const notEnoughData = (): CandidatesBody => ({ state: "not_enough_data", vacancy: vacancyRef(), total: null, items: [], next_cursor: null });
export const notOpen = (status: ApiVacancyRef["status"], closedBy: ApiVacancyRef["closed_by"] = null): CandidatesBody =>
  ({ state: "not_open", vacancy: vacancyRef({ status, closed_by: closedBy }), total: null, items: [], next_cursor: null });

export type Answer = { status: number; body: unknown } | "network";
export type CandidatesController = {
  /** Every request seen: cursor and limit as sent */
  requests: { cursor: string | null; limit: number }[];
  /** Serves the ranked `rows` in pages of `limit` (cursor `after-<n>`), unless `script` is set */
  rows: ApiRow[];
  /** Total the default answer reports (defaults to rows.length) */
  total?: number;
  /** Overrides the default answer */
  script?: (cursor: string | null, limit: number) => Answer;
  /** Hold every answer back by this many ms */
  delayMs: number;
  /** Hold every answer until this promise resolves (order decided by the test, not by a timer) */
  hold?: Promise<void>;
  /** Answers sent (or dropped by the browser) so far */
  answered: number;
  vacancy: ApiVacancyRef;
};

const LIST = /\/api\/company\/vacancies\/\d+\/candidates(\?.*)?$/;
const json = (route: Route, status: number, payload: unknown) =>
  route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(payload) });

export async function mockCandidates(page: Page, init: Partial<CandidatesController> = {}): Promise<CandidatesController> {
  const ctl: CandidatesController = { requests: [], rows: [], delayMs: 0, answered: 0, vacancy: vacancyRef(), ...init };
  await page.route(LIST, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const url = new URL(route.request().url());
    const cursor = url.searchParams.get("cursor");
    const limit = Number(url.searchParams.get("limit") ?? 20);
    ctl.requests.push({ cursor, limit });
    if (ctl.delayMs) await new Promise((resolve) => setTimeout(resolve, ctl.delayMs));
    await ctl.hold;
    const answer: Answer = ctl.script ? ctl.script(cursor, limit) : defaultAnswer(ctl, cursor, limit);
    if (answer === "network") await route.abort("failed").catch(() => undefined);
    else await json(route, answer.status, answer.body).catch(() => undefined);
    ctl.answered += 1;
  });
  return ctl;
}

function defaultAnswer(ctl: CandidatesController, cursor: string | null, limit: number): Answer {
  const start = cursor ? Number(cursor.replace("after-", "")) : 0;
  const items = ctl.rows.slice(start, start + limit);
  const end = start + items.length;
  return {
    status: 200,
    body: body(items, { vacancy: ctl.vacancy, total: ctl.total ?? ctl.rows.length, next_cursor: end < ctl.rows.length ? `after-${end}` : null }),
  };
}

/* ── S2: GET …/candidates/{profile_id} and …/cv ─────────────────────────── */

export type ApiCandidate = {
  profile_id: number; vacancy: { id: number; title: string }; match: ApiMatch;
  full_name: string; university: string; degree: string; major: string; study_year: number | null; graduated: boolean;
  gpa: string | null; city: string | null; about: string | null; looking_for_fields: string[]; position_types: string[];
  projects: { title: string; description: string | null; url: string | null }[];
  experiences: { role: string; organisation: string; kind: string; start: string; end: string | null; description: string | null }[];
  languages: { language: string; level: string }[];
  skills: { name: string }[];
  email: string;
  contacts: { phone: string | null; whatsapp: string | null; telegram: string | null; linkedin_url: string | null; github_url: string | null; website_url: string | null };
  cv: { file_name: string; size_bytes: number; uploaded_at: string } | null;
};

/** A full candidate page (invented student, `.test` e-mail, 555-01xx phone). */
export const candidateFixture = (id = 341, overrides: Partial<ApiCandidate> = {}): ApiCandidate => ({
  profile_id: id,
  vacancy: { id: VACANCY_ID, title: "Junior Data Analyst" },
  match: { status: "scored", percent: 83, field_match: true, required: { have: ["Python", "SQL", "Power BI"], lack: ["Airflow"] }, nice: { have: ["Excel"], lack: [] }, reason: null },
  full_name: "Aru Example", university: "Example University", degree: "bachelor", major: "Information Systems", study_year: 3, graduated: false,
  gpa: "3.62", city: "almaty",
  about: "I like turning messy spreadsheets into something a team can act on.",
  looking_for_fields: ["data_analytics"], position_types: ["internship"],
  projects: [{ title: "Bike-share demand dashboard", description: "Weekly demand in Power BI.", url: "https://example.org/bikes" }],
  experiences: [],
  languages: [{ language: "English", level: "fluent" }],
  skills: [{ name: "Python" }, { name: "SQL" }, { name: "Power BI" }, { name: "Excel" }],
  email: "aru@example.test",
  contacts: { phone: "+7 700 555 01 23", whatsapp: null, telegram: "aru_example", linkedin_url: null, github_url: "https://github.com/example", website_url: null },
  cv: { file_name: "Aru_Example_CV.pdf", size_bytes: 182344, uploaded_at: "2026-12-01T09:12:00Z" },
  ...overrides,
});

export type CandidateController = {
  /** Page requests (profile ids) and CV requests (profile ids) seen */
  pages: string[];
  cvs: string[];
  /** Overrides the page answer */
  page?: (id: string) => Answer;
  /** Overrides the CV answer; default is the PDF */
  cv?: (id: string) => Answer | "pdf";
  delayMs: number;
  /** Hold only the CV answer back by this many ms */
  cvDelayMs?: number;
  /** Hold the CV answer (after `cvDelayMs`) / the card answer until this promise resolves */
  cvHold?: Promise<void>;
  hold?: Promise<void>;
  /** Card and CV answers sent (or dropped by the browser) so far */
  answered: number;
  cvAnswered: number;
  /** The file name the CV answer carries in Content-Disposition (default: the card's name) */
  cvName?: string;
};

export const NOT_AVAILABLE: Answer = { status: 404, body: { detail: { code: "candidate_not_available", message: "This candidate is not available." } } };
export const PDF = Buffer.from("%PDF-1.4\n% invented test file\n");

const DETAIL = /\/api\/company\/vacancies\/\d+\/candidates\/(\d+)(\/cv)?(\?.*)?$/;

export async function mockCandidate(page: Page, init: Partial<CandidateController> & { candidate?: ApiCandidate } = {}): Promise<CandidateController> {
  const { candidate, ...rest } = init;
  const ctl: CandidateController = { pages: [], cvs: [], delayMs: 0, answered: 0, cvAnswered: 0, ...rest };
  await page.route(DETAIL, async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    const m = DETAIL.exec(route.request().url())!;
    const id = m[1];
    if (ctl.delayMs) await new Promise((resolve) => setTimeout(resolve, ctl.delayMs));
    if (m[2]) {
      ctl.cvs.push(id);
      const a = ctl.cv ? ctl.cv(id) : "pdf";
      if (a === "network") return route.abort("failed").catch(() => undefined);
      if (a !== "pdf") return json(route, a.status, a.body).catch(() => undefined);
      if (ctl.cvDelayMs) await new Promise((resolve) => setTimeout(resolve, ctl.cvDelayMs));
      await ctl.cvHold;
      const name = ctl.cvName ?? (candidate ?? candidateFixture(Number(id))).cv?.file_name ?? "cv.pdf";
      await route.fulfill({
        status: 200, body: PDF,
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}`, "Cache-Control": "no-store" },
      }).catch(() => undefined);
      ctl.cvAnswered += 1;
      return;
    }
    ctl.pages.push(id);
    await ctl.hold;
    const a: Answer = ctl.page ? ctl.page(id) : { status: 200, body: candidate ?? candidateFixture(Number(id)) };
    if (a === "network") await route.abort("failed").catch(() => undefined);
    else await json(route, a.status, a.body).catch(() => undefined);
    ctl.answered += 1;
  });
  return ctl;
}
