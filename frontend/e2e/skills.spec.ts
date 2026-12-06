import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { account, mockSignOut, signedInAs as signedIn } from "./support/auth-api";
import { mockProfileCatalog, mockStudentProfile, studentProfileFixture } from "./support/profiles-api";
import { cvFixture, cvServer } from "./support/cv-api";
import { mockOpportunities } from "./support/opportunities-api";
import { stateFixture as analysisState } from "./support/profile-analysis-api";
import { skillsServer, skillsCvFixture, stateFixture, T0, type ApiOutcome, type ApiSkillsState } from "./support/skills-api";

/*
 * Feature 007-cv-skills, US1 (find skills in the CV): the Skills page /app/profile/skills (ui-spec S2).
 * The API is mocked with page.route (support/skills-api.ts); contract: specs/007-cv-skills/contracts/skills-api.md.
 * Runs on desktop and mobile. US2 (review, edit, save) is the second half of the file.
 */

const EMAIL = "maya@sdu.edu.kz";
const SUGGESTED = ["Docker", "Redis", "Pandas", "Celery", "Agile"];

const find = (page: Page) => page.getByRole("button", { name: "Find skills" });
const card = (page: Page) => page.getByTestId("skills-card");
const panel = (page: Page) => page.getByTestId("skills-find");
const toast = (page: Page) => page.getByTestId("toast");

const secondsBefore = (iso: string, s: number) => new Date(Date.parse(iso) - s * 1000).toISOString().replace(".000Z", "Z");

/** A signed-in student; the layout asks for the profile name. */
async function signedInAs(page: Page, role: "student" | "employer", email: string | { email: string; hasProfile: boolean }) {
  await signedIn(page, role, email);
  await mockStudentProfile.ok(page);
}

/** Student with a profile on the Skills page, the server in the given state. Waits until the page has loaded. */
async function open(page: Page, initial: Partial<ApiSkillsState> = {}) {
  await signedInAs(page, "student", EMAIL);
  const server = await skillsServer(page, initial);
  await page.goto("/app/profile/skills");
  await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
  await expect(card(page)).toBeVisible();
  await expect(card(page)).not.toHaveAttribute("aria-busy", "true");
  return server;
}

const analysis = (a: Partial<ApiSkillsState["analysis"]>): ApiSkillsState["analysis"] =>
  ({ available: true, running: null, last: null, remaining: 5, resets_at: null, ...a });

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe("states of the page", () => {
  test("loading: both containers are skeletons in the shape of the content, then the page appears", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    const server = await skillsServer(page);
    // hold the first read
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/api\/student\/skills(\?.*)?$/, async (route) => {
      if (route.request().method() === "GET") await gate;
      return route.fallback();
    });
    await page.goto("/app/profile/skills");
    await expect(page.getByRole("heading", { level: 1, name: "Skills" })).toBeVisible();
    await expect(page.locator("[aria-busy=true]")).toHaveCount(2);
    await expect(find(page)).toHaveCount(0);
    release();
    await expect(find(page)).toBeVisible();
    await expect(page.locator("[aria-busy=true]")).toHaveCount(0);
    expect(server.gets.length).toBeGreaterThan(0);
  });

  test("no CV: the empty panel with Upload a CV, the list is still usable; nothing is searched", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const server = await open(page, { cv: null });
    await expect(page.getByTestId("skills-no-cv")).toContainText("No CV uploaded yet");
    await expect(page.getByTestId("skills-no-cv")).toContainText("PDF only, up to 5 MB.");
    await expect(page.getByRole("button", { name: "Upload a CV" })).toBeVisible();
    await expect(find(page)).toHaveCount(0);
    await expect(page.getByTestId("skills-empty")).toHaveText("No skills yet. Type one above.");
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test("Upload a CV leads to the CV block on My profile", async ({ page }) => {
    await open(page, { cv: null });
    await page.getByRole("button", { name: "Upload a CV" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("a CV and no suggestions: no CV file line, the notice beside Find skills, saved skills as chips", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await open(page, { skills: ["Python", "SQL"] });
    // aside density (2026-11-30): the panel names no file, size or date; the CV lives on My profile
    await expect(page.getByTestId("skills-find")).not.toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("skills-find")).not.toContainText("482 KB");
    await expect(page.getByTestId("skills-file")).toHaveCount(0);
    await expect(page.getByTestId("skills-how")).toContainText("Choose which skills to keep. Nothing is added to your profile until you save.");
    await expect(page.getByTestId("skills-notice")).toHaveText(
      "Your CV will be sent to an external AI service to find your skills. By selecting Find skills, you agree.",
    );
    await expect(find(page)).toBeEnabled();
    await expect(page.getByTestId("skills-list").getByRole("listitem")).toHaveCount(2);
    await expect(page.getByTestId("skills-count")).toHaveText("2");
    await expect(page.getByTestId("skills-bar")).toHaveCount(0); // nothing unsaved
    await expectNoA11yViolations(page);
    await expectNoHorizontalScroll(page);
    expect(errors).toEqual([]);
  });

  test("suggestions waiting: one head row with the count and both actions; Search again is folded; saved skills stay saved", async ({ page }) => {
    await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    // aside density: no "Found in your CV" heading, no "Not saved" tag, no hint; the panel is titled "From your CV"
    await expect(page.getByRole("heading", { name: "From your CV" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Found in your CV" })).toHaveCount(0);
    await expect(page.getByTestId("skills-suggestions")).not.toContainText("Not saved");
    await expect(page.getByTestId("skills-suggestions").getByRole("button", { name: "Select all" })).toBeVisible();
    await expect(page.getByTestId("skills-suggestions").getByRole("button", { name: "Dismiss all" })).toBeVisible();
    for (const name of SUGGESTED) await expect(page.getByRole("button", { name: `Add ${name}`, exact: true })).toBeVisible();
    await expect(page.getByTestId("skills-picked-count")).toHaveText("0 of 5 in your list");
    await expect(page.getByTestId("skills-list").getByRole("listitem")).toHaveCount(1); // nothing preselected
    await expect(page.getByRole("button", { name: "Search again" })).toBeVisible();
    await expect(find(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("load error: Try again reads the state again; it never says there are no skills", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    const server = await skillsServer(page);
    server.failGet("server", "server"); // the query retries once
    await page.goto("/app/profile/skills");
    await expect(page.getByTestId("skills-load-error")).toContainText("Couldn't load your skills");
    await expect(page.getByTestId("skills-load-error")).toContainText("Check your connection and try again.");
    await expect(page.getByTestId("skills-empty")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(find(page)).toBeVisible();
    await expect(page.getByTestId("skills-load-error")).toHaveCount(0);
  });

  test("the session ended (401): the approved state, no cached data, no leave prompt", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    const server = await skillsServer(page, { skills: ["Python"] });
    server.failGet("unauthorized");
    await page.goto("/app/profile/skills");
    await expect(page.getByTestId("skills-session-ended")).toContainText("Your session ended");
    await expect(page.getByTestId("skills-session-ended")).toContainText("Sign in again to continue. Your saved skills are unchanged.");
    await expect(page.getByTestId("skills-list")).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
    await expectNoA11yViolations(page);
  });

  test("an account without a profile is sent to onboarding", async ({ page }) => {
    await signedInAs(page, "student", { email: EMAIL, hasProfile: false });
    await skillsServer(page);
    await page.goto("/app/profile/skills");
    await expect(page).toHaveURL(/\/onboarding/);
  });

  test("another role never sees it", async ({ page }) => {
    await signedInAs(page, "employer", "hr@kaspi.kz");
    await skillsServer(page);
    await page.goto("/app/profile/skills");
    await expect(page).toHaveURL(/\/company/);
  });
});

test.describe("find skills", () => {
  test("Find skills starts the search: the panel waits, the file is checked, then sent; the suggestions arrive by polling", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const server = await open(page, { skills: ["Python"] });
    await find(page).click();

    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    await expect(panel(page)).toHaveAttribute("aria-busy", "true");
    expect(server.posts).toEqual([{ account_id: 42, cv_id: "cv-1" }]);
    await expect(page.getByTestId("skills-elapsed")).toContainText(/Elapsed\s*0:0\d/);
    await expect(page.getByTestId("skills-waiting")).toContainText("Checking your file");
    await expect(page.getByTestId("skills-waiting")).toContainText("Read your CV");
    await expect(page.getByTestId("skills-leave-hint")).toHaveText("You can leave this page, or keep adding skills. The suggestions wait here.");
    await expect(page.getByRole("status").filter({ hasText: "Checking your file." })).toBeAttached();
    await expectNoA11yViolations(page);

    server.markSent();
    await expect(page.getByTestId("skills-waiting")).toContainText("Sent to the AI service, reading your CV");
    await expect(page.getByTestId("skills-waiting")).toContainText("This can take up to 3 minutes.");

    // the list stays usable meanwhile
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("skills-list")).toContainText("Rust");

    server.finish("found", SUGGESTED);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    await expect(page.getByTestId("skills-waiting")).toHaveCount(0);
    await expect(panel(page)).not.toHaveAttribute("aria-busy", "true");
    await expect(page.getByTestId("skills-said")).toHaveText("5 skills found in your CV. Nothing is saved yet.");
    await expect(page.getByRole("button", { name: "Search again" })).toBeVisible();
    await expect(page.getByTestId("skills-list")).toContainText("Rust"); // the draft survived the polling
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  });

  test("polling stops once the search is over", async ({ page }) => {
    const server = await open(page);
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    const during = server.gets.length;
    server.finish("found", SUGGESTED);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    expect(server.gets.length).toBeGreaterThan(during); // it did poll while running
    const after = server.gets.length;
    await page.waitForTimeout(3300);
    expect(server.gets.length).toBeLessThanOrEqual(after + 1);
  });

  test("after a reload the search is still running and the timer continues from started_at", async ({ page }) => {
    const server = await open(page, {
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 39), sent_at: secondsBefore(T0, 30) } }),
    });
    await expect(page.getByTestId("skills-waiting")).toContainText("Sent to the AI service, reading your CV");
    await expect(page.getByTestId("skills-elapsed")).toContainText(/Elapsed\s*0:(39|4\d)/);
    await expect(find(page)).toHaveCount(0); // nothing starts a second one: the foot only says you can leave
    await page.reload();
    await expect(page.getByTestId("skills-elapsed")).toContainText(/Elapsed\s*0:(39|4\d)/);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("409 analysis_running: the page adopts the running search and polls", async ({ page }) => {
    const server = await open(page);
    server.failStart("running");
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    await expect(page.getByTestId("skills-elapsed")).toContainText(/Elapsed\s*0:0\d/);
    server.finish("found", SUGGESTED);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    expect(server.posts).toHaveLength(1);
  });

  test("409 cv_changed: the current state is shown and nothing runs", async ({ page }) => {
    const server = await open(page);
    server.elsewhere({ cv: skillsCvFixture({ id: "cv-2", file_name: "Maya_Akhmetova_CV_2026.pdf" }) });
    server.failStart("cv-changed");
    await find(page).click();
    await expect(page.getByTestId("skills-file")).toHaveCount(0); // the panel names no file
    await expect(page.getByTestId("skills-waiting")).toHaveCount(0);
    await expect(find(page)).toBeEnabled();
  });

  test("a slow older poll never undoes a save that finished later (stale response ignored)", async ({ page }) => {
    const server = await open(page, {
      skills: ["Python"],
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }),
    });
    const release = server.holdNextGet();
    await expect.poll(() => server.gets.length).toBeGreaterThan(1); // a poll is on its way, with the list as it is now
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    release(); // the older answer arrives after the save
    await page.waitForTimeout(600);
    await expect(page.getByTestId("skills-list")).toContainText("Rust");
    await expect(page.getByTestId("skills-count")).toHaveText("2");
    await expect(page.getByTestId("skills-waiting")).toBeVisible(); // the search itself still runs
  });

  test("Search again opens the notice with Cancel and Find skills; a new search replaces the suggestions", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Search again" }).click();
    await expect(find(page)).toBeFocused();
    await expect(page.getByTestId("skills-notice")).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("button", { name: "Search again" })).toBeFocused();
    await page.getByRole("button", { name: "Search again" }).click();
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    server.finish("found", ["Kubernetes", "NumPy"]);
    await expect(page.getByRole("button", { name: "Add Kubernetes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Docker" })).toHaveCount(0);
    await expect(page.getByTestId("skills-picked-count")).toHaveText("0 of 2 in your list");
  });
});

