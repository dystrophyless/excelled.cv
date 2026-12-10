import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { signedInAs } from "./support/auth-api";
import {
  detailFixture, manyOpportunities, mockOpportunities, mockOpportunity, noSkillsMatch, notEnoughData, opportunityFixture, scoredMatch,
  signedInStudent, type ApiOpportunity,
} from "./support/opportunities-api";
import {
  mockProfileCatalog, newStudent, studentProfileFixture, studentServer,
} from "./support/profiles-api";
import {
  mockCatalog, mockCompanyProfile, mockSkills, mockVacancyCreate, mockVacancyGet, mockVacancyList, mockVacancyStatus, mockVacancyUpdate,
  vacancyFixture, type Sink,
} from "./support/vacancies-api";

/*
 * Feature 004-student-opportunities — S1 (list), S2 (details), S3 (Research in the 002 and 003 screens).
 * The API is mocked with page.route (support/opportunities-api.ts); contract: specs/004-student-opportunities/contracts/opportunities-api.md.
 * QA scenarios of spec.md user stories 1-4 are named "US<n> QA <m>".
 */

const LIST = "/app/opportunities";
const PHONE = { width: 390, height: 844 };

test.beforeEach(async ({ page }) => {
  await signedInStudent(page);
});

const isDesktop = (page: Page) => page.viewportSize()!.width >= 1024;
const cards = (page: Page) => page.getByTestId("vacancy-card");
const count = (page: Page) => page.getByTestId("results-count");
const searchbox = (page: Page) => page.getByRole("searchbox", { name: "Search opportunities" });
const titles = (page: Page) => cards(page).getByRole("link").allTextContents();

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

/** The deadline of the details page: in the decision panel on wide screens, in the job summary on phones (the other one is hidden). */
const detailsDeadline = (page: Page) => page.getByTestId(isDesktop(page) ? "decision-panel" : "mobile-summary").getByTestId("opportunity-deadline");

