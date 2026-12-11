import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { mockApplicantsServer, rec, VACANCY_ID, type Rec, type StageName } from "./support/applicants-api";
import { signedInAs } from "./support/auth-api";
import { mockCandidates } from "./support/candidates-api";
import { mockProfileCatalog } from "./support/profiles-api";
import { mockCatalog, mockCompanyProfile, mockVacancyGet, vacancyFixture, type ApiVacancy } from "./support/vacancies-api";

/*
 * Feature 012-applications, part 3 (US3, applicants): S5 the Applicants section on the vacancy page, S6 the applicant page,
 * S7 the interview dialog. The API is mocked with page.route (support/applicants-api.ts); contract:
 * specs/012-applications/contracts/applications-api.md. Everything invented. Widths are set inside the tests (1440 and 390).
 */

const VACANCY = `/company/vacancies/${VACANCY_ID}`;
const applicant = (id: number) => `${VACANCY}/applicants/${id}`;
const PHONE = { width: 390, height: 844 };
const rows = (page: Page) => page.getByTestId("applicant-row");
const rowOf = (page: Page, id: number) => page.locator(`[data-testid="applicant-row"][data-id="${id}"]`);
const stageTab = (page: Page, name: RegExp) => page.getByRole("radio", { name });
const toastOf = (page: Page, title: string) => page.getByTestId("toast").filter({ hasText: title });
const nextStep = (page: Page) => page.getByTestId("next-step");
const interviewDialog = (page: Page) => page.getByTestId("interview-dialog");

test.use({ timezoneId: "Asia/Almaty" });

async function setup(page: Page, vacancy: Partial<ApiVacancy> = {}) {
  test.skip(test.info().project.name === "mobile", "the widths are set inside the tests (1440 and 390)");
  await signedInAs(page, "employer");
  await mockCompanyProfile.ok(page);
  await mockCatalog.ok(page);
  await mockProfileCatalog.ok(page);
  await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst", ...vacancy }));
  await mockCandidates(page, { rows: [] });
}

/** `n` applicants in one stage, ids from `from`. */
const many = (n: number, stage: StageName = "new", from = 1): Rec[] => Array.from({ length: n }, (_, i) => rec(from + i, stage));

/** Every stage once, plus extras: ids 1 new, 2 shortlisted, 3 interview, 4 offer, 5 hired, 6 rejected, 7 withdrawn. */
const oneEach = (): Rec[] => (["new", "shortlisted", "interview", "offer", "hired", "rejected", "withdrawn"] as StageName[]).map((s, i) => rec(i + 1, s));

