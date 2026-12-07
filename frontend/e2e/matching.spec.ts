import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { matchRow, matched, mockMatches, noMatches, noSkills, tenRows } from "./support/matching-api";
import { detailFixture, mockOpportunities, mockOpportunity, scoredMatch, signedInStudent } from "./support/opportunities-api";
import { skillsServer } from "./support/skills-api";

/*
 * Feature 010-opportunity-matching — S1 Matches (US1). The API is mocked with page.route (support/matching-api.ts);
 * contract: specs/010-opportunity-matching/contracts/matching-api.md, client rule FR-011b. Wide-screen tests run in the
 * desktop project, the dialog below 1024 in the mobile one.
 */

const PATH = "/app/matches";
const rows = (page: Page) => page.getByTestId("match-row");
const row = (page: Page, id: number) => page.locator(`[data-testid="match-row"][data-id="${id}"]`);
const reason = (page: Page) => page.getByTestId("match-reason");

// every free-text field at its allowed maximum (src/vacancies/schemas.py, src/profiles/schemas.py), unbroken
const LONG_TITLE = "T".repeat(120);
const LONG_SKILL = "R0".padEnd(40, "R");
const LONG_COMPANY = "C".repeat(120);
const LONG_DURATION = "D".repeat(60);
const LONG_REASON = `You know ${"S".repeat(40)} and SQL; ${"X".repeat(500)} is the gap.`;
const skillNames = (prefix: string) => Array.from({ length: 10 }, (_, i) => `${prefix}${i}`.padEnd(40, prefix));
const longRows = (title = LONG_TITLE) => [
  matchRow(1, 90, { title, company: { name: LONG_COMPANY }, duration: LONG_DURATION, required_skills: skillNames("R"), nice_skills: skillNames("N") }),
  ...tenRows().slice(1),
].map((r, i) => (i === 0
  ? { ...r, reason_text: LONG_REASON, reason_source: "ai" as const, match: { ...r.match, reason: LONG_REASON, required: { have: skillNames("R").slice(0, 5), lack: skillNames("R").slice(5) }, nice: { have: skillNames("N").slice(0, 5), lack: skillNames("N").slice(5) } } }
  : r));
/** Descendants of `root` that stick out past its right edge (sr-only helpers excluded). */
const sticksOut = (root: Locator) =>
  root.evaluate((r) => {
    const edge = r.getBoundingClientRect().right + 1;
    return Array.from(r.querySelectorAll("*"))
      .filter((e) => !e.closest(".sr-only") && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > edge)
      .map((e) => `${e.tagName}.${e.className}`);
  });
/** No sideways scroll, nothing outside `root`, and every kit icon at its drawn size. */
async function expectContained(page: Page, root: Locator, width: number) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  expect(await sticksOut(root)).toEqual([]);
  const squeezed = await root.evaluate((r) =>
    Array.from(r.querySelectorAll("svg[focusable=false]"))
      .filter((e) => !e.closest(".ui-button__icon")) // button icons animate in
      .filter((e) => e.getBoundingClientRect().width > 0 && Math.abs(e.getBoundingClientRect().width - Number(e.getAttribute("width"))) > 0.5)
      .map((e) => e.getAttribute("width") + "→" + e.getBoundingClientRect().width));
  expect(squeezed).toEqual([]);
}
const noSideways = async (page: Page, width: number) =>
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

test.beforeEach(async ({ page }) => {
  await signedInStudent(page);
});