test.describe("outcomes", () => {
  const cases: { outcome: Exclude<ApiOutcome, "found">; title: string; tone: string; foot: "find" | "replace" }[] = [
    { outcome: "nothing_found", title: "No skills found in your CV", tone: "info", foot: "find" },
    { outcome: "protected", title: "Your CV is password-protected", tone: "warning", foot: "replace" },
    { outcome: "unreadable", title: "Couldn't read your CV", tone: "warning", foot: "replace" },
    { outcome: "too_long", title: "Your CV has more than 10 pages", tone: "warning", foot: "replace" },
    { outcome: "cv_changed", title: "Your CV changed while it was being read", tone: "warning", foot: "find" },
    { outcome: "unavailable", title: "Couldn't reach the AI service", tone: "error", foot: "find" },
    { outcome: "failed", title: "Couldn't find skills", tone: "error", foot: "find" },
  ];
  for (const c of cases) {
    test(`${c.outcome}: the alert, one next step, the CV and the skills untouched`, async ({ page }) => {
      await open(page, {
        skills: ["Python"],
        analysis: analysis({ last: { id: "run-1", cv_id: "cv-1", outcome: c.outcome, finished_at: T0 } }),
      });
      const alert = page.getByTestId("skills-outcome");
      await expect(alert).toHaveAttribute("data-outcome", c.outcome);
      await expect(alert).toContainText(c.title);
      await expect(page.getByTestId("skills-file")).toHaveCount(0); // the outcome says "Your CV", no file name
      await expect(page.getByTestId("skills-list")).toContainText("Python");
      await expect(page.getByTestId("skills-how")).toHaveCount(0); // the document is not shown with an outcome
      if (c.foot === "replace") {
        await expect(page.getByRole("button", { name: "Replace CV" })).toBeVisible();
        await expect(find(page)).toHaveCount(0);
      } else {
        await expect(find(page)).toBeEnabled();
        await expect(page.getByTestId("skills-notice")).toBeVisible();
        await expect(page.getByRole("button", { name: "Replace CV" })).toHaveCount(0);
      }
      await expectNoA11yViolations(page);
    });
  }

  test("nothing found: the list has no hint to look in the CV", async ({ page }) => {
    await open(page, { analysis: analysis({ last: { id: "run-1", cv_id: "cv-1", outcome: "nothing_found", finished_at: T0 } }) });
    await expect(page.getByTestId("skills-empty")).toHaveText("No skills yet. Type one above.");
  });

  test("daily limit: neutral alert, the reset time, no button", async ({ page }) => {
    await open(page, { analysis: analysis({ remaining: 0, resets_at: "2026-11-26T04:40:00Z" }) });
    await expect(page.getByTestId("skills-limit")).toContainText("You've used all 5 searches for today");
    await expect(page.getByTestId("skills-limit")).toContainText("Adding skills yourself still works.");
    await expect(page.getByTestId("skills-reset")).toHaveText("You can find skills again after 26 Nov, 09:40.");
    await expect(find(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("1 or 2 searches left are said beside the file", async ({ page }) => {
    await open(page, { analysis: analysis({ remaining: 2 }) });
    await expect(page.getByTestId("skills-remaining")).toHaveText("2 searches left today");
  });

  test("429 analysis_limit: remaining 0 and the reset time from the server", async ({ page }) => {
    const server = await open(page);
    server.failStart("limit");
    await find(page).click();
    await expect(page.getByTestId("skills-limit")).toBeVisible();
    await expect(page.getByTestId("skills-reset")).toHaveText("You can find skills again after 26 Nov, 09:40.");
    await expect(find(page)).toHaveCount(0);
  });

  test("not available (no key): neutral alert and the hint, no button", async ({ page }) => {
    await open(page, { analysis: analysis({ available: false }) });
    await expect(page.getByTestId("skills-unavailable")).toContainText("Finding skills isn't available right now");
    await expect(page.getByTestId("skills-unavailable-hint")).toHaveText("You can still add skills yourself.");
    await expect(find(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("503 analysis_unavailable: the page switches to not available", async ({ page }) => {
    const server = await open(page);
    server.failStart("unavailable");
    await find(page).click();
    await expect(page.getByTestId("skills-unavailable")).toBeVisible();
    await expect(find(page)).toHaveCount(0);
  });

  test("503 analysis_busy: the service-down outcome, a retry is possible", async ({ page }) => {
    const server = await open(page);
    server.failStart("busy");
    await find(page).click();
    await expect(page.getByTestId("skills-outcome")).toHaveAttribute("data-outcome", "unavailable");
    await expect(page.getByTestId("skills-outcome")).toContainText("Couldn't reach the AI service");
    await expect(find(page)).toBeEnabled();
  });

  test("a search that fails while older suggestions wait: they stay and a toast says so", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Search again" }).click();
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    server.finish("failed");
    await expect(toast(page)).toContainText("Couldn't find skills. Your earlier suggestions are still here.");
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Docker" })).toBeVisible();
  });

  test("a 401 on a poll ends the session on the page", async ({ page }) => {
    const server = await open(page);
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    server.failGet("unauthorized");
    await expect(page.getByTestId("skills-session-ended")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
  });
});

test.describe("editing (smoke)", () => {
  test("the status line never claims unsaved changes on load, says 1 added after an add and saved after Save", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-25T09:00:00Z") });
    const skills = Array.from({ length: 20 }, (_, i) => `Skill ${i + 1}`);
    await open(page, { skills });
    await page.clock.runFor(2000);
    await expect(page.getByTestId("skills-said")).toBeEmpty();
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("skills-said")).toHaveText("Rust added to your list, not saved yet.");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);
    await expect(page.getByTestId("skills-said")).toHaveText("Skills saved.");
    await page.reload();
    await expect(card(page)).not.toHaveAttribute("aria-busy", "true");
    await page.clock.runFor(2000);
    await expect(page.getByTestId("skills-said")).toBeEmpty();
  });

  test("a skill typed by hand is unsaved until Save; Save sends the versions and the list in order", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Add Docker" }).click();
    await expect(page.getByTestId("skills-bar")).toContainText("Unsaved changes");
    await expect(page.getByTestId("skills-bar")).toContainText("adding 2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts).toEqual([{ account_id: 42, skills_version: 1, suggestions_version: 1, skills: ["Python", "Rust", "Docker"] }]);
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0); // saving clears the suggestions
    await expect(page.getByTestId("skills-count")).toBeFocused();
  });

  test("409 skills_changed: the current list and the notice; the draft is dropped", async ({ page }) => {
    const server = await open(page, { skills: ["Python"] });
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    server.elsewhere({ skills: ["Python", "Go"], skills_version: 2 });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-notice-changed")).toContainText("Your skills were changed in another tab");
    await expect(page.getByTestId("skills-list")).toContainText("Go");
    await expect(page.getByTestId("skills-list")).not.toContainText("Rust");
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);
  });
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("no animation runs while the search waits, and when its suggestions appear", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Search again" }).click();
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
    server.finish("found", ["Kubernetes", "NumPy"]);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length)).toBe(0);
    await expectNoA11yViolations(page);
  });
});