test.describe("S5 Applicants section", () => {
  test("first page 5, Show more adds 20, Showing N of M, no repeated ids", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await setup(page);
    const server = await mockApplicantsServer(page, many(28));
    await page.goto(VACANCY);
    await expect(page.getByRole("heading", { level: 2, name: "Applicants" })).toBeVisible();
    await expect(rows(page)).toHaveCount(5);
    await expect(page.getByTestId("applicants-shown")).toHaveText("Showing 5 of 28");
    expect(server.lists).toEqual([{ stage: "new", cursor: null, limit: 5 }]);
    await expect(rows(page).first()).toHaveAttribute("data-id", "28");
    await expect(rows(page).first().getByTestId("applicant-percent")).toHaveText("83%");
    await expect(rows(page).first()).toHaveAttribute("href", applicant(28));
    await page.getByTestId("show-more").click();
    await expect(rows(page)).toHaveCount(25);
    expect(server.lists[1]).toEqual({ stage: "new", cursor: "after-5", limit: 20 });
    await expect(page.getByTestId("applicants-shown")).toHaveText("Showing 25 of 28");
    const ids = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
    expect(new Set(ids).size).toBe(ids.length);
    await page.getByTestId("show-more").click();
    await expect(rows(page)).toHaveCount(28);
    await expect(page.getByTestId("show-more")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("an applicant repeated by the next page is shown once", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(8));
    await page.goto(VACANCY);
    await expect(rows(page)).toHaveCount(5);
    // one applicant moved between two requests: the next page starts with a row already shown
    const [first] = server.rows.filter((r) => r.id === 4);
    server.rows.push({ ...first, id: 4 }); // a duplicate id on the server side of the mock
    await page.getByTestId("show-more").click();
    await expect.poll(() => rows(page).count()).toBe(8);
    const ids = await rows(page).evaluateAll((els) => els.map((e) => e.getAttribute("data-id")));
    expect(new Set(ids).size).toBe(ids.length);
  });

  test("Show more fails: loaded rows stay, Try again loads the next page", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(12));
    await page.goto(VACANCY);
    await expect(rows(page)).toHaveCount(5);
    server.failCursor = true;
    await page.getByTestId("show-more").click();
    await expect(page.getByTestId("more-error")).toContainText("Couldn't load more.");
    await expect(rows(page)).toHaveCount(5);
    server.failCursor = false;
    await page.getByTestId("more-error").getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(12);
  });

  test("every stage tab asks its own list; the tab lives in ?stage= and survives a reload", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, oneEach());
    await page.goto(VACANCY);
    await expect(stageTab(page, /^New/)).toContainText("1");
    const tabs: [RegExp, string, number][] = [
      [/^Shortlisted/, "shortlisted", 2], [/^Interview/, "interview", 3], [/^Offer/, "offer", 4], [/^Hired/, "hired", 5],
      [/^Not selected/, "rejected", 6], [/^Withdrawn/, "withdrawn", 7],
    ];
    for (const [name, stage, id] of tabs) {
      await stageTab(page, name).click();
      await expect(page).toHaveURL(new RegExp(`stage=${stage}`));
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toHaveAttribute("data-id", String(id));
    }
    expect(server.lists.map((l) => l.stage)).toEqual(expect.arrayContaining(["new", "shortlisted", "interview", "offer", "hired", "rejected", "withdrawn"]));
    await page.reload();
    await expect(page).toHaveURL(/stage=withdrawn/);
    await expect(rows(page)).toHaveCount(1);
    // withdrawn rows: no percent, the applied line
    await expect(rowOf(page, 7).getByTestId("applicant-percent")).toHaveCount(0);
    await expect(rowOf(page, 7)).toContainText("Applied 1 Dec");
    await expect(rowOf(page, 7)).toContainText("withdrew 6 Dec");
  });

  test("an Interview row shows the interview date from interview_at, in the viewer's zone", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(3, "interview", { interview: { at: "2026-12-20T10:00:00Z", location: "Room 1", note: null } })]);
    await page.goto(`${VACANCY}?stage=interview`);
    await expect(rowOf(page, 3).getByTestId("applicant-when")).toContainText("Sun, 20 Dec · 15:00");
  });

  test("a row with match null renders without a percent but with its studies", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(1, "new", { match: null })]);
    await page.goto(VACANCY);
    await expect(rows(page)).toHaveCount(1);
    await expect(rows(page).first().getByTestId("applicant-percent")).toHaveCount(0);
    await expect(rows(page).first()).toContainText("Information Systems");
  });

  test("empty by vacancy status", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, []);
    const cases: [ApiVacancy["status"], string][] = [
      ["draft", "Publish the vacancy and students can start applying."], ["open", "When students apply, they appear here."],
      ["paused", "New applications are paused."], ["closed", "Reopen the vacancy with a new deadline to receive applications."],
    ];
    for (const [status, text] of cases) {
      await mockVacancyGet.ok(page, vacancyFixture({ id: VACANCY_ID, title: "Junior Data Analyst", status, closed_at: status === "closed" ? "2026-12-01T00:00:00Z" : null, closed_by: status === "closed" ? "employer" : null }));
      await page.goto(VACANCY);
      await expect(page.getByTestId("applicants-empty")).toContainText(text);
    }
  });

  test("an empty stage says so", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(1, "new")]);
    await page.goto(`${VACANCY}?stage=offer`);
    await expect(page.getByTestId("stage-empty")).toContainText("No offers yet");
  });

  test("loading skeleton, then error with Try again", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(2));
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route(new RegExp(`/api/company/vacancies/${VACANCY_ID}/applicants(/summary)?(\\?.*)?$`), async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto(VACANCY);
    await expect(page.getByTestId("applicants-loading")).toBeVisible(); // the skeleton rows while the answer is held
    server.failList = "server";
    release();
    await expect(page.getByTestId("applicants-error")).toContainText("Couldn't load applicants");
    // the vacancy page itself still works
    await expect(page.getByRole("heading", { level: 1, name: "Junior Data Analyst" })).toBeVisible();
    server.failList = null;
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(rows(page)).toHaveCount(2);
  });

  test("the applicant opens, and Back returns to the same stage with the row focused", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, oneEach());
    await page.goto(`${VACANCY}?stage=shortlisted`);
    await rowOf(page, 2).click();
    await expect(page).toHaveURL(new RegExp(`${applicant(2)}\\?stage=shortlisted`));
    await page.getByRole("link", { name: "Applicants" }).first().click();
    await expect(page).toHaveURL(/stage=shortlisted/);
    await expect(rowOf(page, 2)).toBeFocused();
  });
});