test.describe("Matches, wide screen", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  for (const width of [1440, 1024]) test(`S1 every free-text field at its maximum stays contained at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mockMatches(page, { body: matched(longRows()) });
    await page.goto(PATH);
    const pane = page.getByTestId("match-pane");
    await expect(pane).toContainText(LONG_TITLE);
    await expectContained(page, page.locator("main"), width);
    await expectContained(page, pane, width);
  });

  for (const width of [1440, 1024]) test(`a long skill name inside the reason sentence stays inside the pane at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await mockMatches(page, { body: matched(longRows()) });
    await page.goto(PATH);
    await expect(page.getByTestId("match-reason")).toHaveText(LONG_REASON);
    await noSideways(page, width);
    expect(await sticksOut(page.getByTestId("match-why"))).toEqual([]);
    expect(await sticksOut(page.getByTestId("match-pane"))).toEqual([]);
  });

  test("a 120-character unbroken title and a 40-character skill stay inside the pane at 1024 px", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await mockMatches(page, { body: matched(longRows()) });
    await page.goto(PATH);
    const pane = page.getByTestId("match-pane");
    await expect(pane).toContainText(LONG_TITLE);
    await noSideways(page, 1024);
    const card = pane.getByTestId("pane-percent");
    const paneBox = (await pane.boundingBox())!;
    const pct = (await card.boundingBox())!;
    expect(pct.x + pct.width).toBeLessThanOrEqual(paneBox.x + paneBox.width);
    expect(pct.x + pct.width).toBeLessThanOrEqual(1024);
    await expect(pane.getByTestId("skill-lines")).toContainText(LONG_SKILL);
    await expect(pane).toContainText(LONG_COMPANY);
    expect(await sticksOut(pane)).toEqual([]);
    // the index row keeps title and company inside the index card
    expect(await sticksOut(page.getByRole("tablist"))).toEqual([]);
    expect(await sticksOut(page.getByTestId("match-why"))).toEqual([]);
  });

  test("US1: ten rows by percent with bars, the first one in the pane with its sentence", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockMatches(page);
    await page.goto(PATH);

    await expect(page.getByRole("heading", { level: 1, name: "Your matches" })).toBeVisible();
    await expect(rows(page)).toHaveCount(10);
    const scores = await page.getByTestId("match-percent").evaluateAll((els) => els.map((e) => Number(e.getAttribute("data-score"))));
    expect(scores).toEqual([90, 84, 78, 72, 66, 60, 54, 48, 42, 36]);
    await expect(row(page, 1).locator("[data-level]").first()).toBeVisible();

    const pane = page.getByTestId("match-pane");
    await expect(pane).toContainText("Match role 1");
    await expect(pane).toContainText("Company 1");
    await expect(page.getByTestId("pane-percent")).toHaveAttribute("data-score", "90");
    await expect(page.getByTestId("skill-lines")).toContainText("On your profile");
    await expect(page.getByTestId("skill-lines")).toContainText("Not on your profile");
    await expect(page.getByTestId("match-why")).toContainText("Why it matches");
    await expect(reason(page)).toHaveText("Python and SQL are on your profile; Docker is not. (1)");
    await expect(reason(page)).toHaveAttribute("data-source", "skills");
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  });

  test("US1: the arrow keys, Home and End move the selection and keep it in the address", async ({ page }) => {
    await mockMatches(page);
    await page.goto(PATH);
    await row(page, 1).focus();

    await page.keyboard.press("ArrowDown");
    await expect(row(page, 2)).toHaveAttribute("aria-selected", "true");
    await expect(row(page, 2)).toBeFocused();
    await expect(page.getByTestId("match-pane")).toContainText("Match role 2");
    await expect(page).toHaveURL(/selected=2$/);

    await page.keyboard.press("End");
    await expect(row(page, 10)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Home");
    await expect(row(page, 1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowUp");
    await expect(row(page, 1)).toBeFocused();

    await row(page, 4).click();
    await expect(page.getByTestId("pane-percent")).toHaveAttribute("data-score", "72");
    await expect(page).toHaveURL(/selected=4$/);
  });

  test("US1: Open opportunity, then Back restores the selected row and its focus; Matches stays current", async ({ page }) => {
    await mockMatches(page);
    await mockOpportunity.ok(page, detailFixture({ id: 3, title: "Match role 3" }));
    await page.goto(PATH);
    await row(page, 3).click();
    await page.getByTestId("open-match").click();

    await expect(page).toHaveURL(/\/app\/opportunities\/3\?from=matches$/);
    await expect(page.getByRole("heading", { name: "Match role 3" }).first()).toBeVisible();
    const current = page.getByRole("navigation", { name: "Main" }).locator('a[aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveText("Matches");
    await page.getByRole("main").getByRole("link", { name: "Matches" }).click();

    await expect(page).toHaveURL(/\/app\/matches\?selected=3$/);
    await expect(row(page, 3)).toHaveAttribute("aria-selected", "true");
    await expect(row(page, 3)).toBeFocused();
    await expect(page.getByTestId("match-pane")).toContainText("Match role 3");
  });

  test("US1: the browser Back also restores the selection", async ({ page }) => {
    await mockMatches(page);
    await mockOpportunity.ok(page, detailFixture({ id: 5 }));
    await page.goto(PATH);
    await row(page, 5).click();
    await page.getByTestId("open-match").click();
    await expect(page).toHaveURL(/from=matches/);
    await page.goBack();
    await expect(row(page, 5)).toHaveAttribute("aria-selected", "true");
    await expect(row(page, 5)).toBeFocused();
  });

  test("US1: Back when the selected row left the set selects and focuses the first row", async ({ page }) => {
    const api = await mockMatches(page);
    await mockOpportunity.ok(page, detailFixture({ id: 3 }));
    await page.goto(PATH);
    await row(page, 3).click();
    await page.getByTestId("open-match").click();
    await expect(page).toHaveURL(/from=matches/);

    api.body = matched(tenRows().filter((r) => r.id !== 3));
    await page.getByRole("main").getByRole("link", { name: "Matches" }).click();

    await expect(rows(page)).toHaveCount(9);
    await expect(row(page, 1)).toHaveAttribute("aria-selected", "true");
    await expect(row(page, 1)).toBeFocused();
    await expect(page.getByTestId("match-pane")).toContainText("Match role 1");
  });

  test("US1: an AI sentence replaces the skill sentence in place; rows and order stay", async ({ page }) => {
    await page.clock.install();
    const api = await mockMatches(page, { body: matched(tenRows(), true) });
    await page.goto(PATH);
    await expect(rows(page)).toHaveCount(10);
    await expect(reason(page)).toHaveAttribute("data-source", "skills");
    await row(page, 4).click();
    await expect(reason(page)).toHaveAttribute("data-source", "skills");
    const before = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));

    api.body = matched(tenRows().map((r) => matchRow(r.id, r.match.percent!, { ai: `AI sentence ${r.id}` })), false);
    await page.clock.runFor(10_000);

    await expect(reason(page)).toHaveAttribute("data-source", "ai");
    await expect(reason(page)).toHaveText("AI sentence 4");
    await expect(row(page, 4)).toHaveAttribute("aria-selected", "true");
    expect(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")))).toEqual(before);

    // no more reads once nothing is pending
    const seen = api.requests;
    await page.clock.runFor(30_000);
    expect(api.requests).toBe(seen);
  });

  test("US1: a re-read with a removed row, a changed rev or a new row changes nothing else", async ({ page }) => {
    await page.clock.install();
    const api = await mockMatches(page, { body: matched(tenRows(), true) });
    await page.goto(PATH);
    await expect(rows(page)).toHaveCount(10);
    const before = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));

    // row 1 left, row 2 has another rev, row 11 is new, row 3 is the same row with its sentence ready
    api.body = matched(
      [
        matchRow(2, 84, { ai: "AI sentence 2", rev: "rev-2-changed" }),
        matchRow(3, 78, { ai: "AI sentence 3" }),
        matchRow(11, 99, { ai: "AI sentence 11" }),
        ...tenRows().filter((r) => r.id > 3),
      ],
      true,
    );
    await page.clock.runFor(10_000);

    await row(page, 3).click();
    await expect(reason(page)).toHaveText("AI sentence 3");
    await row(page, 2).click();
    await expect(reason(page)).toHaveAttribute("data-source", "skills");
    await expect(page.getByTestId("pane-percent")).toHaveAttribute("data-score", "84");
    await row(page, 1).click();
    await expect(page.getByTestId("match-pane")).toContainText("Match role 1");
    await expect(row(page, 11)).toHaveCount(0);
    expect(await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")))).toEqual(before);
  });

  test("US1: a failed re-read is ignored and the next one still works", async ({ page }) => {
    await page.clock.install();
    const api = await mockMatches(page, { body: matched(tenRows(), true) });
    await page.goto(PATH);
    await expect(rows(page)).toHaveCount(10);

    api.fail = "server";
    await page.clock.runFor(10_000);
    await expect(page.getByTestId("matches-error")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(10);
    await expect(reason(page)).toHaveAttribute("data-source", "skills");

    api.fail = "network";
    await page.clock.runFor(10_000);
    await expect(rows(page)).toHaveCount(10);

    api.fail = null;
    api.body = matched(tenRows().map((r) => matchRow(r.id, r.match.percent!, { ai: `AI sentence ${r.id}` })), false);
    await page.clock.runFor(10_000);
    await expect(reason(page)).toHaveText("AI sentence 1");
  });

  test("US1: coming back within 30 s shows the fresh answer, never the cached one", async ({ page }) => {
    const api = await mockMatches(page);
    await mockOpportunities.serve(page, []);
    await page.goto(PATH);
    await expect(row(page, 1)).toContainText("Match role 1");

    await page.getByRole("link", { name: "Opportunities", exact: true }).first().click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);

    api.body = matched([matchRow(1, 88, { title: "Fresh role" })]);
    api.delayMs = 600;
    await page.getByRole("link", { name: "Matches", exact: true }).first().click();
    await expect(page.getByTestId("matches-loading")).toBeVisible();
    await expect(page.getByText("Match role 1")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(1);
    await expect(row(page, 1)).toContainText("Fresh role");
    expect(api.requests).toBe(2);
  });

  test("US1: loading shows the skeleton in the shape of the page", async ({ page }) => {
    await mockMatches(page, { delayMs: 800 });
    await page.goto(PATH);
    await expect(page.getByTestId("matches-loading")).toBeVisible();
    await expect(page.getByText("Loading your matches")).toBeAttached();
    await expectNoA11yViolations(page);
    await expect(rows(page)).toHaveCount(10);
  });

  test("US1: no matches", async ({ page }) => {
    await mockMatches(page, { body: noMatches() });
    await page.goto(PATH);
    const empty = page.getByTestId("matches-none");
    await expect(empty).toContainText("No matches from your skills right now");
    await expect(empty.getByRole("button", { name: "Review your skills" })).toBeVisible();
    await expectNoA11yViolations(page);
    await empty.getByRole("button", { name: "Browse all opportunities" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
  });

  test("US1: no skills", async ({ page }) => {
    await mockMatches(page, { body: noSkills() });
    await page.goto(PATH);
    const empty = page.getByTestId("matches-no-skills");
    await expect(empty).toContainText("Add your skills to see your matches");
    await expect(empty.getByRole("button", { name: "Browse all opportunities" })).toBeVisible();
    await expectNoA11yViolations(page);
    await empty.getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills$/);
  });

  test("US1: an error offers Try again and recovers", async ({ page }) => {
    const api = await mockMatches(page, { fail: "server" });
    await page.goto(PATH);
    const error = page.getByTestId("matches-error");
    await expect(error).toContainText("Couldn't load your matches");
    await expectNoA11yViolations(page);

    api.fail = null;
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByTestId("matches-error")).toHaveCount(0);
    await expect(row(page, 1)).toBeFocused();
    await expectNoA11yViolations(page);
  });

  test("US1: a network failure is the same error state", async ({ page }) => {
    await mockMatches(page, { fail: "network" });
    await page.goto(PATH);
    await expect(page.getByTestId("matches-error").getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

test.describe("Matches, below 1024", () => {
  test.skip(({ isMobile }) => !isMobile, "narrow behaviour");

  test("a 40-character skill chip does not make the dialog or the page scroll sideways at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockMatches(page, { body: matched(longRows("Match role 1")) });
    await mockOpportunity.ok(page, detailFixture({ id: 1 }));
    await page.goto(PATH);
    await noSideways(page, 390);
    expect(await sticksOut(page.getByRole("list", { name: "Your matches, best first" }))).toEqual([]);
    await row(page, 1).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("skill-lines")).toContainText(LONG_SKILL);
    expect(await sticksOut(dialog)).toEqual([]);
    const overflow = await dialog.evaluate((d) => [d, ...Array.from(d.querySelectorAll("*"))].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible" && !e.classList.contains("sr-only")).map((e) => e.tagName + "." + e.className + " " + e.scrollWidth + ">" + e.clientWidth));
    expect(overflow).toEqual([]);
    await noSideways(page, 390);
  });

  test("US1: the index is the page; a row opens the dialog; resizing past 1024 closes it and focuses the row", async ({ page }) => {
    await mockMatches(page);
    await mockOpportunity.ok(page, detailFixture({ id: 2 }));
    await page.goto(PATH);

    await expect(rows(page)).toHaveCount(10);
    await expect(page.getByTestId("match-pane")).toHaveCount(0);
    await expectNoA11yViolations(page);

    await row(page, 2).click();
    const dialog = page.getByRole("dialog", { name: "Match role 2" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("match-why")).toContainText("Why it matches");
    await expect(dialog.getByTestId("skill-lines")).toBeVisible();
    await expect(dialog.getByTestId("pane-percent")).toHaveAttribute("data-score", "84");
    await expectNoA11yViolations(page);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(dialog).toBeHidden();
    await expect(row(page, 2)).toBeFocused();
    await expect(page.getByTestId("match-pane")).toContainText("Match role 2");
  });

  test("S1 every free-text field at its maximum stays contained at 390 px (index and dialog)", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockMatches(page, { body: matched(longRows()) });
    await page.goto(PATH);
    await expectContained(page, page.locator("main"), 390);
    await row(page, 1).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("match-reason")).toHaveText(LONG_REASON);
    await expectContained(page, dialog, 390);
  });

  test("a 120-character unbroken title and an 80-character company stay inside the index and the dialog at 390 px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockMatches(page, { body: matched(longRows()) });
    await page.goto(PATH);
    await noSideways(page, 390);
    expect(await sticksOut(page.getByRole("list", { name: "Your matches, best first" }))).toEqual([]);
    await row(page, 1).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText(LONG_COMPANY);
    await expect(dialog.getByTestId("match-reason")).toHaveText(LONG_REASON);
    expect(await sticksOut(dialog)).toEqual([]);
    await noSideways(page, 390);
  });

  test("US1: Open opportunity from the dialog, then Back to Matches", async ({ page }) => {
    await mockMatches(page);
    await mockOpportunity.ok(page, detailFixture({ id: 4 }));
    await page.goto(PATH);
    await row(page, 4).click();
    await page.getByRole("dialog").getByTestId("open-match").click();
    await expect(page).toHaveURL(/\/app\/opportunities\/4\?from=matches$/);
    await page.getByRole("main").getByRole("link", { name: "Matches" }).click();
    await expect(page).toHaveURL(/\/app\/matches\?selected=4$/);
    await expect(row(page, 4)).toBeFocused();
  });
});

test.describe("Match freshness after a save", () => {
  test.skip(({ isMobile }) => isMobile, "client-side navigation is the same on mobile");

  /** In-app navigation without a reload: the query cache must survive it. */
  const goTo = (page: Page, path: string) =>
    page.evaluate((to) => { window.history.pushState({}, "", to); window.dispatchEvent(new PopStateEvent("popstate")); }, path);

  test("details opened after a skills save show the new percent, not the cached one", async ({ page }) => {
    let percent = 73;
    await page.route(/\/api\/student\/opportunities\/1(\?.*)?$/, (route) =>
      route.request().method() !== "GET" ? route.fallback()
        : route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(detailFixture({ id: 1, match: scoredMatch({ percent }) })) }));
    await skillsServer(page, { skills: ["Python"] });
    await page.goto("/app/opportunities/1");
    await expect(page.getByTestId("decision-panel").getByTestId("match-percent")).toHaveAttribute("data-score", "73");

    await goTo(page, "/app/profile/skills");
    await page.getByRole("combobox", { name: "Add a skill" }).fill("Rust");
    await page.keyboard.press("Enter");
    percent = 88; // the server now scores the opportunity higher
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByTestId("skills-bar")).toHaveCount(0);

    await goTo(page, "/app/opportunities/1?from=matches");
    await expect(page.getByTestId("decision-panel").getByTestId("match-percent")).toHaveAttribute("data-score", "88");
  });
});