/* ── US2: review the suggestions, edit the list, save once ───────────────────────────────────────── */

const field = (page: Page) => page.getByRole("combobox", { name: "Add a skill" });
const chips = (page: Page) => page.getByTestId("skills-list").getByRole("listitem");
const dialog = (page: Page) => page.getByRole("dialog");
const bar = (page: Page) => page.getByTestId("skills-bar");

async function addByHand(page: Page, name: string) {
  await field(page).fill(name);
  await page.keyboard.press("Enter");
}

const FULL = Array.from({ length: 100 }, (_, i) => `Skill ${i + 1}`);

test.describe("US2 review", () => {
  test("pick two suggestions: unsaved chips, counts, Save stores saved + picked in order and clears the suggestions; a reload keeps them", async ({ page }) => {
    const server = await open(page, { skills: ["Python", "SQL"], suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    await page.getByRole("button", { name: "Add Pandas" }).click();
    await expect(chips(page)).toHaveCount(4);
    await expect(page.getByTestId("skills-list").locator('[data-skill="Docker"]')).toContainText("(not saved yet)");
    await expect(page.getByTestId("skills-count")).toHaveText("4");
    await expect(page.getByTestId("skills-picked-count")).toHaveText("2 of 5 in your list");
    await expect(bar(page)).toContainText("Unsaved changes");
    await expect(bar(page)).toContainText("adding 2");
    await expect(page.getByTestId("skills-said")).toHaveText("Pandas added to your list, not saved yet.");
    await expectNoA11yViolations(page);

    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts).toEqual([{ account_id: 42, skills_version: 1, suggestions_version: 1, skills: ["Python", "SQL", "Docker", "Pandas"] }]);
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0); // the ones left out are discarded
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByTestId("skills-count")).toBeFocused();
    await page.reload();
    await expect(chips(page)).toHaveCount(4);
    await expect(page.getByTestId("skills-list")).toContainText("Docker");
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0);
  });

  test("correct a suggestion: the chip's remove puts it back into the panel; nothing is left unsaved", async ({ page }) => {
    await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    await expect(bar(page)).toBeVisible();
    await page.getByRole("button", { name: "Remove Docker" }).click();
    await expect(page.getByRole("button", { name: "Add Docker" })).toBeVisible();
    await expect(chips(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByTestId("skills-picked-count")).toHaveText("0 of 5 in your list");
  });

  test("Select all takes every suggestion; then the panel says all are in the list and focus goes there", async ({ page }) => {
    await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Select all" }).click();
    await expect(chips(page)).toHaveCount(5);
    await expect(page.getByTestId("skills-all-in")).toHaveText("All 5 are in your list, not saved yet. Remove one with ✕ to put it back here.");
    await expect(page.getByTestId("skills-all-in")).toBeFocused();
    await page.getByRole("button", { name: "Remove Agile" }).click();
    await expect(page.getByRole("button", { name: "Add Agile" })).toBeVisible();
  });

  test("a pressed suggestion hands focus to the one that took its place", async ({ page }) => {
    await open(page, { suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    await expect(page.getByRole("button", { name: "Add Redis" })).toBeFocused();
  });

  test("not enough room: Add n takes exactly the free places, the count says the list is full, focus goes to it", async ({ page }) => {
    const more = ["A1", "A2", "A3", "A4", "A5", "A6", "A7", "A8"];
    await open(page, { skills: FULL.slice(0, 94), suggestions: more });
    await expect(page.getByTestId("skills-picked-count")).toHaveText("0 of 8 in your list · room for 6 more");
    await page.getByRole("button", { name: "Add 6" }).click();
    await expect(chips(page)).toHaveCount(100);
    await expect(page.getByTestId("skills-picked-count")).toHaveText("6 of 8 in your list · list full");
    await expect(page.getByTestId("skills-picked-count")).toBeFocused();
    await expect(field(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Add A7" })).toBeDisabled();
    await expect(card(page)).toContainText("You have 100 skills, the most a profile can hold. Remove one to add another.");
  });

  test("a failed save keeps the draft and the choices; a retry saves them", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    await addByHand(page, "Rust");
    server.failWrite("server");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-save-error")).toContainText("Couldn't save your skills");
    await expect(page.getByTestId("skills-save-error")).toContainText("Your profile is unchanged and your choices are still here. Try again.");
    await expect(chips(page)).toHaveCount(3);
    await expect(bar(page)).toContainText("adding 2");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    await expect(page.getByTestId("skills-save-error")).toHaveCount(0);
    expect(server.puts).toHaveLength(2);
    expect(server.puts[1].skills).toEqual(["Python", "Rust", "Docker"]);
  });

  test("a save that never got an answer (network) is a failed save too", async ({ page }) => {
    const server = await open(page, { skills: ["Python"] });
    await addByHand(page, "Rust");
    server.failWrite("network");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-save-error")).toBeVisible();
    await expect(chips(page)).toHaveCount(2);
  });

  test("while saving everything is disabled", async ({ page }) => {
    const server = await open(page, { skills: ["Python"] });
    await addByHand(page, "Rust");
    const release = server.hold();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(field(page)).toBeDisabled();
    await expect(page.getByRole("button", { name: "Discard", exact: true })).toBeDisabled();
    release();
    await expect(toast(page)).toContainText("Skills saved");
  });

  test("409 skills_changed: the current list and the notice; the draft and the picks are dropped", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    await addByHand(page, "Rust");
    server.elsewhere({ skills: ["Python", "Go"], skills_version: 2 });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-notice-changed")).toContainText("You are now seeing the current list. Your edits weren't saved, so nothing was overwritten.");
    await expect(chips(page)).toHaveCount(2);
    await expect(page.getByTestId("skills-list")).toContainText("Go");
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByTestId("skills-picked-count")).toHaveText("0 of 5 in your list");
    await expectNoA11yViolations(page);
    await page.getByTestId("skills-notice-changed").getByRole("button").click();
    await expect(page.getByTestId("skills-notice-changed")).toHaveCount(0);
  });

  test("a poll during editing updates the CV panel but never the draft's list or version", async ({ page }) => {
    const server = await open(page, {
      skills: ["Python"],
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }),
    });
    await addByHand(page, "Rust");
    // another tab saves, and the search ends with suggestions; the next poll sees both
    server.elsewhere({ skills: ["Python", "Go"], skills_version: 2 });
    server.finish("found", SUGGESTED);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible(); // the panel followed the poll
    await expect(page.getByTestId("skills-list")).toContainText("Rust");
    await expect(page.getByTestId("skills-list")).not.toContainText("Go"); // the saved list did not move
    await expect(bar(page)).toContainText("adding 1");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-notice-changed")).toBeVisible();
    expect(server.puts.map((p) => p.skills_version)).toEqual([1]); // the version the draft started from
    await expect(page.getByTestId("skills-list")).toContainText("Go");
  });

  test("a draft started while a search runs keeps its suggestions_version: the suggestions the poll brought stay after Save", async ({ page }) => {
    const server = await open(page, {
      skills: ["Python"],
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }),
    });
    await addByHand(page, "Rust"); // the draft starts here, at suggestions_version 1
    server.finish("found", ["Kubernetes", "NumPy"]); // the search ends: suggestions_version 2
    await expect(page.getByRole("button", { name: "Add Kubernetes" })).toBeVisible(); // a poll delivered them
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts).toEqual([{ account_id: 42, skills_version: 1, suggestions_version: 1, skills: ["Python", "Rust"] }]);
    await expect(page.getByRole("button", { name: "Add Kubernetes" })).toBeVisible(); // still waiting
    await expect(page.getByRole("button", { name: "Add NumPy" })).toBeVisible();
  });

  test("suggestions that changed meanwhile do not fail the save: it succeeds and the newer ones stay", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Add Docker" }).click();
    server.elsewhere({ suggestions: ["Docker", "Kubernetes"], suggestions_version: 2 });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    await expect(page.getByRole("button", { name: "Add Kubernetes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Docker" })).toHaveCount(0); // saved now
  });

  test("coming back to the tab while a search runs reads the state at once", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-25T09:00:00Z") });
    const server = await open(page, {
      skills: ["Python"],
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }),
    });
    await page.clock.pauseAt(new Date("2026-11-25T09:05:00Z")); // time stands still: the 1.5 s poll cannot fire
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    const before = server.gets.length;
    await page.waitForTimeout(2000); // real time passes, the page's clock does not: no poll
    expect(server.gets.length).toBe(before);
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.poll(() => server.gets.length, { timeout: 1000 }).toBeGreaterThan(before); // only the listener can have asked
  });
});

