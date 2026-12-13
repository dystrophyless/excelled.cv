import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { mockSignOut, signedInAs, signedOut } from "./support/auth-api";
import {
  ACCOUNTANT, ACCOUNTANT_NONE, OLD_NO_FIELD, QA, ACCOUNT_ID, FRONTEND, MADE_AT, PM, RESETS_AT, UIUX, answers, careerServer, resultOf, stateFixture, withResult,
  type ApiCareerState,
} from "./support/career-api";
import { detailFixture, mockOpportunity, signedInStudent } from "./support/opportunities-api";
import { mockProfileCatalog, newStudent, studentProfileFixture, studentServer } from "./support/profiles-api";

/*
 * Feature 013-career-recommendations, US1 (part 1): S1 Ask, S2 Result and S3 Change answers at /app/career (ui-spec § 2).
 * The API is mocked with page.route (support/career-api.ts); contract: specs/013-career-recommendations/contracts/career-api.md.
 * The real AI service is never called. Desktop at 1440; the @mobile tests check the layout at 390 on the new page only.
 */

const PATH = "/app/career";
const QUESTION = "What kind of work would you enjoy?";

const box = (page: Page, label: string) => page.getByRole("checkbox", { name: label, exact: true });
const submit = (page: Page) => page.getByTestId("career-submit");
const trays = (page: Page) => page.getByTestId("direction");
const said = (page: Page) => page.getByTestId("career-said");
const directionsHeading = (page: Page) => page.getByRole("heading", { level: 2, name: "Your directions" });

