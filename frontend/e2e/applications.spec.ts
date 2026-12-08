import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { mockSignOut, signedOut } from "./support/auth-api";
import { appFixture, brief, mockApplicationsList, mockApplyServer } from "./support/applications-api";
import { cvFixture, cvServer } from "./support/cv-api";
import { detailFixture, scoredMatch, signedInStudent } from "./support/opportunities-api";

/*
 * Feature 012-applications, part 1 (US1, apply). The API is mocked with page.route (support/applications-api.ts); contract:
 * specs/012-applications/contracts/applications-api.md. Error bodies are {"detail": {...}}.
 */

const DETAILS = "/app/opportunities/1";
const PHONE = { width: 390, height: 844 };
const dialog = (page: Page) => page.getByTestId("apply-modal");
const applyButton = (page: Page) => page.getByRole("button", { name: "Apply", exact: true });
const send = (page: Page) => dialog(page).getByTestId("send-application");

async function open(page: Page) {
  await page.goto(DETAILS);
  await expect(page.getByRole("heading", { level: 1, name: "Backend Intern (Python)" })).toBeVisible();
  await applyButton(page).click();
  await expect(dialog(page)).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  await signedInStudent(page);
});

test.describe("S3 Apply dialog", () => {
  test("US1: ready dialog shows the CV and a counter; sending posts the note and the CV id once, then closes with a toast", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const cv = await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    await open(page);
    await expect(dialog(page)).toContainText("Backend Intern (Python) · Kaspi.kz");
    await expect(dialog(page).getByTestId("apply-cv")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(dialog(page).getByTestId("apply-cv")).toContainText("PDF · 482 KB · uploaded 25 Nov");
    await dialog(page).getByLabel("Note to the employer").fill("I can start in January.");
    await expect(dialog(page)).toContainText("23 / 500");
    await send(page).click();
    await expect(dialog(page)).toBeHidden();
    await expect(page.getByText("Application sent")).toBeVisible();
    await expect(page.getByText("Kaspi.kz will see it in their applicants.")).toBeVisible();
    expect(server.posts).toEqual([{ note: "I can start in January.", cv_id: "cv-1" }]);
    expect(cv.current()?.id).toBe("cv-1");
    // the details now say Applied
    await expect(page.getByTestId("applied-note")).toContainText("Applied on 5 Dec");
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Applied");
    await expect(applyButton(page)).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("an empty note is sent as null", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    await open(page);
    await send(page).click();
    await expect(dialog(page)).toBeHidden();
    expect(server.posts).toEqual([{ note: null, cv_id: "cv-1" }]);
  });

  test("double click sends one request", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.delayMs = 400;
    await open(page);
    await send(page).dblclick();
    await expect(dialog(page)).toBeHidden();
    expect(server.posts).toHaveLength(1);
  });

  test("sending locks the note and shows Sending…", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.delayMs = 800;
    await open(page);
    await send(page).click();
    await expect(send(page)).toContainText("Sending…");
    await expect(dialog(page).getByLabel("Note to the employer")).toBeDisabled();
    await expect(dialog(page)).toBeHidden();
  });

  test("no CV: warning and Go to My profile, nothing is sent", async ({ page }) => {
    await cvServer(page, null);
    const server = await mockApplyServer(page);
    await open(page);
    await expect(dialog(page).getByTestId("apply-no-cv")).toContainText("Upload your CV first");
    await expect(send(page)).toHaveCount(0);
    await dialog(page).getByTestId("go-to-profile").click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.posts).toHaveLength(0);
  });

  test("409 cv_required turns the dialog into the no-CV state", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.refuse.push({ kind: "cv_required" });
    await open(page);
    await send(page).click();
    await expect(dialog(page).getByTestId("apply-no-cv")).toBeVisible();
  });

  test("network failure keeps the note and Try again sends it again", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.refuse.push({ kind: "network" });
    await open(page);
    await dialog(page).getByLabel("Note to the employer").fill("Keep me");
    await send(page).click();
    await expect(dialog(page).getByTestId("apply-error")).toContainText("Your note is kept.");
    await expect(dialog(page).getByLabel("Note to the employer")).toHaveValue("Keep me");
    await send(page).click();
    await expect(dialog(page)).toBeHidden();
    expect(server.posts.map((p) => p.note)).toEqual(["Keep me", "Keep me"]);
  });

  for (const status of ["paused", "closed"] as const) {
    test(`409 vacancy_not_accepting (${status}): the note is kept, only Close, details show the line`, async ({ page }) => {
      await cvServer(page, cvFixture());
      const server = await mockApplyServer(page);
      server.refuse.push({ kind: status });
      await open(page);
      await dialog(page).getByLabel("Note to the employer").fill("Draft note");
      await send(page).click();
      await expect(dialog(page).getByTestId(`apply-${status}`)).toBeVisible();
      await expect(dialog(page).getByLabel("Note to the employer")).toHaveValue("Draft note");
      await expect(send(page)).toHaveCount(0);
      await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
      await expect(dialog(page)).toBeHidden();
      await expect(page.getByTestId("vacancy-unavailable")).toContainText(status === "paused" ? "Not accepting applications right now" : "This vacancy is closed");
      await expect(applyButton(page)).toHaveCount(0);
    });
  }

  test("409 already_applied (brief): info state with View applications; details show the status", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.refuse.push({ kind: "already_applied", application: brief("shortlisted") });
    await open(page);
    await send(page).click();
    await expect(dialog(page).getByTestId("apply-already")).toContainText("You already applied");
    await expect(dialog(page).getByRole("button", { name: "View applications" })).toBeVisible();
    await dialog(page).getByRole("button", { name: "Close", exact: true }).first().click();
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Shortlisted");
  });

  test("409 already_applied with application null still shows the state", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.refuse.push({ kind: "already_applied", application: null });
    await open(page);
    await send(page).click();
    await expect(dialog(page).getByTestId("apply-already")).toBeVisible();
  });

  test("409 cv_changed: the row shows the new CV, the note is kept, the second send uses the new id", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    server.refuse.push({ kind: "cv_changed", cv: { id: "cv-2", file_name: "Maya_Akhmetova_CV_2026.pdf", size_bytes: 500 * 1024, uploaded_at: "2026-12-08T09:00:00Z" } });
    await open(page);
    await dialog(page).getByLabel("Note to the employer").fill("Hello");
    await send(page).click();
    await expect(dialog(page).getByTestId("apply-cv-changed")).toContainText("Your CV was updated");
    await expect(dialog(page).getByTestId("apply-cv-changed")).toContainText("Check the CV below, then send again.");
    await expect(dialog(page).getByTestId("apply-cv")).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expect(dialog(page).getByLabel("Note to the employer")).toHaveValue("Hello");
    await expect(send(page)).toBeEnabled();
    await send(page).click();
    await expect(dialog(page)).toBeHidden();
    expect(server.posts).toEqual([{ note: "Hello", cv_id: "cv-1" }, { note: "Hello", cv_id: "cv-2" }]);
  });

  test("View opens the own CV in a new tab", async ({ page, context }) => {
    const cv = await cvServer(page, cvFixture());
    await mockApplyServer(page);
    await open(page);
    const tab = context.waitForEvent("page");
    await dialog(page).getByTestId("view-cv").click();
    await tab;
    await expect.poll(() => cv.downloads).toEqual(["cv-1"]);
  });
});