test.describe("US2 leave and discard dialogs", () => {
  test("the back link asks first; Keep editing and Esc stay, Leave page goes to My profile", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await addByHand(page, "Rust");
    await page.getByRole("link", { name: "My profile" }).click();
    await expect(dialog(page)).toContainText("Leave without saving?");
    await expect(dialog(page)).toContainText("Your unsaved changes will be lost. Your saved skills and the suggestions stay as they are.");
    await expect(page.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await expectNoA11yViolations(page);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
    await expect(chips(page)).toHaveCount(2);

    await page.getByRole("link", { name: "My profile" }).click();
    await page.getByRole("button", { name: "Leave page" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("no prompt without changes", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await page.getByRole("link", { name: "My profile" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("any other in-app navigation is blocked too (router blocker); Keep editing cancels it", async ({ page }) => {
    await open(page, { cv: null });
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Upload a CV" }).click();
    await expect(dialog(page)).toContainText("Leave without saving?");
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
    await page.getByRole("button", { name: "Upload a CV" }).click();
    await page.getByRole("button", { name: "Leave page" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("beforeunload is armed only while something is unsaved", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    const armed = () => page.evaluate(() => {
      const e = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(e);
      return e.defaultPrevented;
    });
    expect(await armed()).toBe(false);
    await addByHand(page, "Rust");
    expect(await armed()).toBe(true);
  });

  test("an ended session does not ask whether to leave", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }) });
    await addByHand(page, "Rust");
    server.failGet("unauthorized");
    await expect(page.getByTestId("skills-session-ended")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
  });

  test("Discard asks; Keep editing keeps the changes; Discard changes restores the saved list and focuses the count", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Add Docker" }).click();
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await expect(dialog(page)).toContainText("Discard your changes?");
    await page.getByRole("button", { name: "Keep editing" }).click();
    await expect(chips(page)).toHaveCount(3);
    await page.getByRole("button", { name: "Discard", exact: true }).click();
    await page.getByRole("button", { name: "Discard changes" }).click();
    await expect(chips(page)).toHaveCount(1);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add Docker" })).toBeVisible(); // the suggestions stay as they are
    await expect(page.getByTestId("skills-count")).toBeFocused();
    expect(server.puts).toHaveLength(0);
  });
});

test.describe("US2 dismiss suggestions", () => {
  test("Dismiss all asks; Keep suggestions cancels; Dismiss suggestions deletes them, says so and focuses Find skills", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("button", { name: "Dismiss all" }).click();
    await expect(dialog(page)).toContainText("Dismiss these suggestions?");
    await expect(dialog(page)).toContainText("The 5 skills found in your CV will be deleted. Your profile stays as it is, and you can find skills again later.");
    await expect(page.getByRole("button", { name: "Keep suggestions" })).toBeFocused();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Keep suggestions" }).click();
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
    expect(server.deletes).toHaveLength(0);

    await page.getByRole("button", { name: "Dismiss all" }).click();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(toast(page)).toContainText("Suggestions dismissed");
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0);
    await expect(find(page)).toBeFocused();
    expect(server.deletes).toEqual([1]);
    await expect(page.getByTestId("skills-list")).toContainText("Python"); // the profile stays as it is
  });

  test("picked suggestions are gone with the dismissal; typed skills stay in the draft", async ({ page }) => {
    await open(page, { suggestions: SUGGESTED });
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Add Docker" }).click();
    await page.getByRole("button", { name: "Dismiss all" }).click();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0);
    await expect(chips(page)).toHaveCount(1);
    await expect(bar(page)).toContainText("adding 1");
  });

  test("a failed dismissal says so in the dialog and keeps the suggestions; trying again works", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    server.failWrite("server");
    await page.getByRole("button", { name: "Dismiss all" }).click();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(page.getByTestId("skills-dismiss-error")).toHaveText("Couldn't dismiss the suggestions. They are still here.");
    await expect(dialog(page)).toBeVisible();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(page.getByTestId("skills-suggestions")).toHaveCount(0);
    await expect(dialog(page)).toHaveCount(0);
  });

  test("409 suggestions_changed: the dialog closes and the newer suggestions are shown", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    server.elsewhere({ suggestions: ["Kubernetes", "NumPy"], suggestions_version: 2 });
    await page.getByRole("button", { name: "Dismiss all" }).click();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add Kubernetes" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Docker" })).toHaveCount(0);
  });
});