/* ── S6 / S7 ─────────────────────────────────────────────────────────────── */

test.describe("S6 Applicant", () => {
  test("new: shortlist at once with the version shown; one PUT; no email line for Shortlisted", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await setup(page);
    const server = await mockApplicantsServer(page, oneEach());
    await page.goto(applicant(1));
    await expect(page.getByRole("heading", { level: 1, name: "Student 01 Example" })).toBeVisible();
    await expect(page.getByTestId("applicant-note")).toHaveText("I can start in January.");
    await expect(page.getByTestId("applicant-cv")).toContainText("Student_1_CV.pdf");
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("New");
    await nextStep(page).click();
    await expect(toastOf(page, "Moved to Shortlisted")).toBeVisible();
    await expect(toastOf(page, "Moved to Shortlisted")).not.toContainText("email");
    expect(server.puts).toEqual([{ id: 1, body: { version: 2, stage: "shortlisted" } }]);
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Shortlisted");
    await expect(nextStep(page)).toHaveText("Invite to interview");
    expect(errors).toEqual([]);
  });

  test("work experience: an applicant with entries shows the section in order, one without shows none", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [
      rec(1, "new", {
        experiences: [
          { role: "Data intern", organisation: "Steppe Analytics", kind: "internship", start: "2026-06", end: null, description: "Cleaned weekly sales exports." },
          { role: "Barista", organisation: "Corner Cafe", kind: "part_time", start: "2025-01", end: "2025-08", description: null },
        ],
      }),
      rec(2, "new"),
    ]);
    await page.goto(applicant(1));
    await expect(page.getByRole("heading", { level: 1, name: "Student 01 Example" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Work experience" })).toBeVisible();
    const entries = page.getByTestId("experience-entry");
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText("Data intern");
    await expect(entries.nth(0)).toContainText("Steppe Analytics");
    await expect(entries.nth(1)).toContainText("Barista");
    await expectNoA11yViolations(page);
    await page.goto(applicant(2));
    await expect(page.getByRole("heading", { level: 1, name: "Student 02 Example" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Work experience" })).toHaveCount(0);
    await expect(page.getByTestId("profile-experience")).toHaveCount(0);
  });

  test("Offer and Hired apply at once and say the student will get an email", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "interview"), rec(2, "offer")]);
    await page.goto(applicant(1));
    await nextStep(page).click();
    await expect(toastOf(page, "Moved to Offer")).toContainText("Student 01 Example will get an email.");
    await page.goto(applicant(2));
    await nextStep(page).click();
    await expect(toastOf(page, "Moved to Hired")).toContainText("will get an email.");
    expect(server.puts.map((p) => p.body.stage)).toEqual(["offer", "hired"]);
  });

  test("Not selected sends no PUT before the confirmation and exactly one after; Keep sends none", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "shortlisted")]);
    await page.goto(applicant(1));
    await page.getByRole("button", { name: "Move to another stage" }).click();
    await page.getByRole("menuitem", { name: "Move to Not selected" }).click();
    const dialog = page.getByTestId("reject-dialog");
    await expect(dialog).toContainText("will get an email saying they were not selected for Junior Data Analyst");
    expect(server.puts).toHaveLength(0);
    await dialog.getByRole("button", { name: "Keep as Shortlisted" }).click();
    expect(server.puts).toHaveLength(0);
    await page.getByRole("button", { name: "Move to another stage" }).click();
    await page.getByRole("menuitem", { name: "Move to Not selected" }).click();
    expect(server.puts).toHaveLength(0);
    await page.getByTestId("confirm-reject").dblclick();
    await expect(toastOf(page, "Moved to Not selected")).toContainText("will get an email.");
    expect(server.puts).toEqual([{ id: 1, body: { version: 2, stage: "rejected" } }]);
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Not selected");
  });

  test("stale 409: controls disabled, Reload reads the detail before showing it", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "new")]);
    await page.goto(applicant(1));
    await expect(nextStep(page)).toBeEnabled();
    // another recruiter shortlisted the applicant: the server has a newer version
    server.rows[0].stage = "shortlisted";
    server.rows[0].version = 3;
    server.refuse.push("stale");
    await nextStep(page).click();
    await expect(page.getByTestId("stale-notice")).toContainText("This applicant was updated");
    await expect(nextStep(page)).toBeDisabled();
    const before = server.gets.length;
    server.detailDelayMs = 400;
    await page.getByRole("button", { name: "Reload" }).click();
    // while the detail is on its way the page still says stale
    await expect(page.getByTestId("stale-notice")).toBeVisible();
    await expect(page.getByTestId("stale-notice")).toBeHidden();
    expect(server.gets.length).toBeGreaterThan(before);
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Shortlisted");
    await expect(nextStep(page)).toBeEnabled();
    expect(server.puts).toHaveLength(1);
  });

  test("a 404 on the stage change shows not available and evicts the row", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(3));
    await page.goto(VACANCY);
    await expect(rows(page)).toHaveCount(3);
    await rowOf(page, 2).click();
    await expect(page.getByRole("heading", { level: 1, name: "Student 02 Example" })).toBeVisible();
    server.refuse.push("gone");
    server.rows.splice(server.rows.findIndex((r) => r.id === 2), 1);
    await nextStep(page).click();
    await expect(page.getByTestId("applicant-not-available")).toBeVisible();
    await page.getByRole("button", { name: "Back to applicants" }).click();
    await expect(rows(page)).toHaveCount(2);
    await expect(rowOf(page, 2)).toHaveCount(0);
  });

  test("a withdrawn application: the PUT answers 409, Reload reads the reduced detail, the full one is gone and the row is evicted", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(3));
    await page.goto(VACANCY);
    await rowOf(page, 3).click();
    await expect(page.getByTestId("applicant-note")).toBeVisible();
    server.refuse.push("withdrawn");
    await nextStep(page).click();
    await expect(page.getByTestId("stale-notice")).toBeVisible();
    await page.getByRole("button", { name: "Reload" }).click();
    await expect(page.getByTestId("applicant-withdrawn")).toContainText("This applicant withdrew");
    await expect(page.getByTestId("applicant-note")).toHaveCount(0);
    await expect(page.getByText("student3@example.test")).toHaveCount(0);
    await page.getByRole("link", { name: "Applicants" }).first().click();
    await expect(rowOf(page, 3)).toHaveCount(0);
    await expect(rows(page)).toHaveCount(2);
  });

  test("regression: a reduced Withdrawn row opens without the old full detail, even while the detail is slow", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(3));
    await page.goto(VACANCY);
    await rowOf(page, 3).click();
    await expect(page.getByTestId("applicant-note")).toBeVisible();
    await expect(page.getByText("student3@example.test")).toBeVisible();
    // the student withdraws; the list now returns the reduced row
    server.rows.find((r) => r.id === 3)!.stage = "withdrawn";
    server.rows.find((r) => r.id === 3)!.withdrawn_at = "2026-12-08T09:00:00Z";
    await page.getByRole("link", { name: "Applicants" }).first().click();
    await stageTab(page, /^Withdrawn/).click();
    await expect(rowOf(page, 3)).toBeVisible();
    server.detailDelayMs = 900;
    await rowOf(page, 3).click();
    await expect(page.getByTestId("applicant-loading")).toBeVisible();
    await expect(page.getByTestId("applicant-note")).toHaveCount(0);
    await expect(page.getByText("student3@example.test")).toHaveCount(0);
    await expect(page.getByTestId("applicant-withdrawn")).toBeVisible();
  });

  test("regression: re-entering an applicant never shows the cached detail before the access check answers", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, many(2));
    await page.goto(applicant(2));
    await expect(page.getByTestId("applicant-note")).toBeVisible();
    await page.getByRole("link", { name: "Applicants" }).first().click();
    await expect(rows(page)).toHaveCount(2);
    // access ended in the meantime: the detail answers 404 after a delay
    server.rows.splice(server.rows.findIndex((r) => r.id === 2), 1);
    server.detailDelayMs = 900;
    await page.goBack(); // in-app history: the cached detail is still in the query cache
    await expect(page.getByTestId("applicant-note")).toHaveCount(0);
    await expect(page.getByTestId("applicant-not-available")).toBeVisible();
  });

  test("a withdrawn applicant opens reduced: name and dates, no contacts, CV or actions", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(7, "withdrawn")]);
    await page.goto(applicant(7));
    await expect(page.getByTestId("applicant-withdrawn")).toBeVisible();
    await expect(page.getByTestId("status-tag")).toHaveText("Withdrawn");
    await expect(page.getByRole("button", { name: "Download CV" })).toHaveCount(0);
    await expect(nextStep(page)).toHaveCount(0);
  });

  test("match null on the page: no percent, the page still works", async ({ page }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(1, "new", { match: null })]);
    await page.goto(applicant(1));
    await expect(page.getByTestId("no-match")).toBeVisible();
    await expect(page.getByTestId("match-caption")).toHaveCount(0);
    await expect(nextStep(page)).toBeVisible();
  });

  test("no note, loading, error with Try again, not available", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "new", { note: null })]);
    server.detailDelayMs = 500;
    await page.goto(applicant(1));
    await expect(page.getByTestId("applicant-loading")).toBeVisible();
    await expect(page.getByTestId("applicant-note")).toHaveText("No note.");
    server.detailDelayMs = 0;
    server.detailOnce.push(() => ({ status: 500, body: { detail: { code: "server_error", message: "mock" } } }));
    await page.reload();
    await expect(page.getByTestId("applicant-error")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("applicant-note")).toBeVisible();
    await page.goto(applicant(99));
    await expect(page.getByTestId("applicant-not-available")).toBeVisible();
  });

  test("Download CV saves the sent copy under its name", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "new")]);
    await page.goto(applicant(1));
    const [saved] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download CV" }).click()]);
    expect(saved.suggestedFilename()).toBe("Student_1_CV.pdf");
    expect(server.cvs).toEqual([1]);
  });
});

