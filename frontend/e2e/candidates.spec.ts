import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { mockSignIn, mockSignOut, signedInAs, signedOut } from "./support/auth-api";
import { body, candidateFixture, mockCandidate, mockCandidates, NOT_AVAILABLE, notEnoughData, notOpen, optionalOnlyRow, ranked, VACANCY_ID, vacancyRef } from "./support/candidates-api";
import { mockCatalog, mockCompanyProfile, mockVacancyGet, vacancyFixture } from "./support/vacancies-api";

/*
 * Feature 011-candidate-matching — US1: S1 Candidates (/company/vacancies/:id/candidates) and S3 (the entry on the vacancy
 * page). The API is mocked with page.route (support/candidates-api.ts); contract:
 * specs/011-candidate-matching/contracts/candidates-api.md, client rules research R3 / R10. Everything invented.
 */

const LIST = `/company/vacancies/${VACANCY_ID}/candidates`;
const VACANCY = `/company/vacancies/${VACANCY_ID}`;
const rows = (page: Page) => page.getByTestId("candidate-row");

test.beforeEach(async ({ page }) => {
  test.skip(test.info().project.name === "mobile", "the widths are set inside the tests (1440 and 390)");
  await signedInAs(page, "employer");
  await mockCompanyProfile.ok(page);
  await mockCatalog.ok(page);
  await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst" }));
});

