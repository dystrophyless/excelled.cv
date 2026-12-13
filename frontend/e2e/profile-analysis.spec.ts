import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { mockSignIn, mockSignOut, signedInAs, signedOut } from "./support/auth-api";
import {
  ACCOUNT_ID, MADE_AT, ORIGINAL_S1, ORIGINAL_S2, QUESTIONS, REFINEMENTS_RESET, RESETS_AT, analysisFixture, analysisServer, manyStepsFixture, step as apiStep,
  type ApiAnalysisState, type ApiTemplatePart,
} from "./support/profile-analysis-api";
import { mockProfileCatalog, newStudent, studentProfileFixture, studentServer } from "./support/profiles-api";
import { skillsServer, type ApiSkillsState } from "./support/skills-api";

/*
 * Feature 008-profile-analysis, US1 (get feedback on the profile): S1 the entry on My profile, S2 the analysis page
 * /app/profile/analysis, and the round trip through the section pages of editing (016) and Skills (ui-spec § 2; research R10–R14).
 * The API is mocked with page.route (support/profile-analysis-api.ts); contract: specs/008-profile-analysis/contracts/.
 * Runs on desktop and mobile. The real AI service is never called.
 */

const EMAIL = "maya@sdu.edu.kz";
const ANALYSIS = "/app/profile/analysis";
const MADE_MS = Date.parse(MADE_AT);

const toast = (page: Page) => page.getByTestId("toast");
const overview = (page: Page) => page.getByTestId("analysis-overview");
const send = (page: Page) => page.getByTestId("analysis-send").getByRole("button");
const tray = (page: Page) => page.getByRole("heading", { level: 2, name: "AI feedback on your profile" });
const step = (page: Page, id: string) => page.locator(`#step-${id}`);
const entry = (page: Page) => page.getByTestId("analysis-entry").locator("button, a").first();

const req = (page: Page, key: "skills" | "project") => page.locator(`[data-testid="analysis-requirement"][data-requirement="${key}"]`);

const FIVE_SKILLS = ["Python", "SQL", "Git", "FastAPI", "PostgreSQL"];

type Options = { skills?: Partial<ApiSkillsState>; path?: string | null; profile?: Record<string, unknown> };

/** A signed-in student with a profile, the analysis server in the given state, and (optionally) the skills server. */
async function open(page: Page, initial: Partial<ApiAnalysisState> = {}, { skills, path = ANALYSIS, profile: profileOver }: Options = {}) {
  await signedInAs(page, "student", EMAIL);
  const profile = await studentServer(page, studentProfileFixture(profileOver));
  await mockProfileCatalog.ok(page);
  const server = await analysisServer(page, initial);
  const skillsApi = skills ? await skillsServer(page, skills) : undefined;
  if (path !== null) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1, name: "Profile analysis" })).toBeVisible();
    await expect(overview(page).or(page.getByTestId("analysis-load-error")).or(page.getByTestId("analysis-session-ended"))).toBeVisible();
  }
  return { server, profile, skills: skillsApi };
}

/** Two animation frames: the state read has been rendered. */
const rendered = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

/** My profile with the analysis state read (the entry decides its target from it). */
async function openProfile(page: Page) {
  const read = page.waitForResponse((r) => r.url().includes("/api/student/profile-analysis") && r.request().method() === "GET");
  await page.goto("/app/profile");
  await read;
  await expect(entry(page)).toBeVisible();
  await rendered(page);
}

async function tabTo(page: Page, target: Locator, max = 80) {
  for (let i = 0; i < max; i++) {
    if (await target.evaluate((el) => el === document.activeElement)) return;
    await page.keyboard.press("Tab");
  }
  throw new Error("not reachable with the keyboard");
}

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

const running = (over: Partial<NonNullable<ApiAnalysisState["run"]["running"]>> = {}) => ({ id: "run-1", started_at: "2026-12-02T09:19:55Z", sent_at: null, ...over });
const run = (over: Partial<ApiAnalysisState["run"]> = {}): ApiAnalysisState["run"] => ({ available: true, running: null, last: null, remaining: 5, resets_at: null, ...over });
const withAnalysis = (over: Partial<ApiAnalysisState> = {}): Partial<ApiAnalysisState> => ({ analysis: analysisFixture(), has_saved: true, ...over });

/** Editing the first project of the Projects list: retitle it and Save (a stored change). */
const changeFirstProject = async (page: Page) => {
  await page.getByTestId("entry-tile").first().getByRole("link").click();
  await page.getByLabel("Title").fill("Campus timetable bot 2");
  await page.getByTestId("form-save").click();
};
const PROJECT_PAGE = /\/app\/profile\/edit\/projects\?back=/;

/* ── S1 → S2: the first analysis starts by itself ─────────────────────────────────────────────────────── */

test.describe("the first analysis from My profile", () => {
  test("entry → auto-start → running (both phases) → result; the URL loses start; one POST", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const { server } = await open(page, {}, { path: null });
    await openProfile(page);
    await expect(page.getByTestId("analysis-entry")).not.toHaveAttribute("data-changed", /.*/);
    await entry(page).click();

    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "preparing");
    await expect(page.getByTestId("analysis-said")).toHaveText("Analyzing your profile.");
    await expect(overview(page)).toHaveAttribute("aria-busy", "true");
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: null, auto: true }]);

    server.markSent();
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "writing", { timeout: 6000 });
    await expectNoA11yViolations(page);

    server.finish("done");
    await expect(page.getByTestId("analysis-readout")).toBeVisible({ timeout: 6000 });
    await expect(overview(page)).toHaveAttribute("data-mode", "current");
    await expect(page.getByTestId("analysis-said")).toHaveText("Analysis ready.");
    await expect(tray(page)).toBeFocused();
    await expect(send(page)).toHaveCount(0);
    await expect(page.getByTestId("analysis-start")).toContainText("Add a result to your air quality dashboard");
    await expect(page.getByTestId("analysis-strengths")).toBeVisible();
    await expectNoA11yViolations(page);
    await expectNoHorizontalScroll(page);
    expect(server.posts).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test("a reload while it runs continues the run; no second POST", async ({ page }) => {
    const { server } = await open(page, {}, { path: null });
    await openProfile(page);
    await entry(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    await page.reload();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    server.finish("done");
    await expect(page.getByTestId("analysis-readout")).toBeVisible({ timeout: 6000 });
    expect(server.posts).toHaveLength(1);
  });

  test("a copied ?start=1 without the entry's router state does not send", async ({ page }) => {
    const { server } = await open(page, {}, { path: `${ANALYSIS}?start=1` });
    await expect(overview(page)).toHaveAttribute("data-mode", "intro");
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-intro")).toHaveText("Get feedback for Backend and Data Engineering");
    await expect(send(page)).toHaveText("Analyze profile");
    await page.waitForTimeout(400);
    expect(server.posts).toHaveLength(0);
  });

  test("without ?start=1 the ready state waits for Analyze profile; a click sends once with expected_made_at null", async ({ page }) => {
    const { server } = await open(page);
    await expect(send(page)).toHaveText("Analyze profile");
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: null, auto: false }]);
  });

  test("the entry with a stored analysis goes to the page without ?start=1, and nothing is sent", async ({ page }) => {
    const { server } = await open(page, withAnalysis(), { path: null });
    await openProfile(page);
    await entry(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    expect(server.posts).toHaveLength(0);
  });

  test("no start when the first run cannot start (limit, no key, incomplete): the page explains", async ({ page }) => {
    const { server } = await open(page, { run: run({ remaining: 0, resets_at: RESETS_AT }) }, { path: null });
    await openProfile(page);
    await entry(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-limit")).toContainText("You can analyze again 3 Dec at 09:40.");
    expect(server.posts).toHaveLength(0);
  });

  test("an analysis load error leaves My profile usable", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await studentServer(page, studentProfileFixture());
    await mockProfileCatalog.ok(page);
    await page.route(/\/api\/student\/profile-analysis(\?.*)?$/, (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "x" } }) }));
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await expect(entry(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit name and city" })).toBeVisible(); // no general "Edit profile": each section has its own Edit
  });
});

/* ── S2: running, and what the tray says ────────────────────────────────────────────────────────────── */

test.describe("a run that is already active", () => {
  test("mounting during the preparing phase, then writing; the usual-time line", async ({ page }) => {
    const { server } = await open(page, { run: run({ running: running() }) });
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "preparing");
    await expect(page.getByTestId("analysis-running-note")).toHaveText("This usually takes 1 to 2 minutes. You can leave this page.");
    await expect(page.getByTestId("analysis-running")).not.toContainText("Taking longer than usual");
    server.markSent();
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "writing", { timeout: 6000 });
    await expectNoA11yViolations(page);
  });

  test("after 120 s the page says it takes longer and that the student may leave", async ({ page }) => {
    // started 130 s before the server's clock (09:20:00)
    await open(page, { run: run({ running: running({ started_at: "2026-12-02T09:17:50Z", sent_at: "2026-12-02T09:17:52Z" }) }) });
    await expect(page.getByTestId("analysis-running")).toContainText("Taking longer than usual. You can leave this page.");
  });

  test("between 15 s and 120 s the usual-time line stays", async ({ page }) => {
    await open(page, { run: run({ running: running({ started_at: "2026-12-02T09:18:20Z", sent_at: "2026-12-02T09:18:22Z" }) }) });
    await expect(page.getByTestId("analysis-running-note")).toHaveText("This usually takes 1 to 2 minutes. You can leave this page.");
  });

  test("polling continues while the page is open and the result replaces the loader", async ({ page }) => {
    const { server } = await open(page, { run: run({ running: running() }) });
    const reads = server.gets.length;
    server.finish("done");
    await expect(page.getByTestId("analysis-readout")).toBeVisible({ timeout: 6000 });
    expect(server.gets.length).toBeGreaterThan(reads);
    await expect(page.getByTestId("analysis-said")).toHaveText("Analysis ready.");
  });

  test("a run over an out-of-date result: Update analysis sends expected_made_at; the old result stays under 'Updating'", async ({ page }) => {
    const { server } = await open(page, { analysis: analysisFixture({ out_of_date: true }), has_saved: true });
    await expect(page.getByTestId("analysis-out-of-date")).toHaveText("Out of date");
    await expect(send(page)).toHaveText("Update analysis");
    await send(page).click();
    await expect(page.getByTestId("analysis-said")).toHaveText("Updating your analysis.");
    await expect(overview(page)).toHaveAttribute("data-mode", "running");
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, auto: false }]);
    server.finish("done");
    await expect(page.getByTestId("analysis-said")).toHaveText("Analysis updated.", { timeout: 6000 });
    await expect(overview(page)).toHaveAttribute("data-mode", "current");
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
  });
});