/** A signed-in student with a profile and the career server in the given state; opens the page. */
async function open(page: Page, initial: Partial<ApiCareerState> = {}, path = PATH) {
  await signedInStudent(page);
  const server = await careerServer(page, initial);
  await page.goto(path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  return server;
}

test.describe("S1 Ask", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("first visit: the question, 12 tiles and Not sure yet, nothing picked", async ({ page }) => {
    await open(page);
    await expect(page.getByRole("heading", { level: 1, name: QUESTION })).toBeVisible();
    await expect(page.getByText("Pick up to 3. Your directions come from these and your profile.")).toBeVisible();
    await expect(page.getByTestId("career-ask").getByRole("checkbox")).toHaveCount(13);
    await expect(page.getByTestId("career-ask").getByRole("checkbox", { checked: true })).toHaveCount(0);
    await expect(page.getByTestId("pick-count")).toHaveText("0 of 3 picked");
    await expect(submit(page)).toHaveText("Get my directions");
    await expectNoA11yViolations(page);
  });

  test("prefilled from the profile's looking-for: the mapped tile is picked", async ({ page }) => {
    await open(page, { prefill: ["build-software"] });
    await expect(box(page, "Write code")).toBeChecked();
    await expect(page.getByTestId("pick-count")).toHaveText("1 of 3 picked");
    await expectNoA11yViolations(page);
  });

  test("Get my directions with nothing picked: the group error, focus on the first tile, nothing is sent", async ({ page }) => {
    const server = await open(page);
    await submit(page).click();
    await expect(page.getByTestId("kinds").getByRole("alert")).toHaveText("Pick at least one, or choose Not sure yet");
    await expect(box(page, "Write code")).toBeFocused();
    expect(server.puts).toHaveLength(0);
    await expectNoA11yViolations(page);
    // picking a tile clears the message
    await box(page, "Write code").check();
    await expect(page.getByTestId("kinds").getByRole("alert")).toHaveCount(0);
  });

  test("three picks is the cap: the other tiles are disabled, the count and the live region say so, unchecking one frees them", async ({ page }) => {
    await open(page);
    for (const label of ["Write code", "Design screens and visuals", "Work with data"]) await box(page, label).check();
    await expect(page.getByTestId("pick-count")).toHaveText("3 of 3 picked · Uncheck one to swap");
    await expect(page.getByTestId("cap-said")).toHaveText("3 picked. Uncheck one to swap.");
    await expect(box(page, "Test software")).toBeDisabled();
    await expect(box(page, "Not sure yet")).toBeEnabled();
    await expect(box(page, "Write code")).toBeEnabled();
    await expectNoA11yViolations(page);
    await box(page, "Write code").uncheck();
    await expect(box(page, "Test software")).toBeEnabled();
    await expect(page.getByTestId("pick-count")).toHaveText("2 of 3 picked");
    await expect(page.getByTestId("cap-said")).toHaveText("");
  });

  test("Not sure yet clears the tiles, and picking a tile clears Not sure yet", async ({ page }) => {
    await open(page);
    await box(page, "Write code").check();
    await box(page, "Work with data").check();
    await box(page, "Not sure yet").check();
    await expect(page.getByTestId("career-ask").getByRole("checkbox", { checked: true })).toHaveCount(1);
    await expect(box(page, "Write code")).not.toBeChecked();
    await expect(page.getByTestId("pick-count")).toHaveText("Not sure yet");
    await expectNoA11yViolations(page);
    await box(page, "Test software").check();
    await expect(box(page, "Not sure yet")).not.toBeChecked();
    await expect(page.getByTestId("pick-count")).toHaveText("1 of 3 picked");
  });

  test("Get my directions: PUT, then POST with the revision the PUT returned, the running tray, then the result with focus on Your directions", async ({ page }) => {
    const server = await open(page);
    await box(page, "Design screens and visuals").check();
    await box(page, "Plan products and projects").check();
    await submit(page).click();
    await expect(page.getByTestId("career-running")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Career" })).toBeVisible();
    await expect(page.getByText("This usually takes about a minute. You can leave this page.")).toBeVisible();
    await expectNoA11yViolations(page);
    expect(server.puts).toEqual([{ account_id: ACCOUNT_ID, kinds: ["design", "product"], not_sure: false, expected_revision: null }]);
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: null, answers_revision: 1 }]);

    server.finish([UIUX, PM, FRONTEND]);
    await expect(trays(page)).toHaveCount(3, { timeout: 6000 });
    await expect(directionsHeading(page)).toBeFocused();
    await expect(said(page)).toHaveText("Directions ready.");
    await expect(page.getByTestId("career-running")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("both actions are locked from the first click: a double click sends one PUT and one POST", async ({ page }) => {
    const server = await open(page);
    await box(page, "Write code").check();
    await submit(page).dblclick();
    await expect(page.getByTestId("career-running")).toBeVisible();
    expect(server.puts).toHaveLength(1);
    expect(server.posts).toHaveLength(1);
  });

  test("Not sure yet is saved as not_sure with no kinds", async ({ page }) => {
    const server = await open(page);
    await box(page, "Not sure yet").check();
    await submit(page).click();
    await expect(page.getByTestId("career-running")).toBeVisible();
    expect(server.puts).toEqual([{ account_id: ACCOUNT_ID, kinds: [], not_sure: true, expected_revision: null }]);
  });

  test("a run that fails at the start (capacity): the answers stay, a footer alert offers Try again, and Try again sends it again", async ({ page }) => {
    const server = await open(page);
    server.control.postFailures.push("busy");
    await box(page, "Write code").check();
    await submit(page).click();
    await expect(page.getByTestId("career-failed")).toBeVisible();
    await expect(page.getByText("Couldn't get your directions.")).toBeVisible();
    await expect(box(page, "Write code")).toBeChecked();
    await expectNoA11yViolations(page);
    await page.getByTestId("career-failed").getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("career-running")).toBeVisible();
    expect(server.posts).toHaveLength(2);
  });

  test("a run that ended failed (not counted): back at S1 with the answers kept, the alert and Try again", async ({ page }) => {
    const server = await open(page, { answers: answers(["design"]), run: { available: true, running: { id: "run-1", started_at: "2026-12-02T09:19:00Z" }, last: null, remaining: 5, resets_at: null } });
    await expect(page.getByTestId("career-running")).toBeVisible();
    server.fail("failed");
    await expect(page.getByTestId("career-failed")).toBeVisible({ timeout: 6000 });
    await expect(said(page)).toHaveText("Couldn't get your directions.");
    await expect(box(page, "Design screens and visuals")).toBeChecked();
    await expectNoA11yViolations(page);
  });

  test("another tab saved answers before this editor sent its own (PUT answers_changed): the state is reloaded, the picks stay with a notice, and the next send uses the new revision", async ({ page }) => {
    const server = await open(page, withResult([UIUX]), `${PATH}?answers=edit`);
    await box(page, "Work with data").check();
    server.elsewhere({ answers: answers(["quality"], false, 2) });
    await submit(page).click();
    await expect(page.getByTestId("toast")).toContainText("Your answers changed elsewhere");
    expect(server.puts).toEqual([{ account_id: ACCOUNT_ID, kinds: ["design", "product", "data"], not_sure: false, expected_revision: 1 }]);
    expect(server.posts).toHaveLength(0);
    await expect(page.getByRole("heading", { level: 1, name: QUESTION })).toBeVisible();
    await expect(box(page, "Work with data")).toBeChecked();
    await expect(box(page, "Design screens and visuals")).toBeChecked();
    await submit(page).click();
    await expect(page).toHaveURL(/\/app\/career$/);
    expect(server.puts[1]).toMatchObject({ kinds: ["design", "product", "data"], expected_revision: 2 });
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, answers_revision: 3 }]);
  });

  test("the service is unavailable: a neutral footer alert, no button", async ({ page }) => {
    const server = await open(page);
    server.control.postFailures.push("unavailable");
    await box(page, "Write code").check();
    await submit(page).click();
    await expect(page.getByTestId("career-unavailable")).toBeVisible();
    await expect(page.getByText("Career directions aren't available right now.")).toBeVisible();
    await expect(submit(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("another tab saved other answers (answers_changed): the state is read again and the current answers show", async ({ page }) => {
    const server = await open(page);
    server.control.postFailures.push("answers-changed");
    await box(page, "Design screens and visuals").check();
    await submit(page).click();
    await expect(box(page, "Work with data")).toBeChecked();
    await expect(box(page, "Design screens and visuals")).not.toBeChecked();
    await expect(page.getByTestId("career-running")).toHaveCount(0);
  });

  test("loading shows the skeleton, and a failed read offers Try again", async ({ page }) => {
    await signedInStudent(page);
    const server = await careerServer(page);
    const release = server.hold();
    await page.goto(PATH);
    await expect(page.getByTestId("career-loading")).toBeVisible();
    await expectNoA11yViolations(page);
    release();
    await expect(page.getByTestId("career-ask")).toBeVisible();

    await page.unrouteAll({ behavior: "ignoreErrors" });
    await signedInStudent(page);
    const failing = await careerServer(page);
    failing.control.getFailures.push("server", "server");
    await page.goto(PATH);
    await expect(page.getByTestId("career-load-error")).toBeVisible();
    await expect(page.getByText("Couldn't load your career directions")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("career-ask")).toBeVisible();
  });
});

test.describe("S2 Result", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("three directions are equal trays with the why, the evidence in order and the openings", async ({ page }) => {
    await open(page, withResult([UIUX, PM, FRONTEND]));
    await expect(page.getByRole("heading", { level: 1, name: "Career" })).toBeVisible();
    await expect(trays(page)).toHaveCount(3);
    await expect(page.getByTestId("career-directions")).toHaveAttribute("data-count", "3");
    await expect(page.getByRole("heading", { level: 2, name: "UI/UX designer" })).toBeVisible();
    const first = trays(page).first();
    await expect(first.getByTestId("direction-why")).toHaveText(UIUX.why!);
    await expect(first.getByTestId("evidence-item")).toHaveCount(3);
    const kinds = await first.getByTestId("evidence-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-kind")));
    expect(kinds).toEqual(["picked", "done", "related"]);
    await expect(first.getByTestId("opening-row")).toHaveCount(2);
    await expect(first.getByTestId("match-percent")).toHaveText("82%"); // the row without a percent shows none
    await expect(first.getByTestId("see-all")).toHaveAttribute("href", "/app/opportunities?field=design");
    await expect(first.getByTestId("opening-row").first()).toHaveAttribute("href", "/app/opportunities/11?from=career&direction=ui-ux-designer");
    await expect(page.getByTestId("career-status")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("an experience evidence row shows its label like a project done row", async ({ page }) => {
    const withExperience = { ...FRONTEND, evidence: [{ source: "experience" as const, label: "Frontend intern, Northwind Labs", quote: "Built the booking form in React", kind: "done" as const }] };
    await open(page, withResult([withExperience]));
    const row = trays(page).first().getByTestId("evidence-item");
    await expect(row).toHaveCount(1);
    await expect(row).toHaveAttribute("data-source", "experience");
    await expect(row).toHaveAttribute("data-kind", "done");
    await expect(row).toContainText("Frontend intern, Northwind Labs");
    await expect(row).toContainText("“Built the booking form in React”");
  });

  for (const [n, list] of [[1, [UIUX]], [2, [UIUX, FRONTEND]]] as const) {
    test(`${n} direction${n > 1 ? "s" : ""}: ${n} tray${n > 1 ? "s" : ""}, never padded`, async ({ page }) => {
      await open(page, withResult([...list]));
      await expect(trays(page)).toHaveCount(n);
      await expect(page.getByTestId("career-directions")).toHaveAttribute("data-count", String(n));
      if (n === 1) {
        const width = await trays(page).first().evaluate((el) => el.getBoundingClientRect().width);
        expect(width).toBeLessThanOrEqual(780);
      }
      await expectNoA11yViolations(page);
    });
  }

  test("a direction with no done item is Worth exploring; the backed ones carry no eyebrow", async ({ page }) => {
    await open(page, withResult([UIUX, PM, FRONTEND]));
    await expect(page.getByTestId("worth-exploring")).toHaveCount(1);
    await expect(trays(page).nth(1).getByTestId("worth-exploring")).toHaveText("Worth exploring");
    await expect(trays(page).nth(1).getByTestId("direction-openings")).toHaveAttribute("data-state", "none_now");
    await expect(page.getByTestId("career-nudge")).toHaveCount(0);
  });

  test("a thin profile (no direction backed by work): the nudge offers Add a project and Add skills", async ({ page }) => {
    await open(page, withResult([PM]));
    await expect(page.getByTestId("career-nudge")).toBeVisible();
    await expect(page.getByTestId("career-nudge").getByRole("button", { name: "Add a project" })).toBeVisible();
    await expect(page.getByTestId("career-nudge").getByRole("button", { name: "Add skills" })).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByTestId("career-nudge").getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills/);
  });

  test("a non-IT direction lists its rows with an any-specialty link; QA says See all; the old no-field line is gone", async ({ page }) => {
    await open(page, withResult([ACCOUNTANT, QA, { ...FRONTEND, group: "frontend" }]));
    const tray = trays(page).first();
    await expect(tray.getByTestId("direction-openings")).toHaveAttribute("data-state", "listed");
    await expect(tray.getByTestId("opening-row")).toHaveCount(1);
    await expect(tray.getByTestId("opening-row")).toContainText("Junior accountant");
    await expect(tray.getByTestId("see-all")).toContainText("All Finance and Accounting opportunities, any specialty");
    await expect(tray.getByTestId("see-all")).toHaveAttribute("href", "/app/opportunities?field=finance");
    await expect(tray.getByTestId("direction-why")).toHaveCount(0); // no clause survived: no why
    await expect(trays(page).nth(1).getByTestId("see-all")).toHaveText(/See all QA opportunities/);
    await expect(trays(page).nth(1).getByTestId("see-all")).toHaveText("See all QA opportunities"); // shared: true, still not "any specialty"
    await expect(trays(page).nth(1).getByTestId("see-all")).not.toContainText("any specialty");
    await expect(trays(page).nth(1).getByTestId("see-all")).not.toContainText("any stack");
    await expect(trays(page).nth(2).getByTestId("see-all")).toContainText("All Frontend opportunities, any stack");
    await expect(page.getByText("Novio has no opportunities in this direction yet")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("a non-IT direction with nothing open now: the none-now copy and the any-specialty link", async ({ page }) => {
    await open(page, withResult([ACCOUNTANT_NONE, UIUX]));
    const tray = trays(page).first();
    await expect(tray.getByTestId("direction-openings")).toHaveAttribute("data-state", "none_now");
    await expect(tray).toContainText("No open opportunities in this direction right now.");
    await expect(tray.getByTestId("see-all")).toContainText("All Finance and Accounting opportunities, any specialty");
    await expect(page.getByText("Novio has no opportunities in this direction yet")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("an old (0.13.1) response with no field: that direction has no openings section and nothing crashes", async ({ page }) => {
    await open(page, withResult([UIUX, OLD_NO_FIELD]));
    await expect(trays(page)).toHaveCount(2);
    const old = trays(page).nth(1);
    await expect(old.getByRole("heading", { level: 2, name: "Product manager" })).toBeVisible();
    await expect(old.getByTestId("direction-openings")).toHaveCount(0);
    await expect(old.getByTestId("see-all")).toHaveCount(0);
    await expect(page.getByText("Novio has no opportunities in this direction yet")).toHaveCount(0);
    await expect(trays(page).first().getByTestId("direction-openings")).toHaveCount(1);
  });

  test("an empty result: No direction fits clearly yet, with Change answers and Add a project", async ({ page }) => {
    await open(page, withResult([]));
    await expect(page.getByTestId("career-empty")).toBeVisible();
    await expect(page.getByText("No direction fits clearly yet")).toBeVisible();
    await expect(page.getByTestId("change-answers")).toHaveCount(0); // the header button is not repeated
    await expect(page.getByTestId("empty-change")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a project" })).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("an empty result made with Not sure yet: Your profile doesn't point anywhere yet", async ({ page }) => {
    // the answers saved since are not "not sure": the title follows the answers the result was made with
    await open(page, withResult([], { result: resultOf([], { not_sure: true }) }));
    await expect(page.getByText("Your profile doesn't point anywhere yet")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("Change answers opens S3 with the saved answers, and the BackLink returns", async ({ page }) => {
    await open(page, withResult([UIUX]));
    await page.getByTestId("change-answers").click();
    await expect(page).toHaveURL(/\/app\/career\?answers=edit$/);
    await expect(page.getByRole("heading", { level: 1, name: QUESTION })).toBeVisible();
    await expect(box(page, "Design screens and visuals")).toBeChecked();
    await expect(box(page, "Plan products and projects")).toBeChecked();
    await expect(submit(page)).toHaveText("Update my directions");
    await expectNoA11yViolations(page);
    await page.getByRole("link", { name: "Career" }).first().click();
    await expect(trays(page)).toHaveCount(1);
  });
});

test.describe("S3 Change answers", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("Update my directions saves the new answers, starts the run with the old result's time, and returns to the result updating", async ({ page }) => {
    const server = await open(page, withResult([UIUX, PM]), `${PATH}?answers=edit`);
    await box(page, "Work with data").check();
    await submit(page).click();
    await expect(page).toHaveURL(/\/app\/career$/);
    expect(server.puts).toEqual([{ account_id: ACCOUNT_ID, kinds: ["design", "product", "data"], not_sure: false, expected_revision: 1 }]);
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, answers_revision: 2 }]);
    await expect(page.getByTestId("career-status")).toHaveAttribute("data-mode", "updating");
    await expect(page.getByTestId("career-update")).toBeDisabled();
    await expect(page.getByTestId("change-answers")).toBeDisabled();
    await expectNoA11yViolations(page);

    server.finish([FRONTEND]);
    await expect(page.getByTestId("career-status")).toHaveCount(0, { timeout: 6000 });
    await expect(trays(page)).toHaveCount(1);
    await expect(directionsHeading(page)).toBeFocused();
    await expect(said(page)).toHaveText("Directions ready.");
  });

  test("a run that ends while S3 is open waits: no announcement, no focus move, until the student is back on the result", async ({ page }) => {
    const server = await open(page, withResult([UIUX, PM]), `${PATH}?answers=edit`);
    await box(page, "Work with data").check();
    await submit(page).click();
    await expect(page.getByTestId("career-status")).toHaveAttribute("data-mode", "updating");
    await page.getByTestId("career-status").waitFor();
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: QUESTION })).toBeVisible();
    server.finish([FRONTEND]);
    await page.waitForTimeout(2200); // a poll has read the end of the run
    await expect(said(page)).not.toHaveText("Directions ready.");
    await page.goForward();
    await expect(trays(page)).toHaveCount(1);
    await expect(said(page)).toHaveText("Directions ready.");
    await expect(directionsHeading(page)).toBeFocused();
  });

  test("at the limit the primary is Save answers: only the PUT is sent, back at the result with the answers marked out of date", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { run: { available: true, running: null, last: null, remaining: 0, resets_at: RESETS_AT } }), `${PATH}?answers=edit`);
    await expect(page.getByTestId("career-limit")).toContainText("You can update again");
    await expect(submit(page)).toHaveText("Save answers");
    await box(page, "Work with data").check();
    await submit(page).click();
    await expect(page).toHaveURL(/\/app\/career$/);
    await expect(page.getByTestId("toast")).toContainText("Answers saved");
    expect(server.puts).toHaveLength(1);
    expect(server.posts).toHaveLength(0);
    await expect(page.getByTestId("career-status")).toContainText("Based on your previous answers");
    await expectNoA11yViolations(page);
  });

  test("the result was changed in another tab (career_changed): the state is read again and the tiles stay", async ({ page }) => {
    const server = await open(page, withResult([UIUX]), `${PATH}?answers=edit`);
    server.control.postFailures.push("changed");
    await box(page, "Work with data").check();
    await submit(page).click();
    await expect.poll(() => server.posts.length).toBe(1);
    await expect(page.getByRole("heading", { level: 1, name: QUESTION })).toBeVisible();
    await expect(box(page, "Work with data")).toBeChecked();
  });
});

test.describe("accounts", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("a state of another account is dropped: nothing of it is shown", async ({ page }) => {
    await open(page, { ...withResult([UIUX]), account_id: 99 });
    await expect(page.getByTestId("career-load-error")).toBeVisible();
    await expect(page.locator("body")).not.toContainText("UI/UX designer");
  });

  test("sign out and sign in as another student while a read is in flight: the late answer is dropped, the new account's state shows", async ({ page }) => {
    // account 42 has a run going, so the page polls; the next poll is held
    const server = await open(page, withResult([UIUX], { run: { available: true, running: { id: "run-1", started_at: "2026-12-02T09:19:00Z" }, last: null, remaining: 5, resets_at: null } }));
    await expect(trays(page)).toHaveCount(1);
    const release = server.hold();
    await expect.poll(() => server.control.getGate === null, { timeout: 6000 }).toBe(true);

    await mockSignOut.ok(page);
    await page.getByTestId("account-menu").click();
    await signedOut(page);
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);

    // the other student (account 43) has another result; `/api/auth/me` stays signed out until the token POST succeeds
    const other = { id: 43, email: "dana@sdu.edu.kz", role: "student", has_profile: true };
    let authenticated = false;
    await page.route("**/api/auth/me", (r) => (authenticated && r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: other }) }) : r.fallback()));
    await page.route("**/api/auth/token", (r) => {
      authenticated = true;
      return r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: other }) });
    });
    Object.assign(server.state, stateFixture({ account_id: 43, answers: answers(["money"]), result: resultOf([ACCOUNTANT]) }));
    await expect(page.getByLabel("Email")).toBeVisible();
    expect(authenticated).toBe(false);
    await page.getByLabel("Email").fill("dana@sdu.edu.kz");
    await page.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(/\/app\//);
    await expect.poll(() => authenticated).toBe(true);
    release(); // the old account's answer arrives only now, after the new account is authenticated
    await page.evaluate(() => { window.history.pushState({}, "", "/app/career"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await expect(page.getByRole("heading", { level: 2, name: "Accountant" })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("UI/UX designer");
    await expect(page.getByTestId("career-status")).toHaveCount(0);
  });
});

/*
 * Parts 2-4 (T018, T021, T023): the openings footer and its round trip, the status tray and the limit, P0 and the return paths.
 */

const lastOf = (list: unknown[]) => list[list.length - 1];
const row = (page: Page, id: number) => page.locator(`[data-testid="opening-row"][data-id="${id}"]`);
const main = (page: Page) => page.getByRole("main");

test.describe("S2 openings footer and the round trip", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("listed rows: title, Company · Type, the percent or nothing, the field link; none_now has its copy", async ({ page }) => {
    await open(page, withResult([UIUX, PM]));
    const ui = trays(page).nth(0);
    await expect(ui.getByTestId("opening-row").first()).toContainText("UI designer intern");
    await expect(ui.getByTestId("opening-row").first()).toContainText("Northwind Labs · Internship");
    await expect(ui.getByTestId("opening-row").nth(1)).toContainText("Bluefin Studio · Internship");
    await expect(ui.getByTestId("opening-row").nth(1).getByTestId("match-percent")).toHaveCount(0);
    await expect(ui.getByTestId("see-all")).toHaveText(/See all Design opportunities/);
    await expect(trays(page).nth(1).getByTestId("direction-openings")).toHaveAttribute("data-state", "none_now");
    await expect(trays(page).nth(1)).toContainText("No open opportunities in this direction right now.");
    await expect(trays(page).nth(1).getByTestId("see-all")).toHaveAttribute("href", "/app/opportunities?field=product");
    await expectNoA11yViolations(page);
  });

  test("a stack direction (the contract's group) says any stack; a direction without a group does not", async ({ page }) => {
    await open(page, withResult([{ ...FRONTEND, group: "frontend" }, UIUX]));
    await expect(trays(page).nth(0).getByTestId("see-all")).toContainText("All Frontend opportunities, any stack");
    await expect(trays(page).nth(0).getByTestId("see-all")).toHaveAttribute("href", "/app/opportunities?field=frontend");
    await expect(trays(page).nth(1).getByTestId("see-all")).not.toContainText("any stack");
  });

  test("a row opens the posting with ← Career; Back returns to the same direction and focuses the second row", async ({ page }) => {
    await signedInStudent(page);
    await careerServer(page, withResult([UIUX, PM]));
    await mockOpportunity.ok(page, detailFixture({ id: 12, title: "Product designer" }));
    await page.goto(PATH);
    await expect(row(page, 12)).toBeVisible();
    await row(page, 12).click();
    await expect(page).toHaveURL(/\/app\/opportunities\/12\?from=career&direction=ui-ux-designer$/);
    await expect(page.getByRole("heading", { name: "Product designer" }).first()).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Main" }).locator('a[aria-current="page"]')).toHaveText("Career");
    await expectNoA11yViolations(page);
    await main(page).getByRole("link", { name: "Career" }).click();
    await expect(page).toHaveURL(/\/app\/career$/);
    await expect(trays(page)).toHaveCount(2);
    await expect(row(page, 12)).toBeFocused();
  });

  test("browser Back also focuses the row; a result and a run survive the trip", async ({ page }) => {
    await signedInStudent(page);
    await careerServer(page, withResult([UIUX]));
    await mockOpportunity.ok(page, detailFixture({ id: 11 }));
    await page.goto(PATH);
    await row(page, 11).click();
    await expect(page).toHaveURL(/from=career/);
    await main(page).getByRole("link", { name: "Career" }).click();
    await expect(row(page, 11)).toBeFocused();
  });

  test("the posting is gone when Back arrives: focus goes to the direction heading", async ({ page }) => {
    await signedInStudent(page);
    const server = await careerServer(page, withResult([UIUX, PM]));
    await mockOpportunity.ok(page, detailFixture({ id: 11 }));
    await page.goto(PATH);
    await row(page, 11).click();
    await expect(page).toHaveURL(/from=career/);
    server.state.result!.directions[0].openings.items = server.state.result!.directions[0].openings.items.filter((i) => i.id !== 11);
    await main(page).getByRole("link", { name: "Career" }).click();
    await expect(trays(page).first().getByTestId("opening-row")).toHaveCount(1);
    await expect(page.getByRole("heading", { level: 2, name: "UI/UX designer" })).toBeFocused();
  });

  test("a posting opened without the career context keeps the plain back link", async ({ page }) => {
    await signedInStudent(page);
    await mockOpportunity.ok(page, detailFixture({ id: 11 }));
    await page.goto("/app/opportunities/11?from=career&direction=Bad%20Id");
    await expect(main(page).getByRole("link", { name: "Opportunities" })).toBeVisible();
  });
});