test.describe("S7 Interview dialog", () => {
  async function fill(page: Page, { time = "14:00", location = "https://meet.example.test/x", note = "" } = {}) {
    await interviewDialog(page).getByRole("button", { name: /Date/ }).click();
    const calendar = page.getByRole("dialog", { name: "Choose a date" });
    await calendar.getByRole("button", { name: "Next month" }).click();
    await calendar.getByRole("gridcell", { name: /^15 / }).click();
    await interviewDialog(page).getByLabel("Time").fill(time);
    await interviewDialog(page).getByLabel("Link or place").fill(location);
    if (note) await interviewDialog(page).getByLabel("Note").fill(note);
  }

  test("validation, then one PUT with the instant in the viewer's offset", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "shortlisted")]);
    await page.goto(applicant(1));
    await nextStep(page).click();
    await expect(interviewDialog(page)).toContainText("Student 01 Example sees these details in Applications and gets them by email.");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toContainText("Choose a date");
    await expect(interviewDialog(page)).toContainText("Enter a time like 14:00");
    await expect(interviewDialog(page)).toContainText("Add a link or a place");
    expect(server.puts).toHaveLength(0);
    await fill(page, { time: "25:00" });
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toContainText("Enter a time like 14:00");
    await interviewDialog(page).getByLabel("Time").fill("14:00");
    await interviewDialog(page).getByLabel("Note").fill("Bring a project.");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toBeHidden();
    await expect(toastOf(page, "Interview scheduled")).toContainText("will get the details by email.");
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].body.stage).toBe("interview");
    expect(server.puts[0].body.interview).toMatchObject({ location: "https://meet.example.test/x", note: "Bring a project." });
    expect(server.puts[0].body.interview!.at).toMatch(/^\d{4}-\d\d-15T14:00:00\+05:00$/);
    await expect(page.getByTestId("interview-details")).toContainText("14:00");
  });

  test("the server's past-time refusal shows on Time and the dialog stays open with the values", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "shortlisted")]);
    server.refuse.push("past");
    await page.goto(applicant(1));
    await nextStep(page).click();
    await fill(page, { note: "Keep this" });
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toContainText("Choose a time in the future");
    await expect(interviewDialog(page).getByLabel("Note")).toHaveValue("Keep this");
    await interviewDialog(page).getByLabel("Time").fill("16:00");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toBeHidden();
    expect(server.puts).toHaveLength(2);
  });

  test("another refusal shows an alert; Edit details sends the new details and says updated", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "interview")]);
    server.refuse.push("network");
    await page.goto(applicant(1));
    await page.getByTestId("edit-interview").click();
    await expect(interviewDialog(page)).toContainText("Edit interview details");
    await expect(interviewDialog(page).getByLabel("Link or place")).toHaveValue("https://meet.example.test/abc");
    await interviewDialog(page).getByLabel("Link or place").fill("Room 204");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(page.getByTestId("interview-error")).toBeVisible();
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toBeHidden();
    await expect(toastOf(page, "Interview updated")).toBeVisible();
    await expect(page.getByTestId("interview-details")).toContainText("Room 204");
  });
});

