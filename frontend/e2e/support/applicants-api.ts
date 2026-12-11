import type { Page, Route } from "@playwright/test";

/*
 * page.route mocks for the employer side of specs/012-applications/contracts/applications-api.md:
 * GET …/applicants/summary, GET …/applicants?stage=&cursor=&limit=, GET …/applicants/{id}, GET …/{id}/cv, PUT …/{id}/stage.
 * Everything is invented. Errors use {"detail": {code, message}}; 422 is FastAPI's list. Call before page.goto().
 */

export const VACANCY_ID = 12;
export const STAGE_LIST = ["new", "shortlisted", "interview", "offer", "hired", "rejected", "withdrawn"] as const;
export type StageName = (typeof STAGE_LIST)[number];

export type Rec = {
  id: number; version: number; stage: StageName; full_name: string; applied_at: string; stage_changed_at: string; withdrawn_at: string | null;
  match: null | { status: "scored"; percent: number; field_match: boolean; required: { have: string[]; lack: string[] } | null; nice: { have: string[]; lack: string[] } | null; reason: null };
  note: string | null; interview: { at: string; location: string; note: string | null } | null;
  /** 015: work experience in canonical order; none by default */
  experiences?: { role: string; organisation: string; kind: string; start: string; end: string | null; description: string | null }[];
};

const MATCH = { status: "scored" as const, percent: 83, field_match: true, required: { have: ["Python", "SQL"], lack: ["Airflow"] }, nice: { have: ["Excel"], lack: [] }, reason: null };

/** One applicant record; ids order = applied order (higher id = newer). */
export const rec = (id: number, stage: StageName = "new", over: Partial<Rec> = {}): Rec => ({
  id, version: 2, stage, full_name: `Student ${String(id).padStart(2, "0")} Example`,
  applied_at: new Date(Date.parse("2026-12-01T09:00:00Z") + id * 3_600_000).toISOString(), stage_changed_at: "2026-12-07T09:00:00Z",
  withdrawn_at: stage === "withdrawn" ? "2026-12-06T09:00:00Z" : null, match: MATCH, note: "I can start in January.",
  interview: stage === "interview" ? { at: "2026-12-20T10:00:00Z", location: "https://meet.example.test/abc", note: "Bring a project." } : null,
  ...over,
});

const detailOf = (r: Rec) =>
  r.stage === "withdrawn"
    ? { id: r.id, stage: "withdrawn", full_name: r.full_name, applied_at: r.applied_at, withdrawn_at: r.withdrawn_at }
    : {
        id: r.id, version: r.version, stage: r.stage, full_name: r.full_name, university: "Example University", degree: "bachelor", major: "Information Systems",
        study_year: 3, graduated: false, city: "almaty", applied_at: r.applied_at, stage_changed_at: r.stage_changed_at, match: r.match,
        profile_id: 300 + r.id, vacancy: { id: VACANCY_ID, title: "Junior Data Analyst" }, gpa: "3.62", about: "I like tidy data.",
        looking_for_fields: ["data_analytics"], position_types: ["internship"],
        projects: [{ title: "Bike-share dashboard", description: "Weekly demand.", url: null }], experiences: r.experiences ?? [], languages: [{ language: "English", level: "fluent" }],
        skills: [{ name: "Python" }, { name: "SQL" }], email: `student${r.id}@example.test`,
        contacts: { phone: null, whatsapp: null, telegram: "student_example", linkedin_url: null, github_url: null, website_url: null },
        note: r.note, interview: r.interview, cv: { file_name: `Student_${r.id}_CV.pdf`, size_bytes: 182344, copied_at: r.applied_at },
      };

const itemOf = (r: Rec) =>
  r.stage === "withdrawn"
    ? { id: r.id, stage: "withdrawn", full_name: r.full_name, applied_at: r.applied_at, withdrawn_at: r.withdrawn_at }
    : {
        id: r.id, version: r.version, stage: r.stage, full_name: r.full_name, university: "Example University", degree: "bachelor", major: "Information Systems",
        study_year: 3, graduated: false, city: "almaty", applied_at: r.applied_at, stage_changed_at: r.stage_changed_at,
        interview_at: r.stage === "interview" ? (r.interview?.at ?? null) : null, match: r.match,
      };

export type Refusal = "stale" | "past" | "gone" | "withdrawn" | "network" | "server" | "other-422";
export type Put = { id: number; body: { version: number; stage: string; interview?: { at: string; location: string; note: string | null } } };

export type ApplicantsServer = {
  rows: Rec[];
  /** every GET …/applicants?… as sent */
  lists: { stage: string | null; cursor: string | null; limit: number }[];
  puts: Put[];
  gets: number[];
  cvs: number[];
  summaryGets: number;
  /** fail the list / summary while set */
  failList: "server" | "network" | null;
  failSummary: "server" | null;
  /** the next list GETs with this cursor fail (Show more error) */
  failCursor: boolean;
  /** the next PUTs are refused like this (consumed in order) */
  refuse: Refusal[];
  /** hold PUT answers / CV answers until released */
  putGate: Promise<void> | null;
  cvGate: Promise<void> | null;
  /** answer the detail GET with this instead (one time) */
  detailOnce: ((id: number) => { status: number; body: unknown } | null)[];
  detailDelayMs: number;
};