test.describe("S2 status tray and S3 at the limit", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");
  const status = (page: Page) => page.getByTestId("career-status");
  const update = (page: Page) => page.getByTestId("career-update");

  for (const [stale, title] of [
    [["answers"], "Based on your previous answers"],
    [["profile"], "Based on your previous profile"],
    [["answers", "profile"], "Based on your previous answers and profile"],
  ] as const) {
    test(`stale ${stale.join(" + ")}: the tray names it and offers Update`, async ({ page }) => {
      await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: [...stale] }) }));
      await expect(status(page)).toHaveAttribute("data-mode", "out-of-date");
      await expect(status(page)).toContainText(title);
      await expect(update(page)).toHaveText("Update");
      await expect(update(page)).toBeEnabled();
      await expectNoA11yViolations(page);
    });
  }

  test("Update starts a run with the saved revision; the tray says updating and both Update and Change answers are disabled", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["profile"] }) }));
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "updating");
    await expect(status(page)).toContainText("Based on your previous profile");
    await expect(update(page)).toBeDisabled();
    await expect(page.getByTestId("change-answers")).toBeDisabled();
    expect(server.posts).toEqual([{ account_id: ACCOUNT_ID, expected_made_at: MADE_AT, answers_revision: 1 }]);
    await expectNoA11yViolations(page);
    server.finish([PM]);
    await expect(status(page)).toHaveCount(0, { timeout: 6000 });
    await expect(directionsHeading(page)).toBeFocused();
  });

  test("update failed keeps the old-context line and Try again sends it again", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["answers"] }) }));
    server.control.postFailures.push("server");
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "failed");
    await expect(status(page)).toContainText("Based on your previous answers");
    await expect(page.getByTestId("career-update-failed")).toHaveText("Couldn't update your directions.");
    await expect(update(page)).toHaveText("Try again");
    await expectNoA11yViolations(page);
    await update(page).click();
    await expect.poll(() => server.posts.length).toBe(2);
    await expect(status(page)).toHaveAttribute("data-mode", "updating");
  });

  test("an update that ends failed after it started: the live region says so, nothing says ready, focus stays, and Try again is offered", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["answers"] }) }));
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "updating");
    await expect(said(page)).toHaveText("Updating your directions.");
    server.fail("failed");
    await expect(status(page)).toHaveAttribute("data-mode", "failed", { timeout: 6000 });
    await expect(said(page)).toHaveText("Update failed.");
    await expect(directionsHeading(page)).not.toBeFocused();
    await expect(update(page)).toHaveText("Try again");
    await page.waitForTimeout(1800);
    await expect(said(page)).toHaveText("Update failed.");
  });

  test("an update that ends unavailable: the live region says so, not ready, and focus does not move", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["profile"] }) }));
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "updating");
    server.fail("unavailable");
    await expect(status(page)).toHaveAttribute("data-mode", "unavailable", { timeout: 6000 });
    await expect(said(page)).toHaveText("Updating isn't available right now.");
    await expect(directionsHeading(page)).not.toBeFocused();
  });

  test("a failed update of a current result keeps the error and Try again, with no old-context line", async ({ page }) => {
    // the answers and the profile are unchanged (the result is current), and the last run failed after it
    const server = await open(page, withResult([UIUX], { run: { available: true, running: null, last: { id: "run-9", outcome: "failed", finished_at: "2026-12-02T09:10:00Z" }, remaining: 5, resets_at: null } }));
    await expect(status(page)).toHaveAttribute("data-mode", "failed");
    await expect(page.getByTestId("career-update-failed")).toHaveText("Couldn't update your directions.");
    await expect(status(page)).not.toContainText("Based on your previous");
    await expect(update(page)).toHaveText("Try again");
    await expectNoA11yViolations(page);
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "updating");
    expect(server.posts).toHaveLength(1);
  });

  test("an empty result: Change answers is secondary while the tray offers Update, primary on a current result", async ({ page }) => {
    await open(page, withResult([], { result: resultOf([], { stale: ["profile"] }) }));
    await expect(update(page)).toBeVisible();
    await expect(page.getByTestId("empty-change")).toHaveAttribute("data-variant", "secondary");
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await open(page, withResult([]));
    await expect(status(page)).toHaveCount(0);
    await expect(page.getByTestId("empty-change")).toHaveAttribute("data-variant", "primary");
  });

  test("the service is unavailable: the tray keeps the line and says so, with no button", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["profile"] }) }));
    server.control.postFailures.push("unavailable");
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "unavailable");
    await expect(status(page)).toContainText("Based on your previous profile");
    await expect(status(page)).toContainText("Updating isn't available right now.");
    await expect(update(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("reload at the limit: the tray names the time and the old context, with no Update", async ({ page }) => {
    await open(page, withResult([UIUX], {
      result: resultOf([UIUX], { stale: ["answers"] }),
      run: { available: true, running: null, last: null, remaining: 0, resets_at: RESETS_AT },
    }));
    await expect(status(page)).toHaveAttribute("data-mode", "limit");
    await expect(status(page)).toContainText("Based on your previous answers");
    await expect(status(page)).toContainText("You can update again");
    await expect(update(page)).toHaveCount(0);
    await page.reload();
    await expect(status(page)).toHaveAttribute("data-mode", "limit");
    await expect(trays(page)).toHaveCount(1);
    await expectNoA11yViolations(page);
  });

  test("the limit reached by Update (429): the same tray, the answers untouched", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { result: resultOf([UIUX], { stale: ["profile"] }) }));
    server.control.postFailures.push("limit");
    await update(page).click();
    await expect(status(page)).toHaveAttribute("data-mode", "limit");
    await expect(status(page)).toContainText("Based on your previous profile");
  });

  test("S3 at the limit: Save answers is the primary and the footer line names the time", async ({ page }) => {
    const server = await open(page, withResult([UIUX], { run: { available: true, running: null, last: null, remaining: 0, resets_at: RESETS_AT } }), `${PATH}?answers=edit`);
    await expect(page.getByTestId("career-limit")).toContainText("You can update again");
    await expect(submit(page)).toHaveText("Save answers");
    await expectNoA11yViolations(page);
    await box(page, "Work with data").check();
    await submit(page).click();
    await expect(page).toHaveURL(/\/app\/career$/);
    expect(server.posts).toHaveLength(0);
    expect(lastOf(server.puts)).toMatchObject({ kinds: ["design", "product", "data"] });
    await expect(status(page)).toContainText("Based on your previous answers");
  });
});