test.describe("S7 dialog session", () => {
  test("Escape gives focus back to the opener; a refused time does not come back when the dialog is reopened", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "interview")]);
    server.refuse.push("past");
    await page.goto(applicant(1));
    const edit = page.getByTestId("edit-interview");
    await edit.focus();
    await page.keyboard.press("Enter");
    await expect(interviewDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(interviewDialog(page)).toBeHidden();
    await expect(edit).toBeFocused();
    await edit.click();
    await interviewDialog(page).getByLabel("Link or place").fill("Room 204");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toContainText("Choose a time in the future");
    await expect(interviewDialog(page).getByLabel("Time")).toBeFocused();
    await interviewDialog(page).getByRole("button", { name: "Cancel" }).click();
    await edit.click();
    await expect(interviewDialog(page)).toBeVisible();
    await expect(interviewDialog(page)).not.toContainText("Choose a time in the future");
  });
});

test.describe("S7 no-op save", () => {
  test("saving unchanged interview details: one PUT, the same version back, no email toast, the dialog closes", async ({ page }) => {
    await setup(page);
    const server = await mockApplicantsServer(page, [rec(1, "interview")]);
    await page.goto(applicant(1));
    await page.getByTestId("edit-interview").click();
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(interviewDialog(page)).toBeHidden();
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].body.version).toBe(2);
    await page.waitForTimeout(400);
    await expect(page.getByTestId("toast")).toHaveCount(0);
    // a real change still says so
    await page.getByTestId("edit-interview").click();
    await interviewDialog(page).getByLabel("Link or place").fill("Room 204");
    await interviewDialog(page).getByTestId("confirm-interview").click();
    await expect(toastOf(page, "Interview updated")).toBeVisible();
  });
});