test.describe("S1 Candidates", () => {
  test("default: 20 of 28, Show more adds the rest, rows link to the candidate", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(page.getByRole("heading", { level: 1, name: "Candidates" })).toBeVisible();
    await expect(page.getByTestId("candidates-total")).toHaveText("28 candidates");
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByRole("link", { name: "Junior Data Analyst" })).toHaveAttribute("href", VACANCY);
    await expect(page.getByRole("link", { name: "Vacancies" })).toHaveAttribute("aria-current", "page");
    await expect(rows(page).first().getByTestId("candidate-percent")).toHaveText("98%");
    await expect(rows(page).first().getByTestId("candidate-skills")).toHaveText("3 of 4 required skills");
    await expect(rows(page).first()).toHaveAttribute("href", `${LIST}/1`);
    expect(ctl.requests).toEqual([{ cursor: null, limit: 20 }]);

    await page.getByTestId("candidates-show-more").click();
    await expect(rows(page)).toHaveCount(28);
    await expect(page.getByTestId("candidates-show-more")).toHaveCount(0);
    expect(ctl.requests[1]).toEqual({ cursor: "after-20", limit: 20 });
    await expect(page).toHaveURL(`${LIST}?loaded=2`);
    await expect(rows(page).last()).toHaveAttribute("href", `${LIST}/28?loaded=2`);
    expect(errors).toEqual([]);
  });

  test("loading shows the skeleton rows, then the list", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5), delayMs: 600 });
    await page.goto(LIST);
    await expect(page.getByTestId("candidates-loading")).toBeVisible();
    await expect(rows(page)).toHaveCount(5);
    await expect(page.getByTestId("candidates-total")).toHaveText("5 candidates");
  });

  test("Show more fails: loaded rows stay, Try again loads the next page", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    const all = ctl.script;
    ctl.script = () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } });
    await page.getByTestId("candidates-show-more").click();
    const error = page.getByTestId("candidates-more-error");
    await expect(error).toBeVisible();
    await expect(rows(page)).toHaveCount(20);
    // the button that had focus is replaced: focus follows to Try again, never to the body
    await expect(error.getByRole("button", { name: "Try again" })).toBeFocused();
    await expect(error).toHaveAttribute("role", "alert");
    ctl.script = all;
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(28);
    await expect(error).toHaveCount(0);
  });

  test("a failed Show more does not steal focus from an employer who moved to a row meanwhile", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    ctl.delayMs = 500;
    ctl.script = () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } });
    await page.getByTestId("candidates-show-more").focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Shift+Tab");
    const last = page.locator('[data-testid="candidate-row"][data-id="20"]');
    await expect(last).toBeFocused();
    await expect(page.getByTestId("candidates-more-error")).toBeVisible();
    await expect(last).toBeFocused();
  });

  test("Try again succeeds on the last page: the button goes and focus lands on the first new row", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    const all = ctl.script;
    ctl.script = () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } });
    await page.getByTestId("candidates-show-more").focus();
    await page.keyboard.press("Enter");
    const retry = page.getByTestId("candidates-more-error").getByRole("button", { name: "Try again" });
    await expect(retry).toBeFocused();
    ctl.script = all;
    await page.keyboard.press("Enter");
    await expect(rows(page)).toHaveCount(28);
    await expect(page.getByTestId("candidates-more-error")).toHaveCount(0);
    await expect(page.locator('[data-testid="candidate-row"][data-id="21"]')).toBeFocused();
  });

  test("optional-only vacancy from a 010-shaped match: the line says no required skills", async ({ page }) => {
    await mockCandidates(page, { rows: [optionalOnlyRow(1, 80), optionalOnlyRow(2, 60)] });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first().getByTestId("candidate-skills")).toHaveText("No required skills listed · 1 of 2 nice to have");
  });

  test("no candidates, not enough data", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: [] });
    await page.goto(LIST);
    const none = page.getByTestId("candidates-none");
    await expect(none).toContainText("No candidates yet");
    await expect(none.getByRole("button", { name: "Edit vacancy" })).toBeVisible();
    await none.getByRole("button", { name: "Edit vacancy" }).click();
    await expect(page).toHaveURL(`${VACANCY}/edit`);

    ctl.script = () => ({ status: 200, body: notEnoughData() });
    await page.goto(LIST);
    await expect(page.getByTestId("candidates-not-enough-data")).toContainText("Not enough data to match");
  });

  for (const [name, answer, title, text] of [
    ["draft", notOpen("draft"), "Candidates appear once the vacancy is open", "Publish it to see the students who match."],
    ["paused", notOpen("paused"), "This vacancy is paused", "Resume it to see the students who match."],
    ["closed", notOpen("closed", "employer"), "This vacancy is closed", "Candidates are shown only for open vacancies."],
    ["closed on its deadline", notOpen("closed", "deadline"), "This vacancy closed on its deadline", "Reopen it with a new deadline"],
  ] as const) {
    test(`${name}: says so and goes to the vacancy`, async ({ page }) => {
      await mockCandidates(page, { script: () => ({ status: 200, body: answer }) });
      await page.goto(LIST);
      const state = page.getByTestId("candidates-not-open");
      await expect(state).toContainText(title);
      await expect(state).toContainText(text);
      await expect(state).toHaveAttribute("data-status", answer.vacancy.status);
      await state.getByRole("button", { name: "Go to vacancy" }).click();
      await expect(page).toHaveURL(VACANCY);
    });
  }

  test("error offers Try again", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(3), script: () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } }) });
    await page.goto(LIST);
    const error = page.getByTestId("candidates-error");
    await expect(error).toContainText("Couldn't load candidates");
    ctl.script = undefined;
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(3);
  });

  test("a network failure is an error too", async ({ page }) => {
    await mockCandidates(page, { script: () => "network" });
    await page.goto(LIST);
    await expect(page.getByTestId("candidates-error")).toBeVisible();
  });

  test("a row that moved between pages is not shown twice", async ({ page }) => {
    await mockCandidates(page, {
      script: (cursor) =>
        cursor === null
          ? { status: 200, body: body(ranked(20), { total: 30, next_cursor: "p2" }) }
          // ranks moved: 18, 19 and 20 come again, ten new ones follow
          : { status: 200, body: body([...ranked(3, 18), ...ranked(10, 21)], { total: 30, next_cursor: null }) },
    });
    await page.goto(LIST);
    await page.getByTestId("candidates-show-more").click();
    await expect(rows(page)).toHaveCount(30);
    const ids = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
    expect(new Set(ids).size).toBe(30);
  });

  test("an empty last page ends the list", async ({ page }) => {
    await mockCandidates(page, {
      script: (cursor) =>
        cursor === null
          ? { status: 200, body: body(ranked(20), { total: 20, next_cursor: "p2" }) }
          : { status: 200, body: { state: "candidates", vacancy: vacancyRef(), total: 0, items: [], next_cursor: null } },
    });
    await page.goto(LIST);
    await page.getByTestId("candidates-show-more").click();
    await expect(page.getByTestId("candidates-show-more")).toHaveCount(0);
    await expect(page.getByTestId("candidates-more-error")).toHaveCount(0);
    await expect(rows(page)).toHaveCount(20);
    await expect(page.getByTestId("candidates-total")).toHaveText("20 candidates");
  });

  test("Back from a candidate: the pages in the address are restored and the row takes focus", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(48) });
    await page.goto(`${LIST}?loaded=2&from=25`);
    await expect(rows(page)).toHaveCount(40);
    expect(ctl.requests.map((r) => r.cursor)).toEqual([null, "after-20"]);
    await expect(page.locator('[data-testid="candidate-row"][data-id="25"]')).toBeFocused();
  });

  test("Back from a candidate who is gone: the heading takes focus", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(8) });
    await page.goto(`${LIST}?from=99`);
    await expect(rows(page)).toHaveCount(8);
    await expect(page.getByRole("heading", { level: 1, name: "Candidates" })).toBeFocused();
  });

  test("a vacancy that does not exist (404) leaves for the vacancy page", async ({ page }) => {
    await mockCandidates(page, { script: () => ({ status: 404, body: { detail: { code: "vacancy_not_found", message: "mock" } } }) });
    await page.goto(LIST);
    await expect(page).toHaveURL(VACANCY);
  });

  test("the vacancy closing between pages replaces the list with its state", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    ctl.script = () => ({ status: 200, body: notOpen("closed", "employer") });
    await page.getByTestId("candidates-show-more").click();
    await expect(page.getByTestId("candidates-not-open")).toBeVisible();
    await expect(rows(page)).toHaveCount(0);
  });

  test("a session that ends drops the list: sign-in shows, the rows are gone from the cache", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    await signedOut(page);
    ctl.script = () => ({ status: 401, body: { detail: { code: "not_signed_in", message: "mock" } } });
    await page.getByTestId("candidates-show-more").click();
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(rows(page)).toHaveCount(0);
    // back on the page, as another employer: the answer comes from the network, never from the earlier account's cache
    await signedInAs(page, "employer");
    ctl.script = undefined;
    ctl.rows = ranked(2, 40);
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).first()).toHaveAttribute("data-id", "40");
  });

  for (const width of [1440, 390]) {
    test(`axe at ${width}: list and a state`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const ctl = await mockCandidates(page, { rows: ranked(28) });
      await page.goto(LIST);
      await expect(rows(page)).toHaveCount(20);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(page);
      ctl.rows = [];
      await page.goto(LIST);
      await expect(page.getByTestId("candidates-none")).toBeVisible();
      await expectNoA11yViolations(page);
      ctl.script = () => ({ status: 200, body: notOpen("paused") });
      await page.goto(LIST);
      await expect(page.getByTestId("candidates-not-open")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }
});