/** The date in UTC+5 (what the app calls today), `days` from now. */
const kzDay = (days: number) => new Date(Date.now() + 5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** One filter value (014: the fields are two groups, field_it and field_non_it), on desktop in the side menu, below 1024 px in the Filters sheet. */
async function pickFilter(page: Page, group: "format" | "city" | "field_it" | "field_non_it", label: string) {
  const toggle = async (scope: Locator) => {
    const header = scope.locator(`button[aria-controls="${group}-options"]`);
    if ((await header.getAttribute("aria-expanded")) === "false") await header.click();
    await scope.getByRole("checkbox", { name: label, exact: true }).click();
  };
  if (isDesktop(page)) return toggle(page.locator("body"));
  await page.getByRole("button", { name: /^Filters/ }).click();
  const sheet = page.getByRole("dialog", { name: "Filters" });
  await toggle(sheet);
  await sheet.getByRole("button", { name: /^Show / }).click();
  await expect(sheet).toBeHidden();
}

/** Five opportunities that exercise every filter. */
const DATA: ApiOpportunity[] = [
  opportunityFixture({ id: 1, title: "Backend Intern (Python)", published_at: "2026-11-24T08:00:00Z", apply_by: "2099-12-15" }),
  opportunityFixture({
    id: 2, title: "Frontend Developer", type: "full_time", field: "frontend", city: "astana", format: "remote", duration: null, salary: null,
    published_at: "2026-11-23T08:00:00Z", apply_by: "2099-12-01", required_skills: ["React", "TypeScript"], nice_skills: [], company: { name: "Chocofamily" },
  }),
  opportunityFixture({
    id: 3, title: "Data Science Research Assistant", type: "research", field: "data_science", city: "almaty", format: "on_site",
    published_at: "2026-11-22T08:00:00Z", apply_by: "2099-11-20", required_skills: ["Python", "Statistics"], nice_skills: [], company: { name: "KBTU Lab" },
  }),
  opportunityFixture({
    id: 4, title: "QA Intern", type: "internship", field: "qa", city: "astana", format: "on_site", published_at: "2026-11-21T08:00:00Z",
    apply_by: "2099-12-30", required_skills: ["Selenium"], nice_skills: [], company: { name: "Kolesa Group" },
  }),
  opportunityFixture({
    id: 5, title: "Support Engineer", type: "part_time", field: "other", city: "almaty", format: "hybrid", published_at: "2026-11-20T08:00:00Z",
    apply_by: "2099-12-10", required_skills: ["SQL"], nice_skills: ["Linux"], company: { name: "Beeline" },
  }),
];

/* ── US1 · list ──────────────────────────────────────────────────────────── */

test.describe("US1 list (S1)", () => {
  test("US1 QA 1: every active opportunity shows title, type and deadline; the closing week is called out", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const requests: string[] = [];
    const soon = opportunityFixture({ id: 6, title: "Closing tomorrow role", apply_by: kzDay(1), published_at: daysAgo(2) });
    await mockOpportunities.serve(page, [...DATA, soon], { requests });
    await page.goto(LIST);

    await expect(page.getByRole("heading", { level: 1, name: "Opportunities" })).toBeVisible();
    await expect(cards(page)).toHaveCount(6);
    await expect(count(page)).toHaveText("6 opportunities");
    const first = cards(page).filter({ hasText: "Backend Intern (Python)" });
    await expect(first.getByRole("link", { name: "Backend Intern (Python)" })).toHaveAttribute("href", "/app/opportunities/1");
    await expect(first).toContainText("Internship");
    await expect(first).toContainText("Kaspi.kz");
    await expect(first).toContainText("Almaty · Hybrid");
    await expect(first.getByTestId("vacancy-deadline")).toHaveText("Apply by 15 Dec");
    await expect(first).toContainText("Python");
    await expect(first).not.toContainText("Docker"); // Nice to have skills are on the details page
    await expect(cards(page).filter({ hasText: "Frontend Developer" })).toContainText("Full-time");
    await expect(cards(page).filter({ hasText: "Data Science Research Assistant" })).toContainText("Research");
    await expect(cards(page).filter({ hasText: "Closing tomorrow role" }).getByTestId("vacancy-deadline")).toHaveText("Closes tomorrow");
    // the plain list is one request without a query
    await expect.poll(() => requests[0]).toBe("");
    expect(errors).toEqual([]);
  });

  test("US1 QA 1: pagination shows 10 at a time", async ({ page }) => {
    await mockOpportunities.serve(page, manyOpportunities(23));
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(10);
    await expect(count(page)).toHaveText("23 opportunities");
    await page.getByRole("button", { name: "Page 3" }).click();
    await expect(cards(page)).toHaveCount(3);
    await expect(page).toHaveURL(/\?page=3$/);
  });

  test("US1 QA 2: no active opportunities shows a clear message and nothing to search", async ({ page }) => {
    await mockOpportunities.empty(page);
    await page.goto(LIST);
    const none = page.getByTestId("opportunities-none-yet");
    await expect(none).toContainText("No opportunities yet");
    await expect(none).toContainText("Active internships, vacancies and research projects will appear here.");
    await expect(searchbox(page)).toHaveCount(0);
    await expect(count(page)).toHaveCount(0);
    await expect(page.getByRole("radio", { name: "Research" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("US1 QA 3: a student without a profile is sent to create it and comes back to the same address", async ({ page }) => {
    const { posted } = await newStudent(page);
    await mockProfileCatalog.ok(page);
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=research`);
    await expect(page).toHaveURL(/\/onboarding\?next=%2Fapp%2Fopportunities%3Ftype%3Dresearch$/);

    await page.getByLabel("Full name").fill("Maya Akhmetova");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused(); // focus moves here after Continue
    await page.getByRole("combobox", { name: "University" }).fill("Satbayev");
    await page.getByRole("option", { name: /^Satbayev University/ }).first().click();
    await page.getByRole("radio", { name: "Bachelor's" }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.getByRole("combobox", { name: "Major" }).fill("Computer Sci");
    await page.getByRole("option", { name: /^Computer Science$/ }).first().click();
    await page.getByRole("radio", { name: "3rd year" }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("radio", { name: "I'm not sure yet" }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(/\/app\/opportunities\?type=research$/);
    await expect(page.getByRole("radio", { name: "Research" })).toBeChecked();
    await expect(cards(page)).toHaveCount(1);
    expect(posted).toHaveLength(1); // exactly one profile was created
  });

  test("US1 QA 3: a stale cache is corrected by 403 student_profile_required (the student goes to onboarding)", async ({ page }) => {
    await mockOpportunities.profileRequired(page);
    await page.goto(LIST);
    await expect(page).toHaveURL(/\/onboarding\?next=%2Fapp%2Fopportunities$/);
  });

  test("US1 QA 4: an employer does not see it and lands on the company pages", async ({ page }) => {
    await signedInAs(page, "employer");
    await mockCompanyProfile.ok(page);
    await mockVacancyList.empty(page);
    await page.goto(LIST);
    await expect(page).toHaveURL(/\/company\/vacancies$/);
    await page.goto(`${LIST}/3`);
    await expect(page).toHaveURL(/\/company\/vacancies$/);
  });

  test("US1 QA 5: what the employer changed shows on the next load, a removed vacancy is gone", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    const [edited, , ...rest] = DATA;
    await mockOpportunities.serve(page, [{ ...edited, title: "Backend Intern (Go)" }, ...rest.slice(0, 2)]);
    await page.reload();
    await expect(cards(page)).toHaveCount(3);
    await expect(page.getByRole("link", { name: "Backend Intern (Go)" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Frontend Developer" })).toHaveCount(0);
  });

  test("a failed load shows the error with Try again, then the list", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await mockOpportunities.serverError(page, 1);
    await page.goto(LIST);
    await expect(page.getByText("Couldn't load opportunities")).toBeVisible();
    await expect(page.getByText("Your search and filters are kept.")).toBeVisible();
    await expect(searchbox(page)).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(cards(page)).toHaveCount(5);
    await expect(page.getByText("Couldn't load opportunities")).toHaveCount(0);
  });

  test("a network failure keeps the typed search; Try again repeats it", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await mockOpportunities.network(page, 1);
    await searchbox(page).fill("python");
    await expect(page.getByText("Couldn't load opportunities")).toBeVisible();
    await expect(searchbox(page)).toHaveValue("python");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(cards(page)).toHaveCount(2);
  });

  test("a failed background refetch never hides the cards already shown", async ({ page }) => {
    await page.clock.install();
    await mockOpportunities.serve(page, DATA);
    await mockOpportunity.ok(page);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await page.getByRole("link", { name: "QA Intern" }).click();
    await expect(page.getByTestId("decision-panel")).toBeVisible();
    await page.clock.fastForward(120_000); // the cached list is stale now: coming back refetches it
    let failed = 0;
    await page.route(/\/api\/student\/opportunities(\?.*)?$/, (route) => { failed += 1; return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "mock" } }) }); });
    await page.getByRole("main").getByRole("link", { name: "Opportunities" }).click();
    await expect.poll(() => failed).toBe(1);
    await expect(cards(page)).toHaveCount(5);
    await expect(page.getByText("Couldn't load opportunities")).toHaveCount(0);
  });

  test("a transient catalog failure shows the error; Try again loads the catalog and the list", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    // the catalog query retries once by itself, so two failures = the load fails and Try again works
    await mockProfileCatalog.network(page, 2);
    await page.goto(LIST);
    await expect(page.getByText("Couldn't load opportunities")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(cards(page)).toHaveCount(5);
  });

  test("loading shows skeleton cards (never a spinner page) while the first answer is pending", async ({ page }) => {
    await mockOpportunities.serve(page, DATA, { delay: () => 1200 });
    await page.goto(LIST);
    await expect(page.getByTestId("opportunities-loading")).toBeVisible();
    await expect(count(page)).toHaveText("Searching…");
    await expect(cards(page)).toHaveCount(5);
  });

  test("the old demo paths lead to Opportunities (the query string is kept)", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await mockOpportunity.ok(page);
    // 012: /app/applications is the Applications page now
    for (const path of ["/app", "/app/saved"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/app\/opportunities$/);
    }
    await page.goto("/app/vacancies?type=research&q=py");
    await expect(page).toHaveURL(/\/app\/opportunities\?type=research&q=py$/);
    await expect(searchbox(page)).toHaveValue("py");
    await page.goto("/app/vacancies/5");
    await expect(page).toHaveURL(/\/app\/opportunities\/5$/);
    await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
  });

  test("no Save, notification bell or other menu item (list and details); Apply only on the details (012)", async ({ page }, info) => {
    await mockOpportunities.serve(page, DATA);
    await mockOpportunity.ok(page);
    for (const path of [LIST, `${LIST}/1`]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByText(/\d+% match/i)).toHaveCount(0);
      await expect(page.getByRole("button", { name: /save|bookmark/i })).toHaveCount(0);
      // 012: Apply lives in the details tray only
      await expect(page.getByRole("button", { name: "Apply", exact: true })).toHaveCount(path === LIST ? 0 : 1);
      await expect(page.getByTestId("notifications-button")).toHaveCount(0);
      await expect(page.getByText(/^(Home|Saved)$/)).toHaveCount(0);
      if (info.project.name === "desktop") {
        const nav = page.getByRole("navigation", { name: "Main" });
        // 010: Matches, then Opportunities; 013: Career; 012: Applications comes last
        await expect(nav.getByRole("link")).toHaveText(["Matches", "Opportunities", "Career", "Applications"]);
        await expect(nav.getByRole("link", { name: "Opportunities" })).toHaveAttribute("aria-current", "page");
      }
    }
  });

  test("the logo and the single menu item lead to the plain list", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the menu is one plain label on desktop");
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=research`);
    await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Opportunities" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(cards(page)).toHaveCount(5);
  });

  test("passes axe and does not scroll sideways at 390 px", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("passes axe on the list with filters picked and on no results", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=internship&city=almaty`);
    await expect(cards(page)).toHaveCount(1);
    await expectNoA11yViolations(page);
    await searchbox(page).fill("blockchain");
    await expect(page.getByTestId("opportunities-no-results")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── US2 · details ───────────────────────────────────────────────────────── */

test.describe("US2 details (S2)", () => {
  test("US2 QA 1: every published field is shown", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({ id: 7, published_at: daysAgo(3) }));
    await page.goto(`${LIST}/7`);

    await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
    await expect(page.getByText("Kaspi.kz · Posted 3 days ago")).toBeVisible();
    const description = page.getByTestId("opportunity-description");
    await expect(description.locator("p")).toHaveCount(2);
    await expect(description).toContainText("Join the Payments team.");
    await expect(description).toContainText("You will build and test internal APIs.");

    const panel = page.getByTestId("decision-panel");
    await expect(panel).toContainText("Internship");
    await expect(panel).toContainText("Backend");
    const skills = page.getByTestId("skill-breakdown");
    await expect(skills).toContainText("Required");
    await expect(skills).toContainText("Nice to have");
    for (const skill of ["Python", "SQL", "Git", "Docker"]) await expect(skills).toContainText(skill);
    // no count beside the skills (no "x of y", no bare number) without a match
    expect((await skills.textContent())!).not.toMatch(/\d/);
    await expect(panel).toContainText("Almaty · Hybrid");
    await expect(panel).toContainText("3 months");
    await expect(panel).toContainText("200 000 – 300 000 ₸ / month");
    await expect(detailsDeadline(page)).toHaveText("Apply by 15 Dec 2099");

    const company = page.getByTestId("company-card");
    await expect(company).toContainText("Kaspi.kz");
    await expect(company).toContainText("Finance & banking · 1000+ employees · Almaty");
    await expect(company).toContainText("Payments, marketplace and banking in one app.");
    await expect(company.getByRole("link", { name: "kaspi.kz" })).toHaveAttribute("href", "https://kaspi.kz");
  });

  test("the last week before the deadline is called out with the date", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({ apply_by: kzDay(3) }));
    await page.goto(`${LIST}/7`);
    await expect(detailsDeadline(page)).toHaveText(/^Closes in 3 days · \d{1,2} \w{3}$/);
  });

  test("minimal: absent optional values leave no rows, sections or placeholders", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({
      duration: null, salary: null, nice_skills: [],
      company: { name: "Acme", industry: null, size: null, city: null, website: null, description: null },
    }));
    await page.goto(`${LIST}/7`);
    await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
    const panel = page.getByTestId("decision-panel");
    await expect(panel).not.toContainText("Nice to have");
    await expect(panel).not.toContainText("months");
    await expect(panel).not.toContainText("₸");
    const company = page.getByTestId("company-card");
    await expect(company).toContainText("Acme");
    await expect(company.getByRole("link")).toHaveCount(0);
    await expect(page.getByText(/not given|not specified|n\/a/i)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("US2 QA 3: not active or missing (404) shows only the message, with a way back to the list", async ({ page }) => {
    await mockOpportunity.unavailable(page);
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}/99`);
    const message = page.getByTestId("opportunity-unavailable");
    await expect(message).toContainText("This opportunity is no longer available");
    await expect(message).toContainText("It may have closed, been paused or been removed by the company.");
    await expect(page.getByTestId("decision-panel")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await message.getByRole("button", { name: "Browse opportunities" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(cards(page)).toHaveCount(5);
  });

  test("US2 QA 3: a non-numeric id shows the same message without any request", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunity.ok(page, detailFixture(), requests);
    for (const id of ["abc", "12abc", "1.5"]) {
      await page.goto(`${LIST}/${id}`);
      await expect(page.getByTestId("opportunity-unavailable")).toContainText("This opportunity is no longer available");
    }
    expect(requests).toEqual([]);
  });

  test("a failed load shows the error with the back link; Try again loads it", async ({ page }) => {
    await mockOpportunity.ok(page);
    await mockOpportunity.serverError(page, 1);
    await page.goto(`${LIST}/7`);
    await expect(page.getByText("Couldn't load this opportunity")).toBeVisible();
    await expect(page.getByRole("link", { name: "Opportunities" }).last()).toHaveAttribute("href", "/app/opportunities");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
  });

  test("loading shows the skeleton of the page", async ({ page }) => {
    await page.route(/\/api\/student\/opportunities\/7$/, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(detailFixture()) });
    });
    await page.goto(`${LIST}/7`);
    await expect(page.locator("[aria-busy='true']").first()).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
  });

  test("US2 QA 2: Back restores the same search, filters, sort and page", async ({ page }) => {
    const items = manyOpportunities(23, (id) => ({ city: id % 2 ? "almaty" : "astana" }));
    const requests: string[] = [];
    await mockOpportunities.serve(page, items, { requests });
    await mockOpportunity.ok(page);
    const address = `${LIST}?q=opportunity&city=almaty&sort=closing&page=2`;
    await page.goto(address);
    await expect(cards(page)).toHaveCount(2);
    await expect(count(page)).toHaveText("12 opportunities");

    await page.getByRole("link", { name: "Opportunity 3" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities\/3$/);
    await page.getByRole("main").getByRole("link", { name: "Opportunities" }).click();
    await expect(page).toHaveURL(new RegExp(`${address.replace(/[?]/g, "\\?")}$`));
    await expect(searchbox(page)).toHaveValue("opportunity");
    await expect(cards(page)).toHaveCount(2);
    await expect(count(page)).toHaveText("12 opportunities");
    await expect(page.getByRole("combobox", { name: /Sort by/ })).toContainText("Closing soon");
    await expect.poll(() => requests.at(-1)).toBe("q=opportunity&city=almaty&sort=closing&page=2");
  });

  test("the browser's Back from an opportunity also returns to the same list", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}?type=internship`);
    await expect(cards(page)).toHaveCount(2);
    await page.getByRole("link", { name: "QA Intern" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities\/4$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/opportunities\?type=internship$/);
    await expect(cards(page)).toHaveCount(2);
  });

  test("opened directly (no list before it), Back goes to the plain list", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await page.getByRole("main").getByRole("link", { name: "Opportunities" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(cards(page)).toHaveCount(5);
  });

  test("a forged list address in router state is not followed", async ({ page }) => {
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await page.evaluate(() => {
      window.history.replaceState({ usr: { list: "x#//evil.example" }, key: "k", idx: 0 }, "");
    });
    await page.reload();
    await expect(page.getByRole("main").getByRole("link", { name: "Opportunities" })).toHaveAttribute("href", "/app/opportunities");
  });

  test("the company website opens safely in a new tab", async ({ page, context }) => {
    await context.route("https://kaspi.kz/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "<title>Kaspi</title>" }));
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    const link = page.getByTestId("company-card").getByRole("link", { name: "kaspi.kz" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(link).toHaveAttribute("rel", /noreferrer/);
    const [popup] = await Promise.all([page.waitForEvent("popup"), link.click()]);
    expect(await popup.evaluate(() => window.opener)).toBeNull();
    await popup.close();
    await expect(page).toHaveURL(/\/app\/opportunities\/7$/);
  });

  test("Copy link copies the page address and confirms with a toast", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByTestId("toast").filter({ hasText: "Link copied" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
  });

  test("Copy link says so when the browser refuses", async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) }, configurable: true });
    });
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await page.getByRole("button", { name: "Copy link" }).click();
    await expect(page.getByTestId("toast").filter({ hasText: "Couldn't copy the link" })).toBeVisible();
    await expect(page.getByTestId("toast").filter({ hasText: "Link copied" })).toHaveCount(0);
  });

  test("passes axe and does not scroll sideways at 390 px", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await expect(page.getByTestId("decision-panel")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("passes axe on the desktop page", async ({ page }) => {
    await mockOpportunity.ok(page);
    await page.goto(`${LIST}/7`);
    await expect(page.getByTestId("decision-panel")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── 010 US2 · match in the catalogue (S2) and the details (S3) ──────────── */

test.describe("010 US2 match (S2, S3)", () => {
  const listMatch = (id: number, match: ApiOpportunity["match"], overrides: Partial<ApiOpportunity> = {}) =>
    opportunityFixture({ id, title: `Role ${id}`, published_at: `2026-11-2${id}T08:00:00Z`, match, ...overrides });
  const panel = (page: Page) => page.getByTestId("decision-panel");

  test("card: percent and the one-line summary; chips stay neutral", async ({ page }) => {
    await mockOpportunities.serve(page, [listMatch(1, scoredMatch())]);
    await page.goto(LIST);
    const card = cards(page).first();
    await expect(card.getByTestId("match-percent")).toHaveAttribute("data-score", "73");
    await expect(card).toContainText("73% match");
    await expect(card).toContainText("2 of 3 required skills on your profile");
    await expect(card.getByTestId("match-note")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("card: optional-only role says no required skills are listed", async ({ page }) => {
    const match = scoredMatch({ percent: 40, required: { have: [], lack: [] }, nice: { have: ["Docker"], lack: ["Redis"] } });
    await mockOpportunities.serve(page, [listMatch(1, match, { required_skills: [], nice_skills: ["Docker", "Redis"] })]);
    await page.goto(LIST);
    await expect(cards(page).first()).toContainText("No required skills listed · 1 of 2 nice to have on your profile");
  });

  test("card: not enough data shows the note and no percent", async ({ page }) => {
    await mockOpportunities.serve(page, [listMatch(1, notEnoughData(), { required_skills: [], nice_skills: [] })]);
    await page.goto(LIST);
    const card = cards(page).first();
    await expect(card.getByTestId("match-note")).toHaveText("Not enough data to match — the employer listed no skills");
    await expect(card.getByTestId("match-percent")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("card: a student without saved skills sees no percent and no summary", async ({ page }) => {
    await mockOpportunities.serve(page, [listMatch(1, noSkillsMatch()), listMatch(2, noSkillsMatch())]);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(2);
    await expect(page.getByTestId("match-percent")).toHaveCount(0);
    await expect(page.getByTestId("match-note")).toHaveCount(0);
    await expect(page.getByText(/required skills on your profile/)).toHaveCount(0);
  });

  test("details: percent, caption, breakdown with counts, field line, no reason line without a sentence", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: scoredMatch() }));
    await page.goto(`${LIST}/7`);
    await expect(panel(page).getByTestId("match-percent")).toHaveAttribute("data-score", "73");
    await expect(panel(page).getByTestId("match-caption")).toHaveText("Based on the skills on your profile and the fields you look for. Not a hiring estimate.");
    const required = panel(page).getByTestId("breakdown-required");
    await expect(required).toContainText("2 of 3");
    await expect(required).toContainText("On your profile");
    await expect(required).toContainText("Not on your profile");
    await expect(required).toContainText("Git");
    await expect(panel(page).getByTestId("breakdown-nice")).toContainText("0 of 1");
    await expect(panel(page).getByTestId("field-match")).toHaveText("In a field you are looking for");
    await expect(page.getByTestId("match-reason")).toHaveCount(0);
    await expect(page.getByText("Why it fits")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("details: zero required skills on the profile reads 0 of 2 and the field line can say no", async ({ page }) => {
    const match = scoredMatch({ percent: 0, field_match: false, required: { have: [], lack: ["Python", "SQL"] }, nice: { have: [], lack: [] } });
    await mockOpportunity.ok(page, detailFixture({ id: 7, required_skills: ["Python", "SQL"], nice_skills: [], match }));
    await page.goto(`${LIST}/7`);
    await expect(panel(page).getByTestId("breakdown-required")).toContainText("0 of 2");
    await expect(panel(page).getByTestId("breakdown-nice")).toContainText("No nice-to-have skills listed");
    await expect(panel(page).getByTestId("field-match")).toHaveText("Not in a field you are looking for");
  });

  test("details: the AI sentence shows under Why it fits when there is one", async ({ page }) => {
    const reason = "Your Library API project is built with FastAPI and Python, the two skills this role asks for.";
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: scoredMatch({ reason }) }));
    await page.goto(`${LIST}/7`);
    const why = panel(page).getByTestId("match-reason");
    await expect(why).toContainText("Why it fits");
    await expect(why).toContainText(reason);
    await expectNoA11yViolations(page);
  });

  test("details: not enough data shows the note, no percent", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({ id: 7, required_skills: [], nice_skills: [], match: notEnoughData() }));
    await page.goto(`${LIST}/7`);
    await expect(page.getByTestId("match-note").locator("visible=true").first()).toHaveText("Not enough data to match — the employer listed no skills");
    await expect(page.getByTestId("match-percent")).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("details: no saved skills shows the note with Add skills, the plain skills and no percent", async ({ page }) => {
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: noSkillsMatch() }));
    await page.goto(`${LIST}/7`);
    const note = page.getByTestId("no-skills-note").locator("visible=true").first();
    await expect(note).toContainText("Add your skills to see how well you match.");
    await expect(note.getByRole("link", { name: "Add skills" })).toHaveAttribute("href", "/app/profile/skills");
    await expect(page.getByTestId("match-percent")).toHaveCount(0);
    await expect(panel(page).getByTestId("skill-breakdown")).toContainText("Python");
    await expectNoA11yViolations(page);
  });

  test("details at 390 px: the job first, then the percent with See match breakdown, then the description and the tray", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: scoredMatch() }));
    await page.goto(`${LIST}/7`);
    const summary = page.getByTestId("mobile-summary");
    await expect(summary.getByTestId("opportunity-deadline")).toBeVisible();
    await expect(summary.getByTestId("match-percent")).toHaveAttribute("data-score", "73");
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y;
    const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!.y;
    expect(title).toBeLessThan(await y("mobile-summary"));
    expect(await y("mobile-summary")).toBeLessThan(await y("opportunity-description"));
    expect(await y("opportunity-description")).toBeLessThan(await y("decision-panel"));
    await summary.getByRole("button", { name: "See match breakdown" }).click();
    // the tray is brought into view (its top is on the screen, not far below it)
    await expect.poll(async () => (await page.getByTestId("decision-panel").boundingBox())!.y).toBeLessThan(page.viewportSize()!.height / 2);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("details at 390 px: See match breakdown moves focus to the breakdown, the next Tab continues from there", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: scoredMatch() }));
    await page.goto(`${LIST}/7`);
    const jump = page.getByTestId("mobile-summary").getByRole("button", { name: "See match breakdown" });
    await jump.focus();
    await page.keyboard.press("Enter");
    const breakdown = page.getByRole("region", { name: "Match breakdown" });
    await expect(breakdown).toBeFocused();
    await page.keyboard.press("Tab");
    // the next stop continues from the breakdown (inside it, after it, or past the end of the page), never back before it
    const continues = await page.evaluate(() => {
      const tray = document.getElementById("match-breakdown")!;
      const now = document.activeElement!;
      return now === document.body || tray.contains(now) || !!(tray.compareDocumentPosition(now) & Node.DOCUMENT_POSITION_FOLLOWING);
    });
    expect(continues).toBe(true);
  });

  test("details at 390 px: with a tall tray the jump brings the tray top below the sticky header", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const req = Array.from({ length: 10 }, (_, i) => `Required skill ${i + 1}`);
    const nice = Array.from({ length: 10 }, (_, i) => `Nice skill ${i + 1}`);
    const match = scoredMatch({ required: { have: req.slice(0, 4), lack: req.slice(4) }, nice: { have: nice.slice(0, 3), lack: nice.slice(3) } });
    await mockOpportunity.ok(page, detailFixture({ id: 7, required_skills: req, nice_skills: nice, match }));
    await page.goto(`${LIST}/7`);
    await page.getByTestId("mobile-summary").getByRole("button", { name: "See match breakdown" }).click();
    const header = page.locator("header").first();
    await expect.poll(async () => {
      const tray = (await page.getByTestId("decision-panel").boundingBox())!;
      const head = (await header.boundingBox())!;
      return head.height > 40 && tray.y >= head.y + head.height - 1;
    }).toBe(true);
  });

  test("details at 390 px: with reduced motion the jump does not animate", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(PHONE);
    await mockOpportunity.ok(page, detailFixture({ id: 7, match: scoredMatch() }));
    await page.goto(`${LIST}/7`);
    await page.evaluate(() => {
      (window as unknown as { __behaviors: unknown[] }).__behaviors = [];
      const orig = Element.prototype.scrollIntoView;
      Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
        (window as unknown as { __behaviors: unknown[] }).__behaviors.push(typeof arg === "object" ? arg.behavior : undefined);
        return orig.call(this, arg as ScrollIntoViewOptions);
      };
    });
    await page.getByTestId("mobile-summary").getByRole("button", { name: "See match breakdown" }).click();
    expect(await page.evaluate(() => (window as unknown as { __behaviors: unknown[] }).__behaviors)).toEqual(["auto"]);
  });

  test("card footer: a dot between the percent and the deadline only when both exist", async ({ page }) => {
    await mockOpportunities.serve(page, [listMatch(1, scoredMatch()), listMatch(2, notEnoughData(), { required_skills: [], nice_skills: [] })]);
    await page.goto(LIST);
    const scored = cards(page).filter({ hasText: "Role 1" });
    await expect(scored.getByTestId("vacancy-deadline")).toBeVisible();
    await expect(scored.getByText("·", { exact: true })).toHaveCount(1);
    expect(await scored.locator("[data-testid=vacancy-deadline]").evaluate((el) => (el.previousElementSibling as HTMLElement | null)?.textContent)).toBe("·");
    await expect(cards(page).filter({ hasText: "Role 2" }).getByText("·", { exact: true })).toHaveCount(0);
  });

  // every free-text field at its allowed maximum (src/vacancies/schemas.py, src/profiles/schemas.py), unbroken
  const MAX = {
    title: "T".repeat(120),
    company: "C".repeat(120),
    duration: "D".repeat(60),
    description: `${"W".repeat(5000 - 40)} ${"V".repeat(39)}`,
    companyDescription: "K".repeat(1000),
    website: `https://www.${"w".repeat(170)}.kz/`,
    reason: `You know ${"S".repeat(40)} and SQL; ${"X".repeat(500)} is the gap.`,
    skills: (p: string) => Array.from({ length: 10 }, (_, i) => `${p}${i}`.padEnd(40, p)),
  };
  const maxMatch = () => scoredMatch({
    required: { have: MAX.skills("R").slice(0, 5), lack: MAX.skills("R").slice(5) },
    nice: { have: MAX.skills("N").slice(0, 5), lack: MAX.skills("N").slice(5) },
    reason: MAX.reason,
  });
  const contained = async (page: Page, root: Locator, width: number) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    const out = await root.evaluate((r) => {
      const edge = r.getBoundingClientRect().right + 1;
      return Array.from(r.querySelectorAll("*"))
        .filter((e) => !e.closest(".sr-only") && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().right > edge)
        .map((e) => `${e.tagName}.${e.className}`);
    });
    expect(out).toEqual([]);
    const squeezed = await root.evaluate((r) =>
      Array.from(r.querySelectorAll("svg[focusable=false]"))
        .filter((e) => !e.closest(".ui-button__icon")) // button icons animate in
        .filter((e) => e.getBoundingClientRect().width > 0 && Math.abs(e.getBoundingClientRect().width - Number(e.getAttribute("width"))) > 0.5)
        .map((e) => e.getAttribute("width") + "→" + e.getBoundingClientRect().width));
    expect(squeezed).toEqual([]);
  };

  for (const width of [1440, 1024, 390]) {
    test(`S2 every free-text field at its maximum stays contained at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockOpportunities.serve(page, [listMatch(1, maxMatch(), {
        title: MAX.title, company: { name: MAX.company }, duration: MAX.duration,
        required_skills: MAX.skills("R"), nice_skills: MAX.skills("N"),
      })]);
      await page.goto(LIST);
      await expect(cards(page)).toHaveCount(1);
      await contained(page, page.locator("main"), width);
      await contained(page, cards(page).first(), width);
    });

    test(`S3 every free-text field at its maximum stays contained at ${width} px (direct and from Matches)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await mockOpportunity.ok(page, detailFixture({
        id: 7, title: MAX.title, duration: MAX.duration, description: `${MAX.description}
Second paragraph.`,
        required_skills: MAX.skills("R"), nice_skills: MAX.skills("N"), match: maxMatch(),
        company: { name: MAX.company, industry: "finance", size: "1000_plus", city: "almaty", website: MAX.website, description: MAX.companyDescription },
      }));
      for (const url of [`${LIST}/7`, `${LIST}/7?from=matches`]) {
        await page.goto(url);
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await expect(page.getByTestId("opportunity-description").locator("p")).toHaveCount(2);
        await expect(page.getByTestId("company-card").getByRole("link")).toHaveAttribute("href", MAX.website);
        await contained(page, page.locator("main"), width);
      }
    });
  }
});