test.describe("P0 and the return paths", () => {
  test.skip(({ isMobile }) => isMobile, "wide-screen behaviour");

  test("an account without a profile sees P0 (no redirect to onboarding); Create profile goes to onboarding with next", async ({ page }) => {
    await newStudent(page);
    await mockProfileCatalog.ok(page);
    const server = await careerServer(page);
    await page.goto(PATH);
    await expect(page.getByTestId("career-no-profile")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Career" })).toBeVisible();
    await expect(page.getByText("Create your profile to get career directions")).toBeVisible();
    expect(server.gets).toHaveLength(0);
    await expectNoA11yViolations(page);
    await page.getByTestId("create-profile").click();
    await expect(page).toHaveURL(/\/onboarding\?next=%2Fapp%2Fcareer$/);
  });

  test("a stale account (403 student_profile_required on the read) also shows P0", async ({ page }) => {
    await signedInStudent(page);
    await page.route("**/api/student/career", (r) => r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ detail: { code: "student_profile_required", message: "x" } }) }));
    await page.goto(PATH);
    await expect(page.getByTestId("career-no-profile")).toBeVisible();
  });

  test("the onboarding's next=/app/career is accepted (a signed-in visitor of a public page lands there)", async ({ page }) => {
    await signedInStudent(page);
    await careerServer(page, withResult([UIUX]));
    await page.goto("/sign-in?next=%2Fapp%2Fcareer");
    await expect(page).toHaveURL(/\/app\/career$/);
    await expect(trays(page)).toHaveCount(1);
  });

  test("Add a project: Projects says ← Career; Save in a new project returns to Career with no marker; the list link too", async ({ page }) => {
    await signedInAs(page, "student");
    await studentServer(page, studentProfileFixture());
    await mockProfileCatalog.ok(page);
    await careerServer(page, withResult([PM]));
    await page.goto(PATH);
    await expect(trays(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Add a project" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit\/projects\?back=%2Fapp%2Fcareer$/);
    await expect(main(page).getByRole("link", { name: "Career" })).toBeVisible();
    await page.getByTestId("add-entry").click();
    await expect(page).toHaveURL(/\/projects\/new\?back=%2Fapp%2Fcareer$/);
    await page.getByLabel("Title").fill("Timetable bot");
    await page.getByTestId("form-save").click();
    // a stored change with `back`: straight back to Career, no `edited` mark (that is for the analysis only)
    await expect(page).toHaveURL(/\/app\/career$/);
    await expect(trays(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Add a project" }).click();
    await main(page).getByRole("link", { name: "Career" }).click();
    await expect(page).toHaveURL(/\/app\/career$/);
  });

  test("the thin-profile nudge sends Add a project and Add skills to pages that return to Career", async ({ page }) => {
    await signedInAs(page, "student");
    await studentServer(page, studentProfileFixture());
    await mockProfileCatalog.ok(page);
    await careerServer(page, withResult([PM]));
    await page.goto(PATH);
    await page.getByRole("button", { name: "Add skills" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/skills\?back=%2Fapp%2Fcareer$/);
    await expect(main(page).getByRole("link", { name: "Career" })).toBeVisible();
  });

  test("another path as `back` is ignored", async ({ page }) => {
    await signedInAs(page, "student");
    await studentServer(page, studentProfileFixture());
    await mockProfileCatalog.ok(page);
    await page.goto("/app/profile/edit/projects?back=%2Fapp%2Fcareer%2Fx%23projects");
    await expect(page.getByTestId("add-entry")).toBeVisible();
    await expect(main(page).getByRole("link", { name: "Career" })).toHaveCount(0);
  });
});

test.describe("@mobile layout at 390", () => {
  test.skip(({ isMobile }) => !isMobile, "phone layout");
  test.use({ viewport: { width: 390, height: 844 } });

  test("S1: Not sure yet comes first, and the StickyBar holds the count, the primary and the empty-answer alert", async ({ page }) => {
    await open(page);
    const checkboxes = page.getByTestId("career-ask").getByRole("checkbox");
    await expect(checkboxes.first()).toHaveAccessibleName("Not sure yet");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    const sticky = page.getByTestId("career-submit");
    await expect(sticky).toBeVisible();
    await sticky.click();
    await expect(page.getByTestId("career-error")).toBeVisible();
    await expect(page.getByTestId("career-error")).toContainText("Pick at least one, or choose Not sure yet");
    await expect(box(page, "Not sure yet")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expectNoA11yViolations(page);
  });

  test("S2: the trays stack in one column, Change answers is a link under the title", async ({ page }) => {
    await open(page, withResult([UIUX, PM, FRONTEND]));
    await expect(trays(page)).toHaveCount(3);
    const boxes = await trays(page).evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()));
    expect(new Set(boxes.map((b) => Math.round(b.left))).size).toBe(1);
    expect(boxes[1].top).toBeGreaterThanOrEqual(boxes[0].bottom - 1);
    expect(boxes[2].top).toBeGreaterThanOrEqual(boxes[1].bottom - 1);
    expect(boxes[0].right).toBeLessThanOrEqual(390);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await expect(page.getByTestId("change-answers")).toHaveRole("link");
    await expectNoA11yViolations(page);
  });
});