test.describe("what the tray says (research R14)", () => {
  test("done: no message and no button", async ({ page }) => {
    await open(page, withAnalysis());
    await expect(overview(page)).toHaveAttribute("data-mode", "current");
    await expect(page.getByTestId("analysis-failed")).toHaveCount(0);
    await expect(send(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("failed first run: the error and Try again; it never retries by itself", async ({ page }) => {
    const { server } = await open(page, { run: run({ last: { id: "r1", outcome: "failed", finished_at: "2026-12-02T09:10:00Z" } }) });
    await expect(page.getByTestId("analysis-failed")).toContainText("Analysis failed.");
    await expect(send(page)).toHaveText("Try again");
    await page.waitForTimeout(400);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: null, auto: false }]);
  });

  test("a failed update keeps the old result and offers Try again", async ({ page }) => {
    await open(page, {
      analysis: analysisFixture({ out_of_date: true }), has_saved: true,
      run: run({ last: { id: "r2", outcome: "failed", finished_at: "2026-12-02T09:15:00Z" } }),
    });
    await expect(page.getByTestId("analysis-failed")).toContainText("Update failed.");
    await expect(send(page)).toHaveText("Try again");
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
  });

  test("busy: a neutral line and Try again", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("busy");
    await send(page).click();
    await expect(page.getByTestId("analysis-busy")).toContainText("Too many analyses are running. Try again in a minute.");
    await expect(send(page)).toHaveText("Try again");
    await expectNoA11yViolations(page);
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    await expect(page.getByTestId("analysis-busy")).toHaveCount(0);
  });

  test("a failed run, Try again, then a busy refusal: the busy line (this tab's newest event) is shown", async ({ page }) => {
    const { server } = await open(page, { run: run({ last: { id: "r1", outcome: "failed", finished_at: "2026-12-02T09:10:00Z" } }) });
    await expect(page.getByTestId("analysis-failed")).toBeVisible();
    server.failStart("busy");
    await send(page).click();
    await expect(page.getByTestId("analysis-busy")).toContainText("Too many analyses are running. Try again in a minute.");
    await expect(page.getByTestId("analysis-failed")).toHaveCount(0);
    await expect(send(page)).toHaveText("Try again");
  });

  test("unavailable without a key: the message and no action", async ({ page }) => {
    const { server } = await open(page, { run: run({ available: false }) });
    await expect(page.getByTestId("analysis-unavailable")).toContainText("Analysis isn't available right now.");
    await expect(send(page)).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("a 503 analysis_unavailable on the click shows the same message", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("unavailable");
    await send(page).click();
    await expect(page.getByTestId("analysis-unavailable")).toBeVisible();
    await expect(send(page)).toHaveCount(0);
  });

  test("unavailable after a provider refusal: the message and Try again; a recovered provider works", async ({ page }) => {
    const { server } = await open(page, { run: run({ last: { id: "r3", outcome: "unavailable", finished_at: "2026-12-02T09:10:00Z" } }) });
    await expect(page.getByTestId("analysis-unavailable")).toContainText("Analysis isn't available right now.");
    await expect(send(page)).toHaveText("Try again");
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    expect(server.posts).toHaveLength(1);
  });

  test("limit: the reset time and no button", async ({ page }) => {
    await open(page, { run: run({ remaining: 0, resets_at: RESETS_AT }) });
    await expect(page.getByTestId("analysis-limit")).toHaveText("You can analyze again 3 Dec at 09:40.");
    await expect(send(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("limit after a failed fifth run: the reset time wins over the failure", async ({ page }) => {
    await open(page, { run: run({ remaining: 0, resets_at: RESETS_AT, last: { id: "r5", outcome: "failed", finished_at: "2026-12-02T09:10:00Z" } }) });
    await expect(page.getByTestId("analysis-limit")).toContainText("3 Dec at 09:40");
    await expect(page.getByTestId("analysis-failed")).toHaveCount(0);
    await expect(send(page)).toHaveCount(0);
  });

  test("429 on the click adopts the state and shows the reset time", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("limit");
    await send(page).click();
    await expect(page.getByTestId("analysis-limit")).toContainText("You can analyze again 3 Dec at 09:40.");
    await expect(send(page)).toHaveCount(0);
  });

  test("409 analysis_running: the page adopts the run and polls", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("running");
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    server.finish("done");
    await expect(page.getByTestId("analysis-readout")).toBeVisible({ timeout: 6000 });
  });

  test("a lost POST response is reconciled by GET and never retried", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("lose-answer");
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    await page.waitForTimeout(1800);
    expect(server.posts).toHaveLength(1);
  });

  test("a stale tab: 409 analysis_changed adopts the new analysis and does not run", async ({ page }) => {
    const { server } = await open(page);
    server.elsewhere({ ...withAnalysis() });
    await send(page).click();
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expect(send(page)).toHaveCount(0);
    expect(server.posts).toHaveLength(1);
    expect(server.state.run.running).toBeNull();
  });
});

/* ── load, session and account ──────────────────────────────────────────────────────────────────────── */

test.describe("loading, errors and the account", () => {
  test("loading shows the skeleton, never a spinner page", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await studentServer(page, studentProfileFixture());
    await mockProfileCatalog.ok(page);
    await analysisServer(page);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/api\/student\/profile-analysis(\?.*)?$/, async (route) => {
      if (route.request().method() === "GET") await gate;
      return route.fallback();
    });
    await page.goto(ANALYSIS);
    await expect(page.getByTestId("analysis-loading")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Profile analysis" })).toBeVisible();
    release();
    await expect(overview(page)).toBeVisible();
    await expect(page.getByTestId("analysis-loading")).toHaveCount(0);
  });

  test("load error: Try again reads the state again", async ({ page }) => {
    const { server } = await open(page, {}, { path: null });
    server.failGet("server", "server"); // the query retries once
    await page.goto(ANALYSIS);
    await expect(page.getByTestId("analysis-load-error")).toContainText("Couldn't load your profile analysis");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(overview(page)).toBeVisible();
  });

  test("session ended: the page says so and offers Sign in", async ({ page }) => {
    const { server } = await open(page, {}, { path: null });
    server.failGet("unauthorized");
    await page.goto(ANALYSIS);
    await expect(page.getByTestId("analysis-session-ended")).toContainText("Your session ended");
    await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(overview(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("the session ends during a run: content is hidden and polling stops", async ({ page }) => {
    const { server } = await open(page, { run: run({ running: running() }) });
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    server.failGet("unauthorized");
    await expect(page.getByTestId("analysis-session-ended")).toBeVisible({ timeout: 6000 });
    await expect(page.getByTestId("analysis-running")).toHaveCount(0);
    const reads = server.gets.length;
    await page.waitForTimeout(3300);
    expect(server.gets.length).toBe(reads);
  });

  test("a State of another account is dropped: nothing of it is shown", async ({ page }) => {
    await open(page, { account_id: 99, ...withAnalysis() });
    await expect(page.getByTestId("analysis-load-error")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("A Telegram bot with about 900 users");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
  });
});

/* ── revision 18: up to 10 steps, five show ──────────────────────────────────────────────────────────── */

test.describe("many steps (revision 18)", () => {
  const more = (page: Page) => page.getByTestId("analysis-show-more");

  test("8 steps: five show, 'Show 3 more' reveals the rest in place, 'Show fewer' folds them and keeps focus", async ({ page }) => {
    await open(page, withAnalysis({ analysis: manyStepsFixture(8) }));
    await expect(page.getByTestId("analysis-step")).toHaveCount(5);
    await expect(page.getByTestId("analysis-start").getByTestId("analysis-step")).toHaveCount(1);
    await expect(more(page)).toHaveText("Show 3 more");
    await expect(more(page)).toHaveAttribute("aria-expanded", "false");
    await expectNoA11yViolations(page);

    await more(page).click();
    await expect(page.getByTestId("analysis-step")).toHaveCount(8);
    await expect(page.getByTestId("analysis-steps").getByTestId("analysis-step")).toHaveCount(7);
    await expect(more(page)).toHaveText("Show fewer");
    await expect(more(page)).toHaveAttribute("aria-expanded", "true");
    await expectNoA11yViolations(page);

    await more(page).click();
    await expect(page.getByTestId("analysis-step")).toHaveCount(5);
    await expect(more(page)).toHaveText("Show 3 more");
    await expect(more(page)).toBeFocused();
  });

  test("five or fewer steps: no button", async ({ page }) => {
    await open(page, withAnalysis({ analysis: manyStepsFixture(5) }));
    await expect(page.getByTestId("analysis-step")).toHaveCount(5);
    await expect(more(page)).toHaveCount(0);
  });

  test("hidden steps do not count toward five; 10 steps and 10 hidden ids are accepted", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: manyStepsFixture(10, { hidden: ["s2", "s3"] }) }));
    // 8 visible: five show, three wait
    await expect(page.getByTestId("analysis-hidden")).toContainText("2 hidden");
    await expect(page.getByTestId("analysis-step")).toHaveCount(5);
    await expect(more(page)).toHaveText("Show 3 more");

    await more(page).click();
    await page.getByRole("button", { name: "Hide suggestion: Skill 10 isn't listed in your skills" }).click();
    await expect.poll(() => server.puts.length).toBe(1);
    expect(server.puts[0].ids).toEqual(["s2", "s3", "s10"]);
    await expect(page.getByTestId("analysis-hidden")).toContainText("3 hidden");
    await expect(page.getByTestId("analysis-step")).toHaveCount(7);
    await expect(more(page)).toHaveText("Show fewer");

    await more(page).click();
    await expect(page.getByTestId("analysis-step")).toHaveCount(5);
    await expect(more(page)).toHaveText("Show 2 more");
  });
});

/* ── hide, undo, show again ─────────────────────────────────────────────────────────────────────────── */

test.describe("hiding steps", () => {
  const FIRST = "Add a result to your air quality dashboard";

  test("Hide: toast with Undo, '1 hidden', the next step takes its place; Undo restores it", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await expect(page.getByTestId("analysis-step")).toHaveCount(4);
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(toast(page)).toContainText("Suggestion hidden");
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await expect(page.getByTestId("analysis-step")).toHaveCount(3);
    await expect(page.getByTestId("analysis-start")).not.toContainText(FIRST);
    await expect.poll(() => server.puts.length).toBe(1);
    expect(server.puts[0]).toEqual({ account_id: ACCOUNT_ID, made_at: MADE_AT, ids: ["s1"] });
    await expectNoA11yViolations(page);

    await toast(page).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
    await expect(page.getByTestId("analysis-step")).toHaveCount(4);
    await expect.poll(() => server.puts.length).toBe(2);
    expect(server.puts[1].ids).toEqual([]);
  });

  test("hiding survives a reload; Show again brings every step back", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ hidden: ["s2", "s4"] }) }));
    await expect(page.getByTestId("analysis-hidden")).toContainText("2 hidden");
    await page.reload();
    await expect(page.getByTestId("analysis-hidden")).toContainText("2 hidden");
    await page.getByRole("button", { name: "Show again" }).click();
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
    await expect(page.getByTestId("analysis-step")).toHaveCount(4);
    await expect.poll(() => server.puts.length).toBe(1);
    expect(server.puts[0].ids).toEqual([]);
    await page.reload();
    await expect(page.getByTestId("analysis-step")).toHaveCount(4);
  });

  test("rapid hide, hide, undo: writes are serialized and the last local set wins", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    const release = server.hold();
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await page.getByRole("button", { name: "Hide suggestion: Say in About what you build with" }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("2 hidden");
    await toast(page).first().getByRole("button", { name: "Undo" }).click(); // the newest toast: undo the second hide
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    release();
    await expect.poll(() => server.state.analysis?.hidden).toEqual(["s1"]);
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    expect(server.puts.at(-1)?.ids).toEqual(["s1"]);
    // no PUT ran at the same time as another: each carried the full set
    for (const put of server.puts) expect(put.made_at).toBe(MADE_AT);
  });

  test("a polled snapshot during a pending hide does not undo it", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ run: run({ running: running() }) }));
    const release = server.hold();
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await page.waitForTimeout(3300); // two polls answer with hidden = []
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    release();
    await expect.poll(() => server.state.analysis?.hidden).toEqual(["s1"]);
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
  });

  test("a failed write rolls back to the server's state with a toast", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.failHidden("server");
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0, { timeout: 6000 });
    await expect(page.getByTestId("analysis-step")).toHaveCount(4);
    await expect(toast(page).filter({ hasText: "Couldn't save that change" })).toBeVisible();
  });

  test("409 analysis_changed adopts the other analysis (nothing hidden there)", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.failHidden("changed");
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(page.getByTestId("analysis-step")).toHaveCount(4, { timeout: 6000 });
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
  });

  test("Undo belongs to its analysis: after a new analysis it does nothing", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await page.getByRole("button", { name: `Hide suggestion: ${FIRST}` }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await expect.poll(() => server.puts.length).toBe(1);
    // another tab ran a new analysis
    server.elsewhere({ run: run({ running: running() }) });
    await page.evaluate(() => window.dispatchEvent(new Event("focus"))); // back on the tab: the state is read again, the poll starts
    await expect(page.getByTestId("analysis-running")).toHaveCount(0); // the old result stays beneath the loader
    await expect(overview(page)).toHaveAttribute("data-mode", "running");
    server.finish("done");
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0, { timeout: 6000 });
    await expect(toast(page).getByRole("button", { name: "Undo" })).toHaveCount(0);
    expect(server.puts).toHaveLength(1);
  });
});

/* ── steps lead to their target and back (research R12) ─────────────────────────────────────────────── */