test.describe("details, catalogue and Matches status", () => {
  test("applied: Applied on, the status tag and no Apply button", async ({ page }) => {
    await cvServer(page, cvFixture());
    await mockApplyServer(page, { application: brief("interview") });
    await page.goto(DETAILS);
    await expect(page.getByTestId("applied-note")).toContainText("Applied on 5 Dec");
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Interview");
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("applied to a paused vacancy: second line, no button", async ({ page }) => {
    await mockApplyServer(page, { application: brief("new"), state: "paused" });
    await page.goto(DETAILS);
    await expect(page.getByTestId("applied-note")).toContainText("Not accepting applications right now");
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("rejected shows Not selected and no button", async ({ page }) => {
    await mockApplyServer(page, { application: brief("rejected") });
    await page.goto(DETAILS);
    await expect(page.getByTestId("decision-panel").getByTestId("status-tag")).toHaveText("Not selected");
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("not applied and closed: the line replaces the deadline, no button", async ({ page }) => {
    await mockApplyServer(page, { state: "closed" });
    await page.goto(DETAILS);
    await expect(page.getByTestId("vacancy-unavailable")).toContainText("This vacancy is closed");
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("phone: the only Apply and the status do not depend on the match tray", async ({ page }) => {
    await page.setViewportSize(PHONE);
    const noSkills = detailFixture({ required_skills: [], nice_skills: [] });
    await mockApplyServer(page, { detail: noSkills });
    await page.goto(DETAILS);
    await expect(applyButton(page)).toHaveCount(1);
    await expect(applyButton(page)).toBeVisible();
    // a scored vacancy had the Apply twice: in the tray and in the bar
    await mockApplyServer(page, { detail: detailFixture({ match: scoredMatch() }) });
    await page.reload();
    await expect(page.getByTestId("decision-panel")).toBeVisible();
    await expect(applyButton(page)).toHaveCount(1);
    // applied or paused with no skills: the tray is gone on a phone, the status still shows
    await mockApplyServer(page, { detail: noSkills, application: brief("new"), state: "paused" });
    await page.reload();
    const summary = page.getByTestId("mobile-summary");
    await expect(summary.getByText("Applied on 5 Dec")).toBeVisible();
    await expect(summary.getByText("Not accepting applications right now")).toBeVisible();
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("after sending, the catalogue card and Matches show the tag and the data was re-read", async ({ page }) => {
    await cvServer(page, cvFixture());
    const server = await mockApplyServer(page);
    await page.goto("/app/opportunities");
    await expect(page.getByTestId("vacancy-card")).toHaveCount(1);
    await expect(page.getByTestId("vacancy-card").getByTestId("status-tag")).toHaveCount(0);
    await page.getByTestId("vacancy-card").getByRole("link").first().click();
    await applyButton(page).click();
    await send(page).click();
    await expect(dialog(page)).toBeHidden();
    await expect.poll(() => server.detailGets).toBeGreaterThan(1);
    await page.goto("/app/opportunities");
    await expect(page.getByTestId("vacancy-card").getByTestId("status-tag")).toHaveText("Applied");
    await page.goto("/app/matches");
    // wide screens: the pane; phones: the dialog a row opens
    if (page.viewportSize()!.width < 1024) await page.getByTestId("match-row").first().click();
    const pane = page.viewportSize()!.width < 1024 ? page.getByRole("dialog") : page.getByTestId("match-pane");
    await expect(pane.getByTestId("status-tag")).toHaveText("Applied");
  });
});

test.describe("axe", () => {
  for (const [name, size] of [["1440", { width: 1440, height: 900 }], ["390", PHONE]] as const) {
    test(`S2 details and S3 dialog (ready, no CV, error, cv-changed) at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      const cv = await cvServer(page, cvFixture());
      const server = await mockApplyServer(page);
      await open(page);
      await expectNoA11yViolations(page);
      server.refuse.push({ kind: "network" });
      await send(page).click();
      await expect(dialog(page).getByTestId("apply-error")).toBeVisible();
      await expectNoA11yViolations(page);
      server.refuse.push({ kind: "cv_changed", cv: { id: "cv-2", file_name: "New.pdf", size_bytes: 1024, uploaded_at: "2026-12-08T09:00:00Z" } });
      await send(page).click();
      await expect(dialog(page).getByTestId("apply-cv-changed")).toBeVisible();
      await expectNoA11yViolations(page);
      cv.elsewhere(null);
      server.refuse.push({ kind: "cv_required" });
      await dialog(page).getByRole("button", { name: "Cancel" }).click();
      await applyButton(page).click();
      await expect(dialog(page).getByTestId("apply-no-cv")).toBeVisible();
      await expectNoA11yViolations(page);
    });

    test(`S2 applied states at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      await mockApplyServer(page, { application: brief("new"), state: "closed" });
      await page.goto(DETAILS);
      await expect(page.getByTestId("applied-note")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }
});

/* ── US2 · S4 Applications ───────────────────────────────────────────────────── */

const PATH = "/app/applications";
const rowsOf = (page: Page) => page.getByTestId("application-row");
const rowOf = (page: Page, id: number) => page.locator(`[data-testid="application-row"][data-id="${id}"]`);
const tab = (page: Page, name: RegExp) => page.getByRole("radio", { name });
const toastOf = (page: Page, title: string) => page.getByTestId("toast").filter({ hasText: title });

const allStages = () => [
  appFixture(1, "interview", {
    note: "I built the depot report.", interview: { at: "2026-12-10T10:00:00Z", location: "https://meet.example.test/abc", note: "Bring your project." },
  }),
  appFixture(2, "shortlisted", { state: "paused" }),
  appFixture(3, "new", { state: "closed", note: null }),
  appFixture(4, "offer"),
  appFixture(5, "hired"),
  appFixture(6, "rejected"),
  appFixture(7, "withdrawn", { withdrawn_at: "2026-12-04T10:00:00Z" }),
];

async function openRowMenu(page: Page, id: number, item: string) {
  await rowOf(page, id).getByRole("button", { name: /^Actions for/ }).click();
  await page.getByRole("menuitem", { name: item }).click();
}

test.describe("S4 Applications", () => {
  test.use({ timezoneId: "Asia/Almaty" });

  test("groups, counts, order, interview time in the viewer's zone, vacancy line, Not selected neutral", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await expect(page.getByRole("heading", { level: 1, name: "Applications" })).toBeVisible();
    await expect(tab(page, /^Active/)).toContainText("3");
    await expect(tab(page, /^Interviews/)).toContainText("1");
    await expect(tab(page, /^Offers/)).toContainText("2");
    await expect(tab(page, /^Closed/)).toContainText("2");
    await expect(rowsOf(page)).toHaveCount(3);
    await expect(rowsOf(page).first()).toContainText("Role 1");
    await expect(rowOf(page, 1).getByTestId("interview-line")).toContainText("Thu, 10 Dec · 15:00");
    await expect(rowOf(page, 1)).toContainText("Bring your project.");
    await expect(rowOf(page, 1)).toContainText("Applied 8 Dec");
    await expect(rowOf(page, 2).getByTestId("vacancy-state")).toContainText("Not accepting applications right now");
    await expect(rowOf(page, 3).getByTestId("vacancy-state")).toContainText("This vacancy is closed");
    await tab(page, /^Closed/).click();
    await expect(page).toHaveURL(/group=closed/);
    await expect(rowOf(page, 6).getByTestId("status-tag")).toHaveText("Not selected");
    await expect(rowOf(page, 7)).toContainText("Withdrawn 4 Dec");
    await expect(rowOf(page, 7).getByRole("button", { name: /^Actions for/ })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("the tab survives a reload; an unknown group falls back to Active", async ({ page }) => {
    await mockApplicationsList(page, allStages());
    await page.goto(`${PATH}?group=offer`);
    await expect(rowsOf(page)).toHaveCount(2);
    await page.reload();
    await expect(page).toHaveURL(/group=offer/);
    await expect(rowsOf(page)).toHaveCount(2);
    await page.goto(`${PATH}?group=nope`);
    await expect(rowsOf(page)).toHaveCount(3);
  });

  test("empty tab, no applications, loading skeleton and error with retry", async ({ page }) => {
    const server = await mockApplicationsList(page, [appFixture(1, "new")]);
    await page.goto(`${PATH}?group=offer`);
    await expect(page.getByTestId("group-empty")).toContainText("No offers yet");
    server.rows.length = 0;
    await page.goto(PATH);
    await expect(page.getByTestId("applications-empty")).toContainText("No applications yet");
    server.fail = "server";
    await page.goto(PATH);
    await expect(page.getByTestId("applications-error")).toContainText("Couldn't load your applications");
    server.fail = null;
    server.rows.push(appFixture(1, "new"));
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(rowsOf(page)).toHaveCount(1);
  });

  test("Browse opportunities in the empty state navigates inside the app (no page load)", async ({ page }) => {
    await mockApplicationsList(page, []);
    await page.goto(PATH);
    await page.evaluate(() => { (window as unknown as { __spa: boolean }).__spa = true; });
    await page.getByRole("button", { name: "Browse opportunities" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities$/);
    expect(await page.evaluate(() => (window as unknown as { __spa?: boolean }).__spa)).toBe(true);
  });

  test("loading shows the skeleton, not a spinner page", async ({ page }) => {
    await page.route(/\/api\/student\/applications$/, async (route) => {
      await new Promise((r) => setTimeout(r, 800));
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [] }) });
    });
    await page.goto(PATH);
    await expect(page.getByTestId("applications-loading")).toBeVisible();
    await expect(page.getByTestId("applications-empty")).toBeVisible();
  });

  test("a paused / closed row opens the details with the line and no Apply", async ({ page }) => {
    await mockApplicationsList(page, allStages());
    await mockApplyServer(page, { application: brief("shortlisted"), state: "paused" });
    await page.route(/\/api\/student\/opportunities\/102(\?.*)?$/, (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ ...detailFixture({ id: 102 }), state: "paused", application: brief("shortlisted") }) }));
    await page.goto(PATH);
    await rowOf(page, 2).getByRole("link", { name: "Role 2" }).click();
    await expect(page).toHaveURL(/\/app\/opportunities\/102$/);
    await expect(page.getByTestId("applied-note")).toContainText("Not accepting applications right now");
    await expect(applyButton(page)).toHaveCount(0);
  });

  test("View application shows the CV sent and the note", async ({ page }) => {
    await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await openRowMenu(page, 1, "View application");
    await expect(page.getByTestId("application-dialog")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("sent-note")).toHaveText("I built the depot report.");
    await page.getByRole("button", { name: "Close", exact: true }).first().click();
    await openRowMenu(page, 3, "View application");
    await expect(page.getByTestId("sent-note")).toHaveText("You didn't add a note.");
  });

  test("withdraw asks first, sends the row's version, Undo sends the version the withdrawal returned", async ({ page }) => {
    const server = await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await openRowMenu(page, 3, "Withdraw application");
    await expect(page.getByTestId("withdraw-dialog")).toContainText("You can undo this for 10 seconds.");
    await page.getByRole("button", { name: "Keep it" }).click();
    expect(server.withdraws).toHaveLength(0);
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    await expect(toastOf(page, "Application withdrawn")).toContainText("Company 3 will no longer see it.");
    expect(server.withdraws).toEqual([{ id: "3", version: 2 }]);
    await expect(rowOf(page, 3)).toHaveCount(0); // left Active
    await toastOf(page, "Application withdrawn").getByRole("button", { name: "Undo" }).click();
    await expect(toastOf(page, "Application restored")).toBeVisible();
    expect(server.undos).toEqual([{ id: "3", version: 3 }]);
    await expect(rowOf(page, 3)).toBeVisible();
  });

  test("Undo refused (409 undo_expired) shows the reason and reloads", async ({ page }) => {
    const server = await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    server.refuseUndo.push("undo_expired");
    const before = server.gets;
    await toastOf(page, "Application withdrawn").getByRole("button", { name: "Undo" }).click();
    await expect(toastOf(page, "Too late to undo")).toBeVisible();
    await expect.poll(() => server.gets).toBeGreaterThan(before);
    await expect(rowOf(page, 3)).toHaveCount(0);
  });

  test("withdraw refused (409 application_changed) shows the reason and reloads", async ({ page }) => {
    const server = await mockApplicationsList(page, allStages());
    server.refuseWithdraw.push("application_changed");
    await page.goto(PATH);
    const before = server.gets;
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    await expect(toastOf(page, "This application changed")).toBeVisible();
    await expect.poll(() => server.gets).toBeGreaterThan(before);
    await expect(rowOf(page, 3)).toBeVisible();
  });

  test("hired, rejected and withdrawn rows have no Withdraw", async ({ page }) => {
    await mockApplicationsList(page, allStages());
    await page.goto(`${PATH}?group=closed`);
    await rowOf(page, 6).getByRole("button", { name: /^Actions for/ }).click();
    await expect(page.getByRole("menuitem", { name: "Withdraw application" })).toHaveCount(0);
  });

  for (const kind of ["signed-out", "changed"] as const) {
    test(`a pending withdraw dropped by a cross-tab "${kind}" shows no Undo`, async ({ page, context }) => {
      const server = await mockApplicationsList(page, allStages());
      let release!: () => void;
      server.gate = new Promise<void>((r) => { release = r; });
      await page.goto(PATH);
      await openRowMenu(page, 3, "Withdraw application");
      await page.getByTestId("confirm-withdraw").click();
      await expect.poll(() => server.withdraws.length).toBe(1);
      const other = await context.newPage();
      await other.goto("/styleguide");
      await other.evaluate((k) => { const c = new BroadcastChannel("novio-session"); c.postMessage(k); c.close(); }, kind);
      if (kind === "signed-out") await expect(page).toHaveURL(/sign-in/);
      release();
      await page.waitForTimeout(500);
      await expect(toastOf(page, "Application withdrawn")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
    });
  }

  test("a shown Undo toast is taken down with its callback by a cross-tab change", async ({ page, context }) => {
    const server = await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    await expect(toastOf(page, "Application withdrawn")).toBeVisible();
    const other = await context.newPage();
    await other.goto("/styleguide");
    await other.evaluate(() => { const c = new BroadcastChannel("novio-session"); c.postMessage("changed"); c.close(); });
    await expect(toastOf(page, "Application withdrawn")).toHaveCount(0);
    expect(server.undos).toHaveLength(0);
  });
});

test.describe("S4 axe", () => {
  test.use({ timezoneId: "Asia/Almaty" });
  for (const [name, size] of [["1440", { width: 1440, height: 900 }], ["390", PHONE]] as const) {
    test(`Applications: list, empty tab, empty, error, dialogs at ${name}`, async ({ page }) => {
      await page.setViewportSize(size);
      const server = await mockApplicationsList(page, allStages());
      await page.goto(PATH);
      await expect(rowsOf(page)).toHaveCount(3);
      await expectNoA11yViolations(page);
      await openRowMenu(page, 1, "View application");
      await expect(page.getByTestId("application-dialog")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.getByRole("button", { name: "Close", exact: true }).first().click();
      await openRowMenu(page, 3, "Withdraw application");
      await expect(page.getByTestId("withdraw-dialog")).toBeVisible();
      await expectNoA11yViolations(page);
      await page.getByRole("button", { name: "Keep it" }).click();
      await page.goto(`${PATH}?group=offer`);
      server.rows.splice(3, 2);
      await page.reload();
      await expect(page.getByTestId("group-empty")).toBeVisible();
      await expectNoA11yViolations(page);
      server.rows.length = 0;
      await page.reload();
      await expect(page.getByTestId("applications-empty")).toBeVisible();
      await expectNoA11yViolations(page);
      server.fail = "server";
      await page.reload();
      await expect(page.getByTestId("applications-error")).toBeVisible();
      await expectNoA11yViolations(page);
    });
  }
});

/* ── private session: local sign-out, cross-tab events, late answers (research R10) ───────────────────────────── */

const broadcast = (page: Page, kind: "signed-out" | "changed") =>
  page.evaluate((k) => { const c = new BroadcastChannel("novio-session"); c.postMessage(k); c.close(); }, kind);

async function logOut(page: Page) {
  await mockSignOut.ok(page);
  await signedOut(page);
  await page.getByTestId("account-menu").click();
  await page.getByRole("menuitem", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/sign-in/);
}

test.describe("private session", () => {
  test.use({ timezoneId: "Asia/Almaty" });

  test("local sign-out while a Withdraw is pending: no Undo with the company name on the sign-in screen", async ({ page }) => {
    const server = await mockApplicationsList(page, allStages());
    let release!: () => void;
    server.gate = new Promise<void>((r) => { release = r; });
    await page.goto(PATH);
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    await expect.poll(() => server.withdraws.length).toBe(1);
    await logOut(page);
    release();
    await page.waitForTimeout(600);
    await expect(page.getByTestId("toast")).toHaveCount(0);
    await expect(page.getByText("Company 3")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Undo" })).toHaveCount(0);
  });

  test("a shown Undo toast does not survive a local sign-out", async ({ page }) => {
    await mockApplicationsList(page, allStages());
    await page.goto(PATH);
    await openRowMenu(page, 3, "Withdraw application");
    await page.getByTestId("confirm-withdraw").click();
    await expect(toastOf(page, "Application withdrawn")).toBeVisible();
    await logOut(page);
    await expect(page.getByTestId("toast")).toHaveCount(0);
  });

  test("the Application sent toast does not survive a cross-tab sign-out", async ({ page, context }) => {
    await cvServer(page, cvFixture());
    await mockApplyServer(page);
    await open(page);
    await send(page).click();
    await expect(page.getByText("Application sent")).toBeVisible();
    const other = await context.newPage();
    await other.goto("/styleguide");
    await broadcast(other, "signed-out");
    await expect(page.getByTestId("toast")).toHaveCount(0);
  });

  for (const kind of ["signed-out", "changed"] as const) {
    test(`a Send answered after a cross-tab "${kind}" shows no toast; a late 401 does not reset the session`, async ({ page, context }) => {
      await cvServer(page, cvFixture());
      const server = await mockApplyServer(page);
      let release!: () => void;
      server.gate = new Promise<void>((r) => { release = r; });
      if (kind === "changed") server.refuse.push({ kind: "unauthorized" });
      await open(page);
      await send(page).click();
      await expect.poll(() => server.posts.length).toBe(1);
      const other = await context.newPage();
      await other.goto("/styleguide");
      await broadcast(other, kind);
      await page.waitForTimeout(300);
      release();
      await page.waitForTimeout(600);
      await expect(page.getByText("Application sent")).toHaveCount(0);
      if (kind === "changed") await expect(page).not.toHaveURL(/sign-in/); // the late 401 belongs to the old session
    });
  }

  test("a CV opened with View after a cross-tab sign-out: the empty tab is closed and the PDF is never loaded into it", async ({ page, context }) => {
    const cv = await cvServer(page, cvFixture());
    await mockApplyServer(page);
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    await page.route(/\/api\/student\/cv\/cv-1\/file$/, async (route) => { await gate; await route.fallback(); });
    await open(page);
    const popup = context.waitForEvent("page");
    await dialog(page).getByTestId("view-cv").click();
    const tab = await popup;
    const other = await context.newPage();
    await other.goto("/styleguide");
    await broadcast(other, "signed-out");
    await expect.poll(() => tab.isClosed()).toBe(true);
    release();
    await page.waitForTimeout(500);
    expect(tab.url()).not.toMatch(/^blob:/);
    expect(cv.downloads.length).toBeLessThanOrEqual(1);
  });
});
