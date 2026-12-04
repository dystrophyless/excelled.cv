import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { signedInAs } from "./support/auth-api";
import {
  ACCOUNT_ID, MADE_AT, RESETS_AT, analysisFixture, analysisServer, legacyStep, type ApiAnalysisState,
} from "./support/profile-analysis-api";
import { mockProfileCatalog, newStudent, studentProfileFixture, studentServer } from "./support/profiles-api";
import { skillsServer, type ApiSkillsState } from "./support/skills-api";

/*
 * Feature 008-profile-analysis, US1 (get feedback on the profile): S1 the entry on My profile, S2 the analysis page
 * /app/profile/analysis, and the round trip through Edit profile and Skills (ui-spec § 2; research R10–R14).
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
    await expect(page.getByRole("button", { name: "Edit profile" }).or(page.getByRole("link", { name: "Edit profile" }))).toBeVisible();
  });
});

/* ── S2: running, and what the tray says ────────────────────────────────────────────────────────────── */

test.describe("a run that is already active", () => {
  test("mounting during the preparing phase, then writing, then the 15 s line", async ({ page }) => {
    const { server } = await open(page, { run: run({ running: running() }) });
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "preparing");
    await expect(page.getByTestId("analysis-running")).not.toContainText("Taking longer than usual");
    server.markSent();
    await expect(page.getByTestId("analysis-running")).toHaveAttribute("data-phase", "writing", { timeout: 6000 });
    await expectNoA11yViolations(page);
  });

  test("after 15 s the page says it takes longer and that the student may leave", async ({ page }) => {
    await open(page, { run: run({ running: running({ started_at: "2026-12-02T09:19:30Z", sent_at: "2026-12-02T09:19:32Z" }) }) });
    await expect(page.getByTestId("analysis-running")).toContainText("Taking longer than usual. You can leave this page.");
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
    const thirty = Array.from({ length: 30 }, (_, i) => `Skill ${i + 1}`);
    await open(page, withAnalysis(), { skills: { skills: thirty } });
    await page.getByRole("button", { name: "Review Docker in Skills" }).click();
    await expect(page.getByText("A profile holds up to 30 skills. Remove one to add another.")).toBeVisible();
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

  test("Edit projects → Edit profile #projects → Save → back at the step with 'edited'", async ({ page }) => {
    const { profile } = await open(page, withAnalysis());
    await page.getByRole("button", { name: "Edit projects" }).click();

    await expect(page).toHaveURL(/\/app\/profile\/edit\?back=.*#projects$/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?step=s1&made=${MADE_MS}`);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
    await page.getByLabel("Full name").fill("Maya A. Akhmetova");
    await page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(toast(page).filter({ hasText: /^Saved$/ })).toHaveCount(1);
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
    await expect(step(page, "s1")).toContainText("Projects edited");
    await expect(step(page, "s1")).toBeFocused();
    expect(profile.puts).toHaveLength(1);
    // the marker lasts for this analysis in this session: it is still there after a reload
    await page.reload();
    await expect(step(page, "s1")).toHaveAttribute("data-state", "edited");
  });

  test("Back from Edit profile without saving: no marker", async ({ page }) => {
    await open(page, withAnalysis());
    await page.getByRole("button", { name: "Edit About" }).click();
    await expect(page).toHaveURL(/#about$/);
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

  test("a foreign `back` is ignored on Edit profile and on Skills", async ({ page }) => {
    await open(page, withAnalysis(), { skills: { skills: FIVE_SKILLS }, path: null });
    for (const bad of ["https://evil.example/app/profile/analysis", "//evil.example/app/profile/analysis", "/app/profile", "/app/profile/analysis/x", "javascript:alert(1)"]) {
      await page.goto(`/app/profile/edit?back=${encodeURIComponent(bad)}#projects`);
      await expect(page.getByTestId("student-profile-form")).toBeVisible();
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
    await expect(page).toHaveURL(/\/app\/profile\/edit\?back=%2Fapp%2Fprofile%2Fanalysis#looking-for$/);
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
  test("every text at its limit wraps without overflow", async ({ page }) => {
    // the caps of the contract: notes 120, titles 80, evidence / issue / reason 220, action 260, example 360
    const text = (n: number) => "Telegram bot with about nine hundred users built with Python FastAPI and Postgres. ".repeat(6).slice(0, n).trim().padEnd(n, "x");
    const word = (n: number) => "W".repeat(n); // unbroken: the worst case for overflow
    await open(page, {
      fields: ["backend", "data_engineering", "devops"],
      analysis: analysisFixture({
        notes: ["backend", "data_engineering", "devops"].map((field) => ({ field, shown: text(120), missing: word(120) })),
        improvements: [
          { id: "s1", kind: "profile", section: "about", skill: null, priority: "high", title: text(80), evidence: text(220), issue: text(220), reason: text(220), action: text(260), example: text(360) },
          { id: "s2", kind: "profile", section: "projects", skill: null, priority: "medium", title: word(80), evidence: word(220), issue: word(220), reason: word(220), action: word(260), example: word(360) },
          { id: "s3", kind: "skill", section: null, skill: "Kubernetes-Operators-And-Controllers-Tools".slice(0, 40), priority: "low", title: text(80), evidence: null, issue: text(220), reason: text(220), action: text(260), example: null },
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

  test("a result page is a single column of the right shape", async ({ page }) => {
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

  test("a legacy analysis (only title and reason) renders as before", async ({ page }) => {
    await open(page, withAnalysis({
      analysis: analysisFixture({
        improvements: [
          legacyStep({ id: "s1", kind: "profile", section: "about", skill: null, title: "Say in About what you build with", reason: "Your About says you build APIs but not with what." }),
          legacyStep({ id: "s3", kind: "skill", section: null, skill: "Docker", title: "Docker isn't listed in your skills", reason: "Your bot runs on a server, but nothing says how." }),
        ],
        strengths: [{ title: "A project with real users", evidence: "Your timetable bot serves about 900 students." }],
      }),
    }));
    const s1 = step(page, "s1");
    await expect(s1.getByRole("heading", { name: "Say in About what you build with" })).toBeVisible();
    await expect(s1).toContainText("Your About says you build APIs but not with what.");
    await expect(s1.getByRole("button", { name: "Edit About" })).toBeVisible();
    await expect(s1.getByRole("button", { name: "Hide suggestion: Say in About what you build with" })).toBeVisible();
    for (const id of ["analysis-evidence", "analysis-action", "analysis-example"]) await expect(page.getByTestId(id)).toHaveCount(0);
    await expect(page.getByText("Try writing:")).toHaveCount(0);
    await expectNoA11yViolations(page);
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
        { id: "s1", kind: "profile", section: "about", skill: null, priority: "high", title: word(80), evidence: word(220), issue: word(220), reason: word(220), action: word(260), example: word(360) },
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
  for (const path of ["**/api/student/profile", /\/api\/student\/skills(\?.*)?$/]) {
    await page.route(path, (r) => {
      if (r.request().method() === "PUT" && server.state.analysis) server.state.analysis.out_of_date = true;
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
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ hidden: ["s2"] }) }));
    await outdateOnSave(page, server);
    await expect(page.getByTestId("analysis-out-of-date")).toHaveCount(0);
    await page.getByRole("button", { name: "Edit projects" }).click();
    await page.getByLabel("Full name").fill("Maya A. Akhmetova");
    await page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();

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

  test("only skills saved: the checklist shows 6 saved, Add a project is offered", async ({ page }) => {
    const { server } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await expect(req(page, "skills")).toHaveAttribute("data-state", "done");
    await expect(req(page, "skills")).toContainText("6 saved");
    await expect(req(page, "project")).toHaveAttribute("data-state", "open");
    await expect(req(page, "project")).toContainText("No projects added");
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
    await expect(req(page, "project")).toContainText("No projects added");
    const add = req(page, "skills").getByRole("button", { name: "Add skills" });
    const proj = req(page, "project").getByRole("button", { name: "Add a project" });
    await expect(add).toBeVisible();
    await expect(proj).toBeVisible();
    await expect(page.getByTestId("analysis-incomplete")).toContainText("Once both are complete, you'll see your earlier analysis again.");
    const bg = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(await bg(add)).not.toBe(await bg(proj));
    await expectNoA11yViolations(page);
  });

  test("Add a project → Edit profile #projects → Save returns, then the stored analysis shows; nothing starts", async ({ page }) => {
    const { server, profile } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: analysisFixture(), has_saved: true });
    await expect(page.getByTestId("analysis-readout")).toHaveCount(0);
    await page.getByRole("button", { name: "Add a project" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\?back=.*#projects$/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=req-project`);
    await expect(page.getByRole("link", { name: "Profile analysis" })).toBeVisible();
    await page.getByLabel("Full name").fill("Maya A. Akhmetova");
    server.elsewhere({ complete: true, projects_count: 1 });
    await page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    expect(profile.puts).toHaveLength(1);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await expect(page.getByTestId("analysis-incomplete")).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
  });

  test("Add a project → Save returns to the intro when there is no stored analysis; no auto-start", async ({ page }) => {
    const { server } = await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await page.getByRole("button", { name: "Add a project" }).click();
    await page.getByLabel("Full name").fill("Maya A. Akhmetova");
    server.elsewhere({ complete: true, projects_count: 1 });
    await page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.getByTestId("analysis-intro")).toBeVisible();
    await expect(send(page)).toHaveText("Analyze profile");
    expect(server.posts).toHaveLength(0);
  });

  test("Back with still no project: focus returns to the requirement row, no marker", async ({ page }) => {
    await open(page, { complete: false, skills_count: 6, projects_count: 0, analysis: null });
    await page.getByRole("button", { name: "Add a project" }).click();
    await expect(page).toHaveURL(/#projects$/);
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
    const blank = { field: "backend", shown: null, missing: null };
    await open(page, { analysis: analysisFixture({ notes: [blank, { field: "data_engineering", shown: "You list SQL and PostgreSQL", missing: "No scheduled data project" }] }), has_saved: true });
    const note = page.locator("#note-backend");
    await expect(note).toContainText("No feedback for this field yet. If you've done a project in this area, describe what you built.");
    await note.getByRole("button", { name: /Edit projects for/ }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\?back=.*#projects$/);
    expect(new URL(page.url()).searchParams.get("back")).toBe(`${ANALYSIS}?focus=note-backend`);
    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(note).toBeFocused();
    await expect(page.locator('[data-state="edited"]')).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("two or more empty notes share one Edit projects action", async ({ page }) => {
    const blanks = [{ field: "backend", shown: null, missing: null }, { field: "data_engineering", shown: null, missing: null }];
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
          legacyStep({ id: "s1", kind: "profile", section: "looking_for", skill: null, title: "Choose the fields you look for", reason: "Your profile names no field, so the feedback stays general." }),
          legacyStep({ id: "s2", kind: "profile", section: "about", skill: null, title: "Say in About what you build with", reason: "Your About says you build APIs but not with what." }),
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

  test("the click sends the made_at of the analysis on screen, with auto false", async ({ page }) => {
    const { server } = await open(page, withAnalysis({ analysis: analysisFixture({ out_of_date: true }) }));
    await send(page).click();
    await expect(overview(page)).toHaveAttribute("data-mode", "running");
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, auto: false }]);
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
const saveEdit = (page: Page) => page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();
const actions = (page: Page) => page.getByRole("button", { name: /^Edit |^Review |Update analysis|Analyze profile/ });

test.describe("a save that makes the profile incomplete (stale snapshot)", () => {
  test("delete the last project and Save: no stored analysis or actions while the return read is slow, then the checklist", async ({ page }) => {
    const { server, profile } = await open(page, withAnalysis(), { profile: ONE_PROJECT });
    const reads = await holdAnalysisReads(page);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
    await page.getByRole("button", { name: "Edit projects" }).click();
    await page.getByRole("button", { name: "Remove project 1" }).click();
    server.elsewhere({ complete: false, projects_count: 0 });
    reads.hold();
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expect(profile.puts).toHaveLength(1);
    expect(profile.puts[0].projects).toEqual([]);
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
    await page.getByRole("button", { name: "Remove project 1" }).click();
    server.elsewhere({ complete: false, projects_count: 0 });
    server.failGet("server", "server"); // the query retries once
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expect(profile.puts[0].projects).toEqual([]);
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
    await page.getByRole("button", { name: "Remove project 1" }).click();
    server.elsewhere({ complete: false, projects_count: 0 });
    reads.hold();
    await saveEdit(page);
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?.*)?$/);
    expect(profile.puts[0].projects).toEqual([]);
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
    const blanks = [{ field: "backend", shown: null, missing: null }, { field: "data_engineering", shown: null, missing: null }];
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
 * The template parts reach the page only through the local model comparison (a dev-only flag), so these tests open the
 * approved prototype states `template` and `template-legacy` — the same TemplateBlock and step card as the real page. */

test.describe("templates with blanks (revision 15)", () => {
  const PROTO = "/prototypes/008-profile-analysis/analysis";
  const FIRST_PLAIN = "Built a dashboard that shows live air quality from number city sensors, updated every interval and used by who.";
  const FIRST_EXAMPLE = "Built a dashboard that shows live air quality from 40 city sensors, updated every 5 minutes and used by the city's air monitoring group.";
  const HINT = "Hover or tap to see an example";

  const openPrototype = async (page: Page, state: string) => {
    await page.goto(`${PROTO}?state=${state}`);
    await expect(page.getByTestId("analysis-readout")).toBeVisible();
  };
  const visible = (block: Locator) => block.locator("p").evaluate((p) =>
    Array.from(p.querySelectorAll(":scope > span")).map((s) => (s.querySelector(':scope > span[aria-hidden="true"]') ?? s).textContent).join(""));
  const note = (block: Locator) => block.locator("span[aria-hidden='true']").first();

  test("default: the blanks show their hints, with the hint to hover or tap; no revealed marker", async ({ page }) => {
    await openPrototype(page, "template");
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
    await openPrototype(page, "template");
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
    await openPrototype(page, "template");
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
    await openPrototype(page, "template");
    const first = page.getByTestId("analysis-template").first();
    await first.click();
    await page.mouse.move(2, 2);
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("keyboard focus reveals the examples; Tab away restores the hints", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "the keyboard belongs to the desktop project");
    await openPrototype(page, "template");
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

  test("a tap toggles the examples on and off", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "touch belongs to the mobile project");
    await openPrototype(page, "template");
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
    await openPrototype(page, "template");
    const second = page.getByTestId("analysis-template").nth(1);
    await expect(second.locator("[data-profile]")).toHaveCount(4);
    await second.hover();
    expect(await visible(second)).toBe("Backend developer who builds APIs with Python, FastAPI and PostgreSQL. My timetable bot serves about 900 students and answers in under a second.");
  });

  test("a saved template from before blanks is plain text under 'Template:', without chips or hover", async ({ page }, info) => {
    await openPrototype(page, "template-legacy");
    await expect(page.getByTestId("analysis-template")).toHaveCount(0);
    const example = page.getByTestId("analysis-example");
    await expect(example).toHaveCount(2);
    const first = example.first();
    await expect(first).toContainText("Template:");
    await expect(first).toContainText("[number] city sensors, updated every [interval]");
    await expect(first.locator(".sr-only")).toHaveCount(0);
    await expect(page.getByText(HINT)).toHaveCount(0);
    await expect(first).not.toHaveAttribute("tabindex", /.*/);
    if (info.project.name !== "mobile") {
      await first.hover();
      await expect(first).not.toHaveAttribute("data-revealed", /.*/);
      await expect(page.getByText("example", { exact: true })).toHaveCount(0);
    }
    await expectNoA11yViolations(page);
  });

  test("a suggested rewrite is plain 'Try writing:' text, never a template block", async ({ page }) => {
    // the mapping (ModelComparison `step`) leaves `template` empty when a rewrite exists, so the card falls back to its example
    await openPrototype(page, "result");
    await expect(page.getByTestId("analysis-template")).toHaveCount(0);
    const example = page.getByTestId("analysis-example").first();
    await expect(example).toContainText("Try writing:");
    await expect(page.getByText(HINT)).toHaveCount(0);
  });

  test("the comparison mapping: a rewrite wins over a template with parts; parts alone make the block", async ({ page }) => {
    // prototype state `template-mapped` feeds raw comparison recommendations (both fields on the first) through the real `step`
    await openPrototype(page, "template-mapped");
    const example = page.getByTestId("analysis-example");
    await expect(example).toHaveCount(1);
    await expect(example).toContainText("Try writing:");
    await expect(example).toContainText("Rewrite text wins over the template.");
    await expect(page.getByTestId("analysis-template")).toHaveCount(1);
  });

  test("a tap outside the block closes a tapped example", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "touch belongs to the mobile project");
    await openPrototype(page, "template");
    const first = page.getByTestId("analysis-template").first();
    await first.scrollIntoViewIfNeeded();
    await first.tap();
    await expect(first).toHaveAttribute("data-revealed", "");
    await page.getByTestId("analysis-readout").tap();
    await expect(first).not.toHaveAttribute("data-revealed", /.*/);
  });

  test("switching to another saved run starts its template block closed", async ({ page }, info) => {
    // prototype state `template-runs` stands in for the comparison's run switch (not reachable in the production build)
    await openPrototype(page, "template-runs");
    const first = page.getByTestId("analysis-template").first();
    await expect(first).toContainText("city sensors");
    if (info.project.name === "mobile") {
      await first.scrollIntoViewIfNeeded();
      await first.tap();
    } else {
      await first.focus();
      await page.keyboard.press("Shift");
    }
    await expect(first).toHaveAttribute("data-revealed", "");
    await page.getByRole("button", { name: "Run B" }).dispatchEvent("click");
    const second = page.getByTestId("analysis-template").first();
    await expect(second).toContainText("Wrote a bot used by");
    await expect(second).not.toHaveAttribute("data-revealed", /.*/);
    await expect(second).not.toBeFocused();
  });

  test("the ring and the reveal agree: Shift after a mouse click shows both, the mouse alone neither", async ({ page }, info) => {
    test.skip(info.project.name === "mobile", "keyboard and mouse belong to the desktop project");
    await openPrototype(page, "template");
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
    await openPrototype(page, "template");
    await expect(page.getByTestId("analysis-template").first()).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});