const json = (route: Route, status: number, body: unknown) =>
  route.fulfill({ status, contentType: "application/json", headers: { "cache-control": "no-store" }, body: JSON.stringify(body) });
const err = (route: Route, status: number, code: string) => json(route, status, { detail: { code, message: `mock ${code}` } });
const PDF = Buffer.from("%PDF-1.4\n% invented\n", "latin1");

export async function mockApplicantsServer(page: Page, rows: Rec[]): Promise<ApplicantsServer> {
  const s: ApplicantsServer = {
    rows, lists: [], puts: [], gets: [], cvs: [], summaryGets: 0, failList: null, failSummary: null, failCursor: false, refuse: [], putGate: null, cvGate: null,
    detailOnce: [], detailDelayMs: 0,
  };
  const base = `/api/company/vacancies/${VACANCY_ID}/applicants`;
  await page.route(new RegExp(`${base}/summary(\\?.*)?$`), async (route) => {
    s.summaryGets += 1;
    if (s.failSummary) return err(route, 500, "server_error");
    const counts = Object.fromEntries(STAGE_LIST.map((st) => [st, s.rows.filter((r) => r.stage === st).length]));
    return json(route, 200, { counts, total: s.rows.length });
  });
  await page.route(new RegExp(`${base}(\\?.*)?$`), async (route) => {
    const url = new URL(route.request().url());
    const cursor = url.searchParams.get("cursor");
    const limit = Number(url.searchParams.get("limit") ?? 20);
    s.lists.push({ stage: url.searchParams.get("stage"), cursor, limit });
    if (s.failList === "network") return route.abort("failed");
    if (s.failList === "server" || (s.failCursor && cursor)) return err(route, 500, "server_error");
    const stage = url.searchParams.get("stage") ?? "new";
    const all = s.rows.filter((r) => r.stage === stage).sort((a, b) => b.id - a.id);
    const start = cursor ? Number(cursor.replace("after-", "")) : 0;
    const items = all.slice(start, start + limit);
    const end = start + items.length;
    return json(route, 200, { items: items.map(itemOf), next_cursor: end < all.length ? `after-${end}` : null });
  });
  await page.route(new RegExp(`${base}/(\\d+)(/cv|/stage)?(\\?.*)?$`), async (route) => {
    const m = new RegExp(`${base}/(\\d+)(/cv|/stage)?`).exec(route.request().url())!;
    const id = Number(m[1]);
    const r = s.rows.find((x) => x.id === id);
    const method = route.request().method();
    if (m[2] === "/cv") {
      s.cvs.push(id);
      if (s.cvGate) await s.cvGate;
      if (!r || r.stage === "withdrawn") return err(route, 404, "applicant_not_available");
      return route.fulfill({
        status: 200, body: PDF,
        headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename*=UTF-8''Student_${id}_CV.pdf`, "Cache-Control": "no-store" },
      }).catch(() => undefined);
    }
    if (m[2] === "/stage" && method === "PUT") {
      const body = route.request().postDataJSON() as Put["body"];
      s.puts.push({ id, body });
      if (s.putGate) await s.putGate;
      if (!r) return err(route, 404, "applicant_not_available");
      const refusal = s.refuse.shift();
      if (refusal === "network") return route.abort("failed").catch(() => undefined);
      if (refusal === "server") return err(route, 500, "server_error");
      if (refusal === "stale") return err(route, 409, "application_changed");
      if (refusal === "gone") return err(route, 404, "applicant_not_available");
      if (refusal === "past") return json(route, 422, { detail: [{ loc: ["body", "interview", "at"], msg: "Choose an interview time in the future.", type: "value_error" }] });
      if (refusal === "other-422") return json(route, 422, { detail: [{ loc: ["body", "interview"], msg: "Interview details are required.", type: "value_error" }] });
      // the real PUT for a withdrawn application answers 409 application_changed (contract: withdrawn is checked before the version)
      if (refusal === "withdrawn") { r.stage = "withdrawn"; r.withdrawn_at = "2026-12-08T09:00:00Z"; return err(route, 409, "application_changed"); }
      if (r.stage === "withdrawn") return err(route, 409, "application_changed");
      if (body.version !== r.version) return err(route, 409, "application_changed");
      // no-op (same stage, same interview): 200, nothing written, the version stays
      const same = body.stage === r.stage && (body.stage !== "interview"
        || (Date.parse(body.interview!.at) === Date.parse(r.interview?.at ?? "") && body.interview!.location === r.interview?.location && (body.interview!.note ?? null) === (r.interview?.note ?? null)));
      if (same) return json(route, 200, detailOf(r));
      r.stage = body.stage as StageName;
      r.version += 1;
      r.stage_changed_at = "2026-12-08T10:00:00Z";
      r.interview = body.stage === "interview" ? { at: body.interview!.at, location: body.interview!.location, note: body.interview!.note } : r.interview;
      return json(route, 200, detailOf(r));
    }
    s.gets.push(id);
    if (s.detailDelayMs) await new Promise((resolve) => setTimeout(resolve, s.detailDelayMs));
    const once = s.detailOnce.shift()?.(id);
    if (once) return json(route, once.status, once.body);
    return r ? json(route, 200, detailOf(r)) : err(route, 404, "applicant_not_available");
  });
  return s;
}