test.describe("US2 the field", () => {
  test("Enter adds an unsaved chip, empties the field and keeps focus", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await addByHand(page, "  Rust   lang ");
    await expect(page.getByTestId("skills-list").locator('[data-skill="Rust lang"]')).toBeVisible();
    await expect(field(page)).toHaveValue("");
    await expect(field(page)).toBeFocused();
    await expect(page.getByTestId("skills-said")).toHaveText("Rust lang added to your list, not saved yet.");
  });

  test("duplicate (any case): the message names the existing spelling, the text stays, typing clears it", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await addByHand(page, "python");
    await expect(card(page)).toContainText("Python is already in your list.");
    await expect(field(page)).toHaveValue("python");
    await expect(chips(page)).toHaveCount(1);
    await field(page).press("x");
    await expect(card(page)).not.toContainText("is already in your list");
  });

  test("too long: 41 characters are refused with the count; 40 code points are fine even when they take two units each", async ({ page }) => {
    await open(page);
    await addByHand(page, "a".repeat(41));
    await expect(card(page)).toContainText("Use 40 characters or fewer. This name has 41.");
    await expect(chips(page)).toHaveCount(0);
    await field(page).fill("");
    await addByHand(page, "😀".repeat(40));
    await expect(chips(page)).toHaveCount(1);
    await addByHand(page, "😀".repeat(41));
    await expect(card(page)).toContainText("This name has 41.");
  });

  test("at 100 skills the field is disabled with its hint; removing one enables it", async ({ page }) => {
    await open(page, { skills: FULL });
    await expect(field(page)).toBeDisabled();
    await expect(card(page)).toContainText("You have 100 skills, the most a profile can hold. Remove one to add another.");
    await page.getByRole("button", { name: "Remove Skill 30" }).click();
    await expect(field(page)).toBeEnabled();
  });

  test("leaving the field never adds half-typed text: it stays and the hint says so; Enter adds it", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await field(page).fill("kub");
    await page.getByRole("heading", { name: "Your skills" }).click();
    await expect(chips(page)).toHaveCount(1);
    await expect(field(page)).toHaveValue("kub");
    await expect(card(page)).toContainText("isn't added yet. Press Enter here to add it.");
    await field(page).focus();
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveCount(2);
  });

  test("typing asks the shared list (debounced) and offers a match beyond the first ten; picking it adds it", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-11-25T09:00:00Z") });
    const server = await open(page);
    await expect.poll(() => server.optionQueries).toContain(""); // the first ten
    await field(page).click();
    await expect(page.getByRole("option", { name: "Kubernetes" })).toHaveCount(0); // the 13th of 14: not in the first ten
    await page.clock.pauseAt(new Date("2026-11-25T09:05:00Z")); // time stands still: the 250 ms pause cannot end while typing
    await field(page).pressSequentially("kube", { delay: 30 });
    expect(server.optionQueries.filter((q) => q.length > 0)).toEqual([]); // nothing asked yet
    await page.clock.runFor(300); // the pause is over
    await page.clock.resume();
    await expect.poll(() => server.optionQueries).toContain("kube");
    await expect(page.getByRole("option", { name: "Kubernetes" })).toBeVisible();
    await page.getByRole("option", { name: "Kubernetes" }).click();
    await expect(page.getByTestId("skills-list").locator('[data-skill="Kubernetes"]')).toBeVisible();
    // one request per settled text: fast typing is debounced, so no request per key
    expect(server.optionQueries.filter((q) => q.length > 0 && q !== "kube")).toEqual([]);
    expect(server.optionQueries.filter((q) => q === "kube")).toHaveLength(1);
  });

  test("a typed value that is not known is offered as the student's own and added", async ({ page }) => {
    const server = await open(page);
    await field(page).fill("Zig");
    await expect(page.getByRole("option", { name: /Add .Zig. as your own skill/ })).toBeVisible();
    await page.getByRole("option", { name: /Add .Zig. as your own skill/ }).click();
    await expect(chips(page)).toHaveCount(1);
    expect(server.puts).toHaveLength(0);
  });

  test("already listed skills are not offered again", async ({ page }) => {
    await open(page, { skills: ["Python"] });
    await field(page).fill("pyth");
    await expect(page.getByRole("option", { name: "Python", exact: true })).toHaveCount(0);
  });

  test("opening the list and typing move nothing on the page", async ({ page }) => {
    await open(page, { skills: ["Python", "SQL", "Git"], suggestions: SUGGESTED });
    const spots = () => Promise.all(["skills-count", "skills-list", "skills-find"].map((id) => page.getByTestId(id).boundingBox()));
    const before = await spots();
    await field(page).click();
    await expect(page.getByRole("listbox")).toBeVisible();
    await field(page).fill("k");
    await expect(page.getByRole("listbox")).toBeVisible();
    await field(page).fill("kub");
    await page.waitForTimeout(500);
    expect(await spots()).toEqual(before);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    expect(await spots()).toEqual(before);
  });

  test("focus after a remove goes to the chip that took its place", async ({ page }) => {
    await open(page, { skills: ["Python", "SQL", "Git"] });
    await page.getByRole("button", { name: "Remove Python" }).click();
    await expect(page.getByRole("button", { name: "Remove SQL" })).toBeFocused();
    await page.getByRole("button", { name: "Remove Git" }).click();
    await expect(page.getByRole("button", { name: "Remove SQL" })).toBeFocused(); // the last one: the one before
    await page.getByRole("button", { name: "Remove SQL" }).click();
    await expect(field(page)).toBeFocused();
    await expect(page.getByTestId("skills-empty")).toHaveText("No skills yet. Type one above, or find them in your CV.");
  });

  test("a dirty page passes axe, with the save bar", async ({ page }) => {
    await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Add Docker" }).click();
    await expectNoA11yViolations(page);
    await expectNoHorizontalScroll(page);
  });
});