test.describe("the round trip", () => {
  test("Review Docker in Skills → Save → back at the step with 'added'; suggestions kept", async ({ page }) => {
    const { server, skills } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS, suggestions: ["Redis", "Pandas"] } });
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();

    await expect(page).toHaveURL(/\/app\/profile\/skills\?add=Docker&back=/);
    const back = new URL(page.url()).searchParams.get("back")!;
    expect(back).toBe(`${ANALYSIS}?step=s3&made=${MADE_MS}`);
    await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
    await expect(page.getByTestId("skills-list")).toContainText("Docker");
    await expect(page.getByTestId("skills-bar")).toBeVisible(); // not saved yet
    await expect(page.getByRole("button", { name: "Add Redis", exact: true })).toBeVisible(); // suggestions kept
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(toast(page).filter({ hasText: /^Saved$/ })).toHaveCount(1);
    await expect(step(page, "s3")).toHaveAttribute("data-state", "added");
    await expect(step(page, "s3")).toBeFocused();
    await expect(step(page, "s3")).toContainText("Docker added to Skills");
    expect(skills!.puts).toHaveLength(1);
    expect(skills!.puts[0]).toMatchObject({ skills: [...FIVE_SKILLS, "Docker"], keep_suggestions: true });
    expect(skills!.state.suggestions).toEqual(["Redis", "Pandas"]);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("a skill that is already saved is not added again", async ({ page }) => {
    const { skills } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS } });
    skills!.elsewhere({ skills: [...FIVE_SKILLS, "Docker"], skills_version: 2 });
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
    await expect(page.getByTestId("skills-list")).toContainText("Docker");
    await expect(page.getByTestId("skills-list").getByRole("listitem")).toHaveCount(6);
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);
  });

  test("a full list shows the normal Skills message and adds nothing", async ({ page }) => {
    const full = Array.from({ length: 100 }, (_, i) => `Skill ${i + 1}`);
    await open(page, withAnalysis(), { skills: { skills: full } });
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByText("A profile holds up to 100 skills. Remove one to add another.")).toBeVisible();
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);
  });

  test("Back from Skills without saving returns to the step; nothing is saved and no marker is set", async ({ page }) => {
    const { skills } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS } });
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByTestId("skills-bar")).toBeVisible();
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await page.getByRole("button", { name: "Leave page" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s3")).toHaveAttribute("data-state", "open");
    await expect(step(page, "s3")).toBeFocused();
    expect(skills!.puts).toHaveLength(0);
  });

  test("Edit projects → Projects → a project → Save → back at the step with 'edited'", async ({ page }) => {
    const { profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    await page.getByRole("button", { name: "Edit projects" }).click();

    await expect(page).toHaveURL(PROJECT_PAGE);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?step=s1&made=${MADE_MS}`);
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
    await changeFirstProject(page);

    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(toast(page).filter({ hasText: "Changes saved" })).toHaveCount(1);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
    await expect(step(page, "s1")).toContainText("Projects edited");
    await expect(step(page, "s1")).toBeFocused();
    expect(profile.writes).toHaveLength(1);
    // the marker lasts for this analysis in this session: it is still there after a reload
    await page.reload();
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
  });

  test("the same with Cancel: back at the step, not marked, nothing stored", async ({ page }) => {
    const { profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    await page.getByRole("button", { name: "Edit projects" }).click();
    await page.getByTestId("entry-tile").first().getByRole("link").click();
    await page.getByTestId("form-cancel").click(); // nothing typed: leaves at once, to the list while the section has entries
    await expect(page).toHaveURL(PROJECT_PAGE);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "open");
    await expect(step(page, "s1")).toBeFocused();
    expect(profile.writes).toHaveLength(0);
  });

  test("a Save without a change goes back to the step with no mark", async ({ page }) => {
    const { profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    await page.getByRole("button", { name: "Edit projects" }).click();
    await page.getByTestId("entry-tile").first().getByRole("link").click();
    await page.getByTestId("form-save").click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "open");
    expect(profile.writes).toHaveLength(0);
  });

  test("an experience card: Edit work experience → Work experience → an entry → Save → back with 'Work experience edited'", async ({ page }) => {
    const exp = apiStep({
      id: "s9", kind: "profile", section: "experience", skill: null, priority: "high",
      title: "Say what you tested as a QA intern", reason: "A reader needs the result of your work.",
      evidence: "Tested the app", issue: "It names a task, not an outcome.", action: "Add what you checked and what you found.",
    });
    const { profile } = await open(page, withAnalysis({ analysis: analysisFixture({ improvements: [exp] }) }), {
      profile: { experiences: [{ id: 21, role: "QA intern", organisation: "Brightline Soft", kind: "internship", start: "2026-06", end: "2026-08", description: null }] },
    });
    await expect(step(page, "s9")).toBeVisible();
    await step(page, "s9").getByRole("button", { name: "Edit work experience" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\/experience\?back=/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?step=s9&made=${MADE_MS}`);
    await page.getByTestId("entry-tile").first().getByRole("link").click();
    await page.getByLabel("Organisation").fill("Brightline Soft Ltd");
    await page.getByTestId("form-save").click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s9")).toHaveAttribute("data-state", "edited");
    await expect(step(page, "s9")).toContainText("Work experience edited");
    expect(profile.writes).toHaveLength(1);
  });

  test("Back from a section page without saving: no marker", async ({ page }) => {
    await open(page, withAnalysis());
    await page.getByRole("button", { name: "Edit About" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\/about-you\?back=.*#about$/);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s2")).toHaveAttribute("data-state", "open");
    await expect(step(page, "s2")).toBeFocused();
  });

  test("a stale `made` sets no marker and moves focus to the tray heading", async ({ page }) => {
    await open(page, withAnalysis(), { path: `${ANALYSIS}?step=s1&made=${MADE_MS - 60_000}&edited=projects` });
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "open");
    await expect(tray(page)).toBeFocused();
  });

  test("an invalid step changes no focus", async ({ page }) => {
    await open(page, withAnalysis(), { path: `${ANALYSIS}?step=%3Cb%3E&made=${MADE_MS}` });
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(tray(page)).not.toBeFocused();
  });

  test("a foreign `back` is ignored on a section page and on Skills", async ({ page }) => {
    await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS }, path: null });
    for (const bad of ["https://evil.example/app/profile/analysis", "//evil.example/app/profile/analysis", "/app/profile", "/app/profile/analysis/x", "javascript:alert(1)"]) {
      await page.goto(`/app/profile/edit/projects?back=${encodeURIComponent(bad)}`);
      await expect(page.getByTestId("add-entry")).toBeVisible();
      await expect(page.getByRole("link", { name: "Profile analysis" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Profile", exact: true })).toHaveAttribute("href", "/app/profile");
      await page.goto(`/app/profile/skills?add=Docker&back=${encodeURIComponent(bad)}`);
      await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Profile analysis" })).toHaveCount(0);
      await expect(page.getByRole("link", { name: "My profile" })).toHaveAttribute("href", "/app/profile");
    }
  });

  test("Choose fields and Add skills carry `back` without a step", async ({ page }) => {
    await open(page, { fields: [], analysis: analysisFixture({ notes: [] }), has_saved: true });
    await expect(page.getByTestId("analysis-no-fields")).toContainText("No fields chosen.");
    await page.getByRole("button", { name: "Choose fields" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\/looking-for\?back=%2Fapp%2Fprofile%2Fanalysis$/);
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
  });

  test("Add skills (incomplete) opens Skills with `back`", async ({ page }) => {
    await open(page, { complete: false, skills_count: 2, analysis: null }, { skills: { skills: ["Python", "SQL"] } });
    await expect(req(page, "skills")).toContainText("2 of 5 saved");
    await page.getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills\?back=%2Fapp%2Fprofile%2Fanalysis%3Ffocus%3Dreq-skills$/);
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
  });
});

/* ── long texts, keyboard, layout ───────────────────────────────────────────────────────────────────── */

test.describe("texts at their limits, keyboard, layout", () => {
  test("every text at its limit wraps without overflow", { tag: "@mobile" }, async ({ page }) => {
    // the caps of the contract: notes 120, titles 80, evidence / issue / reason 220, action 260, example 360
    const text = (n: number) => "Telegram bot with about nine hundred users built with Python FastAPI and Postgres. ".repeat(6).slice(0, n).trim().padEnd(n, "x");
    const word = (n: number) => "W".repeat(n); // unbroken: the worst case for overflow
    await open(page, {
      fields: ["backend", "data_engineering", "devops"],
      analysis: analysisFixture({
        notes: ["backend", "data_engineering", "devops"].map((field) => ({ field, assessment: null, shown: text(120), missing: word(120) })),
        improvements: [
          apiStep({ id: "s1", kind: "profile", section: "about", skill: null, priority: "high", title: text(80), evidence: text(220), issue: text(220), reason: text(220), action: text(260), example: text(360) }),
          apiStep({ id: "s2", kind: "profile", section: "projects", skill: null, priority: "medium", title: word(80), evidence: word(220), issue: word(220), reason: word(220), action: word(260), example: word(360) }),
          apiStep({ id: "s3", kind: "skill", section: null, skill: "Kubernetes-Operators-And-Controllers-Tools".slice(0, 40), priority: "low", title: text(80), evidence: null, issue: text(220), reason: text(220), action: text(260), example: null }),
        ],
        strengths: [{ title: text(80), evidence: text(220) }, { title: word(80), evidence: word(220) }],
      }),
      has_saved: true,
    });
    await expect(page.getByTestId("analysis-readout").getByRole("listitem")).toHaveCount(3);
    await expect(page.getByTestId("analysis-example")).toHaveCount(2);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("keyboard only: Analyze profile, then Hide, then Undo", async ({ page }) => {
    const { server } = await open(page);
    await tabTo(page, send(page));
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    server.finish("done");
    await expect(page.getByTestId("analysis-readout")).toBeVisible({ timeout: 6000 });
    await expect(tray(page)).toBeFocused();

    const hide = page.getByRole("button", { name: "Hide suggestion: Add a result to your air quality dashboard" });
    await tabTo(page, hide);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    // focus went to the row that took the hidden step's place
    await expect(page.getByTestId("analysis-step").first()).toBeFocused();
    const undo = toast(page).getByRole("button", { name: "Undo" });
    await tabTo(page, undo);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
  });

  test("a result page is a single column of the right shape", { tag: "@mobile" }, async ({ page }) => {
    await open(page, withAnalysis());
    await expect(page.getByRole("heading", { level: 2, name: "Start here" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "More to improve" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "What already works" })).toBeVisible();
    await expect(page.getByTestId("analysis-step").first().getByRole("heading", { level: 3 })).toBeVisible();
    await expect(page.getByTestId("analysis-readout")).toContainText("A Telegram bot with about 900 users");
    await expect(page.getByTestId("analysis-readout")).toContainText("Backend");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── step cards (ui-spec revision 14): evidence, issue + reason, action, example; readout dividers; legacy ───────────── */

test.describe("step cards and the readout", () => {
  test("a profile step: title, quoted evidence with a hidden prefix, issue and reason in one paragraph, action, example", async ({ page }) => {
    await open(page, withAnalysis());
    const s1 = step(page, "s1");
    await expect(s1.getByRole("heading", { name: "Add a result to your air quality dashboard" })).toBeVisible();
    const evidence = s1.getByTestId("analysis-evidence");
    await expect(evidence).toContainText("“Air quality dashboard: shows readings from city sensors”");
    await expect(evidence.locator(".sr-only")).toHaveText("From your profile: ");
    await expect(s1.getByText("It says what the project does, not how well. One number, such as how many sensors it reads, shows the result.")).toBeVisible();
    await expect(s1.getByTestId("analysis-action")).toHaveText("Add how many sensors the dashboard reads or how often it updates.");
    const example = s1.getByTestId("analysis-example");
    await expect(example).toContainText("Try writing:");
    await expect(example).toContainText("[number] city sensors, updated every [interval]");
    await expectNoA11yViolations(page);
  });

  test("a skill step has an action but no evidence and no example", async ({ page }) => {
    await open(page, withAnalysis());
    const s3 = step(page, "s3");
    await expect(s3.getByTestId("analysis-action")).toHaveText("Add Docker to your skills if you have used it.");
    await expect(s3.getByTestId("analysis-evidence")).toHaveCount(0);
    await expect(s3.getByTestId("analysis-example")).toHaveCount(0);
    await expect(page.getByTestId("analysis-example")).toHaveCount(2);
  });

  test("a strength shows its title and evidence; without evidence only the title", async ({ page }) => {
    await open(page, withAnalysis({
      analysis: analysisFixture({ strengths: [
        { title: "A project with real users", evidence: "Timetable bot for about 900 students" },
        { title: "Clear About section", evidence: null },
      ] }),
    }));
    const rows = page.getByTestId("analysis-strength");
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText("A project with real users");
    await expect(rows.nth(0)).toContainText("Timetable bot for about 900 students");
    await expect(rows.nth(1)).toHaveText("Clear About section");
    await expectNoA11yViolations(page);
  });

  test("a profile step without a section offers Open profile; it opens My profile and the way back returns to the step", async ({ page }) => {
    await open(page, withAnalysis({
      analysis: analysisFixture({
        improvements: [
          apiStep({
            id: "g1", kind: "profile", section: null, skill: null, priority: "high", title: "Make your profile say what you want to do",
            issue: null, reason: "A reader has to guess whether you want backend or data work.", action: "Fill in About and your fields so they point the same way.",
          }),
          ...analysisFixture().improvements.slice(2),
        ],
      }),
    }));
    const g1 = step(page, "g1");
    await expect(g1.getByRole("button", { name: "Open profile" })).toBeVisible();
    await expect(g1.getByRole("button", { name: "Edit profile" })).toHaveCount(0);
    await expect(g1.getByTestId("analysis-clarification")).toHaveCount(0);
    await g1.getByRole("button", { name: "Open profile" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/); // no section: My profile itself, nothing to come back to
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "g1")).toHaveAttribute("data-state", "open"); // no section: nothing to mark as edited
    await expectNoA11yViolations(page);
  });

  test("the step's AI questions button carries its topic: the server's, or the category's copy", async ({ page }) => {
    await open(page, withAnalysis());
    const s1 = step(page, "s1").getByTestId("analysis-clarification");
    await expect(s1).toHaveText("Answer AI questions");
    await expect(s1).toHaveAccessibleDescription("About what you built");
    await expect(step(page, "s2").getByTestId("analysis-clarification")).toHaveAccessibleDescription("About your contribution");
    await expect(step(page, "s3").getByTestId("analysis-clarification")).toHaveCount(0); // a skill step has no questions
    await expect(step(page, "s1").getByRole("button", { name: "Edit projects" })).toBeVisible();
  });

  test("a step whose refinement holds no questions offers no AI questions", async ({ page }) => {
    const [s1, ...rest] = analysisFixture().improvements;
    await open(page, withAnalysis({ analysis: analysisFixture({ improvements: [{ ...s1, refinement: { ...s1.refinement!, questions: [] } }, ...rest] }) }));
    await expect(step(page, "s1").getByTestId("analysis-clarification")).toHaveCount(0);
    await expect(step(page, "s1").getByRole("button", { name: "Edit projects" })).toBeVisible();
  });

  test("'Answer AI questions' stays on an out-of-date analysis", async ({ page }) => {
    await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }) }));
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
    await expect(step(page, "s1").getByTestId("analysis-clarification")).toBeVisible();
    await expect(send(page)).toHaveText("Update analysis");
  });

  test("Hide is named by the visible title and hides the step", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await page.getByRole("button", { name: "Hide suggestion: Say in About what you build with" }).click();
    await expect(step(page, "s2")).toHaveCount(0);
    await expect.poll(() => server.puts.at(-1)?.ids).toEqual(["s2"]);
  });

  test("steps keep the server's order (profile fixes, then skills); no re-sorting by priority", async ({ page }) => {
    const [s1, s2, s3, s4] = analysisFixture().improvements;
    // the server sent low before high; the page keeps that order
    await open(page, withAnalysis({ analysis: analysisFixture({ improvements: [{ ...s2, priority: "low" }, { ...s1, priority: "high" }, s4, s3] }) }));
    const ids = await page.getByTestId("analysis-step").evaluateAll((els) => els.map((e) => e.id));
    expect(ids).toEqual(["step-s2", "step-s1", "step-s4", "step-s3"]);
  });

  test("readout rows are separated by hairlines, none before the first", async ({ page }) => {
    await open(page, withAnalysis());
    const tops = await page.getByTestId("analysis-readout").getByRole("listitem").evaluateAll((els) => els.map((e) => getComputedStyle(e).borderTopWidth));
    expect(tops).toEqual(["0px", "1px"]);
  });

  test("no internal labels are visible: kind, section, priority, action values", async ({ page }) => {
    await open(page, withAnalysis());
    const text = (await page.getByTestId("analysis-overview").innerText()).toLowerCase();
    for (const word of ["priority", "looking_for", "data_engineering", "undefined", "null"]) expect(text, word).not.toContain(word);
    expect(text).not.toMatch(/\b(high|medium|low)\b/);
  });

  test("the cards hold at 390 wide with every text at its cap", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const word = (n: number) => "W".repeat(n);
    await open(page, withAnalysis({
      analysis: analysisFixture({ improvements: [
        apiStep({ id: "s1", kind: "profile", section: "about", skill: null, priority: "high", title: word(80), evidence: word(220), issue: word(220), reason: word(220), action: word(260), example: word(360) }),
      ] }),
    }));
    await expect(step(page, "s1").getByTestId("analysis-example")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── US2: keeping the analysis current ─────────────────────────────────────────────────────────────── */

/** Saving the profile or the skills makes the stored analysis out of date on the (mock) server, as the real fingerprint does. */
async function outdateOnSave(page: Page, server: Awaited<ReturnType<typeof analysisServer>>) {
  for (const path of [/\/api\/student\/profile\/(about-you|studies|looking-for|languages|contacts|projects|experiences)(\/\d+)?(\?.*)?$/, /\/api\/student\/skills(\?.*)?$/]) {
    await page.route(path, (r) => {
      if (r.request().method() !== "GET" && server.state.analysis) server.state.analysis.out_of_date = true;
      return r.fallback();
    });
  }
}

test.describe("out of date (US2)", () => {
  test("S1 shows 'Profile changed' beside the entry; S2 shows 'Out of date' and Update analysis", async ({ page }) => {
    await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }) }), { path: null });
    await openProfile(page);
    await expect(page.getByTestId("analysis-entry")).toHaveAttribute("data-changed", "true");
    await expect(page.getByTestId("analysis-entry")).toContainText("Profile changed");
    await entry(page).click();
    await expect(page.getByTestId("analysis-out-of-date")).toHaveText("Out of date");
    await expect(overview(page)).toHaveAttribute("data-mode", "out-of-date");
    await expect(send(page)).toHaveText("Update analysis");
    await expectNoA11yViolations(page);
  });

  test("an out-of-date analysis never updates by itself", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }) }), { path: `${ANALYSIS}?start=1` });
    await expect(send(page)).toHaveText("Update analysis");
    await page.waitForTimeout(500);
    expect(server.posts).toHaveLength(0);
  });

  test("editing the profile from a step: back on the page it reads out of date without a reload; Update replaces everything", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ hidden: ["s2"] }) }), { profile: ONE_PROJECT });
    await outdateOnSave(page, server);
    await expect(page.getByTestId("analysis-out-of-date")).toHaveCount(0);
    await page.getByRole("button", { name: "Edit projects" }).click();
    await changeFirstProject(page);

    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
    await expect(send(page)).toHaveText("Update analysis");
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);

    await send(page).click();
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, auto: false }]);
    await expect(overview(page)).toHaveAttribute("data-mode", "running");
    await expect(page.getByTestId("analysis-readout")).toBeVisible(); // the old result stays under "Updating"
    server.finish("done");
    await expect(overview(page)).toHaveAttribute("data-mode", "current", { timeout: 6000 });
    await expect(page.getByTestId("analysis-out-of-date")).toHaveCount(0);
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0); // a new analysis starts with nothing hidden
    await expect(step(page, "s1")).toHaveAttribute("data-state", "open"); // markers belong to the old analysis
    await expect(page.getByTestId("analysis-said")).toHaveText("Analysis updated.");
  });

  test("saving skills from a step makes it out of date too", async ({ page }) => {
    const { server } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS } });
    await outdateOnSave(page, server);
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s3")).toHaveAttribute("data-state", "added");
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
  });

  test("a failed update keeps the old result, its hidden steps, and Try again", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true, hidden: ["s4"] }) }));
    await send(page).click();
    await expect(overview(page)).toHaveAttribute("data-mode", "running");
    server.finish("failed");
    await expect(page.getByTestId("analysis-failed")).toContainText("Update failed.", { timeout: 6000 });
    await expect(page.getByTestId("analysis-said")).toHaveText("Update failed.");
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await expect(send(page)).toHaveText("Try again");
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
  });

  test("a stale tab selects Update after another tab updated: 409 is adopted and no second run starts", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }) }));
    // tab A finished an update meanwhile
    server.elsewhere({ analysis: analysisFixture({ made_at: "2026-12-02T09:40:00Z", out_of_date: false }) });
    await send(page).click();
    await expect(overview(page)).toHaveAttribute("data-mode", "current");
    await expect(send(page)).toHaveCount(0);
    expect(server.posts).toHaveLength(1);
    expect(server.state.run.running).toBeNull();
  });

  test("limit with an analysis: 'You can update again …' and no button", async ({ page }) => {
    await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }), run: run({ remaining: 0, resets_at: RESETS_AT }) }));
    await expect(page.getByTestId("analysis-limit")).toHaveText("You can update again 3 Dec at 09:40.");
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
    await expect(send(page)).toHaveCount(0);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── US3: incomplete data, no fields ───────────────────────────────────────────────────────────────── */