/* ── US3 · search and filters ────────────────────────────────────────────── */

test.describe("US3 search and filters (S1)", () => {
  test("US3 QA 1: a keyword and a type show only what matches both, with their number", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);

    await searchbox(page).fill("python");
    await expect(cards(page)).toHaveCount(2);
    await expect(count(page)).toHaveText("2 opportunities");
    await page.getByRole("radio", { name: "Internships" }).click();
    await expect(cards(page)).toHaveCount(1);
    await expect(count(page)).toHaveText("1 opportunity");
    expect(await titles(page)).toEqual(["Backend Intern (Python)"]);
    await expect(page).toHaveURL(/\?q=python&type=internship$/);
    await expect.poll(() => requests.at(-1)).toBe("q=python&type=internship");

    // Vacancies = Full-time + Part-time; Research is its own type
    await searchbox(page).fill("");
    await page.getByRole("radio", { name: "Vacancies" }).click();
    await expect.poll(() => titles(page)).toEqual(["Frontend Developer", "Support Engineer"]);
    await page.getByRole("radio", { name: "Research" }).click();
    await expect.poll(() => titles(page)).toEqual(["Data Science Research Assistant"]);
  });

  test("US3 QA 2: Clear filters brings back the full list; sort stays", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?q=python&type=internship&sort=closing`);
    await expect(cards(page)).toHaveCount(1);
    await page.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards(page)).toHaveCount(5);
    await expect(searchbox(page)).toHaveValue("");
    await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    await expect(page).toHaveURL(/\/app\/opportunities\?sort=closing$/);
    await expect(page.getByRole("button", { name: "Clear filters" })).toHaveCount(0);
  });

  test("US3 QA 3: nothing matches shows its own message with a way to clear, and keeps the search box", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await searchbox(page).fill("blockchain");
    const none = page.getByTestId("opportunities-no-results");
    await expect(none).toContainText("No opportunities match these filters");
    await expect(none).toContainText("Try removing a filter or searching for a skill instead of a title.");
    await expect(page.getByTestId("opportunities-none-yet")).toHaveCount(0);
    await expect(searchbox(page)).toHaveValue("blockchain");
    await expect(count(page)).toHaveText("0 opportunities");
    await none.getByRole("button", { name: "Clear filters" }).click();
    await expect(cards(page)).toHaveCount(5);
    await expect(searchbox(page)).toHaveValue("");
  });

  test("US3 QA 4: reload and a shared link show the same search; the browser's Back and Forward move through it", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await page.getByRole("radio", { name: "Research" }).click();
    await expect(cards(page)).toHaveCount(1);
    await searchbox(page).fill("data");
    await expect(page).toHaveURL(/\?q=data&type=research$/);

    await page.reload();
    await expect(searchbox(page)).toHaveValue("data");
    await expect(page.getByRole("radio", { name: "Research" })).toBeChecked();
    await expect(cards(page)).toHaveCount(1);

    // typing replaced its history entry; the type change pushed one
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    await expect(searchbox(page)).toHaveValue("");
    await expect(cards(page)).toHaveCount(5);
    await page.goForward();
    await expect(page).toHaveURL(/\?q=data&type=research$/);
    await expect(searchbox(page)).toHaveValue("data");
    await expect(cards(page)).toHaveCount(1);

    // a shared link: a fresh load of the address shows the same search
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await page.goto(`${LIST}?q=data&type=research`);
    await expect(searchbox(page)).toHaveValue("data");
    await expect(page.getByRole("radio", { name: "Research" })).toBeChecked();
    await expect(cards(page)).toHaveCount(1);
  });

  test("format, city and field filters narrow the list; several values of one filter widen it", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);

    await pickFilter(page, "format", "Hybrid");
    await expect(cards(page)).toHaveCount(2);
    await pickFilter(page, "format", "Remote");
    await expect(cards(page)).toHaveCount(3);
    await expect(page).toHaveURL(/\?format=hybrid&format=remote$/);
    await expect.poll(() => requests.at(-1)).toBe("format=hybrid&format=remote");

    await pickFilter(page, "city", "Almaty");
    await expect.poll(() => titles(page)).toEqual(["Backend Intern (Python)", "Support Engineer"]);
    await expect.poll(() => requests.at(-1)).toBe("format=hybrid&format=remote&city=almaty");

    await pickFilter(page, "field_it", "Frontend");
    await expect(page.getByTestId("opportunities-no-results")).toBeVisible();
    await expect(page).toHaveURL(/format=hybrid&format=remote&city=almaty&field=frontend$/);
    await page.getByTestId("opportunities-no-results").getByRole("button", { name: "Clear filters" }).click();
    await expect(cards(page)).toHaveCount(5);
    await expect(page).toHaveURL(/\/app\/opportunities$/);
  });

  test("014: Non-IT fields group: two picks go into the address, narrow the list and survive a reload with the group open", async ({ page }) => {
    const requests: string[] = [];
    const items = [
      ...DATA,
      opportunityFixture({ id: 6, title: "Marketing Intern", field: "marketing", published_at: "2026-11-19T08:00:00Z", apply_by: "2099-12-20", required_skills: ["SEO"], nice_skills: [] }),
      opportunityFixture({ id: 7, title: "Sales Trainee", field: "sales", published_at: "2026-11-18T08:00:00Z", apply_by: "2099-12-21", required_skills: ["CRM"], nice_skills: [] }),
    ];
    await mockOpportunities.serve(page, items, { requests });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(7);
    await pickFilter(page, "field_non_it", "Marketing");
    await pickFilter(page, "field_non_it", "Sales and Business Development");
    await expect(page).toHaveURL(/\?field=marketing&field=sales$/);
    await expect.poll(() => requests.at(-1)).toBe("field=marketing&field=sales");
    await expect.poll(() => titles(page)).toEqual(["Marketing Intern", "Sales Trainee"]);

    // a direct visit / reload: the menu was built before the catalog; the group holding a pick still opens
    await page.reload();
    await expect(cards(page)).toHaveCount(2);
    if (isDesktop(page)) {
      await expect(page.locator('button[aria-controls="field_non_it-options"]')).toHaveAttribute("aria-expanded", "true");
      await expect(page.locator('button[aria-controls="field_it-options"]')).toHaveAttribute("aria-expanded", "false");
      await expect(page.getByRole("checkbox", { name: "Marketing", exact: true })).toBeChecked();
      await expect(page.getByRole("checkbox", { name: "Sales and Business Development", exact: true })).toBeChecked();
      await expectNoA11yViolations(page);
    }
  });

  test("014: a direct visit with ?field=finance opens the Non-IT fields group", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?field=finance`);
    if (isDesktop(page)) {
      await expect(page.locator('button[aria-controls="field_non_it-options"]')).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("checkbox", { name: "Finance and Accounting", exact: true })).toBeChecked();
    } else {
      await page.getByRole("button", { name: /^Filters/ }).click();
      await expect(page.getByRole("dialog", { name: "Filters" }).getByRole("checkbox", { name: "Finance and Accounting", exact: true })).toBeChecked();
    }
  });

  test("014: a slow catalog shows the filters skeleton, then the full menu; ?field=finance ends with Non-IT fields open", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop aside only");
    await mockOpportunities.serve(page, DATA, { delay: () => 800 });
    await page.route("**/api/catalog", async (route) => {
      await new Promise((r) => setTimeout(r, 1200));
      await route.fallback();
    });
    await page.goto(`${LIST}?field=finance`);
    await expect(page.getByTestId("filters-loading")).toBeVisible();
    await expect(page.getByTestId("filters-loading")).toHaveCount(0);
    for (const name of ["Format", "City", "IT fields", "Non-IT fields"]) {
      await expect(page.getByRole("button", { name: new RegExp(`^${name}( \\d+)?`) })).toBeVisible();
    }
    await expect(page.locator('button[aria-controls="field_non_it-options"]')).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByRole("checkbox", { name: "Finance and Accounting", exact: true })).toBeChecked();
  });

  test("0.14.1: typing before the catalog answers keeps ?field and ?city in the address, and in the list request", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only");
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route("**/api/catalog", async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(`${LIST}?field=finance&city=almaty&format=hybrid`);
    try {
      await expect(page.getByTestId("filters-loading")).toBeVisible();
      await searchbox(page).fill("intern");
      await expect(page).toHaveURL(/q=intern/);
      expect(page.url()).toContain("field=finance");
      expect(page.url()).toContain("city=almaty");
      expect(page.url()).toContain("format=hybrid");
    } finally {
      release();
    }
    await expect(page.getByTestId("filters-loading")).toHaveCount(0);
    await expect.poll(() => requests.at(-1)).toContain("field=finance");
    expect(requests.at(-1)).toContain("city=almaty");
    expect(requests.at(-1)).toContain("format=hybrid");
    expect(requests.at(-1)).toContain("q=intern");
    expect(page.url()).toContain("field=finance");
    expect(page.url()).toContain("city=almaty");
    expect(page.url()).toContain("format=hybrid");
  });

  test("a filter combines with the keyword and the type", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=internship`);
    await expect(cards(page)).toHaveCount(2);
    await pickFilter(page, "city", "Astana");
    await expect(cards(page)).toHaveCount(1);
    expect(await titles(page)).toEqual(["QA Intern"]);
    await searchbox(page).fill("selenium");
    await expect(cards(page)).toHaveCount(1);
    await searchbox(page).fill("python");
    await expect(page.getByTestId("opportunities-no-results")).toBeVisible();
  });

  test("sort: Closing soon orders by the deadline and goes into the address", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(LIST);
    await expect.poll(() => titles(page)).toEqual([
      "Backend Intern (Python)", "Frontend Developer", "Data Science Research Assistant", "QA Intern", "Support Engineer",
    ]);
    await page.getByRole("combobox", { name: /Sort by/ }).click();
    await page.getByRole("option", { name: "Closing soon" }).click();
    await expect(page).toHaveURL(/\?sort=closing$/);
    await expect.poll(() => titles(page)).toEqual([
      "Data Science Research Assistant", "Frontend Developer", "Support Engineer", "Backend Intern (Python)", "QA Intern",
    ]);
    await expect.poll(() => requests.at(-1)).toBe("sort=closing");
  });

  test("paging goes back to page 1 when the search or a filter changes; a page change keeps them", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, manyOpportunities(23, (id) => ({ type: id % 2 ? "internship" : "full_time" })), { requests });
    await page.goto(LIST);
    await page.getByRole("button", { name: "Page 2" }).click();
    await expect(page).toHaveURL(/\?page=2$/);
    await expect(cards(page)).toHaveCount(10);

    await page.getByRole("radio", { name: "Internships" }).click();
    await expect(page).toHaveURL(/\?type=internship$/);
    await expect(count(page)).toHaveText("12 opportunities");
    await page.getByRole("button", { name: "Page 2" }).click();
    await expect(page).toHaveURL(/\?type=internship&page=2$/);
    await expect(cards(page)).toHaveCount(2);
    await searchbox(page).fill("opportunity 1");
    await expect(page).toHaveURL(/\?q=opportunity\+1&type=internship$/);
    await expect.poll(() => requests.at(-1)).toBe("q=opportunity+1&type=internship");
  });

  test("a page past the last shows the last page and the address says so", async ({ page }) => {
    await mockOpportunities.serve(page, manyOpportunities(23));
    await page.goto(`${LIST}?page=99`);
    await expect(cards(page)).toHaveCount(3);
    await expect(page).toHaveURL(/\?page=3$/);
    // the corrected address replaced the bad one: Back leaves the app's list instead of returning to page 99
    await page.goBack().catch(() => undefined);
    await expect(page).not.toHaveURL(/page=99/);
  });

  test("unknown values in the address are ignored and never sent", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(`${LIST}?type=bogus&format=nope&city=mars&field=zzz&sort=weird&page=abc`);
    await expect(cards(page)).toHaveCount(5);
    await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    await expect.poll(() => requests).toEqual([""]);
  });

  test("typing 'data engineer' with a pause after the space keeps the space", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    const box = searchbox(page);
    await box.click();
    await box.pressSequentially("data ");
    await expect.poll(() => requests.some((r) => r === "q=data")).toBe(true);
    await page.waitForTimeout(500); // longer than the 250 ms pause
    await expect(box).toHaveValue("data ");
    await box.pressSequentially("engineer", { delay: 30 });
    await expect(box).toHaveValue("data engineer");
    await expect.poll(() => requests.at(-1)).toBe("q=data+engineer");
    await expect(box).toHaveValue("data engineer");
  });

  test("a keystroke still waiting for its pause does not undo a filter chosen meanwhile", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=internship`);
    await expect(cards(page)).toHaveCount(2);
    await searchbox(page).fill("python");
    await page.getByRole("radio", { name: "Research" }).click(); // before the 250 ms pause is over
    await expect(page).toHaveURL(/\?q=python&type=research$/);
    await expect.poll(() => titles(page)).toEqual(["Data Science Research Assistant"]);
  });

  test("Clear filters cancels a keystroke still waiting for its pause", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.clock.install({ time: new Date("2026-11-25T09:00:00Z") });
    await page.goto(`${LIST}?type=internship`);
    await expect(cards(page)).toHaveCount(2);
    await page.clock.pauseAt(new Date("2026-11-25T09:05:00Z")); // time stands still: the 250 ms pause cannot end before the click
    await searchbox(page).fill("python");
    await page.getByRole("button", { name: "Clear filters" }).click(); // before the 250 ms pause is over
    await page.clock.runFor(700);
    await page.clock.resume(); // the page goes on in real time again
    await expect(searchbox(page)).toHaveValue("");
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(cards(page)).toHaveCount(5);
    expect(requests.some((r) => r.includes("q=python"))).toBe(false);
  });

  test("browser Back during a pending keystroke is not overwritten by it", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.clock.install({ time: new Date("2026-11-25T09:00:00Z") });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await page.getByRole("radio", { name: "Internships" }).click();
    await expect(page).toHaveURL(/\?type=internship$/);
    await page.clock.pauseAt(new Date("2026-11-25T09:05:00Z")); // time stands still: the 250 ms pause cannot end before Back
    await searchbox(page).fill("python");
    await page.goBack(); // before the 250 ms pause is over
    await page.clock.runFor(700);
    await page.clock.resume(); // the page goes on in real time again
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    await expect(searchbox(page)).toHaveValue("");
    await expect(page.getByRole("radio", { name: "All" })).toBeChecked();
    expect(requests.some((r) => r.includes("q=python"))).toBe(false);
  });

  test("an absurdly large page number is capped so the server clamps it to the last page", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, manyOpportunities(23), { requests });
    await page.goto(`${LIST}?page=99999999999999999999999`);
    await expect(cards(page)).toHaveCount(3);
    await expect(page.getByText("Couldn't load opportunities")).toHaveCount(0);
    await expect(page).toHaveURL(/\?page=3$/);
    await expect.poll(() => requests[0]).toBe("page=1000000");
  });

  test("the search field holds 120 characters at most", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await searchbox(page).fill("a".repeat(130));
    await expect(searchbox(page)).toHaveValue("a".repeat(120));
  });

  test("typing is sent after a short pause: one request for fast typing, not one per key", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    requests.length = 0;
    await searchbox(page).click();
    await searchbox(page).pressSequentially("python", { delay: 40 });
    await expect(cards(page)).toHaveCount(2);
    await expect.poll(() => requests).toEqual(["q=python"]);
  });

  test("Escape clears the search", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?q=python`);
    await expect(cards(page)).toHaveCount(2);
    await searchbox(page).focus();
    await page.keyboard.press("Escape");
    await expect(searchbox(page)).toHaveValue("");
    await expect(cards(page)).toHaveCount(5);
    await expect(page).toHaveURL(/\/app\/opportunities$/);
  });

  test("a slow old answer never replaces a newer one", async ({ page }) => {
    const requests: string[] = [];
    await mockOpportunities.serve(page, DATA, { requests, delay: (p) => (p.get("q") === "slow" ? 1500 : 0) });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await searchbox(page).fill("slow");
    await expect.poll(() => requests.includes("q=slow")).toBe(true);
    await searchbox(page).fill("python");
    await expect(cards(page)).toHaveCount(2);
    await expect(count(page)).toHaveText("2 opportunities");
    await page.waitForTimeout(1800); // the slow answer (no results) has arrived by now
    await expect(cards(page)).toHaveCount(2);
    await expect(count(page)).toHaveText("2 opportunities");
    await expect(page.getByTestId("opportunities-no-results")).toHaveCount(0);
  });

  test("while a new search loads, the old results stay and the count says Searching…", async ({ page }) => {
    await mockOpportunities.serve(page, DATA, { delay: (p) => (p.get("q") ? 1000 : 0) });
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await searchbox(page).fill("python");
    await expect(count(page)).toHaveText("Searching…");
    await expect(cards(page)).toHaveCount(5);
    await expect(count(page)).toHaveText("2 opportunities");
    await expect(cards(page)).toHaveCount(2);
  });

  test("the result count is announced politely when it changes", async ({ page }) => {
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(count(page)).toHaveAttribute("aria-live", "polite");
    await expect(count(page)).toHaveText("5 opportunities");
    await searchbox(page).fill("choco");
    await expect(count(page)).toHaveText("1 opportunity");
  });

  test("below 1024 px the filters live in a sheet with chips above the cards", { tag: "@mobile" }, async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "the sheet is the below-lg layout");
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(cards(page)).toHaveCount(5);
    await expect(page.getByRole("checkbox", { name: "Remote" })).toHaveCount(0);
    await page.getByRole("button", { name: "Filters" }).click();
    const sheet = page.getByRole("dialog", { name: "Filters" });
    await expect(sheet).toContainText("None selected");
    await sheet.getByRole("checkbox", { name: "Remote", exact: true }).click();
    await expect(sheet).toContainText("1 selected");
    await expect(sheet.getByRole("button", { name: "Show 1 opportunity" })).toBeVisible();
    await expectNoA11yViolations(page);
    await sheet.getByRole("button", { name: /^Show / }).click();
    await expect(sheet).toBeHidden();
    await expect(page.getByRole("button", { name: "Filters (1)" })).toBeVisible();
    await expect(cards(page)).toHaveCount(1);
    // the chip above the cards removes the value again
    await page.getByRole("main").getByRole("button", { name: /Remove Remote/ }).click();
    await expect(cards(page)).toHaveCount(5);
    await expect(page.getByRole("button", { name: "Filters", exact: true })).toBeVisible();
  });

  test("on desktop the filters are in the side menu and there is no Filters button", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the side menu is the lg layout");
    await mockOpportunities.serve(page, DATA);
    await page.goto(LIST);
    await expect(page.getByRole("checkbox", { name: "Remote", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Filters/ })).toHaveCount(0);
  });

  test("the type control fits 390 px and filtering does not scroll sideways", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await mockOpportunities.serve(page, DATA);
    await page.goto(`${LIST}?type=research&city=almaty`);
    await expect(page.getByRole("radio", { name: "Research" })).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── US4 · Research in the 002 and 003 screens (S3) ──────────────────────── */

test.describe("US4 research type (S3)", () => {
  const choose = async (page: Page, field: string, option: string) => {
    await page.getByRole("combobox", { name: new RegExp(`^${field}\\b`) }).click();
    await page.getByRole("option", { name: new RegExp(`^${option}(\\s|$)`) }).click();
  };
  const addSkill = async (page: Page, group: "Required" | "Nice to have", name: string) => {
    const input = page.getByRole("combobox", { name: new RegExp(`^${group}\\b`) });
    await input.fill(name);
    await input.press("Enter");
  };
  const research = (overrides = {}) =>
    vacancyFixture({ id: 17, title: "Research on payments fraud", type: "research", status: "open", version: 3, ...overrides });

  test.describe("employer", () => {
    test.beforeEach(async ({ page }) => {
      await signedInAs(page, "employer");
      await mockCompanyProfile.ok(page);
      await mockCatalog.ok(page);
      await mockSkills.ok(page);
    });

    test("US4 QA 1: the wizard offers Research, sends type research, and the list shows it as Research", async ({ page }) => {
      const sink: Sink = [];
      await mockVacancyCreate.ok(page, sink);
      await mockVacancyList.ok(page, [research({ id: 99 })]);
      await page.goto("/company/vacancies/new");

      await page.getByLabel("Title").fill("Research on payments fraud");
      await page.getByRole("combobox", { name: /^Type\b/ }).click();
      await expect(page.getByRole("option")).toHaveText([/Internship/, /Full-time/, /Part-time/, /Research/]);
      await page.getByRole("option", { name: /^Research$/ }).click();
      await choose(page, "Field", "Backend");
      await choose(page, "City", "Almaty");
      await page.getByRole("radio", { name: "Hybrid" }).check();
      await page.getByRole("button", { name: "Continue" }).click();
      await addSkill(page, "Required", "Python");
      await page.getByRole("button", { name: "Continue" }).click();
      await page.getByLabel("Description").fill("Study fraud patterns in payment data.");
      await page.getByRole("button", { name: /Apply by/ }).click();
      const calendar = page.getByRole("dialog", { name: "Choose a date" });
      await calendar.getByRole("button", { name: "Next month" }).click();
      await calendar.getByRole("button", { name: "Next month" }).click();
      await calendar.getByRole("gridcell", { name: /^15 / }).click();
      await page.getByRole("button", { name: "Continue" }).click();
      await expect(page.getByTestId("vacancy-preview")).toContainText("Research");
      await expectNoA11yViolations(page);
      await page.getByRole("button", { name: "Publish vacancy" }).click();

      await expect(page).toHaveURL(/\/company\/vacancies$/);
      expect(sink).toHaveLength(1);
      expect(sink[0]).toMatchObject({ type: "research", publish: true });
      await expect(page.getByRole("main")).toContainText("Research on payments fraud");
      await expect(page.getByRole("main")).toContainText("Research");
      await expectNoA11yViolations(page);
    });

    test("the vacancy page shows the type as Research", async ({ page }) => {
      await mockVacancyGet.ok(page, research());
      await page.goto("/company/vacancies/17");
      await expect(page.getByRole("heading", { level: 1, name: "Research on payments fraud" })).toBeVisible();
      await expect(page.getByRole("main").getByText("Research", { exact: true }).first()).toBeVisible();
      await expectNoA11yViolations(page);
    });

    test("US4 QA 2: editing a vacancy to Research and back to another type is saved", async ({ page }) => {
      const draft = vacancyFixture({ id: 17, status: "draft", version: 2, published_at: null, apply_by: "2099-11-30", closes_at: null });
      const puts: Sink = [];
      await mockVacancyGet.ok(page, draft);
      await mockVacancyUpdate.ok(page, draft, puts);
      await page.goto("/company/vacancies/17/edit");
      await choose(page, "Type", "Research");
      await page.getByRole("button", { name: "Save draft" }).click();
      await expect(page.getByText("Draft saved")).toBeVisible();
      expect(puts[0]).toMatchObject({ type: "research", version: 2 });
      await choose(page, "Type", "Part-time");
      await page.getByRole("button", { name: "Save draft" }).click();
      await expect.poll(() => puts.length).toBe(2);
      expect(puts[1]).toMatchObject({ type: "part_time" });
    });

    test("US4 QA 3: publishing an incomplete Research vacancy is refused with the fields to fix", async ({ page }) => {
      const draft = research({ status: "draft", version: 2, published_at: null, format: null, description: null });
      await mockVacancyGet.ok(page, draft);
      await mockVacancyUpdate.ok(page, draft);
      await mockVacancyStatus.incomplete(page, ["format", "description"]);
      await page.goto("/company/vacancies/17/edit");
      await page.getByRole("button", { name: "Publish", exact: true }).click();
      await expect(page.getByRole("alert").filter({ hasText: "Fix 2 fields to publish" })).toBeVisible();
      await expect(page.getByText("Choose a format")).toBeVisible();
      await expect(page.getByText("Add a description")).toBeVisible();
    });
  });

  test("US4 QA 1: students find it under Research, listed and opened as Research", async ({ page }) => {
    const items = [...DATA, opportunityFixture({ id: 8, title: "Research on payments fraud", type: "research", published_at: "2026-11-24T09:00:00Z" })];
    const requests: string[] = [];
    await mockOpportunities.serve(page, items, { requests });
    await mockOpportunity.ok(page, detailFixture({ id: 8, title: "Research on payments fraud", type: "research" }));
    await page.goto(LIST);
    await page.getByRole("radio", { name: "Research" }).click();
    await expect(cards(page)).toHaveCount(2);
    await expect.poll(() => requests.at(-1)).toBe("type=research");
    const card = cards(page).filter({ hasText: "Research on payments fraud" });
    await expect(card.getByText("Research", { exact: true })).toBeVisible();
    await card.getByRole("link", { name: "Research on payments fraud" }).click();
    await expect(page.getByTestId("decision-panel")).toContainText("Research");
    await expectNoA11yViolations(page);
  });

  test("US4 QA 4: a student picks Research in onboarding; My profile shows it", async ({ page }) => {
    const { posted } = await newStudent(page);
    await mockProfileCatalog.ok(page);
    await mockOpportunities.empty(page);
    await page.goto("/onboarding");
    await page.getByLabel("Full name").fill("Maya Akhmetova");
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused(); // focus moves here after Continue
    await page.getByRole("combobox", { name: "University" }).fill("Satbayev");
    await page.getByRole("option", { name: /^Satbayev University/ }).first().click();
    await page.getByRole("radio", { name: "Bachelor's" }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await page.getByRole("combobox", { name: "Major" }).fill("Computer Sci");
    await page.getByRole("option", { name: /^Computer Science$/ }).first().click();
    await page.getByRole("radio", { name: "3rd year" }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // four position types: Internship, Full-time, Part-time, Research
    for (const name of ["Internship", "Full-time", "Part-time", "Research"]) await expect(page.getByRole("checkbox", { name })).toBeVisible();
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("checkbox", { name: "Research" }).check();
    await page.getByRole("radio", { name: "I'm not sure yet" }).check();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await page.getByRole("button", { name: "Save", exact: true }).click();

    await expect(page).toHaveURL(/\/app\/profile$/);
    expect((posted[0] as { position_types: string[] }).position_types).toEqual(["internship", "research"]);
    await expect(page.getByTestId("profile-looking-for")).toContainText("Internship or research");
  });

  test("US4 QA 4: a student adds Research in profile edit; My profile reads 'a, b or c'", async ({ page }) => {
    const FULL = studentProfileFixture({ position_types: ["internship", "part_time"], version: 2 });
    await mockProfileCatalog.ok(page);
    const server = await studentServer(page, FULL);
    await page.goto("/app/profile/edit");
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await expect(page.getByRole("checkbox", { name: "Research" })).not.toBeChecked();
    await page.getByRole("checkbox", { name: "Research" }).check();
    await expectNoA11yViolations(page);
    await page.getByTestId("unsaved-bar").getByRole("button", { name: "Save", exact: true }).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect((server.puts[0] as { position_types: string[] }).position_types).toEqual(["internship", "part_time", "research"]);
    await expect(page.getByTestId("profile-looking-for")).toContainText("Internship, part-time or research");
    await expectNoA11yViolations(page);
  });
});

/* ── 004 US5 · salary on the student's card and page ─────────────────────── */

test.describe("004 US5 salary (student)", () => {
  type Money = { min: number | null; max: number | null; currency: string } | null;
  const SHOWN: [string, Money, string | null][] = [
    ["range", { min: 200000, max: 300000, currency: "KZT" }, "200 000 – 300 000 ₸ / month"],
    ["from only", { min: 200000, max: null, currency: "KZT" }, "From 200 000 ₸ / month"],
    ["up to only", { min: null, max: 300000, currency: "KZT" }, "Up to 300 000 ₸ / month"],
    ["equal amounts", { min: 250000, max: 250000, currency: "KZT" }, "250 000 ₸ / month"],
    ["dollars", { min: 2000, max: 3000, currency: "USD" }, "$2 000 – 3 000 / month"],
    ["euro from", { min: 1500, max: null, currency: "EUR" }, "From €1 500 / month"],
    ["rubles", { min: 100000, max: 150000, currency: "RUB" }, "100 000 – 150 000 ₽ / month"],
    ["none", null, null],
  ];

  for (const [name, salary, text] of SHOWN) {
    test(`QA 2 / 3: card and page show ${name}${text ? `: ${text}` : " (no salary row)"}`, async ({ page }) => {
      await mockOpportunities.serve(page, [opportunityFixture({ id: 7, salary })]);
      await mockOpportunity.ok(page, detailFixture({ id: 7, salary }));
      await page.goto(LIST);
      const card = cards(page).first();
      await expect(card).toBeVisible();
      await page.goto(`${LIST}/7`);
      const panel = page.getByTestId("decision-panel");
      await expect(panel).toContainText("Almaty · Hybrid");
      if (text) {
        await expect(panel).toContainText(text);
        await page.goBack();
        await expect(cards(page).first()).toContainText(text);
      } else {
        await expect(panel).not.toContainText("/ month");
        await page.goBack();
        await expect(cards(page).first()).not.toContainText("/ month");
      }
    });
  }

  test("the salary uses non-breaking spaces on the card and on the page", async ({ page }) => {
    await mockOpportunities.serve(page, [opportunityFixture({ id: 7 })]);
    await mockOpportunity.ok(page, detailFixture({ id: 7 }));
    await page.goto(LIST);
    const expected = "200 000 – 300 000 ₸ / month";
    expect(await cards(page).first().getByText(/200.000 – 300.000/).textContent()).toBe(expected);
    await page.goto(`${LIST}/7`);
    expect(await page.getByTestId("decision-panel").getByText(/200.000 – 300.000/).textContent()).toBe(expected);
  });

  test("390 px: 999 999 999 fits on the card and on the page without sideways scroll, axe passes", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const salary = { min: 1000000, max: 999999999, currency: "KZT" };
    await mockOpportunities.serve(page, [opportunityFixture({ id: 7, salary })]);
    await mockOpportunity.ok(page, detailFixture({ id: 7, salary }));
    await page.goto(LIST);
    await expect(cards(page).first()).toContainText("1 000 000 – 999 999 999 ₸ / month");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await page.goto(`${LIST}/7`);
    await expect(page.getByTestId("decision-panel")).toContainText("1 000 000 – 999 999 999 ₸ / month");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});