/* ── US3: manage skills by hand; the profile section; sessions and accounts ─────────────────────────── */

const section = (page: Page) => page.getByTestId("profile-skills-section");

/** The profile page of a student with the given skills state (and, optionally, a stored CV for the CV block). */
async function openProfile(page: Page, initial: Partial<ApiSkillsState> = {}, storedCv = false) {
  await signedInAs(page, "student", EMAIL);
  await mockProfileCatalog.ok(page);
  await mockStudentProfile.ok(page);
  const server = await skillsServer(page, initial);
  const cv = await cvServer(page, storedCv ? cvFixture() : null);
  await page.goto("/app/profile");
  await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
  return { server, cv };
}

test.describe("US3 by hand, without a CV", () => {
  test("add, remove, save, reload: the list is stored; nothing about a CV is asked", async ({ page }) => {
    const server = await open(page, { cv: null, skills: ["Python", "Git"] });
    await addByHand(page, "Rust");
    await addByHand(page, "SQL");
    await page.getByRole("button", { name: "Remove Git" }).click();
    await expect(bar(page)).toContainText("adding 2");
    await expect(bar(page)).toContainText("removing 1");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts).toEqual([{ account_id: 42, skills_version: 1, suggestions_version: 1, skills: ["Python", "Rust", "SQL"] }]);
    expect(server.posts).toHaveLength(0);
    await page.reload();
    await expect(chips(page)).toHaveCount(3);
    for (const name of ["Python", "Rust", "SQL"]) await expect(page.getByTestId("skills-list").locator(`[data-skill="${name}"]`)).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("removing every skill and saving stores an empty list", async ({ page }) => {
    const server = await open(page, { cv: null, skills: ["Python"] });
    await page.getByRole("button", { name: "Remove Python" }).click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts[0].skills).toEqual([]);
    await expect(page.getByTestId("skills-empty")).toHaveText("No skills yet. Type one above.");
  });

  test("100 skills typed one by one: the hundredth disables the field, Save stores all 100, a reload shows them", async ({ page }) => {
    const server = await open(page, { cv: null });
    for (const name of FULL) await addByHand(page, name);
    await expect(chips(page)).toHaveCount(100);
    await expect(field(page)).toBeDisabled();
    await expect(page.getByTestId("skills-count")).toBeFocused();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts[0].skills).toEqual(FULL);
    await page.reload();
    await expect(chips(page)).toHaveCount(100);
    await expect(field(page)).toBeDisabled();
  });

  for (const [reason, name, text] of [
    ["duplicate", "Python", "Python is already in your list."],
    ["too_long", "x".repeat(41), "Use 40 characters or fewer. This name has 41."],
    ["too_many", "Rust", "A profile holds up to 100 skills. Remove one to add another."],
    ["empty", "", "Enter a skill name."],
  ] as const) {
    test(`the server refuses a save with ${reason}: the message under the field, the draft stays, nothing is stored`, async ({ page }) => {
      const server = await open(page, { cv: null, skills: ["Python"] });
      await addByHand(page, "Rust");
      server.rejectSave(reason, name);
      await page.getByRole("button", { name: "Save changes" }).click();
      await expect(card(page)).toContainText(text);
      await expect(page.getByTestId("skills-save-error")).toBeVisible();
      await expect(chips(page)).toHaveCount(2);
      await expect(bar(page)).toBeVisible();
      expect(server.state.skills).toEqual(["Python"]);
    });
  }

  test("a malformed save is a plain failed save", async ({ page }) => {
    const server = await open(page, { cv: null, skills: ["Python"] });
    await addByHand(page, "Rust");
    server.rejectSave("malformed");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-save-error")).toBeVisible();
    await expect(chips(page)).toHaveCount(2);
  });

  test("empty text never reaches the server: Enter in an empty field does nothing", async ({ page }) => {
    const server = await open(page, { cv: null });
    await field(page).focus();
    await page.keyboard.press("Enter");
    await expect(chips(page)).toHaveCount(0);
    await expect(bar(page)).toHaveCount(0);
    expect(server.puts).toHaveLength(0);
  });
});

test.describe("US3 the Skills section of My profile (S1)", () => {
  test("skills: plain chips and Edit skills; no nudge; the owner panel has no Coming soon row", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await openProfile(page, { skills: ["Python", "SQL", "Git"] });
    await expect(page.getByTestId("profile-skills").getByRole("listitem")).toHaveCount(3);
    await expect(section(page).getByRole("button", { name: "Edit skills" })).toBeVisible();
    await expect(page.getByTestId("profile-skills-waiting")).toHaveCount(0);
    await expect(page.getByText("Coming soon")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await section(page).getByRole("button", { name: "Edit skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
    expect(errors).toEqual([]);
  });

  test("none, with a CV: the invitation mentions the CV; Add skills leads to the page", async ({ page }) => {
    await openProfile(page, { skills: [], cv: skillsCvFixture() });
    await expect(page.getByTestId("profile-skills-empty")).toContainText("Type them yourself, or let Novio suggest some from your CV.");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
  });

  test("none, without a CV: the other invitation", async ({ page }) => {
    await openProfile(page, { skills: [], cv: null });
    await expect(page.getByTestId("profile-skills-empty")).toContainText("There are no levels, just yes or no.");
  });

  test("suggestions waiting: the pointer with the count, never chips; Review skills leads to the page", async ({ page }) => {
    await openProfile(page, { skills: ["Python"], suggestions: SUGGESTED });
    const waiting = page.getByTestId("profile-skills-waiting");
    await expect(waiting).toContainText("5 skills found in your CV");
    await expect(waiting).toContainText("They aren't on your profile until you review and save them.");
    await expect(page.getByTestId("profile-skills").getByRole("listitem")).toHaveCount(1);
    await expect(section(page)).not.toContainText("Docker");
    await expectNoA11yViolations(page);
    await waiting.getByRole("button", { name: "Review skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
  });

  test("suggestions only: the pointer alone, no empty invitation", async ({ page }) => {
    await openProfile(page, { skills: [], suggestions: ["Docker"] });
    await expect(page.getByTestId("profile-skills-waiting")).toContainText("1 skill found in your CV");
    await expect(page.getByTestId("profile-skills-empty")).toHaveCount(0);
  });

  test("loading: pill skeletons while the rest of the page is real", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    await skillsServer(page, { skills: ["Python"] });
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    await page.route(/\/api\/student\/skills(\?.*)?$/, async (route) => {
      if (route.request().method() === "GET") await gate;
      return route.fallback();
    });
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    await expect(page.getByTestId("profile-skills-loading")).toBeVisible();
    open();
    await expect(page.getByTestId("profile-skills")).toBeVisible();
  });

  test("load error: an inline alert with Try again, never 'no skills'; the profile stays usable", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    const server = await skillsServer(page, { skills: ["Python"] });
    server.failGet("server", "server");
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-skills-error")).toContainText("Couldn't load your skills");
    await expect(page.getByTestId("profile-skills-empty")).toHaveCount(0);
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("profile-skills")).toContainText("Python");
  });

  test("removing the CV removes the nudge: the skills are read again", async ({ page }) => {
    const { server } = await openProfile(page, { skills: ["Python"], suggestions: SUGGESTED }, true);
    await expect(page.getByTestId("profile-skills-waiting")).toBeVisible();
    const reads = server.gets.length;
    // the server deletes a removed CV's suggestions together with it
    server.elsewhere({ cv: null, suggestions: [], suggestions_version: 2 });
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByRole("button", { name: "Remove CV" }).click();
    await expect(page.getByTestId("cv-none")).toBeVisible();
    await expect(page.getByTestId("profile-skills-waiting")).toHaveCount(0);
    expect(server.gets.length).toBeGreaterThan(reads);
    await expect(page.getByTestId("profile-skills")).toContainText("Python");
  });

  test("the session ended: a 401 on the skills read sends the profile to sign-in like the rest of the app", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    const server = await skillsServer(page);
    server.failGet("unauthorized");
    await mockSignOut.ok(page);
    await page.goto("/app/profile");
    await expect(page).toHaveURL(/\/sign-in/);
  });
});