const FEW = { complete: false, skills_count: 2, analysis: null, fields: ["backend"] } satisfies Partial<ApiAnalysisState>;

test.describe("incomplete data (US3)", () => {
  test("incomplete: the message and Add skills, no start, no steps", async ({ page }) => {
    const { server } = await open(page, FEW);
    await expect(overview(page)).toHaveAttribute("data-mode", "incomplete");
    const panel = page.getByTestId("analysis-incomplete");
    await expect(panel.getByRole("heading", { level: 3, name: "To get feedback, your profile needs:" })).toBeVisible();
    await expect(page.getByTestId("analysis-requirement")).toHaveCount(2);
    await expect(req(page, "skills")).toHaveAttribute("data-state", "open");
    await expect(req(page, "skills")).toContainText("2 of 5 saved");
    await expect(req(page, "project")).toHaveAttribute("data-state", "done");
    await expect(req(page, "project")).toContainText("2 added");
    await expect(page.getByRole("button", { name: "Add skills" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a project" })).toHaveCount(0);
    await expect(panel).not.toContainText("you'll see your earlier analysis again");
    await expect(send(page)).toHaveCount(0);
    await expect(page.getByTestId("analysis-steps")).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("the entry from My profile goes to the explanation without starting anything", async ({ page }) => {
    const { server } = await open(page, FEW, { path: null });
    await openProfile(page);
    await expect(page.getByTestId("analysis-entry")).not.toHaveAttribute("data-changed", /.*/);
    await entry(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-incomplete")).toBeVisible();
    expect(server.posts).toHaveLength(0);
  });

  test("incomplete with a stored analysis: withheld, says it comes back, and is restored at 5 skills", async ({ page }) => {
    const { server } = await open(page, { ...FEW, has_saved: true });
    await expect(page.getByTestId("analysis-incomplete")).toContainText("Once this is complete, you'll see your earlier analysis again.");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    server.elsewhere({ complete: true, skills_count: 5, has_saved: true, analysis: analysisFixture({ out_of_date: true }) });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
    await expect(page.getByTestId("analysis-incomplete")).toHaveCount(0);
  });

  test("a 409 profile_incomplete on Analyze adopts the state and shows the message", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("incomplete");
    server.elsewhere({ complete: false, skills_count: 4 });
    await send(page).click();
    await expect(req(page, "skills")).toContainText("4 of 5 saved");
    await expect(req(page, "skills")).toHaveAttribute("data-state", "open");
  });

  test("at phone width each requirement button is as wide as its row", { tag: "@mobile" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, { complete: false, skills_count: 2, projects_count: 0, analysis: null });
    for (const [key, name] of [["skills", "Add skills"], ["project", "Add a project"]] as const) {
      const row = req(page, key);
      const button = row.getByRole("button", { name });
      await expect(button).toBeVisible();
      const [r, b, pad] = await Promise.all([
        row.boundingBox(),
        button.boundingBox(),
        row.evaluate((el) => {
          const c = getComputedStyle(el);
          return parseFloat(c.paddingLeft) + parseFloat(c.paddingRight) + parseFloat(c.borderLeftWidth) + parseFloat(c.borderRightWidth);
        }),
      ]);
      expect(Math.abs(b!.width - (r!.width - pad))).toBeLessThanOrEqual(1);
    }
  });

  test("only skills saved: the checklist shows 6 saved, Add a project is offered", async ({ page }) => {
    const { server } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await expect(req(page, "skills")).toHaveAttribute("data-state", "done");
    await expect(req(page, "skills")).toContainText("6 saved");
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(req(page, "project")).toContainText("Nothing added");
    await expect(page.getByRole("button", { name: "Add skills" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add a project" })).toBeVisible();
    await expect(send(page)).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("both missing: two open rows, the first button is primary, the second secondary", async ({ page }) => {
    await open(page, { complete: false, skills_count: 2, projects_count: 0, analysis: null, has_saved: true });
    await expect(page.getByTestId("analysis-incomplete")).toHaveAttribute("data-missing", "both");
    await expect(req(page, "skills")).toContainText("2 of 5 saved");
    await expect(req(page, "project")).toContainText("Nothing added");
    const add = req(page, "skills").getByRole("button", { name: "Add skills" });
    const proj = req(page, "project").getByRole("button", { name: "Add a project" });
    await expect(add).toBeVisible();
    await expect(proj).toBeVisible();
    await expect(page.getByTestId("analysis-incomplete")).toContainText("Once both are complete, you'll see your earlier analysis again.");
    const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg(add)).not.toBe(await bg(proj));
    await expectNoA11yViolations(page);
  });

  test("skills and one work experience, no project: the readiness row is met", async ({ page }) => {
    await open(page, { complete: false, skills_count: 6, projects_count: 0, experiences_count: 1, analysis: null, has_saved: true });
    await expect(req(page, "project")).toHaveAttribute("data-state", "done");
    await expect(req(page, "project")).toContainText("At least 1 project or work experience");
    await expect(req(page, "project")).toContainText("1 added");
    await expect(page.getByRole("button", { name: "Add work experience" })).toHaveCount(0);
  });

  test("the incomplete tray with both buttons: Add work experience opens Work experience and returns", async ({ page }) => {
    await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await expect(page.getByRole("button", { name: "Add a project" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add work experience" })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Add work experience" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\/experience\?back=/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=req-project`);
    await expect(page.getByTestId("add-entry")).toBeVisible();
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(req(page, "project")).toBeFocused();
  });

  test("Add a project → Projects → a new project → Save returns, then the stored analysis shows; nothing starts", async ({ page }) => {
    const { server, profile } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: analysisFixture(), has_saved: true });
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await page.getByRole("button", { name: "Add a project" }).click();
    await expect(page).toHaveURL(PROJECT_PAGE);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=req-project`);
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
    await page.getByTestId("add-entry").click();
    await page.getByLabel("Title").fill("Air quality dashboard");
    server.elsewhere({ complete: true, projects_count: 1 });
    await page.getByTestId("form-save").click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    expect(profile.writes).toHaveLength(1);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expect(page.getByTestId("analysis-incomplete")).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
  });

  test("Add a project → Save returns to the intro when there is no stored analysis; no auto-start", async ({ page }) => {
    const { server } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await page.getByRole("button", { name: "Add a project" }).click();
    await page.getByTestId("add-entry").click();
    await page.getByLabel("Title").fill("Air quality dashboard");
    server.elsewhere({ complete: true, projects_count: 1 });
    await page.getByTestId("form-save").click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-intro")).toBeVisible();
    await expect(send(page)).toHaveText("Analyze profile");
    expect(server.posts).toHaveLength(0);
  });

  test("Back with still no project: focus returns to the requirement row, no marker", async ({ page }) => {
    await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await page.getByRole("button", { name: "Add a project" }).click();
    await expect(page).toHaveURL(PROJECT_PAGE);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(req(page, "project")).toBeFocused();
    await expect(page.getByTestId("analysis-incomplete")).toBeVisible();
    await expect(page.locator('[data-state="edited"]')).toHaveCount(0);
  });

  test("the row is gone on return: focus moves to the tray heading", async ({ page }) => {
    await open(page, { complete: true, skills_count: 6, projects_count: 1, analysis: null }, { path: `${ANALYSIS}?focus=req-project` });
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(tray(page)).toBeFocused();
  });

  test("removing the last project hides the stored analysis and shows the checklist", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    server.elsewhere({ complete: false, projects_count: 0 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.getByTestId("analysis-steps")).toHaveCount(0);
    await expect(page.getByTestId("analysis-incomplete")).toContainText("Once this is complete, you'll see your earlier analysis again.");
  });

  test("a 409 profile_incomplete on Analyze with no project adopts the checklist", async ({ page }) => {
    const { server } = await open(page);
    server.failStart("incomplete");
    server.elsewhere({ complete: false, projects_count: 0 });
    await send(page).click();
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(req(page, "skills")).toHaveAttribute("data-state", "done");
  });

  test("an empty field note: the hint and Edit projects; the way back focuses the note", async ({ page }) => {
    const blank = { field: "backend", assessment: null, shown: null, missing: null };
    await open(page, { analysis: analysisFixture({ notes: [blank, { field: "data_engineering", assessment: null, shown: "You list SQL and PostgreSQL", missing: "No scheduled data project" }] }), has_saved: true });
    const note = page.locator("#note-backend");
    await expect(note).toContainText("No feedback for this field yet. If you've done a project in this area, describe what you built.");
    await note.getByRole("button", { name: /Edit projects for/ }).click();
    await expect(page).toHaveURL(PROJECT_PAGE);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=note-backend`);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(note).toBeFocused();
    await expect(page.locator('[data-state="edited"]')).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("two or more empty notes share one Edit projects action", async ({ page }) => {
    const blanks = [{ field: "backend", assessment: null, shown: null, missing: null }, { field: "data_engineering", assessment: null, shown: null, missing: null }];
    await open(page, { analysis: analysisFixture({ notes: blanks }), has_saved: true });
    await expect(page.getByTestId("analysis-readout").getByRole("button")).toHaveCount(0);
    const group = page.getByTestId("analysis-blank-action");
    await expect(group).toContainText("If you've done a project in these areas, describe what you built.");
    await group.getByRole("button", { name: /Edit projects/ }).click();
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=notes`);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(group).toBeFocused();
  });

  test("a new analysis: one assessment paragraph per field, no shown / missing lines", async ({ page }) => {
    const notes = [
      { field: "backend", assessment: "Your Telegram bot shows real backend work with Python and PostgreSQL; how it runs on a server is not described yet.", shown: null, missing: null },
      { field: "data_engineering", assessment: "SQL and PostgreSQL are listed and used by your bot; no project moves data on a schedule.", shown: null, missing: null },
    ];
    await open(page, { analysis: analysisFixture({ notes }), has_saved: true });
    const paragraphs = page.getByTestId("analysis-assessment");
    await expect(paragraphs).toHaveCount(2);
    await expect(paragraphs.first()).toContainText("Your Telegram bot shows real backend work");
    await expect(paragraphs.nth(1)).toContainText("no project moves data on a schedule");
    await expect(page.locator('[data-kind="shown"], [data-kind="missing"]')).toHaveCount(0);
    await expect(page.getByTestId("analysis-readout")).not.toContainText("No feedback for this field yet");
    await expectNoA11yViolations(page);
  });

  test("a legacy analysis keeps its shown and missing lines", async ({ page }) => {
    await open(page, withAnalysis());
    const readout = page.getByTestId("analysis-readout");
    await expect(page.getByTestId("analysis-assessment")).toHaveCount(0);
    await expect(readout.locator('[data-kind="shown"]')).toHaveCount(2);
    await expect(readout.locator('[data-kind="missing"]')).toHaveCount(2);
    await expect(readout).toContainText("A Telegram bot with about 900 users");
    await expect(readout).toContainText("No project that collects data and moves it somewhere on a schedule");
    await expectNoA11yViolations(page);
  });

  test("a new analysis with one field without a note: its empty line and Edit projects stay", async ({ page }) => {
    const notes = [
      { field: "backend", assessment: "Your Telegram bot shows real backend work with Python and PostgreSQL.", shown: null, missing: null },
      { field: "data_engineering", assessment: null, shown: null, missing: null },
    ];
    await open(page, { analysis: analysisFixture({ notes }), has_saved: true });
    await expect(page.getByTestId("analysis-assessment")).toHaveCount(1);
    const empty = page.locator("#note-data_engineering");
    await expect(empty).toContainText("No feedback for this field yet. If you've done a project in this area, describe what you built.");
    await expect(empty.getByRole("button", { name: /Edit projects for/ })).toBeVisible();
    await expect(page.locator("#note-backend").getByRole("button")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("ready, no fields chosen: the general intro and Analyze profile work", async ({ page }) => {
    const { server } = await open(page, { fields: [] });
    await expect(page.getByTestId("analysis-intro")).toHaveText("Get feedback on your profile");
    await expect(send(page)).toHaveText("Analyze profile");
    await expectNoA11yViolations(page);
    await send(page).click();
    await expect(page.getByTestId("analysis-running")).toBeVisible();
    expect(server.posts).toHaveLength(1);
  });

  test("an analysis with no fields: 'No fields chosen.' with Choose fields, no looking-for step", async ({ page }) => {
    await open(page, {
      fields: [],
      analysis: analysisFixture({
        notes: [],
        improvements: [
          apiStep({ id: "s1", kind: "profile", section: "looking_for", skill: null, title: "Choose the fields you look for", reason: "Your profile names no field, so the feedback stays general." }),
          apiStep({ id: "s2", kind: "profile", section: "about", skill: null, title: "Say in About what you build with", reason: "Your About says you build APIs but not with what." }),
        ],
      }),
      has_saved: true,
    });
    await expect(page.getByTestId("analysis-no-fields")).toContainText("No fields chosen.");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.getByTestId("analysis-step")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Choose fields" })).toHaveCount(1);
    await expectNoA11yViolations(page);
  });

  test("an account without a profile is sent to onboarding", async ({ page }) => {
    await newStudent(page, { email: EMAIL });
    await mockProfileCatalog.ok(page);
    await analysisServer(page);
    await page.goto(ANALYSIS);
    await expect(page).toHaveURL(/\/onboarding(\?|$)/);
  });
});

/* ── review fixes: accounts, snapshots, ordering, queue scope, stored notes ──────────────────────── */

test.describe("review fixes (client)", () => {
  test("a state of another account hides the cached content at once, until the page reads it again", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    server.elsewhere({ account_id: 99 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-load-error")).toBeVisible();
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("A Telegram bot with about 900 users");
    server.elsewhere({ account_id: ACCOUNT_ID });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
  });

  test("a late answer of another account is never written: its content is not shown", async ({ page }) => {
    const { server } = await open(page);
    const release = server.hold();
    server.answerAs(99);
    await send(page).click();
    release();
    // the page reads its own state again: a run of this account, nothing of the other account
    await expect(page.getByTestId("analysis-running")).toBeVisible({ timeout: 6000 });
    await expect(page.locator("body")).not.toContainText("FOREIGN-ONLY");
  });

  test("an older snapshot of the same millisecond never replaces a newer one (microseconds)", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ now: "2026-12-02T09:20:00.000100Z" }));
    const state = (hidden: string[], now: string) => ({ ...structuredClone(server.state), now, analysis: { ...structuredClone(server.state.analysis!), hidden } });
    let lagging = false;
    await page.route(/\/api\/student\/profile-analysis(\?.*)?$/, (route) => {
      // a lagging read: it answers with the state from before the hide, stamped the same millisecond but earlier
      if (route.request().method() === "GET" && lagging) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(state([], "2026-12-02T09:20:00.000200Z")) });
      }
      return route.fallback();
    });
    await page.route(/\/api\/student\/profile-analysis\/hidden$/, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(state(["s1"], "2026-12-02T09:20:00.000300Z")) }));
    await page.getByRole("button", { name: "Hide suggestion: Add a result to your air quality dashboard" }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    await page.waitForTimeout(300); // the write settled
    lagging = true;
    const read = page.waitForResponse((r) => r.url().includes("/api/student/profile-analysis") && r.request().method() === "GET");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await read;
    await page.waitForTimeout(500);
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
  });

  test("a refusal of an old analysis's hide does not clear a hide made on its replacement", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    const release = server.hold();
    await page.getByRole("button", { name: "Hide suggestion: Add a result to your air quality dashboard" }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    // another tab replaced the analysis; this tab reads it and hides a step on the replacement
    server.elsewhere({ analysis: analysisFixture({ made_at: "2026-12-02T09:40:00Z" }) });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-hidden")).toHaveCount(0);
    await page.getByRole("button", { name: "Hide suggestion: Add a result to your air quality dashboard" }).click();
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    release();
    await expect.poll(() => server.state.analysis?.hidden).toEqual(["s1"]);
    await expect(page.getByTestId("analysis-hidden")).toContainText("1 hidden");
    expect(server.puts.at(-1)).toMatchObject({ made_at: "2026-12-02T09:40:00Z", ids: ["s1"] });
  });

  test("stored notes stay readable after every field is removed", async ({ page }) => {
    await open(page, withAnalysis({ fields: [], analysis: analysisFixture({ out_of_date: true }) }));
    await expect(page.getByTestId("analysis-readout")).toContainText("A Telegram bot with about 900 users");
    await expect(page.getByTestId("analysis-no-fields")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("a step's skill is merged into the draft; edits made while the fresh read was slow are kept", async ({ page }) => {
    const { skills } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS } });
    const release = skills!.holdNextGet();
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
    // the cached list is editable at once; the student adds a skill before the fresh read arrives
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.getByRole("combobox", { name: "Add a skill" }).press("Enter");
    await expect(page.getByTestId("skills-list")).toContainText("Rust");
    release();
    await expect(page.getByTestId("skills-list")).toContainText("Docker");
    await expect(page.getByTestId("skills-list")).toContainText("Rust");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    expect(skills!.puts[0].skills).toEqual(expect.arrayContaining(["Rust", "Docker"]));
  });
});

/* ── review fixes: a save that can make the profile incomplete, and the way back keeps its focus ─────── */

const ONE_PROJECT = { projects: [{ title: "Campus timetable bot", description: "Telegram bot for timetables.", url: null }] };

/** Holds the analysis GETs between `hold()` and `release()`; the rest falls back to the analysis server. */
async function holdAnalysisReads(page: Page) {
  let release: () => void = () => {};
  let gate: Promise<void> | null = null;
  await page.route(/\/api\/student\/profile-analysis(\?.*)?$/, async (route) => {
    if (route.request().method() === "GET" && gate) await gate;
    return route.fallback();
  });
  return {
    hold: () => { gate = new Promise<void>((r) => { release = r; }); },
    release: () => { gate = null; release(); },
  };
}
/** Removing a project is its own stored change: open it, press Remove; `saveEdit` confirms (the change is stored there). */
const startRemovingFirstProject = async (page: Page) => {
  await page.getByTestId("entry-tile").first().getByRole("link").click();
  await page.getByTestId("remove-entry").click();
};
const saveEdit = (page: Page) => page.getByTestId("confirm-remove").click();
const expectLastProjectRemoved = (profile: { writes: { method: string; target: string }[]; current: () => Record<string, unknown> }) => {
  expect(profile.writes).toHaveLength(1);
  expect(profile.writes[0]).toMatchObject({ method: "DELETE", target: "projects" });
  expect(profile.current().projects).toEqual([]);
};
const actions = (page: Page) => page.getByRole("button", { name: /^Edit |^Review |Update analysis|Analyze profile/ });

test.describe("a save that makes the profile incomplete (stale snapshot)", () => {
  test("delete the last project and Save: no stored analysis or actions while the return read is slow, then the checklist", async ({ page }) => {
    const { server, profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    const reads = await holdAnalysisReads(page);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await page.getByRole("button", { name: "Edit projects" }).click();
    await startRemovingFirstProject(page);
    server.elsewhere({ complete: false, projects_count: 0 });
    reads.hold();
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expectLastProjectRemoved(profile);
    await expect(page.getByTestId("analysis-loading")).toBeVisible();
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.getByTestId("analysis-steps")).toHaveCount(0);
    await expect(actions(page)).toHaveCount(0);
    reads.release();
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.getByTestId("analysis-steps")).toHaveCount(0);
  });

  test("the return read fails: the load error with Try again, then the checklist", async ({ page }) => {
    const { server, profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    await page.getByRole("button", { name: "Edit projects" }).click();
    await startRemovingFirstProject(page);
    server.elsewhere({ complete: false, projects_count: 0 });
    server.failGet("server", "server"); // the query retries once
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expectLastProjectRemoved(profile);
    await expect(page.getByTestId("analysis-load-error")).toBeVisible();
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(actions(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
  });

  test("saved skills dropping below 5: the stored analysis is not shown while the return read is slow", async ({ page }) => {
    const { server, skills } = await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS } });
    const reads = await holdAnalysisReads(page);
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByTestId("skills-list")).toContainText("Docker");
    await page.getByRole("button", { name: "Remove Python" }).click();
    await page.getByRole("button", { name: "Remove SQL" }).click();
    server.elsewhere({ complete: false, skills_count: 4 });
    reads.hold();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expect(skills!.puts[0].skills).toHaveLength(4);
    await expect(page.getByTestId("analysis-loading")).toBeVisible();
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(actions(page)).toHaveCount(0);
    reads.release();
    await expect(req(page, "skills")).toHaveAttribute("data-state", "open");
    await expect(req(page, "skills")).toContainText("4 of 5 saved");
  });
});

test.describe("a delayed answer after a save (generation)", () => {
  test("a Hide answer held across a save that makes the profile incomplete never brings the old analysis back", async ({ page }) => {
    const { server, profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    const reads = await holdAnalysisReads(page);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    const releaseHide = server.holdHiddenAnswer();
    await page.getByRole("button", { name: "Hide suggestion: Docker isn't listed in your skills" }).click();
    await expect.poll(() => server.puts.length).toBe(1);
    await page.getByRole("button", { name: "Edit projects" }).click();
    await startRemovingFirstProject(page);
    server.elsewhere({ complete: false, projects_count: 0 });
    reads.hold();
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expectLastProjectRemoved(profile);
    await expect(page.getByTestId("analysis-loading")).toBeVisible();
    releaseHide(); // the old answer (complete = true) arrives while the return read is in flight
    await page.waitForTimeout(300);
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    reads.release();
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await expect(page.getByTestId("analysis-steps")).toHaveCount(0);
    await expect(actions(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
});

test.describe("focus on return", () => {
  test("Add skills returns with focus=req-skills and the row takes the focus", async ({ page }) => {
    await open(page, { complete: false, skills_count: 2, projects_count: 0, analysis: null }, { skills: { skills: ["Python", "SQL"] } });
    await req(page, "skills").getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills\?/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=req-skills`);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(req(page, "skills")).toBeFocused();
  });

  test("the shared Edit projects action: the way back focuses its group (the `notes` target)", async ({ page }) => {
    const blanks = [{ field: "backend", assessment: null, shown: null, missing: null }, { field: "data_engineering", assessment: null, shown: null, missing: null }];
    await open(page, { analysis: analysisFixture({ notes: blanks }), has_saved: true });
    await page.getByTestId("analysis-blank-action").getByRole("button", { name: /Edit projects/ }).click();
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.locator("#notes")).toBeFocused();
  });

  test("a target that is really gone: the tray heading takes the focus", async ({ page }) => {
    await open(page, withAnalysis(), { path: `${ANALYSIS}?focus=notes` });
    await expect(tray(page)).toBeFocused();
  });

  for (const [name, query] of [["empty", "?focus="], ["malformed", "?focus=garbage"], ["valid but absent", "?focus=req-project"]] as const) {
    test(`a ${name} focus target: the tray heading takes the focus and the param is dropped`, async ({ page }) => {
      await open(page, withAnalysis(), { path: `${ANALYSIS}${query}` });
      await expect(tray(page)).toBeFocused();
      await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    });
  }
});

/* ── S2 revision 15: a sentence to finish (ui-spec § 2 part 5b; test hooks analysis-template, analysis-example) ───────────
 * The template reaches the page as `template.parts` of a step (format 2); a rewrite (`example`) wins over it. */

test.describe("templates with blanks (revision 15)", () => {
  const blank = (hint: string, example: string, from_profile: boolean): ApiTemplatePart => ({ hint, example, from_profile });
  const templates = (): Partial<ApiAnalysisState> => {
    const [, , s3, s4] = analysisFixture().improvements;
    return withAnalysis({
      analysis: analysisFixture({
        improvements: [
          apiStep({
            id: "s1", kind: "profile", section: "projects", skill: null, title: "Add a result to your air quality dashboard", reason: "One number shows the result.",
            template: { parts: [
              { text: "Built a dashboard that shows live air quality from " }, blank("number", "40", false),
              { text: " city sensors, updated every " }, blank("interval", "5 minutes", false),
              { text: " and used by " }, blank("who", "the city's air monitoring group", false), { text: "." },
            ] },
          }),
          apiStep({
            id: "s2", kind: "profile", section: "about", skill: null, title: "Say in About what you build with", reason: "Name the tools.",
            template: { parts: [
              { text: "Backend developer who builds " }, blank("what you build", "APIs", true),
              { text: " with " }, blank("tools", "Python, FastAPI and PostgreSQL", true),
              { text: ". My " }, blank("project", "timetable bot", true), { text: " serves " }, blank("number", "about 900", true),
              { text: " students and answers in " }, blank("time", "under a second", false), { text: "." },
            ] },
          }),
          s3, s4,
        ],
      }),
    });
  };
  const FIRST_PLAIN = "Built a dashboard that shows live air quality from number city sensors, updated every interval and used by who.";
  const FIRST_EXAMPLE = "Built a dashboard that shows live air quality from 40 city sensors, updated every 5 minutes and used by the city's air monitoring group.";
  const HINT = "Hover or tap to see an example";

  const openTemplates = async (page: Page) => {
    await open(page, templates());
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
  };
  const visible = (block: Locator) => block.locator("p").evaluate((p) =>
    Array.from(p.querySelectorAll(":scope > span")).map((s) => (s.querySelector(':scope > span[aria-hidden="true"]') ?? s).textContent).join(""));
  const note = (block: Locator) => block.locator("span[aria-hidden='true']").first();

  test("default: the blanks show their hints, with the hint to hover or tap; no revealed marker", async ({ page }) => {
    await openTemplates(page);
    const blocks = page.getByTestId("analysis-template");
    await expect(blocks).toHaveCount(2);
    const first = blocks.first();
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
    await expect(first).toContainText("Template:");
    await expect(first.getByText(HINT)).toBeVisible();
    expect(await visible(first)).toBe(FIRST_PLAIN);
    await expect(first).toHaveAccessibleName("Template:");
    await expect(page.getByTestId("analysis-example")).toHaveCount(0); // no step here has a plain example
  });

  test("screen readers get every blank with its hint and example, in both states", async ({ page }) => {
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    const spoken = first.locator(".sr-only");
    await expect(spoken).toHaveText([
      "blank: number, example: 40",
      "blank: interval, example: 5 minutes",
      "blank: who, example: the city's air monitoring group",
    ]);
    await first.hover();
    await expect(first).toHaveAttribute("data-revealed", "");
    await expect(spoken).toHaveText([
      "blank: number, example: 40",
      "blank: interval, example: 5 minutes",
      "blank: who, example: the city's air monitoring group",
    ]);
  });

  test("pointer over the block shows every example and the 'example' marker; leaving restores the hints", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "hover belongs to the desktop project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await first.hover();
    await expect(first).toHaveAttribute("data-revealed", "");
    expect(await visible(first)).toBe(FIRST_EXAMPLE);
    await expect(note(first)).toHaveText("example");
    await expect(first.getByText(HINT)).toHaveCount(0);
    await expectNoA11yViolations(page);

    await page.mouse.move(2, 2);
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
    expect(await visible(first)).toBe(FIRST_PLAIN);
    await expect(first.getByText(HINT)).toBeVisible();
    // a block is independent of its neighbour
    await expect(page.getByTestId("analysis-template").nth(1)).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("a click with the mouse does not pin the example", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "mouse click belongs to the desktop project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await first.click();
    await page.mouse.move(2, 2);
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("keyboard focus reveals the examples; Tab away restores the hints", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "the keyboard belongs to the desktop project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await expect(first).toHaveAttribute("tabindex", "0");
    await tabTo(page, first);
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("data-revealed", "");
    expect(await visible(first)).toBe(FIRST_EXAMPLE);
    await expect(note(first)).toHaveText("example");
    await expectNoA11yViolations(page);

    await page.keyboard.press("Tab");
    await expect(first).not.toBeFocused();
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
    expect(await visible(first)).toBe(FIRST_PLAIN);
  });

  test("a tap toggles the examples on and off", { tag: "@mobile" }, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "touch belongs to the mobile project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await first.scrollIntoViewIfNeeded();
    await first.tap();
    await expect(first).toHaveAttribute("data-revealed", "");
    expect(await visible(first)).toBe(FIRST_EXAMPLE);
    await expect(note(first)).toHaveText("example");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await first.tap();
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
    expect(await visible(first)).toBe(FIRST_PLAIN);
    await expect(first.getByText(HINT)).toBeVisible();
  });

  test("the second template marks the values the profile states and keeps the rest as illustrations", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "hover belongs to the desktop project");
    await openTemplates(page);
    const second = page.getByTestId("analysis-template").nth(1);
    await expect(second.locator("[data-profile]")).toHaveCount(4);
    await second.hover();
    expect(await visible(second)).toBe("Backend developer who builds APIs with Python, FastAPI and PostgreSQL. My timetable bot serves about 900 students and answers in under a second.");
  });

  test("a rewrite is plain 'Try writing:' text; when a step has both, the rewrite wins and no template block shows", async ({ page }) => {
    const [s1, s2, s3, s4] = analysisFixture().improvements;
    const parts = { parts: [{ text: "Built a bot used by " }, blank("number", "900", true), { text: " students." }] };
    await open(page, withAnalysis({ analysis: analysisFixture({ improvements: [{ ...s1, template: parts }, { ...s2, example: null, template: parts }, s3, s4] }) }));
    await expect(page.getByTestId("analysis-template")).toHaveCount(1); // s2: parts alone make the block
    await expect(step(page, "s2").getByTestId("analysis-template")).toHaveCount(1);
    const example = page.getByTestId("analysis-example");
    await expect(example).toHaveCount(1); // s1: the rewrite wins over its template
    await expect(example).toContainText("Try writing:");
    await expect(example).toContainText("[number] city sensors, updated every [interval]");
    await expect(page.getByText(HINT)).toHaveCount(1);
  });

  test("a tap outside the block closes a tapped example", { tag: "@mobile" }, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "touch belongs to the mobile project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await first.scrollIntoViewIfNeeded();
    await first.tap();
    await expect(first).toHaveAttribute("data-revealed", "");
    await page.getByTestId("analysis-readout").tap();
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("the ring and the reveal agree: Shift after a mouse click shows both, the mouse alone neither", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "keyboard and mouse belong to the desktop project");
    await openTemplates(page);
    const first = page.getByTestId("analysis-template").first();
    await first.click();
    await page.mouse.move(2, 2);
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
    await page.keyboard.press("Shift");
    const ring = await first.evaluate((el) => el.matches(":focus-visible"));
    if (ring) await expect(first).toHaveAttribute("data-revealed", "");
    else await expect(first).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("the template cards hold at 390 wide and have no accessibility violations", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openTemplates(page);
    await expect(page.getByTestId("analysis-template").first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── S3: the AI questions dialog on the real page (ui-spec § 3, revisions 16–17; test hooks refinement-*) ─────────────── */

/** The open dialog: closed flows stay mounted (their answers are kept), so they are in the DOM without `open`. */
const dialog = (page: Page) => page.locator("dialog[open][data-testid=refinement-flow]");
const progress = (page: Page) => page.getByTestId("refinement-progress");
const nextButton = (page: Page) => page.getByTestId("refinement-next");
const said = (page: Page) => page.getByTestId("refinement-said");
const ask = (page: Page, id = "s1") => step(page, id).getByTestId("analysis-clarification");
const radio = (page: Page, name: string) => dialog(page).getByRole("radio", { name, exact: true });
const original = (page: Page) => page.getByTestId("refinement-original");
const closeButton = (page: Page) => dialog(page).getByRole("button", { name: "Close", exact: true }).last();

type Answer = { index: number; action: "answer"; answer: string } | { index: number; action: "not_measured" };
const answer = (index: number, text: string): Answer => ({ index, action: "answer", answer: text });
const ALL_THREE: Answer[] = [answer(0, "10–30"), answer(1, "A city office or company"), answer(2, "Less time")];
const body = (answers: Answer[], id = "s1", made = MADE_AT) => ({ account_id: ACCOUNT_ID, made_at: made, recommendation_id: id, answers });
const AFTER_ALL = `${ORIGINAL_S1} (10–30; A city office or company; Less time)`;
const SECOND_MADE = "2026-12-02T09:40:00Z";

async function openFlow(page: Page, id = "s1") {
  await ask(page, id).click();
  await expect(dialog(page)).toBeVisible();
  await expect(progress(page)).toBeVisible();
}

/** Taps an answer; with `then`, waits for the automatic move to that question. */
async function tap(page: Page, name: string, then?: string) {
  await radio(page, name).click();
  if (then) await expect(progress(page)).toHaveText(then);
}

/** Question 1 "10–30", question 2 "A city office or company", question 3 "Less time" (the last one never sends by itself). */
async function answerAll(page: Page) {
  await tap(page, "10–30", "Question 2 of 3");
  await tap(page, "A city office or company", "Question 3 of 3");
  await tap(page, "Less time");
  await expect(nextButton(page)).toHaveText("Get wording");
}

type Held = Map<number, () => void>;

/**
 * Holds the dialog's 250 ms advance timer (the only 250 ms timer of the page) so a test decides when it runs: `count` = pending
 * advances, `flush` runs them. Call before the page opens.
 */
async function holdAdvance(page: Page) {
  await page.addInitScript(() => {
    const real = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    const held: Held = new Map();
    let next = 1_000_000;
    (window as unknown as { __held: Held }).__held = held;
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
      if (ms === 250 && typeof fn === "function") {
        const id = next++;
        held.set(id, () => fn(...args));
        return id;
      }
      return real(fn, ms, ...args);
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined && held.has(id)) held.delete(id);
      else clear(id);
    }) as typeof window.clearTimeout;
  });
  return {
    count: () => page.evaluate(() => (window as unknown as { __held: Held }).__held.size),
    flush: () => page.evaluate(() => {
      const held = (window as unknown as { __held: Held }).__held;
      const run = [...held.values()];
      held.clear();
      run.forEach((fn) => fn());
    }),
  };
}

/** The page reads its state again (back on the tab) and the read has finished. */
async function readAgain(page: Page) {
  const read = page.waitForResponse((r) => r.url().includes("/api/student/profile-analysis") && r.request().method() === "GET");
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await read;
  await rendered(page);
}

const genericAnalysis = (): Partial<ApiAnalysisState> => withAnalysis({
  analysis: analysisFixture({
    improvements: [
      apiStep({
        id: "g1", kind: "profile", section: null, skill: null, priority: "high", category: "positioning_gap",
        title: "Make your profile say what you want to do", reason: "A reader has to guess whether you want backend or data work.",
        refinement: { topic: null, original_text: null, questions: [QUESTIONS[0]] },
      }),
    ],
  }),
});

test.describe("AI questions: the batch and the wording", () => {
  test("three answers go as one POST with the verbatim options; the wording, what it replaces, announcements, focus, copy", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const errors = trackConsoleErrors(page);
    const { server } = await open(page, withAnalysis());
    const release = server.holdRefineAnswer();
    await openFlow(page);
    await expect(page.getByRole("dialog", { name: /Question 1 of 3/ })).toBeVisible();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "Fewer than 10")).toBeFocused(); // not the close button
    await expect(said(page)).toHaveText("");
    await expectNoA11yViolations(page);

    await answerAll(page);
    expect(server.refinementPosts).toHaveLength(0);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    await expect(said(page)).toHaveText("Writing suggested wording.");
    await expect(page.getByTestId("refinement-generating")).toBeVisible();
    await expectNoA11yViolations(page);

    release();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts).toEqual([body(ALL_THREE)]);
    await expect(progress(page)).toHaveText("Suggested wording");
    await expect(page.getByTestId("refinement-after")).toHaveText(AFTER_ALL);
    await expect(page.getByTestId("refinement-explanation")).toHaveText("Added what you answered.");
    await expect(original(page)).toHaveText(`Replaces: ${ORIGINAL_S1}`);
    await expect(said(page)).toHaveText("Suggested wording is ready.");
    await expect(page.getByTestId("refinement-copy")).toBeFocused();
    await expect(page.getByTestId("refinement-edit")).toHaveText("Edit projects");
    await expectNoA11yViolations(page);

    await page.getByTestId("refinement-copy").click();
    await expect(page.getByTestId("refinement-copy")).toHaveText("Copied");
    await expect(said(page)).toHaveText("Wording copied.");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(AFTER_ALL);
    expect(errors).toEqual([]);
  });

  /** The real API: a prepend / append step carries `refinement.placement` in GET and no original text */
  const placedStep = (placement: "start" | "end") => withAnalysis({
    analysis: analysisFixture({
      improvements: [
        apiStep({
          id: "s1", kind: "profile", section: "projects", skill: null, priority: "high", category: "evidence_gap",
          title: "Add a result to your air quality dashboard", reason: "One number shows the result.",
          refinement: { topic: "what you built", original_text: null, placement, questions: QUESTIONS },
        }),
      ],
    }),
  });

  for (const [placement, where] of [["start", "start"], ["end", "end"]] as const) {
    test(`a wording that is added at the ${where} says where and never shows "Replaces" (revision 20)`, async ({ page }) => {
      await open(page, placedStep(placement));
      await openFlow(page);
      await answerAll(page);
      await nextButton(page).click();
      await expect(dialog(page)).toHaveAttribute("data-stage", "result");
      await expect(page.getByTestId("refinement-placement")).toHaveText(`Add at the ${where} of your project description`);
      await expect(page.getByTestId("refinement-placement")).toHaveAttribute("data-placement", placement);
      await expect(original(page)).toHaveCount(0);
      await expect(dialog(page)).not.toContainText("Replaces");
      await expect(page.getByTestId("refinement-copy")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }

  test("the placement of the step's GET is used when the wording answer leaves it out", async ({ page }) => {
    const { server } = await open(page, placedStep("start"));
    server.omitPlacementNext();
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await expect(page.getByTestId("refinement-placement")).toHaveText("Add at the start of your project description");
    await expect(page.getByTestId("refinement-placement")).toHaveAttribute("data-placement", "start");
    await expect(dialog(page)).not.toContainText("Replaces");
  });

  test("a skipped question is left out of the batch and 'I didn't measure this' is sent as not_measured", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await expect(nextButton(page)).toHaveText("Skip");
    await nextButton(page).click();
    await expect(progress(page)).toHaveText("Question 3 of 3");
    await radio(page, "I didn't measure this").click();
    await expect(nextButton(page)).toHaveText("Get wording");
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts).toEqual([body([answer(0, "10–30"), { index: 2, action: "not_measured" }])]);
  });

  test("skipping every question sends nothing and keeps the wording", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    for (const n of [1, 2, 3]) {
      await expect(progress(page)).toHaveText(`Question ${n} of 3`);
      await expect(nextButton(page)).toHaveText("Skip");
      await nextButton(page).click();
    }
    await expect(progress(page)).toHaveText("Keep your wording");
    await expect(page.getByTestId("refinement-guidance")).toHaveText("You skipped every question, so your wording stays as it is.");
    await expect(said(page)).toHaveText("Your wording stays as it is.");
    await expect(original(page)).toHaveText(`Your wording: ${ORIGINAL_S1}`);
    await expect(page.getByTestId("refinement-done")).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.refinementPosts).toHaveLength(0);
  });

  test("only 'I didn't measure this' sends nothing and says so", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await nextButton(page).click();
    await nextButton(page).click();
    await radio(page, "I didn't measure this").click();
    await expect(nextButton(page)).toHaveText("Get wording");
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-guidance")).toHaveText("You haven't measured these yet, so your wording stays as it is. Add the numbers when you have them.");
    expect(server.refinementPosts).toHaveLength(0);
  });

  test("the same answers reuse the last wording without a second request; a changed answer asks again", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-after")).toHaveText(AFTER_ALL);
    await page.getByTestId("refinement-change").click();
    await expect(progress(page)).toHaveText("Question 3 of 3");
    await expect(radio(page, "Less time")).toBeChecked(); // every answer is kept
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-after")).toHaveText(AFTER_ALL);
    expect(server.refinementPosts).toHaveLength(1);

    await page.getByTestId("refinement-change").click();
    await tap(page, "More time");
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-after")).toHaveText(`${ORIGINAL_S1} (10–30; A city office or company; More time)`);
    expect(server.refinementPosts).toHaveLength(2);
    expect(server.refinementPosts[1].answers).toEqual([answer(0, "10–30"), answer(1, "A city office or company"), answer(2, "More time")]);
  });

  test("a result of 'keep your wording' shows the student's own text, not the server's echo", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.preserveNext();
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(progress(page)).toHaveText("Keep your wording");
    await expect(page.getByTestId("refinement-guidance")).toHaveText("Your answers give no fact to add yet.");
    await expect(original(page)).toHaveText(`Your wording: ${ORIGINAL_S1}`);
    await expect(said(page)).toHaveText("Your wording stays as it is.");
    await expect(page.getByTestId("refinement-done")).toBeFocused();
    await page.getByTestId("refinement-done").click();
    await expect(dialog(page)).not.toBeVisible();
  });

  test("a step with no text yet shows no original line", async ({ page }) => {
    const { server } = await open(page, genericAnalysis());
    await openFlow(page, "g1");
    await tap(page, "10–30");
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts[0]).toEqual(body([answer(0, "10–30")], "g1"));
    await expect(original(page)).toHaveCount(0);
  });

  test("a question without options is a free-text field; Ctrl+Enter and Cmd+Enter send; the answer is trimmed", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page, "s2");
    const field = dialog(page).getByRole("textbox", { name: "Which tools do you build your APIs with?" });
    await expect(field).toBeFocused();
    await expect(dialog(page).getByRole("radio")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await field.fill("  Python and FastAPI  ");
    await field.press("Control+Enter");
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts).toEqual([body([answer(0, "Python and FastAPI")], "s2")]);
    await expect(original(page)).toHaveText(`Replaces: ${ORIGINAL_S2}`);

    await page.getByTestId("refinement-change").click();
    await field.fill("Python, FastAPI and PostgreSQL");
    await field.press("Meta+Enter");
    await expect(page.getByTestId("refinement-after")).toContainText("Python, FastAPI and PostgreSQL");
    expect(server.refinementPosts).toHaveLength(2);
  });

  test("an answer is limited to 4000 characters, with a count near the end", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page, "s2");
    const field = dialog(page).getByRole("textbox");
    await field.fill("x".repeat(3999));
    await expect(dialog(page)).toContainText("1 characters left");
    await field.press("a");
    await field.press("b"); // refused
    await expect(dialog(page)).toContainText("0 characters left");
    expect(await field.inputValue()).toHaveLength(4000);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts[0].answers).toEqual([answer(0, `${"x".repeat(3999)}a`)]);
  });

  test("Write your own and Show choices keep the draft and the earlier choice", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await radio(page, "10–30").focus();
    await page.keyboard.press("Space"); // by keyboard: choosing does not move on
    await expect(radio(page, "10–30")).toBeChecked();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await page.getByTestId("refinement-own").click();
    const field = dialog(page).getByRole("textbox", { name: QUESTIONS[0].question });
    await expect(field).toBeFocused();
    await field.fill("24 sensors, 2 more are planned");
    await page.getByTestId("refinement-show-choices").click();
    await expect(radio(page, "10–30")).toBeChecked(); // the choice from before
    await page.getByTestId("refinement-own").click();
    await expect(field).toHaveValue("24 sensors, 2 more are planned"); // the draft was kept
    await nextButton(page).click();
    await nextButton(page).click();
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts[0].answers).toEqual([answer(0, "24 sensors, 2 more are planned")]);
  });

  test("a failed copy shows the wording in a field to select", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) }, configurable: true });
    });
    await open(page, withAnalysis());
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await page.getByTestId("refinement-copy").click();
    const field = page.getByTestId("refinement-copy-field");
    await expect(field).toBeVisible();
    await expect(field).toHaveValue(AFTER_ALL);
    await expect(field).toBeFocused();
    await expectNoA11yViolations(page);
  });
});

test.describe("AI questions: advancing", () => {
  test("a tap moves on; the keyboard does not; the last question never sends by itself", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3"); // a tap moves on by itself
    await expect(radio(page, "Only me, for study")).toBeFocused();
    await page.keyboard.press("Space"); // the keyboard chooses and stays
    await expect(radio(page, "Only me, for study")).toBeChecked();
    await page.waitForTimeout(700);
    await expect(progress(page)).toHaveText("Question 2 of 3");
    await tap(page, "A city office or company", "Question 3 of 3");
    await tap(page, "Less time"); // the last one: no move, nothing sent
    await page.waitForTimeout(700);
    await expect(progress(page)).toHaveText("Question 3 of 3");
    await expect(dialog(page)).toHaveAttribute("data-stage", "question");
    expect(server.refinementPosts).toHaveLength(0);
  });

  test("a pending move is cancelled by a key, Back, Clear choice and closing; flushed alone it runs", async ({ page }) => {
    const held = await holdAdvance(page);
    await open(page, withAnalysis());
    await openFlow(page);

    await radio(page, "10–30").click();
    expect(await held.count()).toBe(1);
    await held.flush(); // nothing cancelled it
    await expect(progress(page)).toHaveText("Question 2 of 3");

    await radio(page, "My team or class").click();
    expect(await held.count()).toBe(1);
    await page.keyboard.press("ArrowDown"); // a key cancels it (and moves the choice)
    expect(await held.count()).toBe(0);
    await held.flush();
    await expect(progress(page)).toHaveText("Question 2 of 3");

    await radio(page, "Only me, for study").click();
    expect(await held.count()).toBe(1);
    await dialog(page).getByRole("button", { name: "Back" }).click();
    expect(await held.count()).toBe(0);
    await held.flush();
    await expect(progress(page)).toHaveText("Question 1 of 3");

    await radio(page, "More than 30").click();
    await page.getByTestId("refinement-clear").click(); // Clear choice
    expect(await held.count()).toBe(0);
    await held.flush();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "More than 30")).not.toBeChecked();

    await radio(page, "More than 30").click();
    expect(await held.count()).toBe(1);
    await page.keyboard.press("Escape"); // closing
    await expect(dialog(page)).not.toBeVisible();
    expect(await held.count()).toBe(0);
    await held.flush();
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "More than 30")).toBeChecked();
  });

  test("tapping the answer that is already chosen (after Back) moves on again", async ({ page }) => {
    await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await dialog(page).getByRole("button", { name: "Back" }).click();
    await expect(radio(page, "10–30")).toBeChecked();
    await radio(page, "10–30").click(); // no change event: the click itself moves on
    await expect(progress(page)).toHaveText("Question 2 of 3");
  });

  test.describe("reduced motion", () => {
    test.use({ reducedMotion: "reduce" });
    test("the move happens at once, without the 250 ms pause", async ({ page }) => {
      const held = await holdAdvance(page);
      await open(page, withAnalysis());
      await openFlow(page);
      await radio(page, "10–30").click();
      await expect(progress(page)).toHaveText("Question 2 of 3");
      expect(await held.count()).toBe(0);
    });
  });
});

test.describe("AI questions: while the wording is written", () => {
  test("×, Esc and the backdrop do nothing while generating", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    const release = server.holdRefineAnswer();
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    await expect(dialog(page).getByRole("button", { name: "Close" }).first()).toBeDisabled();
    await page.keyboard.press("Escape");
    await page.mouse.click(2, 2);
    await page.waitForTimeout(300);
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    release();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await page.keyboard.press("Escape"); // not busy any more
    await expect(dialog(page)).not.toBeVisible();
  });
});

test.describe("AI questions: refusals and failures", () => {
  for (const kind of ["busy", "bad-gateway", "network", "server"] as const) {
    test(`${kind}: the answers are kept, the alert takes the focus and Try again sends the same batch`, async ({ page }) => {
      const { server } = await open(page, withAnalysis());
      server.failRefine(kind);
      await openFlow(page);
      await answerAll(page);
      await nextButton(page).click();
      await expect(dialog(page)).toHaveAttribute("data-stage", "question");
      await expect(page.getByTestId("refinement-failed")).toContainText("Couldn't get suggested wording. Your answers are kept, try again.");
      await expect(page.getByTestId("refinement-failed")).toBeFocused();
      await expect(nextButton(page)).toHaveText("Try again");
      await expect(radio(page, "Less time")).toBeChecked();
      await expectNoA11yViolations(page);
      await nextButton(page).click();
      await expect(dialog(page)).toHaveAttribute("data-stage", "result");
      expect(server.refinementPosts).toHaveLength(2);
      expect(server.refinementPosts[1]).toEqual(server.refinementPosts[0]);
    });
  }

  test("429 mid-flow: the answers stay, the reset time is told, nothing can be resent; reopening says it on open", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.failRefine("limit");
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "question");
    await expect(page.getByTestId("refinement-limit")).toHaveText("You can get wording again 3 Dec at 10:10. Your answers are kept.");
    await expect(page.getByTestId("refinement-failed")).toBeFocused();
    await expect(nextButton(page)).toHaveText("Close");
    await expect(radio(page, "Less time")).toBeChecked();
    await expectNoA11yViolations(page);
    await nextButton(page).click();
    await expect(dialog(page)).not.toBeVisible();

    await ask(page).click(); // the state adopted from the 429 says none are left
    await expect(progress(page)).toHaveText("Wording limit reached");
    await expect(page.getByTestId("refinement-limit")).toHaveText("You can get wording again 3 Dec at 10:10.");
    await expect(dialog(page).getByRole("radio")).toHaveCount(0);
    await expect(closeButton(page)).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.refinementPosts).toHaveLength(1);
  });

  test("429 and then the quota is back: reopening reads the state and the dialog sends again with the answers intact", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.failRefine("limit");
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-limit")).toBeVisible();
    await expect(nextButton(page)).toHaveText("Close");
    await nextButton(page).click();
    await expect(dialog(page)).not.toBeVisible();

    server.elsewhere({ refinements: { remaining: 20, resets_at: null } }); // the quota is back; this tab does not know yet
    const read = page.waitForResponse((r) => r.url().includes("/api/student/profile-analysis") && r.request().method() === "GET");
    await ask(page).click();
    await read;
    await expect(dialog(page)).toHaveAttribute("data-stage", "question");
    await expect(page.getByTestId("refinement-limit")).toHaveCount(0);
    await expect(radio(page, "Less time")).toBeChecked(); // the answers are kept
    await expect(nextButton(page)).toHaveText("Get wording");
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    expect(server.refinementPosts).toHaveLength(2);
    expect(server.refinementPosts[1]).toEqual(server.refinementPosts[0]);
  });

  test("limit on open: its own screen, nothing to answer, no request", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ refinements: { remaining: 0, resets_at: REFINEMENTS_RESET } }));
    await openFlow(page);
    await expect(dialog(page)).toHaveAttribute("data-stage", "limit");
    await expect(progress(page)).toHaveText("Wording limit reached");
    await expect(page.getByTestId("refinement-limit")).toHaveText("You can get wording again 3 Dec at 10:10.");
    await expect(dialog(page)).not.toContainText("left");
    await expectNoA11yViolations(page);
    await closeButton(page).click();
    await expect(dialog(page)).not.toBeVisible();
    await expect(ask(page)).toBeFocused();
    expect(server.refinementPosts).toHaveLength(0);
  });

  test("the allowance is refreshed from each wording: with none left another step opens on the limit screen, a finished result stays", async ({ page }) => {
    await open(page, withAnalysis({ refinements: { remaining: 1, resets_at: null } }));
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await page.keyboard.press("Escape");
    await openFlow(page, "s2");
    await expect(progress(page)).toHaveText("Wording limit reached");
    await page.keyboard.press("Escape");
    await ask(page, "s1").click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result"); // the wording already got is still there
  });

  test("404: the profile changed after the analysis; the dialog says so and the page reads it as out of date", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await answerAll(page);
    server.elsewhere({ analysis: { ...server.state.analysis!, out_of_date: true } }); // the profile changed; this tab does not know yet
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "unavailable");
    await expect(page.getByTestId("refinement-unavailable")).toHaveAttribute("data-reason", "out_of_date");
    await expect(page.getByTestId("refinement-unavailable")).toContainText("Your profile changed after this analysis, so these questions are out of date. Update your analysis to get new questions.");
    await expect(progress(page)).toHaveText("Questions unavailable");
    await expectNoA11yViolations(page);
    await closeButton(page).click();
    await expect(page.getByTestId("analysis-out-of-date")).toBeVisible();
    await expect(send(page)).toHaveText("Update analysis");
  });

  test("409 analysis_changed: the dialog says it was replaced and the page shows the current analysis", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await answerAll(page);
    server.elsewhere({ analysis: analysisFixture({ made_at: SECOND_MADE }) });
    server.failRefine("changed");
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-unavailable")).toHaveAttribute("data-reason", "replaced");
    await expect(page.getByTestId("refinement-unavailable")).toContainText("This analysis was replaced by a newer one, so these questions no longer apply. Close this window to see the current steps.");
    await expectNoA11yViolations(page);
    await closeButton(page).click();
    await expect(dialog(page)).not.toBeVisible();
    await expect(step(page, "s1")).toBeVisible();
    await ask(page).click(); // the new analysis has its own, fresh questions
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "10–30")).not.toBeChecked();
  });

  test("a late wording for a replaced analysis is dropped: the dialog says 'replaced', the old wording never shows", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    const release = server.holdRefineAnswer();
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    await expect.poll(() => server.refinementPosts.length).toBe(1);
    server.elsewhere({ analysis: analysisFixture({ made_at: SECOND_MADE }) }); // another tab replaced the analysis
    await readAgain(page);
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating"); // the open dialog stays
    release();
    await expect(page.getByTestId("refinement-unavailable")).toHaveAttribute("data-reason", "replaced");
    await expect(page.getByTestId("refinement-after")).toHaveCount(0);
    await closeButton(page).click();
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 1 of 3"); // never replayed
    await expect(dialog(page)).not.toContainText(AFTER_ALL);
    expect(server.refinementPosts).toHaveLength(1);
  });

  test("503 analysis_unavailable (no key): the dialog shows its failed stage with the answers kept; the page says analysis isn't available", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    server.failRefine("no-key");
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "question");
    await expect(page.getByTestId("refinement-failed")).toContainText("Couldn't get suggested wording. Your answers are kept, try again.");
    await expect(nextButton(page)).toHaveText("Try again");
    await expect(radio(page, "Less time")).toBeChecked();
    await dialog(page).getByRole("button", { name: "Close" }).first().click();
    await expect(page.getByTestId("analysis-unavailable")).toBeVisible();
  });
});

test.describe("AI questions: the flow outlives the dialog, not the analysis", () => {
  test("closing and reopening keeps the question, the answers and the result; no new request", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await dialog(page).getByRole("button", { name: "Close" }).first().click(); // the × button
    await expect(dialog(page)).not.toBeVisible();
    await expect(ask(page)).toBeFocused(); // focus returns to the button
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 2 of 3");
    await dialog(page).getByRole("button", { name: "Back" }).click();
    await expect(radio(page, "10–30")).toBeChecked();
    await nextButton(page).click();
    await tap(page, "A city office or company", "Question 3 of 3");
    await tap(page, "Less time");
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await page.keyboard.press("Escape");
    await ask(page).click();
    await expect(page.getByTestId("refinement-after")).toHaveText(AFTER_ALL);
    expect(server.refinementPosts).toHaveLength(1);
  });

  test("each step has its own flow", async ({ page }) => {
    await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await page.keyboard.press("Escape");
    await openFlow(page, "s2");
    await expect(progress(page)).toHaveText("Question 1 of 1");
    await page.keyboard.press("Escape");
    await ask(page, "s1").click();
    await expect(progress(page)).toHaveText("Question 2 of 3");
  });

  test("a new analysis discards the flow", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await page.keyboard.press("Escape");
    server.elsewhere({ analysis: analysisFixture({ made_at: SECOND_MADE }) });
    await readAgain(page);
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "10–30")).not.toBeChecked();
  });

  test("a foreign state hides the dialog but is not the signed-in account changing: the flow resumes (a real account change is the sign-out test)", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await page.keyboard.press("Escape");
    server.elsewhere({ account_id: 99 });
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-load-error")).toBeVisible();
    server.elsewhere({ account_id: ACCOUNT_ID });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(step(page, "s1")).toBeVisible();
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 2 of 3");
  });

  test("the session ending closes the dialog and discards the flow", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    server.failGet("unauthorized");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-session-ended")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("A Telegram bot with about 900 users");
  });

  test("a wording that returns after the session ended is not shown", async ({ page }) => {
    const { server } = await open(page, withAnalysis());
    const release = server.holdRefineAnswer();
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    await expect.poll(() => server.refinementPosts.length).toBe(1);
    server.failGet("unauthorized");
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByTestId("analysis-session-ended")).toBeVisible();
    release();
    await page.waitForTimeout(300);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(AFTER_ALL);
  });
});

test.describe("AI questions: Edit and back", () => {
  test("Edit projects → Save returns to the step with focus", async ({ page }) => {
    const { profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await page.getByTestId("refinement-edit").click();
    await expect(page).toHaveURL(PROJECT_PAGE);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?step=s1&made=${MADE_MS}`);
    await changeFirstProject(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
    await expect(step(page, "s1")).toBeFocused();
    await expect(dialog(page)).toHaveCount(0);
    expect(profile.writes).toHaveLength(1);
  });

  test("Edit projects → Cancel (the back link) returns to the step with focus and no marker", async ({ page }) => {
    const { profile } = await open(page, withAnalysis());
    await openFlow(page);
    await answerAll(page);
    await nextButton(page).click();
    await page.getByTestId("refinement-edit").click();
    await expect(page).toHaveURL(PROJECT_PAGE);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "open");
    await expect(step(page, "s1")).toBeFocused();
    expect(profile.writes).toHaveLength(0);
    await ask(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await expect(page.getByTestId("refinement-after")).toHaveText(AFTER_ALL);
  });

  test("Edit projects → the back link keeps a half-answered flow: the same question and answers", async ({ page }) => {
    await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await page.keyboard.press("Escape");
    await step(page, "s1").getByRole("button", { name: "Edit projects" }).click();
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(step(page, "s1")).toBeFocused();
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 2 of 3");
    await dialog(page).getByRole("button", { name: "Back" }).click();
    await expect(radio(page, "10–30")).toBeChecked();
  });

  test("signing out discards the flow: after signing in again the questions start over", async ({ page }) => {
    await open(page, withAnalysis());
    await openFlow(page);
    await tap(page, "10–30", "Question 2 of 3");
    await page.keyboard.press("Escape");
    await mockSignOut.ok(page);
    await page.getByTestId("account-menu").click();
    await signedOut(page);
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    await mockSignIn.ok(page, "student");
    await signedInAs(page, "student", EMAIL);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/app\//);
    await page.evaluate(() => { window.history.pushState({}, "", "/app/profile/analysis"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await expect(step(page, "s1")).toBeVisible();
    await ask(page).click();
    await expect(progress(page)).toHaveText("Question 1 of 3");
    await expect(radio(page, "10–30")).not.toBeChecked();
  });

  test("a step without a section: the action is 'Open profile' and it opens My profile", async ({ page }) => {
    await open(page, genericAnalysis());
    await openFlow(page, "g1");
    await tap(page, "10–30");
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-edit")).toHaveText("Open profile");
    await page.getByTestId("refinement-edit").click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(step(page, "g1")).toBeVisible();
  });

  test("the section's own label is the action: Edit About", async ({ page }) => {
    await open(page, withAnalysis());
    await openFlow(page, "s2");
    await dialog(page).getByRole("textbox").fill("Python");
    await nextButton(page).click();
    await expect(page.getByTestId("refinement-edit")).toHaveText("Edit About");
  });
});

test.describe("AI questions: layout", () => {
  test("at 320 px the dialog holds through every stage without horizontal scroll", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    const { server } = await open(page, withAnalysis());
    const release = server.holdRefineAnswer();
    await openFlow(page);
    const inside = async () => {
      const box = await dialog(page).evaluate((el) => el.getBoundingClientRect().toJSON());
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(320);
      expect(box.bottom).toBeLessThanOrEqual(640);
      await expectNoHorizontalScroll(page);
    };
    await inside();
    await expectNoA11yViolations(page);
    await answerAll(page);
    await inside();
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "generating");
    await inside();
    release();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await inside();
    await expectNoA11yViolations(page);
  });

  test("a long question and a long original wrap without overflow at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const long = "Which parts of the dashboard did you build yourself, and which parts came from the course template, the city's open data portal or a teammate? ".repeat(2);
    const [s1, ...rest] = analysisFixture().improvements;
    const questions = [{ question: long.trim(), dimension: "ownership", options: ["I built all of it", "I built most of it, a teammate helped", "I built one part of it"] }];
    await open(page, withAnalysis({
      analysis: analysisFixture({ improvements: [{ ...s1, refinement: { ...s1.refinement!, original_text: "W".repeat(220), questions } }, ...rest] }),
    }));
    await openFlow(page);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await tap(page, "I built all of it");
    await nextButton(page).click();
    await expect(dialog(page)).toHaveAttribute("data-stage", "result");
    await expect(original(page)).toHaveText(`Replaces: ${"W".repeat(220)}`);
    await expectNoHorizontalScroll(page);
  });
});