test.describe("S3 vacancy page entry", () => {
  const entry = (page: Page) => page.getByTestId("candidates-entry");

  test("open vacancy: the top three, See all 28, below Applicants", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await page.goto(VACANCY);
    await expect(entry(page).getByRole("heading", { name: "Candidates" })).toBeVisible();
    await expect(entry(page).getByTestId("candidate-row")).toHaveCount(3);
    expect(ctl.requests).toEqual([{ cursor: null, limit: 3 }]);
    const order = await page.getByRole("heading", { level: 2 }).allTextContents();
    expect(order.indexOf("Applicants")).toBeLessThan(order.indexOf("Candidates"));
    expect(order.indexOf("Candidates")).toBeLessThan(order.indexOf("About this vacancy"));
    await entry(page).getByRole("link", { name: "See all 28" }).click();
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole("heading", { level: 1, name: "Candidates" })).toBeVisible();
  });

  test("a row opens the candidate", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5) });
    await page.goto(VACANCY);
    await expect(entry(page).getByTestId("candidate-row").first()).toHaveAttribute("href", `${LIST}/1`);
  });

  test("loading, no candidates, not enough data", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: [], delayMs: 500 });
    await page.goto(VACANCY);
    await expect(entry(page).getByText("Loading candidates")).toBeAttached();
    await expect(page.getByTestId("entry-none")).toContainText("No candidates yet");
    ctl.delayMs = 0;
    ctl.script = () => ({ status: 200, body: notEnoughData() });
    await page.goto(VACANCY);
    await expect(page.getByTestId("entry-not-enough-data")).toContainText("Add skills to this vacancy");
    await page.getByTestId("entry-not-enough-data").getByRole("button", { name: "Edit vacancy" }).click();
    await expect(page).toHaveURL(`${VACANCY}/edit`);
  });

  for (const status of ["draft", "paused", "closed"] as const) {
    test(`${status}: no Candidates section and no request`, async ({ page }) => {
      await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, status, closed_by: status === "closed" ? "employer" : null }));
      const ctl = await mockCandidates(page, { rows: ranked(5) });
      await page.goto(VACANCY);
      await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
      await expect(entry(page)).toHaveCount(0);
      expect(ctl.requests).toEqual([]);
    });
  }

  test("a failure stays in the section, the page works, Try again recovers", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(5), script: () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } }) });
    await page.goto(VACANCY);
    const error = page.getByTestId("entry-error");
    await expect(error).toContainText("Couldn't load candidates.");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit vacancy" })).toBeVisible();
    ctl.script = undefined;
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(entry(page).getByTestId("candidate-row")).toHaveCount(3);
  });

  test("the vacancy closing under the entry removes the section", async ({ page }) => {
    await mockCandidates(page, { script: () => ({ status: 200, body: notOpen("closed", "deadline") }) });
    await page.goto(VACANCY);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(entry(page)).toHaveCount(0);
  });

  for (const width of [1440, 390]) {
    test(`axe at ${width}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockCandidates(page, { rows: ranked(28) });
      await page.goto(VACANCY);
      await expect(entry(page).getByTestId("candidate-row")).toHaveCount(3);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      await expectNoA11yViolations(page);
    });
  }
});


test.describe("S2 Candidate", () => {
  const PAGE = (id = 341) => `${LIST}/${id}`;
  const download = (page: Page) => page.getByRole("button", { name: "Download CV" });

  test("default: header, profile, email first, match panel, no status actions", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const ctl = await mockCandidate(page);
    await page.goto(PAGE());
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    expect(ctl.pages).toEqual(["341"]);
    await expect(page.getByTestId("match-caption")).toContainText("Not an assessment of the student");
    await expect(page.getByTestId("decision-panel")).toContainText("For Junior Data Analyst");
    await expect(page.getByTestId("decision-panel")).toContainText("83%");
    await expect(page.getByTestId("breakdown-required")).toBeVisible();
    await expect(page.getByTestId("field-match")).toHaveAttribute("data-match", "true");
    await expect(page.getByTestId("candidate-skills").getByText("Power BI")).toBeVisible();
    const contacts = page.getByTestId("profile-contacts").getByRole("link");
    await expect(contacts.first()).toHaveAttribute("href", "mailto:aru@example.test");
    await expect(contacts.first()).toHaveText(/Email.*aru@example\.test/);
    await expect(page.getByTestId("candidate-cv")).toContainText("PDF · 178 KB");
    await expect(page.getByRole("button", { name: /Shortlist|Invite|Reject|Not selected/ })).toHaveCount(0);
    await page.getByTestId("contacts-jump").click();
    await expect(page.locator("#candidate-contacts")).toBeFocused();
    expect(errors).toEqual([]);
  });

  test("phone: Download CV is a 40 px target and there is no Contacts jump link; desktop keeps both as designed", async ({ page }) => {
    await mockCandidate(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    expect((await download(page).boundingBox())!.height).toBeGreaterThanOrEqual(40);
    await expect(page.getByTestId("contacts-jump")).toHaveCount(0);
    await expect(page.locator("#candidate-contacts")).toBeAttached();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE());
    await expect(page.getByTestId("contacts-jump")).toBeVisible();
    expect((await download(page).boundingBox())!.height).toBeLessThan(40);
  });

  test("external contacts open in a new tab with noreferrer, phone and email are plain links", async ({ page }) => {
    await mockCandidate(page, { candidate: candidateFixture(341, { contacts: { phone: "+7 700 555 01 23", whatsapp: "+7 702 555 01 99", telegram: "aru_example", linkedin_url: null, github_url: "https://github.com/example", website_url: null } }) });
    await page.goto(PAGE());
    await expect(page.getByTestId("contact-phone")).toHaveAttribute("href", /^tel:/);
    await expect(page.getByTestId("contact-phone")).not.toHaveAttribute("target", "_blank");
    await expect(page.getByTestId("contact-email")).toHaveAttribute("href", /^mailto:/);
    for (const id of ["whatsapp", "telegram", "githubUrl"]) {
      const link = page.getByTestId(`contact-${id}`);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noreferrer/);
    }
    await expect(page.getByTestId("contact-whatsapp")).toHaveAttribute("href", /^https:\/\/wa\.me\/\d+$/);
    await expect(page.getByTestId("contact-telegram")).toHaveAttribute("href", "https://t.me/aru_example");
  });

  test("minimal: only what the student filled, the e-mail stays", async ({ page }) => {
    await mockCandidate(page, {
      candidate: candidateFixture(342, {
        about: null, projects: [], languages: [], gpa: null, city: null, looking_for_fields: [], position_types: [],
        contacts: { phone: null, whatsapp: null, telegram: null, linkedin_url: null, github_url: null, website_url: null },
      }),
    });
    await page.goto(PAGE(342));
    const profile = page.getByTestId("candidate-profile");
    await expect(profile.getByRole("heading", { name: "About" })).toHaveCount(0);
    await expect(profile.getByRole("heading", { name: "Projects" })).toHaveCount(0);
    await expect(profile.getByRole("heading", { name: "Languages" })).toHaveCount(0);
    await expect(page.getByTestId("profile-contacts").getByRole("link")).toHaveCount(1);
    await expect(page.getByTestId("contact-email")).toBeVisible();
  });

  test("low match: 35 % and 0 of 3", async ({ page }) => {
    await mockCandidate(page, {
      candidate: candidateFixture(343, { match: { status: "scored", percent: 35, field_match: false, required: { have: [], lack: ["Python", "SQL", "Power BI"] }, nice: { have: [], lack: ["Excel"] }, reason: null } }),
    });
    await page.goto(PAGE(343));
    await expect(page.getByTestId("decision-panel")).toContainText("35%");
    await expect(page.getByTestId("breakdown-required")).toContainText("0 of 3");
    await expect(page.getByTestId("field-match")).toHaveAttribute("data-match", "false");
  });

  test("no CV: the footer says so and offers no download", async ({ page }) => {
    await mockCandidate(page, { candidate: candidateFixture(344, { cv: null }) });
    await page.goto(PAGE(344));
    await expect(page.getByTestId("candidate-no-cv")).toHaveText("No CV uploaded");
    await expect(download(page)).toHaveCount(0);
  });

  test("long text stays inside the page", async ({ page }) => {
    const long = "L".repeat(120);
    await mockCandidate(page, {
      candidate: candidateFixture(345, {
        full_name: long, major: "M".repeat(100), university: "U".repeat(100), about: "A".repeat(600),
        skills: Array.from({ length: 13 }, (_, i) => ({ name: `Skill${i}`.padEnd(40, "S") })),
        projects: [{ title: "P".repeat(100), description: "D".repeat(500), url: `https://example.org/${"u".repeat(180)}` }],
        email: `${"e".repeat(60)}@example.test`,
      }),
    });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(PAGE(345));
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });

  test("loading shows the skeleton, then the page", async ({ page }) => {
    await mockCandidate(page, { delayMs: 600 });
    await page.goto(PAGE());
    await expect(page.getByTestId("candidate-loading")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
  });

  test("not available (one answer for every reason): the state, the list loses the row", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5) });
    await mockCandidate(page, { page: () => NOT_AVAILABLE });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(5);
    await rows(page).nth(2).click();
    await expect(page.getByTestId("candidate-not-available")).toContainText("This candidate is not available");
    // the cached list no longer holds the student: Back shows the revalidated list, and the answer to it is not the stale one
    await page.getByTestId("candidate-not-available").getByRole("button", { name: "Back to candidates" }).click();
    await expect(page).toHaveURL(/\/candidates\?from=3$/);
  });

  test("error offers Try again", async ({ page }) => {
    const ctl = await mockCandidate(page, { page: () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } }) });
    await page.goto(PAGE());
    await expect(page.getByTestId("candidate-error")).toContainText("Couldn't load this candidate");
    ctl.page = undefined;
    await page.getByTestId("candidate-error").getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
  });

  test("the file is saved under the name the server sent, not the card's", async ({ page }) => {
    const ctl = await mockCandidate(page, { cvName: "Aru_Example_CV_2026.pdf" });
    await page.goto(PAGE());
    const [saved] = await Promise.all([page.waitForEvent("download"), download(page).click()]);
    expect(saved.suggestedFilename()).toBe("Aru_Example_CV_2026.pdf");
    expect(ctl.cvs).toEqual(["341"]); // the CV route of this candidate was asked
  });

  test("signing out while the CV downloads: nothing is saved and no error shows", async ({ page }) => {
    let release!: () => void;
    const ctl = await mockCandidate(page, { cvHold: new Promise<void>((resolve) => (release = resolve)) });
    await mockSignOut.ok(page);
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    let saved = 0;
    page.on("download", () => (saved += 1));
    await download(page).click();
    await expect.poll(() => ctl.cvs.length).toBe(1);
    await signedOut(page);
    await page.getByTestId("account-menu").click();
    await page.getByRole("menuitem", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/sign-in/);
    release(); // the CV answer is sent only after the sign-out
    await expect.poll(() => ctl.cvAnswered).toBe(1);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(saved).toBe(0);
    await expect(page.getByText("Couldn't download the CV")).toHaveCount(0);
  });

  test("a 404 on the download refetches the page: it then says not available", async ({ page }) => {
    const ctl = await mockCandidate(page, { cv: () => NOT_AVAILABLE });
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    ctl.page = () => NOT_AVAILABLE;
    await download(page).click();
    await expect(page.getByTestId("candidate-not-available")).toBeVisible();
    expect(ctl.pages.length).toBe(2);
  });

  test("a 404 on the download when the CV was deleted: the refetched page says No CV uploaded", async ({ page }) => {
    const ctl = await mockCandidate(page, { cv: () => NOT_AVAILABLE });
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    ctl.page = () => ({ status: 200, body: candidateFixture(341, { cv: null }) });
    await download(page).click();
    await expect(page.getByTestId("candidate-no-cv")).toBeVisible();
  });

  test("another download failure keeps the page and says so", async ({ page }) => {
    await mockCandidate(page, { cv: () => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } }) });
    await page.goto(PAGE());
    await download(page).click();
    await expect(page.getByText("Couldn't download the CV")).toBeVisible();
    await expect(download(page)).toBeVisible();
  });

  test("Back from a candidate restores the open pages and focuses the row", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(48) });
    await mockCandidate(page);
    await page.goto(LIST);
    await page.getByTestId("candidates-show-more").click();
    await expect(rows(page)).toHaveCount(40);
    await page.locator('[data-testid="candidate-row"][data-id="25"]').click();
    await expect(page).toHaveURL(`${LIST}/25?loaded=2`);
    await page.getByRole("link", { name: "Candidates", exact: true }).first().click();
    await expect(page).toHaveURL(`${LIST}?loaded=2&from=25`);
    await expect(rows(page)).toHaveCount(40);
    await expect(page.locator('[data-testid="candidate-row"][data-id="25"]')).toBeFocused();
    expect(ctl.requests.length).toBeGreaterThanOrEqual(4);
    // consumed once: a later Show more never pulls focus back to the row
    await page.getByTestId("candidates-show-more").click();
    await expect(rows(page)).toHaveCount(48);
    await expect(page.locator('[data-testid="candidate-row"][data-id="25"]')).not.toBeFocused();
  });

  test("the browser's Back (no `from` in the address) restores the row too", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(8) });
    await mockCandidate(page);
    await page.goto(LIST);
    await rows(page).nth(5).click();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    await page.goBack();
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator('[data-testid="candidate-row"][data-id="6"]')).toBeFocused();
  });

  test("Show more is held back while the list is asked again after Back", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await mockCandidate(page);
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    await rows(page).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    ctl.delayMs = 700;
    ctl.requests.length = 0;
    await page.goBack();
    const more = page.getByTestId("candidates-show-more");
    await expect(more).toHaveAttribute("aria-busy", "true");
    await more.click({ force: true });
    await expect(more).not.toHaveAttribute("aria-busy", "true");
    expect(ctl.requests.every((r) => r.cursor === null)).toBe(true);
  });

  test("the vacancy API says paused after the rows are on screen: the rows go, the not-open state shows, same screen", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5) });
    // the vacancy answer comes later than the candidates and says paused
    await page.route(/\/api\/company\/vacancies\/\d+(\?.*)?$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst", status: "paused" })) });
    });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(5);
    const state = page.getByTestId("candidates-not-open");
    await expect(state).toHaveAttribute("data-status", "paused");
    await expect(rows(page)).toHaveCount(0);
  });

  test("a fresh vacancy 404 after the rows are on screen leaves for the vacancy page", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5) });
    await page.route(/\/api\/company\/vacancies\/\d+(\?.*)?$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: { code: "vacancy_not_found", message: "mock" } }) });
    });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(5);
    await expect(page).toHaveURL(VACANCY);
    await expect(rows(page)).toHaveCount(0);
  });

  test("the candidate page turns into not available when the vacancy API says the vacancy is closed", async ({ page }) => {
    await mockCandidate(page);
    await page.route(/\/api\/company\/vacancies\/\d+(\?.*)?$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 700));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vacancyFixture({ id: VACANCY_ID, status: "closed", closed_by: "employer" })) });
    });
    await page.goto(PAGE());
    await expect(page.getByTestId("candidate-not-available")).toBeVisible();
    await expect(page.getByText("aru@example.test")).toHaveCount(0);
  });

  test("Show more stays held while a revalidation waits offline, and no next page is asked meanwhile", async ({ page, context }) => {
    const ctl = await mockCandidates(page, { rows: ranked(28) });
    await mockCandidate(page);
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(20);
    await rows(page).first().click();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    ctl.requests.length = 0;
    await context.setOffline(true);
    await page.goBack();
    const more = page.getByTestId("candidates-show-more");
    await expect(more).toBeVisible();
    await expect(more).toHaveAttribute("aria-busy", "true");
    await more.click({ force: true });
    await page.waitForTimeout(300);
    expect(ctl.requests).toEqual([]);
    await context.setOffline(false);
    await expect(more).not.toHaveAttribute("aria-busy", "true");
    expect(ctl.requests.every((r) => r.cursor === null)).toBe(true);
  });

  test("browser Back lands on the row opened last, not on the one named in the address", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(8) });
    await mockCandidate(page);
    await page.goto(LIST);
    await rows(page).nth(2).click(); // A = 3
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    await page.getByRole("link", { name: "Candidates", exact: true }).first().click(); // …/candidates?from=3
    await expect(page).toHaveURL(`${LIST}?from=3`);
    await expect(rows(page)).toHaveCount(8);
    await rows(page).nth(5).click(); // B = 6
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    await page.goBack();
    await expect(rows(page)).toHaveCount(8);
    await expect(page.locator('[data-testid="candidate-row"][data-id="6"]')).toBeFocused();
  });

  test("a sign-out in another tab acts at once here: the CV is not saved even while `me` is still being answered", async ({ page, context }) => {
    let release!: () => void;
    const cvHold = new Promise<void>((resolve) => (release = resolve));
    const ctl = await mockCandidate(page, { cvHold });
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    let saved = 0;
    page.on("download", () => (saved += 1));
    // this tab's next `me` answer (if it asks at all) is held: the event must act without it
    await page.route("**/api/auth/me", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      await route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ detail: { code: "not_signed_in", message: "mock" } }) }).catch(() => undefined);
    });
    await download(page).click();
    await expect.poll(() => ctl.cvs.length).toBe(1);

    const other = await context.newPage();
    await signedInAs(other, "employer");
    await mockCompanyProfile.ok(other);
    await mockCatalog.ok(other);
    await mockVacancyGet.ok(other, vacancyFixture({ id: VACANCY_ID }));
    await mockCandidate(other);
    await mockSignOut.ok(other);
    await other.goto(PAGE());
    await expect(other.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    await signedOut(other);
    await other.getByTestId("account-menu").click();
    await other.getByRole("menuitem", { name: "Log out" }).click();
    await expect(other).toHaveURL(/\/sign-in/);

    // the event reached this tab: the private screen is gone at once (no `me` answer needed): no contacts, no Download CV
    await expect(page).toHaveURL(/\/sign-in/);
    await expect(download(page)).toHaveCount(0);
    await expect(page.getByText("aru@example.test")).toHaveCount(0);
    release(); // only now the CV answer is sent
    await expect.poll(() => ctl.cvAnswered).toBe(1);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    expect(saved).toBe(0);
    await expect(page.getByText("Couldn't download the CV")).toHaveCount(0);
  });

  test("a sign-in or account change in another tab hides the open card here until `me` answers", async ({ page, context }) => {
    await mockCandidate(page);
    await page.goto(PAGE());
    await expect(download(page)).toBeVisible();
    await expect(page.getByText("aru@example.test").first()).toBeVisible();
    // this tab's next `me` answer never comes within the test
    const meAsked = page.waitForRequest((r) => r.method() === "GET" && /\/api\/auth\/me$/.test(r.url()));
    await page.route("**/api/auth/me", async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 15_000));
      await route.fulfill({ status: 200, contentType: "application/json", body: "{}" }).catch(() => undefined);
    });
    const other = await context.newPage();
    await signedOut(other);
    await mockSignIn.ok(other, "employer");
    await other.goto("/sign-in");
    await other.getByLabel("Email").fill("hr@example.test");
    await other.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
    await other.getByRole("button", { name: "Log in" }).click();
    await meAsked;
    await expect(download(page)).toHaveCount(0);
    await expect(page.getByText("aru@example.test")).toHaveCount(0);
  });

  test("the card comes back when the vacancy API says open again, without leaving the page", async ({ page, context }) => {
    await page.clock.install({ time: new Date("2026-06-01T10:00:00Z") });
    await mockCandidate(page);
    let status: "paused" | "open" = "paused";
    await page.route(/\/api\/company\/vacancies\/\d+(\?.*)?$/, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vacancyFixture({ id: VACANCY_ID, status })) }));
    await page.goto(PAGE());
    await expect(page.getByTestId("candidate-not-available")).toBeVisible();
    status = "open";
    await page.clock.fastForward(120_000); // the cached vacancy answer is old now
    await context.setOffline(true);
    await context.setOffline(false); // coming back online asks the vacancy again
    await expect(page.getByTestId("candidate-not-available")).toHaveCount(0);
    await expect(download(page)).toBeVisible();
  });

  test("sign-out in tab A then a quick sign-in in tab B: A learns of the new session too", async ({ page, context }) => {
    await mockCandidates(page, { rows: ranked(5) });
    let meCalls = 0;
    await page.route("**/api/auth/me", async (route) => {
      meCalls += 1;
      await route.fallback();
    });
    await page.goto(LIST);
    await expect(rows(page)).toHaveCount(5);
    const before = meCalls;

    const other = await context.newPage();
    await signedOut(other);
    await mockSignIn.ok(other, "employer");
    await other.goto("/sign-in");
    await other.getByLabel("Email").fill("hr@example.test");
    await other.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
    await other.getByRole("button", { name: "Log in" }).click();
    await expect.poll(() => meCalls).toBeGreaterThan(before);
  });

  test("a vacancy refusal first, the candidates 200 late: no rows appear", async ({ page }) => {
    let release!: () => void;
    const ctl = await mockCandidates(page, { rows: ranked(5), hold: new Promise<void>((resolve) => (release = resolve)) });
    await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst", status: "paused" }));
    await page.goto(LIST);
    await expect(page.getByTestId("candidates-not-open")).toBeVisible();
    release(); // the 200 is sent only after the refusal is on screen
    await expect.poll(() => ctl.requests.length === 0 || ctl.answered === 1).toBe(true);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByTestId("candidates-not-open")).toBeVisible();
  });

  test("a vacancy refusal first, the candidate 200 late: no card data appears", async ({ page }) => {
    let release!: () => void;
    const ctl = await mockCandidate(page, { hold: new Promise<void>((resolve) => (release = resolve)) });
    await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, status: "paused" }));
    await page.goto(PAGE());
    await expect(page.getByTestId("candidate-not-available")).toBeVisible();
    release();
    await expect.poll(() => ctl.answered).toBe(1);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(page.getByTestId("candidate-not-available")).toBeVisible();
    await expect(page.getByText("aru@example.test")).toHaveCount(0);
  });

  test("an older cached paused vacancy plus a vacancy GET error does not override a fresh candidates 200", async ({ page }) => {
    await mockCandidates(page, { rows: ranked(5) });
    await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst", status: "paused" }));
    // the vacancy page first: the paused answer is cached
    await page.goto(VACANCY);
    await expect(page.getByRole("heading", { level: 1, name: "Junior Data Analyst" })).toBeVisible();
    // now the vacancy GET fails and the candidates API answers 200
    await page.route(/\/api\/company\/vacancies\/\d+(\?.*)?$/, (route) =>
      route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "mock" } }) }));
    await page.evaluate((to) => { window.history.pushState({}, "", to); window.dispatchEvent(new PopStateEvent("popstate")); }, LIST);
    await expect(rows(page)).toHaveCount(5);
  });

  test("Back when the row is gone after revalidation: the heading takes focus", async ({ page }) => {
    const ctl = await mockCandidates(page, { rows: ranked(8) });
    await mockCandidate(page);
    await page.goto(LIST);
    await rows(page).nth(4).click();
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    ctl.rows = ranked(8).filter((r) => r.profile_id !== 5);
    await page.getByRole("link", { name: "Candidates", exact: true }).first().click();
    await expect(rows(page)).toHaveCount(7);
    await expect(page.getByRole("heading", { level: 1, name: "Candidates" })).toBeFocused();
  });

  test("work experience: the section shows the entries in the order the API sends; none = no section", async ({ page }) => {
    await mockCandidate(page, {
      candidate: candidateFixture(341, {
        experiences: [
          { role: "Data intern", organisation: "Steppe Analytics", kind: "internship", start: "2026-06", end: null, description: "Cleaned weekly sales exports." },
          { role: "Barista", organisation: "Corner Cafe", kind: "part_time", start: "2025-01", end: "2025-08", description: null },
        ],
      }),
    });
    await page.goto(PAGE());
    const section = page.getByTestId("candidate-profile").getByRole("heading", { name: "Work experience" });
    await expect(section).toBeVisible();
    const entries = page.getByTestId("experience-entry");
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText("Data intern");
    await expect(entries.nth(0)).toContainText("Steppe Analytics");
    await expect(entries.nth(0)).toContainText("Internship");
    await expect(entries.nth(0)).toContainText("Cleaned weekly sales exports.");
    await expect(entries.nth(1)).toContainText("Barista");
    await expect(entries.nth(1)).toContainText("Part-time job");
    await expectNoA11yViolations(page);
  });

  test("work experience: a candidate without entries has no section", async ({ page }) => {
    await mockCandidate(page);
    await page.goto(PAGE());
    await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
    await expect(page.getByTestId("candidate-profile").getByRole("heading", { name: "Work experience" })).toHaveCount(0);
    await expect(page.getByTestId("profile-experience")).toHaveCount(0);
  });

  for (const width of [1440, 390]) {
    test(`axe at ${width}: page, no CV, not available`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      const ctl = await mockCandidate(page);
      await page.goto(PAGE());
      await expect(page.getByRole("heading", { level: 1, name: "Aru Example" })).toBeVisible();
      await expectNoA11yViolations(page);
      ctl.page = () => ({ status: 200, body: candidateFixture(341, { cv: null }) });
      await page.goto(PAGE());
      await expect(page.getByTestId("candidate-no-cv")).toBeVisible();
      await expectNoA11yViolations(page);
      ctl.page = () => NOT_AVAILABLE;
      await page.goto(PAGE());
      await expect(page.getByTestId("candidate-not-available")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }
});