test.describe("privacy: sign-out and account change", () => {
  test("toasts that name the candidate are taken down by a cross-tab sign-out", async ({ page, context }) => {
    await setup(page);
    await mockApplicantsServer(page, [rec(1, "interview")]);
    await page.goto(applicant(1));
    await nextStep(page).click();
    await expect(toastOf(page, "Moved to Offer")).toContainText("will get an email.");
    const other = await context.newPage();
    await other.goto("/styleguide");
    await other.evaluate(() => { const c = new BroadcastChannel("novio-session"); c.postMessage("signed-out"); c.close(); });
    await expect(page.getByTestId("toast")).toHaveCount(0);
  });

  const broadcast = (page: Page, kind: "signed-out" | "changed") =>
    page.evaluate((k) => { const c = new BroadcastChannel("novio-session"); c.postMessage(k); c.close(); }, kind);

  for (const kind of ["signed-out", "changed"] as const) {
    test(`a stage answer delayed past a cross-tab "${kind}" shows no toast and writes no cache`, async ({ page, context }) => {
      await setup(page);
      const server = await mockApplicantsServer(page, [rec(1, "new")]);
      let release!: () => void;
      server.putGate = new Promise<void>((r) => { release = r; });
      await page.goto(applicant(1));
      await nextStep(page).click();
      await expect.poll(() => server.puts.length).toBe(1);
      const other = await context.newPage();
      await other.goto("/styleguide");
      await broadcast(other, kind);
      await page.waitForTimeout(300);
      release();
      await page.waitForTimeout(500);
      await expect(page.getByTestId("toast")).toHaveCount(0);
      await expect(page.getByText("Moved to Shortlisted")).toHaveCount(0);
    });

    test(`a CV download delayed past a cross-tab "${kind}" is abandoned: nothing is saved`, async ({ page, context }) => {
      await setup(page);
      const server = await mockApplicantsServer(page, [rec(1, "new")]);
      let release!: () => void;
      server.cvGate = new Promise<void>((r) => { release = r; });
      await page.goto(applicant(1));
      let saved = false;
      page.on("download", () => { saved = true; });
      await page.getByRole("button", { name: "Download CV" }).click();
      await expect.poll(() => server.cvs.length).toBe(1);
      const other = await context.newPage();
      await other.goto("/styleguide");
      await broadcast(other, kind);
      await page.waitForTimeout(300);
      release();
      await page.waitForTimeout(600);
      expect(saved).toBe(false);
      await expect(page.getByText("Couldn't download the CV")).toHaveCount(0);
    });
  }
});