test.describe("session and account", () => {
  test("session expiry on the Skills page shows no data of the account", async ({ page }) => {
    const server = await open(page, { skills: ["Python-A-Only"], suggestions: ["Docker-A-Only"] });
    await expect(page.getByTestId("skills-list")).toContainText("Python-A-Only");
    server.failWrite("unauthorized");
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-session-ended")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("Python-A-Only");
    await expect(page.locator("body")).not.toContainText("Docker-A-Only");
    await expect(dialog(page)).toHaveCount(0);
  });

  test("account switch: after A signs out and B signs in, A's data is never shown, not even while B's is loading", async ({ page }) => {
    test.skip(page.viewportSize()!.width < 1024, "the account menu is in the header on desktop only");
    const A = { ...account("student", "maya@sdu.edu.kz"), id: 42 };
    const B = { ...account("student", "dana@sdu.edu.kz"), id: 43 };
    let current: typeof A | null = A;
    const A_DATA = { skills: ["Python-A-Only"], suggestions: ["Docker-A-Only"], cv: skillsCvFixture({ file_name: "A_private_CV.pdf" }) };
    const B_DATA = { skills: ["Figma-B-Only"], suggestions: [], cv: null };

    await signedIn(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    await mockSignOut.ok(page);
    await mockOpportunities.empty(page);
    await page.route("**/api/auth/me", (r) =>
      current
        ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: current }) })
        : r.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: { code: "not_signed_in", message: "x" } }) }));
    await page.route("**/api/auth/sign-out", (r) => {
      current = null;
      return r.fulfill({ status: 204 });
    });
    await page.route("**/api/auth/token", (r) => {
      current = B;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: B }) });
    });
    // one skills endpoint that answers by who is signed in; B's answer is held until released
    let releaseB!: () => void;
    const gateB = new Promise<void>((r) => { releaseB = r; });
    await page.route(/\/api\/student\/skills(\?.*)?$/, async (route) => {
      const who = current?.id;
      if (who === 43) await gateB;
      const data = who === 43 ? B_DATA : A_DATA;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...stateFixture({ ...data, account_id: who ?? 0 }), skills_version: who === 43 ? 7 : 1 }) });
    });

    await page.goto("/app/profile/skills");
    await expect(page.getByTestId("skills-list")).toContainText("Python-A-Only");
    await expect(page.getByTestId("skills-find")).not.toContainText("A_private_CV.pdf"); // no file name in the panel
    await expect(page.getByTestId("skills-card")).toBeVisible();

    await page.getByTestId("account-menu").click();
    await page.getByRole("menuitem", { name: /log out|sign out/i }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
    await page.getByLabel("Email").fill("dana@sdu.edu.kz");
    await page.getByLabel("Password", { exact: true }).fill("Correct-horse-9");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);

    // client-side to the Skills page: nothing but a cache could show A's data while B's read is held
    await page.evaluate(() => {
      history.pushState({}, "", "/app/profile/skills");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page.locator("[aria-busy=true]")).toHaveCount(2); // both containers are skeletons
    await expect(page.locator("body")).not.toContainText("Python-A-Only");
    await expect(page.locator("body")).not.toContainText("Docker-A-Only");
    await expect(page.locator("body")).not.toContainText("A_private_CV");
    releaseB();
    await expect(page.getByTestId("skills-list")).toContainText("Figma-B-Only");
    await expect(page.locator("body")).not.toContainText("Python-A-Only");
    await expect(page.getByTestId("skills-no-cv")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── review fixes: accounts, ambiguous starts, the limit's end ─────────────────────────────────────── */

test.describe("ambiguous start, account binding and the limit", () => {
  test("a start with no answer (network): the state is read again, no outcome is invented, nothing runs", async ({ page }) => {
    const server = await open(page);
    server.failStart("network");
    const reads = server.gets.length;
    await find(page).click();
    await expect.poll(() => server.gets.length).toBeGreaterThan(reads);
    await expect(page.getByTestId("skills-outcome")).toHaveCount(0);
    await expect(page.getByTestId("skills-waiting")).toHaveCount(0);
    await expect(toast(page)).toHaveCount(0);
    await expect(find(page)).toBeEnabled();
  });

  test("a start that took place but whose answer was lost: the refetch shows it running", async ({ page }) => {
    const server = await open(page);
    server.failStart("lose-answer");
    await find(page).click();
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    await expect(page.getByTestId("skills-outcome")).toHaveCount(0);
    server.finish("found", SUGGESTED);
    await expect(page.getByTestId("skills-suggestions")).toBeVisible();
  });

  test("a 5xx on start while older suggestions wait: they stay, the state is read again, no outcome and no toast", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    server.failStart("server");
    await page.getByRole("button", { name: "Search again" }).click();
    const reads = server.gets.length;
    await find(page).click();
    await expect.poll(() => server.gets.length).toBeGreaterThan(reads);
    await expect(page.getByTestId("skills-outcome")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add Docker" })).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
  });

  test("every write names the account: PUT, DELETE and POST carry the id of the signed-in account", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await addByHand(page, "Rust");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts[0].account_id).toBe(42);
    server.elsewhere({ suggestions: ["Kubernetes"], suggestions_version: 5 });
    await expect(page.getByRole("button", { name: "Search again" })).toHaveCount(0); // not yet polled
    await page.reload();
    await page.getByRole("button", { name: "Dismiss all" }).click();
    await page.getByRole("button", { name: "Dismiss suggestions" }).click();
    await expect(toast(page).filter({ hasText: "Suggestions dismissed" })).toBeVisible();
    await page.getByRole("button", { name: "Find skills" }).click();
    expect(server.posts[0].account_id).toBe(42);
    expect(server.deletes).toHaveLength(1);
  });

  test("409 account_changed on save: the account is read again, nothing is written, the draft stays", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    let meReads = 0;
    await page.route("**/api/auth/me", (r) => {
      meReads += 1;
      return r.fallback();
    });
    const server = await skillsServer(page, { skills: ["Python"] });
    await page.goto("/app/profile/skills");
    await expect(find(page)).toBeVisible();
    await addByHand(page, "Rust");
    server.failWrite("account-changed");
    const before = meReads;
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect.poll(() => meReads).toBeGreaterThan(before);
    await expect(toast(page)).toHaveCount(0);
    await expect(page.getByTestId("skills-notice-changed")).toHaveCount(0);
    await expect(page.getByTestId("skills-save-error")).toHaveCount(0);
    await expect(chips(page)).toHaveCount(2); // nothing was written, nothing dropped
    expect(server.state.skills).toEqual(["Python"]);
  });

  test("409 account_changed on start: the account is read again and nothing runs", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    let meReads = 0;
    await page.route("**/api/auth/me", (r) => {
      meReads += 1;
      return r.fallback();
    });
    const server = await skillsServer(page);
    await page.goto("/app/profile/skills");
    await expect(find(page)).toBeVisible();
    server.failStart("account-changed");
    const before = meReads;
    await find(page).click();
    await expect.poll(() => meReads).toBeGreaterThan(before);
    await expect(page.getByTestId("skills-waiting")).toHaveCount(0);
    await expect(page.getByTestId("skills-outcome")).toHaveCount(0);
  });

  test("a state for another account is dropped, never shown, and the account is read again", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    let meReads = 0;
    await page.route("**/api/auth/me", (r) => {
      meReads += 1;
      return r.fallback();
    });
    const server = await skillsServer(page, {
      skills: ["Python"],
      analysis: analysis({ running: { id: "run-9", started_at: secondsBefore(T0, 5), sent_at: null } }),
    });
    await page.goto("/app/profile/skills");
    await expect(page.getByTestId("skills-waiting")).toBeVisible();
    const before = meReads;
    // the next poll answers for someone else
    server.elsewhere({ account_id: 99, skills: ["Other-Only"], suggestions: ["Other-Suggestion"], cv: skillsCvFixture({ file_name: "Other_CV.pdf" }) });
    await expect.poll(() => meReads).toBeGreaterThan(before);
    await page.waitForTimeout(500);
    await expect(page.locator("body")).not.toContainText("Other-Only");
    await expect(page.locator("body")).not.toContainText("Other-Suggestion");
    await expect(page.locator("body")).not.toContainText("Other_CV");
  });

  test("a write answered with a state of another account writes nothing to the page", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await skillsServer(page, { skills: ["Python"] });
    const original = "**/api/student/skills";
    await page.goto("/app/profile/skills");
    await expect(find(page)).toBeVisible();
    await addByHand(page, "Rust");
    await page.route(original, async (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ...stateFixture({ skills: ["Other-Only"] }), account_id: 99 }),
      });
    });
    await page.getByRole("button", { name: "Save changes" }).click();
    await page.waitForTimeout(500);
    await expect(page.locator("body")).not.toContainText("Other-Only");
    await expect(toast(page)).toHaveCount(0);
  });
});

