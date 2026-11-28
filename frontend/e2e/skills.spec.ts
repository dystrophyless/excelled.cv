import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { signedInAs as signedIn } from "./support/auth-api";
import { mockStudentProfile } from "./support/profiles-api";
import { skillsServer, skillsCvFixture, T0, type ApiOutcome, type ApiSkillsState } from "./support/skills-api";

/*
 * Feature 007-cv-skills, US1 (find skills in the CV): the Skills page /app/profile/skills (ui-spec S2).
 * The API is mocked with page.route (support/skills-api.ts); contract: specs/007-cv-skills/contracts/skills-api.md.
 * Runs on desktop and mobile. Review, edit and save (US2) are only smoke-tested here; the full set follows with US2.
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

  test("a CV and no suggestions: the file, the notice beside Find skills, saved skills as chips", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await open(page, { skills: ["Python", "SQL"] });
    await expect(page.getByTestId("skills-file")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("skills-file")).toContainText("PDF · 482 KB · Uploaded 25 Nov 2026");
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

  test("suggestions waiting: Found in your CV with Not saved chips; Search again is folded; saved skills stay saved", async ({ page }) => {
    await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await expect(page.getByRole("heading", { name: "Found in your CV" })).toBeVisible();
    await expect(page.getByTestId("skills-suggestions")).toContainText("Not saved");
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
    expect(server.posts).toEqual([{ cv_id: "cv-1" }]);
    await expect(page.getByTestId("skills-elapsed")).toContainText(/Elapsed\s*0:0\d/);
    await expect(page.getByTestId("skills-waiting")).toContainText("Checking your file");
    await expect(page.getByTestId("skills-waiting")).toContainText("Read your CV");
    await expect(page.getByTestId("skills-leave-hint")).toHaveText("You can leave this page, or keep adding skills. The suggestions wait here.");
    await expect(page.getByRole("status").filter({ hasText: "Checking your file." })).toBeAttached();
    await expectNoA11yViolations(page);

    server.markSent();
    await expect(page.getByTestId("skills-waiting")).toContainText("Sent to the AI service, reading your CV");
    await expect(page.getByTestId("skills-waiting")).toContainText("This takes up to a minute.");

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
    await expect(page.getByTestId("skills-file")).toContainText("Maya_Akhmetova_CV_2026.pdf");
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
      await expect(page.getByTestId("skills-file")).toContainText("Maya_Akhmetova_CV.pdf");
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

  test("a start that never reached the server: the failed outcome, nothing runs", async ({ page }) => {
    const server = await open(page);
    server.failStart("network");
    await find(page).click();
    await expect(page.getByTestId("skills-outcome")).toHaveAttribute("data-outcome", "failed");
    await expect(page.getByTestId("skills-waiting")).toHaveCount(0);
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

  test("a start that is refused while older suggestions wait: the same toast, the suggestions stay", async ({ page }) => {
    const server = await open(page, { suggestions: SUGGESTED });
    server.failStart("server");
    await page.getByRole("button", { name: "Search again" }).click();
    await find(page).click();
    await expect(toast(page)).toContainText("Couldn't find skills. Your earlier suggestions are still here.");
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

test.describe("editing (smoke; the full set follows with US2)", () => {
  test("a skill typed by hand is unsaved until Save; Save sends the versions and the list in order", async ({ page }) => {
    const server = await open(page, { skills: ["Python"], suggestions: SUGGESTED });
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    await page.getByRole("button", { name: "Add Docker" }).click();
    await expect(page.getByTestId("skills-bar")).toContainText("Unsaved changes");
    await expect(page.getByTestId("skills-bar")).toContainText("adding 2");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(toast(page)).toContainText("Skills saved");
    expect(server.puts).toEqual([{ skills_version: 1, suggestions_version: 1, skills: ["Python", "Rust", "Docker"] }]);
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