test.describe("axe", () => {
  for (const [name, size] of [["1440", { width: 1440, height: 900 }], ["390", PHONE]] as const) {
    test(`S5 section: list with Show more, empty stage, empty, error at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await setup(page);
      const server = await mockApplicantsServer(page, [...many(8), rec(20, "interview"), rec(21, "new", { match: null })]);
      await page.goto(VACANCY);
      await expect(rows(page)).toHaveCount(5);
      await expectNoA11yViolations(page);
      await page.getByTestId("show-more").click();
      await expect(rows(page)).toHaveCount(9);
      await stageTab(page, /^Offer/).click();
      await expect(page.getByTestId("stage-empty")).toBeVisible();
      await expectNoA11yViolations(page);
      server.failList = "server";
      await page.reload();
      await expect(page.getByTestId("applicants-error")).toBeVisible();
      await expectNoA11yViolations(page);
      server.failList = null;
      server.rows.length = 0;
      await page.reload();
      await expect(page.getByTestId("applicants-empty")).toBeVisible();
      await expectNoA11yViolations(page);
    });

    test(`S6 applicant (new, interview, withdrawn, stale, reject-confirm) and S7 at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await setup(page);
      const server = await mockApplicantsServer(page, [rec(1, "new"), rec(2, "interview"), rec(3, "withdrawn")]);
      await page.goto(applicant(1));
      await expect(page.getByTestId("applicant-note")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.getByRole("button", { name: "Move to another stage" }).click();
      await page.getByRole("menuitem", { name: "Invite to interview" }).click();
      await expect(interviewDialog(page)).toBeVisible();
      await interviewDialog(page).getByTestId("confirm-interview").click();
      await expect(interviewDialog(page)).toContainText("Choose a date");
      await expectNoA11yViolations(page);
      await interviewDialog(page).getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Move to another stage" }).click();
      await page.getByRole("menuitem", { name: "Move to Not selected" }).click();
      await expect(page.getByTestId("reject-dialog")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.getByRole("button", { name: /^Keep as/ }).click();
      server.refuse.push("stale");
      await nextStep(page).click();
      await expect(page.getByTestId("stale-notice")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.goto(applicant(2));
      await expect(page.getByTestId("interview-details")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.goto(applicant(3));
      await expect(page.getByTestId("applicant-withdrawn")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.goto(applicant(99));
      await expect(page.getByTestId("applicant-not-available")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }
});