test.describe("the limit's end", () => {
  test("the state is read once more at resets_at: Find skills comes back without a reload", async ({ page }) => {
    await page.clock.install({ time: new Date(T0) });
    const server = await open(page, {
      analysis: analysis({ remaining: 0, resets_at: new Date(Date.parse(T0) + 3600_000).toISOString().replace(".000Z", "Z") }),
    });
    await expect(page.getByTestId("skills-limit")).toBeVisible();
    await expect(find(page)).toHaveCount(0);
    const reads = server.gets.length;
    await page.clock.runFor(3500_000); // not yet
    expect(server.gets.length).toBe(reads);
    server.elsewhere({ analysis: analysis({ remaining: 5, resets_at: null }) });
    await page.clock.runFor(200_000); // past the reset time
    await expect(find(page)).toBeVisible();
    await expect(page.getByTestId("skills-limit")).toHaveCount(0);
    expect(server.gets.length).toBe(reads + 1); // exactly one read for it
  });
});

test.describe("the account changes on the same tab", () => {
  test("session expiry on My profile as A, then B signs in: none of A's profile, CV or skills is ever shown", async ({ page }) => {
    const A = account("student", "maya@sdu.edu.kz");
    const B = { ...account("student", "dana@sdu.edu.kz"), id: 43 };
    let current: typeof A | null = A;
    const json = (body: unknown, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
    const PROFILE_A = studentProfileFixture({ full_name: "Maya Akhmetova", about: "A-private-about" });
    const PROFILE_B = studentProfileFixture({ full_name: "Dana Serik", about: null });

    await mockProfileCatalog.ok(page);
    await mockOpportunities.empty(page);
    await page.route("**/api/auth/me", (r) => (current ? r.fulfill(json({ account: current })) : r.fulfill(json({ detail: { code: "not_signed_in", message: "x" } }, 401))));
    await page.route("**/api/auth/token", (r) => {
      current = B;
      return r.fulfill(json({ account: B }));
    });
    let releaseB!: () => void;
    const gateB = new Promise<void>((r) => { releaseB = r; });
    let expired = false;
    // profile, CV and skills answer by who is signed in; B's answers wait for the test, A's skills read fails with 401 once expired
    await page.route("**/api/student/profile", async (r) => {
      if (current?.id === 43) { await gateB; return r.fulfill(json(PROFILE_B)); }
      return r.fulfill(json(PROFILE_A));
    });
    await page.route(/\/api\/student\/cv(\?.*)?$/, async (r) => {
      if (current?.id === 43) { await gateB; return r.fulfill(json({ cv: null, limits: { formats: ["pdf"], max_bytes: 5242880 } })); }
      return r.fulfill(json({ cv: cvFixture({ file_name: "A_private_CV.pdf" }), limits: { formats: ["pdf"], max_bytes: 5242880 } }));
    });
    await page.route(/\/api\/student\/skills(\?.*)?$/, async (r) => {
      if (current?.id === 43) { await gateB; return r.fulfill(json(stateFixture({ account_id: 43, skills: ["Figma-B-Only"], cv: null }))); }
      if (expired) return r.fulfill(json({ detail: { code: "not_signed_in", message: "x" } }, 401));
      return r.fulfill(json(stateFixture({ skills: ["Python-A-Only"], cv: skillsCvFixture({ file_name: "A_private_CV.pdf" }) })));
    });
    // 008: My profile also reads the profile analysis of whoever is signed in (the entry's target)
    await page.route(/\/api\/student\/profile-analysis(\?.*)?$/, (r) =>
      r.fulfill(json(analysisState({ account_id: current?.id ?? 0, complete: false, skills_count: 0, fields: [] }))));

    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    await expect(page.getByTestId("profile-skills")).toContainText("Python-A-Only");
    await expect(page.getByTestId("cv-stored")).toContainText("A_private_CV.pdf");

    // A's session ends: the next read of the skills is a 401, and the app leaves for sign-in
    expired = true;
    current = null;
    await page.evaluate(() => {
      history.pushState({}, "", "/app/opportunities");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.evaluate(() => {
      history.pushState({}, "", "/app/profile");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page).toHaveURL(/\/sign-in/);
    // sign-in as B on this tab
    await expect(page.getByLabel("Email")).toBeVisible();
    await page.getByLabel("Email").fill("dana@sdu.edu.kz");
    await page.getByLabel("Password", { exact: true }).fill("Correct-horse-9");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);

    // B's reads are held: only a cache could show A's data now
    for (const secret of ["Maya Akhmetova", "A-private-about", "A_private_CV", "Python-A-Only"]) {
      await expect(page.locator("body")).not.toContainText(secret);
    }
    releaseB();
    await expect(page.getByTestId("profile-identity")).toContainText("Dana Serik");
    await expect(page.getByTestId("profile-skills")).toContainText("Figma-B-Only");
    for (const secret of ["Maya Akhmetova", "A-private-about", "A_private_CV", "Python-A-Only"]) {
      await expect(page.locator("body")).not.toContainText(secret);
    }
  });
});
