import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations } from "./support/a11y";
import { mockSignIn, signedInAs, signedOut } from "./support/auth-api";
import { mockProfileCatalog, mockVisibility, studentProfileFixture, studentServer } from "./support/profiles-api";

/*
 * Feature 016 — edit the student profile by section (US1): My profile → one short form → Save → back.
 * The API is the stateful mock of support/profiles-api.ts (`studentServer`): it refuses a body with a missing or a foreign key,
 * another account and a stale version exactly as contracts/profile-sections-api.md does, so a wrong body shows as a failed save.
 */

const EMAIL = "maya@sdu.edu.kz";
const PROFILE = "/app/profile";
const EDIT = "/app/profile/edit";

const CONTACTS = { phone: "+7 701 123 45 67", whatsapp: null, telegram: "maya_akh", linkedin_url: null, github_url: "https://github.com/maya-akh", website_url: null };

const PROJECTS = [
  { id: 11, title: "Campus timetable bot", description: "Telegram bot for timetables.", url: "https://github.com/maya-akh/bot" },
  { id: 12, title: "Library API", description: null, url: null },
];
const FULL = studentProfileFixture({
  university: "Suleyman Demirel University", gpa: "3.45", looking_for_fields: ["backend", "data_engineering"],
  position_types: ["internship", "part_time"], city: "almaty", about: "Third-year CS student who likes building APIs.",
  contacts: CONTACTS,
  projects: PROJECTS,
  experiences: [{ id: 21, role: "QA intern", organisation: "Brightline Soft", kind: "internship", start: "2026-06", end: "2026-08", description: null }],
  languages: [{ language: "Kazakh", level: "native" }, { language: "English", level: "intermediate" }],
  version: 2, updated_at: "2026-11-20T08:15:00Z",
});

async function open(page: Page, path: string, profile = FULL) {
  await signedInAs(page, "student", EMAIL);
  await mockProfileCatalog.ok(page);
  const server = await studentServer(page, profile);
  await page.goto(path);
  return server;
}

const form = (page: Page) => page.getByTestId("section-form");
const saveButton = (page: Page) => page.getByTestId("form-save");
const toast = (page: Page) => page.getByTestId("toast");
/** The back link of the page header ("← Profile", "← Profile analysis", "← Career") */
const backLink = (page: Page, label: string) => page.locator("a[data-tone=muted]").filter({ hasText: new RegExp(`^${label}$`) });
const writeKeys = (body: Record<string, unknown>) => Object.keys(body).sort();

/** The profile without the keys a section owns and without what every write moves */
const without = (profile: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(Object.entries(profile).filter(([k]) => ![...keys, "version", "updated_at"].includes(k)));

test.describe("S1 My profile: the Edit buttons", () => {
  test("every section's Edit has its name and leads to its own form; the name and city go to About you", async ({ page }) => {
    await open(page, PROFILE);
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    const leads: [string, string][] = [
      ["Edit name and city", `${EDIT}/about-you`],
      ["Edit looking for", `${EDIT}/looking-for`],
      ["Edit about", `${EDIT}/about-you#about`],
      ["Edit education", `${EDIT}/studies`],
      ["Edit languages", `${EDIT}/languages`],
      ["Edit contacts", `${EDIT}/contacts`],
      ["Edit projects", `${EDIT}/projects`],
      ["Edit work experience", `${EDIT}/experience`],
    ];
    for (const [name, to] of leads) {
      await page.getByRole("button", { name, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${to.replace(/[/#]/g, "\\$&")}$`));
      await page.goBack();
      await expect(page.getByTestId("profile-identity")).toBeVisible();
    }
    // there is no general "Edit profile" any more
    await expect(page.getByRole("button", { name: "Edit profile" })).toHaveCount(0);
    await expectNoA11yViolations(page);
  });
});

test.describe("S2 section form", () => {
  test("Edit contacts → change the phone → Save: My profile shows it, the request holds this section's keys only", async ({ page }) => {
    const server = await open(page, PROFILE);
    await page.getByRole("button", { name: "Edit contacts", exact: true }).click();
    await expect(form(page)).toHaveAttribute("data-section-form", "contacts");
    await expect(page.getByLabel("Phone")).toHaveValue("+7 701 123 45 67");
    await page.getByLabel("Phone").fill("+7 702 555 01 23");
    await page.getByLabel("Phone").press("Enter"); // Enter in a one-line field saves like the button

    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    await expect(toast(page).filter({ hasText: "Changes saved" })).toBeVisible();
    await expect(page.getByTestId("profile-contacts")).toContainText("+7 702 555 01 23");
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]).toMatchObject({ method: "PUT", target: "contacts" });
    expect(writeKeys(server.writes[0].body)).toEqual(
      ["account_id", "github_url", "linkedin_url", "phone", "telegram", "version", "website_url", "whatsapp"],
    );
    expect(server.writes[0].body).toMatchObject({ version: 2, account_id: 42, phone: "+7 702 555 01 23", telegram: "maya_akh", github_url: "https://github.com/maya-akh" });
    expect(server.puts).toHaveLength(0); // the whole-profile PUT is not used
  });

  test("each of the five sections stores its own keys and leaves every other section as it was", async ({ page }) => {
    const server = await open(page, PROFILE);
    const before = structuredClone(server.current());
    const rounds: { edit: string; keys: string[]; change: () => Promise<unknown>; stored: Record<string, unknown> }[] = [
      { edit: "Edit name and city", keys: ["full_name", "city", "about"], change: () => page.getByLabel("Full name").fill("Maya A. Akhmetova"), stored: { full_name: "Maya A. Akhmetova" } },
      { edit: "Edit education", keys: ["university", "degree", "major", "graduated", "study_year", "gpa"], change: () => page.getByLabel(/GPA/).fill("3.60"), stored: { gpa: "3.60" } },
      {
        edit: "Edit looking for", keys: ["position_types", "looking_for_fields"], change: () => page.getByRole("checkbox", { name: "Full-time" }).check(),
        stored: { position_types: ["internship", "part_time", "full_time"] },
      },
      { edit: "Edit languages", keys: ["languages"], change: () => page.getByRole("button", { name: "Remove language 1" }).click(), stored: { languages: [{ language: "English", level: "intermediate" }] } },
      {
        edit: "Edit contacts", keys: ["contacts"], change: () => page.getByLabel("WhatsApp").fill("+7 777 000 11 22"),
        stored: { contacts: { ...CONTACTS, whatsapp: "+7 777 000 11 22" } },
      },
    ];
    let previous = structuredClone(before);
    for (const round of rounds) {
      await page.getByRole("button", { name: round.edit, exact: true }).click();
      await expect(form(page)).toBeVisible();
      await round.change();
      await saveButton(page).click();
      await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
      await expect(page.getByTestId("profile-identity")).toBeVisible();
      expect(server.current()).toMatchObject(round.stored);
      expect(without(server.current(), round.keys)).toEqual(without(previous, round.keys));
      previous = structuredClone(server.current());
    }
    expect(server.writes.map((w) => w.target)).toEqual(["about-you", "studies", "looking-for", "languages", "contacts"]);
    // each save carried the version the previous one stored
    expect(server.writes.map((w) => w.body.version)).toEqual([2, 3, 4, 5, 6]);
    // other sections are not touched, including the ids of the entries
    expect(server.current().projects).toEqual(before.projects);
    expect(server.current().experiences).toEqual(before.experiences);
  });

  test("Save with nothing changed sends nothing and shows no toast: equal after trimming and https://", async ({ page }) => {
    const server = await open(page, `${EDIT}/contacts`);
    await expect(form(page)).toBeVisible();
    // typed differently, the same once normalised
    await page.getByLabel("Phone").fill("  +7 701 123 45 67  ");
    await page.getByLabel("GitHub").fill("github.com/maya-akh");
    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    await expect(toast(page)).toHaveCount(0);
    expect(server.writes).toHaveLength(0);
    expect(server.current().version).toBe(2);
  });

  test("two invalid fields: the summary names them, the first takes the focus, nothing is sent; one change clears its message", async ({ page }) => {
    const server = await open(page, `${EDIT}/contacts`);
    await page.getByLabel("Phone").fill("123");
    await page.getByLabel("Telegram").fill("ab");
    await saveButton(page).click();
    await expect(page.getByText("Fix 2 fields to save")).toBeVisible();
    await expect(page.getByLabel("Phone")).toBeFocused();
    await expect(page.getByLabel("Phone")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Telegram")).toHaveAttribute("aria-invalid", "true");
    expect(server.writes).toHaveLength(0);
    await expectNoA11yViolations(page);
    await page.getByLabel("Phone").fill("+7 702 555 01 23");
    await expect(page.getByLabel("Phone")).not.toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel("Telegram")).toHaveAttribute("aria-invalid", "true");
  });

  test("a refusal of the server lands on its field; the whole languages list lands on a row", async ({ page }) => {
    const server = await open(page, `${EDIT}/contacts`);
    await page.getByLabel("Website").fill("maya.dev");
    server.failNext("validation", ["body", "website_url"]);
    await saveButton(page).click();
    await expect(page.getByLabel("Website")).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("save-error")).toHaveCount(0);
    await expect(page.getByLabel("Website")).toBeFocused();

    // ["body","languages"] names no field: the message goes on the last row
    await page.goto(`${EDIT}/languages`);
    await page.getByRole("button", { name: "Remove language 1" }).click();
    server.failNext("validation", ["body", "languages"]);
    await saveButton(page).click();
    await expect(page.getByRole("combobox", { name: "Language 1" })).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByTestId("save-error")).toHaveCount(0);
  });

  test("leave: Cancel and a link ask first when something is typed; Cancel at once when nothing is", async ({ page }) => {
    const server = await open(page, `${EDIT}/about-you`);
    await expect(form(page)).toBeVisible();

    await page.getByTestId("form-cancel").click(); // nothing typed: leaves at once
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));

    await page.getByRole("button", { name: "Edit about", exact: true }).click();
    await page.getByLabel(/About me/).fill("Changed my mind about this text.");
    await page.getByTestId("form-cancel").click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(/\/about-you#about$/);
    await expect(page.getByLabel(/About me/)).toHaveValue("Changed my mind about this text.");

    await backLink(page, "Profile").click(); // the back link: any link leaves through the same question
    await expect(dialog).toBeVisible();
    await expectNoA11yViolations(page);
    await dialog.getByRole("button", { name: "Leave without saving" }).click();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    expect(server.writes).toHaveLength(0);
    expect(server.current().about).toBe("Third-year CS student who likes building APIs.");
  });

  test("a failed save keeps what was typed; Save again stores it", async ({ page }) => {
    const server = await open(page, `${EDIT}/about-you`);
    const about = page.getByLabel(/About me/);
    await about.fill("A new text that must not be lost.");
    server.failNext("server");
    await saveButton(page).click();
    await expect(page.getByTestId("save-error")).toContainText("Nothing you typed is lost");
    await expect(page).toHaveURL(new RegExp(`${EDIT}/about-you$`));
    await expect(about).toHaveValue("A new text that must not be lost.");
    await expect(saveButton(page)).toBeEnabled();
    await expectNoA11yViolations(page);

    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    expect(server.writes).toHaveLength(2);
    expect(server.current().about).toBe("A new text that must not be lost.");
  });

  test("two submits in one tick send one request; the form is inert while it runs", async ({ page }) => {
    const server = await open(page, `${EDIT}/about-you`);
    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route("**/api/student/profile/sections/about-you", async (route) => {
      if (route.request().method() === "PUT") await held;
      await route.fallback();
    });
    await page.getByLabel("Full name").fill("Maya B.");
    // before the page has drawn "saving" again, as a double Enter or a double tap does
    await form(page).evaluate((f: HTMLFormElement) => { f.requestSubmit(); f.requestSubmit(); });
    await expect(form(page)).toHaveAttribute("inert", "");
    await expect(saveButton(page)).toBeDisabled();
    release();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    expect(server.writes).toHaveLength(1);
    expect(server.current().full_name).toBe("Maya B.");
  });

  test("a profile read that ends after a refused save does not bring the old copy back", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
    const server = await open(page, PROFILE);
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.clock.fastForward(120_000); // the cached profile is old now: opening a form reads it again
    const release = server.holdNextGet(); // that read answers with the profile as it is at this moment (version 2), late
    await page.getByRole("button", { name: "Edit contacts", exact: true }).click();
    await expect(page.getByLabel("Phone")).toHaveValue("+7 701 123 45 67");
    server.elsewhere({ contacts: { ...CONTACTS, phone: "+7 703 000 00 03" } }); // another tab saves: version 3
    await page.getByLabel("WhatsApp").fill("+7 777 000 11 22");
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible(); // the 409 carries version 3 into the cache

    release();
    await new Promise((resolve) => setTimeout(resolve, 400)); // the late answer has time to arrive (the page's clock is a fake one)
    await page.getByTestId("form-cancel").click();
    await page.getByRole("dialog", { name: "Leave without saving?" }).getByRole("button", { name: "Leave without saving" }).click();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`));
    await expect(page.getByTestId("profile-contacts")).toContainText("+7 703 000 00 03");
    await expect(page.getByTestId("profile-contacts")).not.toContainText("+7 701 123 45 67");
  });

  test("an untouched form follows a newer read; once something is typed its text and base stay", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
    const server = await open(page, PROFILE);
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.clock.fastForward(120_000);
    server.elsewhere({ contacts: { ...CONTACTS, phone: "+7 703 000 00 03" } }); // another tab saved: version 3
    const release = server.holdNextGet();
    await page.getByRole("button", { name: "Edit contacts", exact: true }).click();
    await expect(page.getByLabel("Phone")).toHaveValue("+7 701 123 45 67"); // from the old copy while the read is on its way
    release();
    await expect(page.getByLabel("Phone")).toHaveValue("+7 703 000 00 03"); // nothing was typed: the form takes the new copy
    await page.getByLabel("WhatsApp").fill("+7 777 000 11 22");
    await saveButton(page).click();
    await expect(page).toHaveURL(new RegExp(`${PROFILE}$`)); // no conflict: the version it sent is the new one
    expect(server.writes[0].body).toMatchObject({ version: 3, phone: "+7 703 000 00 03", whatsapp: "+7 777 000 11 22" });

    // the same on another form, but this time the student types before the read arrives
    await page.clock.fastForward(120_000);
    server.elsewhere({ city: "astana" }); // version 5
    const release2 = server.holdNextGet();
    await page.getByRole("button", { name: "Edit name and city", exact: true }).click();
    await expect(form(page)).toBeVisible();
    await page.getByLabel("Full name").fill("Maya Typed");
    release2();
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Typed");
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible(); // the base stayed at the version it was opened with
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Typed");
  });

  test("arrival: a field hash focuses its field, an Add arrival the first control, otherwise the heading; back is checked", async ({ page }) => {
    // a new document each time (a changed hash alone is no navigation of the page)
    const fresh = page.goto.bind(page);
    const goto = async (path: string) => { await fresh("about:blank"); await fresh(path); };
    await open(page, `${EDIT}/about-you#city`);
    await expect(page.getByRole("combobox", { name: /^City/ })).toBeFocused();
    await goto(`${EDIT}/about-you#about`);
    await expect(page.getByLabel(/About me/)).toBeFocused();
    await goto(`${EDIT}/studies#gpa`);
    await expect(page.getByLabel(/GPA/)).toBeFocused();
    await goto(`${EDIT}/contacts?back=${encodeURIComponent(PROFILE)}`);
    await expect(page.getByLabel("Phone")).toBeFocused();
    await expect(backLink(page, "Profile")).toHaveAttribute("href", PROFILE);
    await goto(`${EDIT}/languages?back=${encodeURIComponent(PROFILE)}`);
    await expect(page.getByRole("combobox", { name: "Language 1" })).toBeFocused();
    await goto(`${EDIT}/contacts`);
    await expect(page.getByRole("heading", { level: 1, name: "Contacts" })).toBeFocused();
    await goto(`${EDIT}/studies`);
    await expect(page.getByRole("heading", { level: 1, name: "Studies" })).toBeFocused();

    // where the student came from: the analysis (with its query), never a foreign address
    const analysis = "/app/profile/analysis?step=s1&made=1";
    await goto(`${EDIT}/contacts?back=${encodeURIComponent(analysis)}`);
    await expect(backLink(page, "Profile analysis")).toHaveAttribute("href", analysis);
    await goto(`${EDIT}/contacts?back=${encodeURIComponent("https://evil.example/app/profile")}`);
    await expect(backLink(page, "Profile")).toHaveAttribute("href", PROFILE);
  });

  test("loading shows the skeleton of the fields; a failed read shows Try again", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    const server = await studentServer(page, FULL);
    const release = server.holdNextGet();
    await page.goto(`${EDIT}/studies`);
    await expect(page.getByRole("heading", { level: 1, name: "Studies" })).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    await expect(page.locator("[aria-busy=true]").first()).toBeVisible();
    await expectNoA11yViolations(page);
    release();
    await expect(form(page)).toBeVisible();

    let failures = 2; // the query retries once by itself
    await page.route("**/api/student/profile", (route) => {
      if (route.request().method() !== "GET" || failures <= 0) return route.fallback();
      failures -= 1;
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "mock" } }) });
    });
    await page.goto(`${EDIT}/contacts`);
    await expect(page.getByText("Couldn't load this section")).toBeVisible();
    await expect(form(page)).toHaveCount(0);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(form(page)).toBeVisible();
    await expect(page.getByLabel("Phone")).toHaveValue("+7 701 123 45 67");
  });

  test("a section page opens at a phone width without sideways scroll, and Cancel and Save follow the last field", { tag: "@mobile" }, async ({ page }) => {
    await open(page, `${EDIT}/contacts`);
    await expect(form(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    const last = await page.getByLabel("Website").boundingBox();
    const cancel = page.getByTestId("form-cancel");
    await saveButton(page).scrollIntoViewIfNeeded();
    await expect(saveButton(page)).toBeInViewport();
    await expect(cancel).toBeInViewport();
    const save = await saveButton(page).boundingBox();
    const canc = await cancel.boundingBox();
    expect(save!.y).toBeGreaterThanOrEqual(last!.y + last!.height);
    expect(canc!.y).toBeGreaterThanOrEqual(last!.y + last!.height);
    // nothing fixed or sticky: the buttons are part of the page
    expect(await saveButton(page).evaluate((el) => { for (let n: Element | null = el; n; n = n.parentElement) { const p = getComputedStyle(n).position; if (p === "fixed" || p === "sticky") return p; } return "flow"; })).toBe("flow");
  });

  test("axe: a section form, empty and long", async ({ page }) => {
    await open(page, `${EDIT}/languages`);
    await expect(form(page)).toBeVisible();
    await expectNoA11yViolations(page);
    await page.goto(`${EDIT}/studies`);
    await expect(form(page)).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── US2: one project or work experience entry ───────────────────────────── */

const tiles = (page: Page) => page.getByTestId("entry-tile");
const end = (path: string) => new RegExp(`${path.replace(/[/?#]/g, "\\$&")}$`);
/** Holds the request of `url` until `release()`; then it goes on to the mock, or answers `refuse` (status 500 etc.). */
function hold(page: Page, url: RegExp, refuse?: number) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let first = true; // only the first request is held; a later one goes straight on
  void page.route(url, async (route) => {
    if (route.request().method() === "GET" || !first) return route.fallback();
    first = false;
    await gate;
    if (refuse) return route.fulfill({ status: refuse, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "x" } }) });
    return route.fallback();
  });
  return release;
}
const leaveDialog = (page: Page) => page.getByRole("dialog", { name: "Leave without saving?" });
const careerLink = (page: Page) => page.getByRole("link", { name: "Career" }).first();

const ten = Array.from({ length: 10 }, (_, i) => ({ id: i + 1, title: `Project ${i + 1}`, description: null, url: null }));

/** Pick a month and a year in the Start / End group of the experience form */
async function pick(page: Page, group: "Start" | "End", month: string, year: string) {
  for (const [name, option] of [[`${group} month`, month], [`${group} year`, year]]) {
    await page.getByRole("combobox", { name: new RegExp(`^${name}`) }).click();
    await page.getByRole("option", { name: option }).first().click();
  }
}

test.describe("S3 to S6 entries", () => {
  test("Projects: list → entry → Save returns to the list in the same order; one request for that id, the others untouched", async ({ page }) => {
    const server = await open(page, PROFILE);
    await page.getByRole("button", { name: "Edit projects", exact: true }).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await expect(tiles(page)).toHaveCount(2);
    await expect(tiles(page).nth(0)).toContainText("Campus timetable bot");
    await expect(tiles(page).nth(0)).toContainText("Telegram bot for timetables.");
    await expect(tiles(page).nth(1)).toHaveAttribute("data-id", "12");

    await tiles(page).nth(0).getByRole("link").click();
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
    await expect(page.getByLabel("Title")).toHaveValue("Campus timetable bot");
    await page.getByLabel("Title").fill("Campus timetable bot 2");
    await saveButton(page).click();

    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await expect(toast(page).filter({ hasText: "Changes saved" })).toBeVisible();
    await expect(tiles(page).nth(0)).toContainText("Campus timetable bot 2");
    await expect(tiles(page).nth(1)).toHaveAttribute("data-id", "12");
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]).toMatchObject({ method: "PUT", target: "projects", id: 11 });
    expect(writeKeys(server.writes[0].body)).toEqual(["account_id", "description", "title", "url", "version"]);
    expect(server.writes[0].body.version).toBe(2);
    expect(server.current().projects).toEqual([{ ...PROJECTS[0], title: "Campus timetable bot 2" }, PROJECTS[1]]);
  });

  test("Work experience: add an entry; it is placed by its dates and sent with end null", async ({ page }) => {
    const server = await open(page, PROFILE);
    await page.getByRole("button", { name: "Edit work experience", exact: true }).click();
    await expect(tiles(page)).toHaveCount(1);
    await expect(tiles(page).first()).toContainText("QA intern");
    await expect(tiles(page).first()).toContainText("Brightline Soft · Jun 2026 – Aug 2026");
    await page.getByTestId("add-entry").click();
    await expect(page).toHaveURL(end(`${EDIT}/experience/new`));
    await expect(page.getByLabel("Role")).toBeFocused();
    await page.getByLabel("Role").fill("Python tutor");
    await page.getByLabel("Organisation").fill("Code Club");
    await page.getByRole("combobox", { name: /^Kind/ }).click();
    await page.getByRole("option", { name: "Volunteering" }).click();
    await pick(page, "Start", "September", "2025");
    await page.getByTestId("experience-current").check();
    await saveButton(page).click();

    await expect(page).toHaveURL(end(`${EDIT}/experience`));
    await expect(tiles(page)).toHaveCount(2);
    await expect(tiles(page).first()).toContainText("Python tutor"); // present first
    await expect(tiles(page).first()).toContainText("Sep 2025 – present");
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]).toMatchObject({ method: "POST", target: "experiences" });
    expect(writeKeys(server.writes[0].body)).toEqual(["account_id", "description", "end", "kind", "organisation", "role", "start", "version"]);
    expect(server.writes[0].body).toMatchObject({ end: null, start: "2025-09", kind: "volunteering", description: null, version: 2 });
    expect((server.current().experiences as { id: number }[]).find((e) => e.id === 21)).toBeTruthy(); // the other entry kept its id
  });

  test("Remove: the dialog keeps focus on Keep it; one request for a double press; unsaved text does not ask to leave", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/12`);
    await page.getByLabel("What it does").fill("Typed but never saved.");
    await page.getByTestId("remove-entry").click();
    const dialog = page.getByTestId("remove-dialog");
    await expect(dialog).toContainText("“Library API” will be removed from your profile.");
    await expect(page.getByTestId("keep-entry")).toBeFocused();
    await expectNoA11yViolations(page);
    await page.getByTestId("keep-entry").click();
    await expect(dialog).toBeHidden();
    await expect(page.getByLabel("What it does")).toHaveValue("Typed but never saved.");
    expect(server.writes).toHaveLength(0);

    let release!: () => void;
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/api\/student\/profile\/projects\/12\?/, async (route) => { await held; await route.fallback(); });
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").evaluate((b: HTMLElement) => { b.click(); b.click(); });
    release();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toHaveCount(0);
    await expect(toast(page).filter({ hasText: "Project removed" })).toBeVisible();
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]).toMatchObject({ method: "DELETE", target: "projects", id: 12, body: { version: 2, account_id: 42 } });
    await expect(tiles(page)).toHaveCount(1);
    expect(server.current().projects).toEqual([PROJECTS[0]]);
  });

  test("ten entries: no Add, the limit is said, /new opens the list; an unknown or malformed id opens the list with a note", async ({ page }) => {
    await open(page, `${EDIT}/projects`, studentProfileFixture({ ...FULL, projects: ten }));
    await expect(tiles(page)).toHaveCount(10);
    await expect(page.getByTestId("add-entry")).toHaveCount(0);
    await expect(page.getByText("You've added 10, the maximum.")).toBeVisible();
    await page.goto(`${EDIT}/projects/new`);
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await expect(tiles(page)).toHaveCount(10);
    await expect(page.getByTestId("entry-not-found")).toHaveCount(0);

    for (const bad of ["projects/999", "projects/abc", "projects/12x", "experience/11"]) {
      await page.goto(`${EDIT}/${bad}`);
      await expect(page).toHaveURL(end(`${EDIT}/${bad.split("/")[0]}`));
      await expect(page.getByTestId("entry-not-found")).toBeVisible();
    }
    await expectNoA11yViolations(page);
  });

  test("Cancel: the list while the section has entries, otherwise where the student came from", async ({ page }) => {
    await open(page, `${EDIT}/projects/11?back=${encodeURIComponent(PROFILE)}`);
    await expect(backLink(page, "Projects")).toBeVisible();
    await page.getByTestId("form-cancel").click();
    await expect(page).toHaveURL(end(`${EDIT}/projects?back=${encodeURIComponent(PROFILE)}`));
    await expect(backLink(page, "Profile")).toHaveAttribute("href", PROFILE);

    const empty = await open(page, `${EDIT}/experience/new?back=${encodeURIComponent(PROFILE)}`, studentProfileFixture({ ...FULL, experiences: [] }));
    await expect(page.getByLabel("Role")).toBeFocused();
    await expect(backLink(page, "Profile")).toHaveAttribute("href", PROFILE);
    await page.getByTestId("form-cancel").click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(empty.writes).toHaveLength(0);
  });

  test("leaving while a save runs with a draft: the move is held without a question, and goes on when the answer is stored", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects?back=${encodeURIComponent(PROFILE)}`);
    await tiles(page).nth(0).getByRole("link").click();
    await page.getByLabel("Title").fill("Saved while leaving");
    const release = hold(page, /\/api\/student\/profile\/projects\/11$/);
    await saveButton(page).click();
    await page.goBack(); // the list the student came from; the save would have returned to My profile
    await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeHidden();
    await expect(page).toHaveURL(end(`${EDIT}/projects/11?back=${encodeURIComponent(PROFILE)}`)); // held
    release();
    await expect(toast(page).filter({ hasText: "Changes saved" })).toBeVisible();
    await expect(page).toHaveURL(end(`${EDIT}/projects?back=${encodeURIComponent(PROFILE)}`)); // where the student chose, not the usual return
    await expect(tiles(page).first()).toContainText("Saved while leaving"); // the cache has the answer
    expect(server.current().projects).toMatchObject([{ id: 11, title: "Saved while leaving" }, { id: 12 }]);
  });

  test("axe: the lists, an entry form and a new one", async ({ page }) => {
    await open(page, `${EDIT}/experience`);
    await expect(tiles(page)).toHaveCount(1);
    await expectNoA11yViolations(page);
    await tiles(page).first().getByRole("link").click();
    await expect(page.getByTestId("entry-form")).toHaveAttribute("data-section-form", "experience");
    await expectNoA11yViolations(page);
    await page.goto(`${EDIT}/projects/new`);
    await expect(page.getByTestId("entry-form")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("the list and an entry form fit a phone, no sideways scroll", { tag: "@mobile" }, async ({ page }) => {
    await open(page, `${EDIT}/projects`);
    await expect(tiles(page)).toHaveCount(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await tiles(page).first().getByRole("link").click();
    await expect(page.getByTestId("entry-form")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await expect(page.getByTestId("remove-entry")).toBeVisible();
  });
});

/* ── US4: two tabs, an entry removed elsewhere, another account ──────────── */

test.describe("conflict and gone", () => {
  test("section conflict: Save again sends this section with the new version and keeps the other tab's change", async ({ page }) => {
    const server = await open(page, `${EDIT}/contacts`);
    await page.getByLabel("WhatsApp").fill("+7 777 000 11 22");
    server.elsewhere({ city: "astana" }); // version 3, another section
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await expect(page.getByLabel("WhatsApp")).toHaveValue("+7 777 000 11 22");
    await expectNoA11yViolations(page);
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes.map((w) => w.body.version)).toEqual([2, 3]);
    expect(writeKeys(server.writes[1].body)).toEqual(writeKeys(server.writes[0].body));
    expect(server.current()).toMatchObject({ city: "astana", contacts: { whatsapp: "+7 777 000 11 22" } });
  });

  test("entry conflict: Save again replaces only this entry with the new version", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Timetable bot, typed");
    server.elsewhere({ projects: [PROJECTS[0], { ...PROJECTS[1], title: "Library API, elsewhere" }] }); // version 3: the other entry
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Timetable bot, typed");
    await expectNoA11yViolations(page);
    await saveButton(page).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes.map((w) => w.body.version)).toEqual([2, 3]);
    expect(server.writes[1]).toMatchObject({ method: "PUT", id: 11 });
    expect(server.current().projects).toEqual([{ ...PROJECTS[0], title: "Timetable bot, typed" }, { ...PROJECTS[1], title: "Library API, elsewhere" }]);
  });

  test("Load latest version loads this entry's stored data and leaves nothing unsaved", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Typed over");
    server.elsewhere({ projects: [{ ...PROJECTS[0], description: "Changed elsewhere." }, PROJECTS[1]] });
    await saveButton(page).click();
    await page.getByRole("button", { name: "Load latest version" }).click();
    await expect(page.getByLabel("What it does")).toHaveValue("Changed elsewhere.");
    await expect(page.getByLabel("Title")).toHaveValue("Campus timetable bot");
    await expect(toast(page).filter({ hasText: "Loaded the latest version" })).toBeVisible();
    await expect(page.getByTestId("conflict-alert")).toHaveCount(0);
    await page.getByTestId("form-cancel").click(); // nothing unsaved now: no question
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes).toHaveLength(1);
  });

  test("an entry removed elsewhere: gone, the text stays and typing keeps it so; Save as new adds it, nothing is recreated silently", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Campus bot, typed");
    server.elsewhere({ projects: [PROJECTS[1]] }); // version 3
    await saveButton(page).click();
    await expect(page.getByTestId("gone-alert")).toContainText("This project was removed elsewhere");
    await expect(page.getByRole("button", { name: "Back to projects" })).toBeVisible();
    await expect(page.getByTestId("remove-entry")).toHaveCount(0);
    await expect(page.getByLabel("Title")).toHaveValue("Campus bot, typed");
    expect(server.current().projects).toEqual([PROJECTS[1]]); // nothing was recreated
    await expectNoA11yViolations(page);
    await page.getByLabel("What it does").fill("More text.");
    await expect(page.getByTestId("gone-alert")).toBeVisible(); // typing does not clear it

    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes[1]).toMatchObject({ method: "POST", target: "projects" });
    expect(server.writes[1].body.version).toBe(3);
    const stored = server.current().projects as { id: number; title: string }[];
    expect(stored.map((p) => p.title)).toEqual(["Library API", "Campus bot, typed"]);
    expect(stored[1].id).not.toBe(11);
  });

  test("fresh data without the entry makes the open form gone; an untouched Save as new still sends, and Back asks first", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
    const server = await open(page, PROFILE);
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.clock.fastForward(120_000);
    server.elsewhere({ projects: [PROJECTS[1]] }); // version 3: project 11 is gone
    const release = server.holdNextGet();
    await page.getByRole("button", { name: "Edit projects", exact: true }).click();
    await tiles(page).nth(0).getByRole("link").click(); // from the old copy
    await expect(page.getByLabel("Title")).toHaveValue("Campus timetable bot");
    release();
    await expect(page.getByTestId("gone-alert")).toBeVisible(); // the form stays, nobody is moved
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
    await expect(page.getByLabel("Title")).toHaveValue("Campus timetable bot");

    await page.getByRole("button", { name: "Back to projects" }).click(); // unsaved text even though nothing was typed
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0]).toMatchObject({ method: "POST", body: { title: "Campus timetable bot", version: 3 } });
  });

  test("404 entry_not_found with the version unchanged: the profile is read again, then gone", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    let reads = 0;
    page.on("request", (r) => { if (r.method() === "GET" && /\/api\/student\/profile$/.test(r.url())) reads += 1; });
    await page.getByLabel("Title").fill("Typed");
    server.state.current = { ...server.state.current, projects: [PROJECTS[1]] }; // removed, the version did not move
    await saveButton(page).click();
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    expect(reads).toBeGreaterThan(0);
    await expect(page.getByLabel("Title")).toHaveValue("Typed");
  });

  test("a new entry meets a full list: limit, the text stays and typing keeps the message; also when the 409 is entries_limit", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/new`);
    await page.getByLabel("Title").fill("The eleventh");
    server.elsewhere({ projects: ten }); // version 3 with 10 projects
    await saveButton(page).click();
    await expect(page.getByTestId("limit-alert")).toContainText("You already have 10 projects");
    await page.getByLabel("Title").fill("The eleventh, edited");
    await expect(page.getByTestId("limit-alert")).toBeVisible();
    await expectNoA11yViolations(page);
    expect(server.current().projects).toHaveLength(10);

    // the version is current now, the list is still full: the server answers entries_limit itself
    await saveButton(page).click();
    await expect(page.getByTestId("limit-alert")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("The eleventh, edited");
    expect(server.writes.map((w) => w.body.version)).toEqual([2, 3]);
    expect(server.current().version).toBe(3);
  });

  test("a conflict on a NEW entry has no Load latest button; Save again adds it once with the new version", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/new`);
    await page.getByLabel("Title").fill("A brand new project");
    server.elsewhere({ city: "astana" }); // version 3
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toContainText("Nothing was saved. Save again to add it.");
    await expect(page.getByRole("button", { name: "Load latest version" })).toHaveCount(0);
    await expect(page.getByLabel("Title")).toHaveValue("A brand new project");
    await saveButton(page).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes.map((w) => `${w.method}:${w.body.version}`)).toEqual(["POST:2", "POST:3"]);
    expect((server.current().projects as { title: string }[]).filter((p) => p.title === "A brand new project")).toHaveLength(1);
  });

  test("Remove meeting a conflict closes the dialog and shows it; Remove again uses the new version", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/12`);
    await expect(page.getByTestId("remove-entry")).toBeVisible(); // the form is open with version 2
    server.elsewhere({ projects: [{ ...PROJECTS[0], title: "Changed elsewhere" }, PROJECTS[1]] });
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page.getByTestId("remove-dialog")).toBeHidden();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    expect(server.current().projects).toHaveLength(2);
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes.map((w) => w.body.version)).toEqual([2, 3]);
    expect(server.current().projects).toEqual([{ ...PROJECTS[0], title: "Changed elsewhere" }]);
  });

  test("Remove of an entry already gone (404) shows gone and keeps the text", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/12`);
    await page.getByLabel("What it does").fill("Typed text");
    server.state.current = { ...server.state.current, projects: [PROJECTS[0]] };
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page.getByTestId("remove-dialog")).toBeHidden();
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    await expect(page.getByLabel("What it does")).toHaveValue("Typed text");
  });

  test("a removal that fails on the network keeps the text and shows the error; trying again works", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/12`);
    await page.getByLabel("What it does").fill("Typed text");
    server.failNext("server");
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByTestId("remove-dialog")).toBeHidden();
    await expect(page.getByLabel("What it does")).toHaveValue("Typed text");
    expect(server.current().projects).toHaveLength(2);
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.current().projects).toHaveLength(1);
  });

  test("another account signed in: the save is refused, nothing is stored, the account is read again", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    let me = 0;
    page.on("request", (r) => { if (/\/api\/auth\/me$/.test(r.url())) me += 1; });
    await page.getByLabel("Title").fill("For the wrong account");
    server.signInAs(43);
    await saveButton(page).click();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("For the wrong account");
    await expect.poll(() => me).toBeGreaterThan(0);
    expect(server.current()).toMatchObject({ version: 2, projects: PROJECTS });
  });
});

/* ── US3: arriving from elsewhere, the old addresses ─────────────────────── */

const enc = encodeURIComponent;
const fresh = async (page: Page, path: string) => { await page.goto("about:blank"); await page.goto(path); };
const city = (page: Page) => page.getByRole("combobox", { name: /^City/ });

test.describe("US3 arrive and return", () => {
  test("Add on My profile opens the field with focus, keeps back, and Save returns to My profile", async ({ page }) => {
    const server = await open(page, PROFILE, studentProfileFixture({ looking_for_fields: [], version: 2 }));
    await expect(page.getByTestId("profile-completeness")).toContainText("0 of 6 added");
    const back = `back=${enc(PROFILE)}`;

    await page.getByRole("button", { name: "Add city" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/about-you?${back}#city`));
    await expect(city(page)).toBeFocused();
    await city(page).click();
    await page.getByRole("option", { name: "Almaty" }).first().click();
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.current()).toMatchObject({ city: "almaty" });

    await page.getByRole("button", { name: "Write about yourself" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/about-you?${back}#about`));
    await expect(page.getByLabel(/About me/)).toBeFocused();
    await page.getByTestId("form-cancel").click();
    await expect(page).toHaveURL(end(PROFILE));

    await page.getByRole("button", { name: "Add GPA" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/studies?${back}#gpa`));
    await expect(page.getByLabel(/GPA/)).toBeFocused();
    await page.getByTestId("form-cancel").click();

    await page.getByRole("button", { name: "Add projects" }).click(); // a hidden empty list: its new-entry form, not the list
    await expect(page).toHaveURL(end(`${EDIT}/projects/new?${back}`));
    await expect(page.getByLabel("Title")).toBeFocused();
    await page.getByLabel("Title").fill("Almaty air quality dashboard");
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE)); // an empty list has no list to return to: where the student came from
    await expect(page.getByTestId("profile-projects")).toContainText("Almaty air quality dashboard");

    await page.getByRole("button", { name: "Add work experience" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/experience/new?${back}`));
    await expect(page.getByLabel("Role")).toBeFocused();
    await page.getByTestId("form-cancel").click();
    await expect(page).toHaveURL(end(PROFILE));

    await page.getByRole("button", { name: "Add languages" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/languages?${back}`));
    await expect(page.getByRole("button", { name: "Add language" })).toBeFocused(); // no rows: the way to add one
    await page.goBack();
    await page.getByRole("button", { name: "Add contacts" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/contacts?${back}`));
    await expect(page.getByLabel("Phone")).toBeFocused();
    await expectNoA11yViolations(page);
  });

  test("old long-form addresses forward by their hash with replace, keep ?back=, and anything else opens My profile", async ({ page }) => {
    await open(page, PROFILE);
    const analysis = "/app/profile/analysis?step=s1&made=1";
    const cases: [string, string][] = [
      [`${EDIT}#about-you`, `${EDIT}/about-you`],
      [`${EDIT}#city`, `${EDIT}/about-you#city`],
      [`${EDIT}#about`, `${EDIT}/about-you#about`],
      [`${EDIT}#studies`, `${EDIT}/studies`],
      [`${EDIT}#gpa`, `${EDIT}/studies#gpa`],
      [`${EDIT}#looking-for`, `${EDIT}/looking-for`],
      [`${EDIT}#experience`, `${EDIT}/experience`],
      [`${EDIT}#projects`, `${EDIT}/projects`],
      [`${EDIT}#languages`, `${EDIT}/languages`],
      [`${EDIT}#contacts`, `${EDIT}/contacts`],
      [`${EDIT}?back=${enc(analysis)}#projects`, `${EDIT}/projects?back=${enc(analysis)}`],
      [EDIT, PROFILE],
      [`${EDIT}#nonsense`, PROFILE],
      [`${EDIT}?back=${enc(analysis)}`, PROFILE],
      [`${EDIT}/nonsense`, PROFILE],
      [`${EDIT}/about-you/extra`, PROFILE],
      [`${EDIT}/projects/11/extra`, PROFILE],
    ];
    for (const [from, to] of cases) {
      await fresh(page, from);
      await expect(page, from).toHaveURL(end(to));
    }
    // replace: Back does not return to the old address
    await fresh(page, `${EDIT}#projects`);
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await page.goBack();
    await expect(page).toHaveURL(/about:blank/);
  });

  test("an old link keeps its hash through sign-in, and the foreign address is still refused", async ({ page }) => {
    await signedInAs(page, "student", EMAIL); // registers the profile routes below; the session is dropped next
    await mockProfileCatalog.ok(page);
    await studentServer(page, FULL);
    await signedOut(page);
    await mockSignIn.ok(page, "student");
    await page.goto(`${EDIT}#gpa`);
    await expect(page).toHaveURL(new RegExp(`/sign-in\\?next=${enc(EDIT)}%23gpa$`));
    await signedInAs(page, "student", EMAIL);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill("Passw0rd!x");
    await page.getByRole("button", { name: "Log in" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/studies#gpa`));
    await expect(page.getByLabel(/GPA/)).toBeFocused();

    // a signed-in visitor of the sign-in page is sent on only inside the app
    await fresh(page, `/sign-in?next=${enc("//evil.example/x")}`);
    await expect(page).not.toHaveURL(/evil/);
    await expect(page).toHaveURL(/\/app\//);
  });

  test("an account without a profile carries the hash through onboarding", async ({ page }) => {
    await signedInAs(page, "student", { email: EMAIL, hasProfile: false });
    await page.goto(`${EDIT}#gpa`);
    await expect(page).toHaveURL(new RegExp(`/onboarding\\?next=${enc(EDIT)}%23gpa$`));
  });

  test("Enter on a clean form from the analysis stores nothing and leaves with no mark; Save without a change does the same", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11?back=${enc("/app/profile/analysis?step=s1&made=1")}`);
    await page.getByLabel("Title").focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?|$)/);
    expect(page.url()).not.toContain("edited=");
    expect(server.writes).toHaveLength(0);
    await page.goBack();
    await expect(page.getByLabel("Title")).toBeVisible();
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis(\?|$)/);
    expect(page.url()).not.toContain("edited=");
    expect(server.writes).toHaveLength(0);
  });
});

/* ── Moved from the long form: what still catches something ─────────────── */

test.describe("section forms: scenarios moved from the long form", () => {
  test("every section opens prefilled with the stored profile", async ({ page }) => {
    await open(page, `${EDIT}/about-you`);
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
    await expect(city(page)).toContainText("Almaty");
    await expect(page.getByLabel(/About me/)).toHaveValue("Third-year CS student who likes building APIs.");
    await expectNoA11yViolations(page);

    await page.goto(`${EDIT}/studies`);
    await expect(page.getByRole("combobox", { name: "University" })).toHaveValue("Suleyman Demirel University");
    await expect(page.getByRole("combobox", { name: "Major" })).toHaveValue("Computer Science");
    await expect(page.getByRole("combobox", { name: /^Degree/ })).toContainText("Bachelor's");
    await expect(page.getByRole("combobox", { name: /^Year of study/ })).toContainText("3rd year");
    await expect(page.getByLabel(/GPA/)).toHaveValue("3.45");
    await expectNoA11yViolations(page);

    await page.goto(`${EDIT}/looking-for`);
    await expect(page.getByRole("checkbox", { name: "Internship" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Part-time" })).toBeChecked();
    await expect(page.getByTestId("fields-input")).toContainText("Backend");
    await expectNoA11yViolations(page);

    await page.goto(`${EDIT}/languages`);
    await expect(page.getByTestId("language-row")).toHaveCount(2);
    await page.goto(`${EDIT}/contacts`);
    await expect(page.getByLabel(/Telegram/)).toHaveValue("@maya_akh");
  });

  test("Languages: Add language takes a combobox and a level and focuses the new row; removing hands focus to Add; one request", async ({ page }) => {
    const server = await open(page, `${EDIT}/languages`);
    await page.getByRole("button", { name: "Add language" }).click();
    const row = page.getByTestId("language-row").nth(2);
    await expect(row.getByRole("combobox", { name: "Language 3" })).toBeFocused();
    await row.getByRole("combobox", { name: "Language 3" }).fill("Turk");
    await page.getByRole("option", { name: /^Turkish/ }).click();
    await row.getByRole("combobox", { name: /^Level/ }).click();
    await page.getByRole("option", { name: "Basic" }).first().click();
    await page.getByRole("button", { name: "Remove language 1" }).click();
    await expect(page.getByTestId("language-row")).toHaveCount(2);
    await expect(page.getByRole("button", { name: "Add language" })).toBeFocused();
    await expectNoA11yViolations(page);
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes).toHaveLength(1);
    expect(server.writes[0].body).toMatchObject({ languages: [{ language: "English" }, { language: "Turkish", level: "basic" }] });
    await expect(page.getByTestId("profile-languages")).toContainText("Turkish");
  });

  test("leaving a typed form asks the browser too (beforeunload), and Leave without saving keeps the stored profile", async ({ page }) => {
    const server = await open(page, `${EDIT}/about-you`);
    await page.getByLabel("Full name").fill("Maya A.");
    const asked = page.waitForEvent("dialog");
    await page.close({ runBeforeUnload: true });
    const beforeUnload = await asked;
    expect(beforeUnload.type()).toBe("beforeunload");
    await beforeUnload.dismiss();
    expect(server.writes).toHaveLength(0);
  });

  test("a conflict on a section: Load latest loads the newer copy and leaves nothing unsaved", async ({ page }) => {
    const server = await open(page, `${EDIT}/studies`);
    await expect(form(page)).toBeVisible();
    server.elsewhere({ study_year: 4 });
    await page.getByLabel(/GPA/).fill("3.60");
    await saveButton(page).click();
    const conflict = page.getByTestId("conflict-alert");
    await expect(conflict).toContainText("Your profile was changed elsewhere");
    await expectNoA11yViolations(page);
    await conflict.getByRole("button", { name: "Load latest version" }).click();
    await expect(toast(page).filter({ hasText: "Loaded the latest version" })).toBeVisible();
    await expect(page.getByRole("combobox", { name: /^Year of study/ })).toContainText("4th year");
    await expect(page.getByLabel(/GPA/)).toHaveValue("3.45");
    expect(server.current()).toMatchObject({ gpa: "3.45" });
  });

  test("Looking for: not sure yet keeps the fields in memory and saves none; picking a third field keeps the focus", async ({ page }) => {
    const server = await open(page, `${EDIT}/looking-for`);
    const unsure = page.getByRole("checkbox", { name: "I'm not sure yet" });
    await unsure.check();
    await expect(page.getByRole("combobox", { name: /^Fields of work/ })).toBeDisabled();
    await unsure.uncheck();
    await expect(page.getByTestId("fields-input")).toContainText("Backend");
    await expect(page.getByTestId("fields-input")).toContainText("Data Engineering");
    const fields = page.getByRole("combobox", { name: /^Fields of work/ });
    await fields.click();
    await fields.fill("Dev");
    await page.getByRole("option", { name: /^DevOps/ }).click();
    await expect(page.getByTestId("fields-input")).toContainText("DevOps");
    await expect(fields).toBeFocused();
    await page.getByRole("button", { name: "Remove DevOps" }).click();
    await unsure.check();
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes[0].body).toMatchObject({ looking_for_fields: [] });
  });

  test("Looking for: a grouped field replaces another (Law with Marketing) and My profile shows it", async ({ page }) => {
    const server = await open(page, `${EDIT}/looking-for`, { ...FULL, looking_for_fields: ["finance", "law", "backend"] });
    const fields = page.getByTestId("fields-input");
    await expect(fields).toContainText("Finance and Accounting");
    await expect(fields).toContainText("Law");
    await page.getByRole("button", { name: "Remove Law" }).click();
    await page.getByRole("combobox", { name: /^Fields of work/ }).fill("Market");
    await page.getByRole("option", { name: /^Marketing/ }).click();
    await expect(fields).toContainText("Marketing");
    await expect(fields).not.toContainText("Law");
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes[0].body).toMatchObject({ looking_for_fields: ["finance", "backend", "marketing"] });
    await expect(page.getByTestId("profile-looking-for")).toContainText("Finance and Accounting, Backend, Marketing");
  });

  test("authored line breaks survive Save and a reload; the counters stop at 2000 and 1500", async ({ page }) => {
    const about = "First line.\nSecond line.\n\n\n\nWhat I want:\n- a backend internship\n- a team that reviews code\n\nClosing paragraph.";
    const description = "Bot for timetables.\nFastAPI + PostgreSQL.\n\nBuilt:\n- a parser\n- daily digests";
    const server = await open(page, `${EDIT}/about-you`);
    await page.getByLabel(/^About me/).fill(about);
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes[0].body).toMatchObject({ about });
    await page.goto(`${EDIT}/projects/11`);
    const text = page.getByLabel(/^What it does/);
    await expect(text).toHaveAttribute("rows", "4");
    await text.fill(description);
    await saveButton(page).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes[1].body).toMatchObject({ description });
    await page.goto(PROFILE);
    await expect(page.getByTestId("profile-about").locator("p")).toHaveCount(3);
    await expect(page.getByTestId("profile-about").getByRole("listitem")).toHaveCount(2);
    await expect(page.getByTestId("profile-projects").locator("> li").filter({ hasText: "daily digests" })).toHaveCount(1);

    await page.goto(`${EDIT}/about-you`);
    await page.getByLabel(/^About me/).fill("a".repeat(2000));
    await expect(page.getByText("2000 of 2000 characters")).toBeVisible();
    await page.getByLabel(/^About me/).pressSequentially("b");
    await expect(page.getByLabel(/^About me/)).toHaveValue("a".repeat(2000));
    await page.goto(`${EDIT}/projects/11`);
    await page.getByLabel(/^What it does/).fill("c".repeat(1500));
    await expect(page.getByText("1500 of 1500 characters")).toBeVisible();
    await expectNoA11yViolations(page);
  });

  test("a phone width: tabbing through Studies keeps focus clear of the sticky header", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, `${EDIT}/studies`);
    await page.getByLabel(/GPA/).fill("3.50");
    await page.getByRole("combobox", { name: /^Degree/ }).focus();
    let checked = 0;
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(150);
      const geo = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const r = el.getBoundingClientRect();
        return { top: r.top, headerBottom: document.querySelector("header")!.getBoundingClientRect().bottom, inForm: Boolean(el.closest("[data-section-form]")) };
      });
      if (!geo.inForm) break;
      expect(geo.top, `control ${i} below the header`).toBeGreaterThanOrEqual(geo.headerBottom);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });
});

test.describe("entry forms: scenarios moved from the long form", () => {
  test("a work experience entry: empty fields are named, the summary lists them and the first takes focus; a stored month outside the list shows", async ({ page }) => {
    const server = await open(page, `${EDIT}/experience/new`);
    await saveButton(page).click();
    await expect(page.getByText("Enter your role")).toBeVisible();
    await expect(page.getByText("Enter the organisation")).toBeVisible();
    await expect(page.getByText("Choose a start month and year").first()).toBeVisible();
    await expect(page.getByTestId("error-summary")).toBeVisible();
    await expect(page.getByLabel("Role")).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.writes).toHaveLength(0);

    const old = { id: 31, role: "Lab assistant", organisation: "Physics Dept", kind: "internship", start: "2005-03", end: "2005-09", description: null };
    await open(page, `${EDIT}/experience/31`, { ...FULL, experiences: [old] });
    await expect(page.getByRole("combobox", { name: /^Start year/ })).toContainText("2005");
    await expect(page.getByRole("combobox", { name: /^End year/ })).toContainText("2005");
  });

  test("a refusal of the server lands on the field of an entry", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel(/^Link/).fill("github.com/maya-akh/bot2");
    server.failNext("validation", ["body", "url"]);
    await saveButton(page).click();
    await expect(page.getByLabel(/^Link/)).toHaveAttribute("aria-invalid", "true");
    await expect(page.getByLabel(/^Link/)).toBeFocused();
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
  });
});

/* ── T024: findings of the review ─────────────────────────────────────────── */

test.describe("a request that runs while the student leaves", () => {
  test("section: held without a question; a refused save keeps the text and drops the move; a stored one goes where the student chose", async ({ page }) => {
    const server = await open(page, `${EDIT}/contacts`);
    const release = hold(page, /\/sections\/contacts$/, 500);
    await page.getByLabel("WhatsApp").fill("+7 777 000 11 22");
    await saveButton(page).click();
    await careerLink(page).click();
    await expect(leaveDialog(page)).toBeHidden();
    await expect(page).toHaveURL(end(`${EDIT}/contacts`));
    release();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByLabel("WhatsApp")).toHaveValue("+7 777 000 11 22");
    await expect(page).toHaveURL(end(`${EDIT}/contacts`)); // the move was dropped, not kept for later
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE)); // the usual return: nobody is moved to Career any more
    expect(server.current()).toMatchObject({ contacts: { whatsapp: "+7 777 000 11 22" } });

    // stored: the student arrives where they chose, the toast stays, the usual return is not visited
    await page.getByRole("button", { name: "Edit contacts", exact: true }).click();
    const release2 = hold(page, /\/sections\/contacts$/);
    await page.getByLabel("Telegram").fill("@maya_other");
    await saveButton(page).click();
    await careerLink(page).click();
    release2();
    await expect(page).toHaveURL(/\/app\/career/);
    await expect(toast(page).filter({ hasText: "Changes saved" }).last()).toBeVisible();
    expect(server.current()).toMatchObject({ contacts: { telegram: "maya_other" } });
  });

  test("entry: a refused save (and a 409) keep the text and drop the held move", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    const release = hold(page, /\/api\/student\/profile\/projects\/11$/, 500);
    await page.getByLabel("Title").fill("Draft that must survive");
    await saveButton(page).click();
    await careerLink(page).click();
    await expect(leaveDialog(page)).toBeHidden();
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
    release();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Draft that must survive");
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
    expect(server.current().projects).toEqual(PROJECTS);

    // a 409 is refused the same way
    server.elsewhere({ city: "astana" });
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await expect(page.getByLabel("Title")).toHaveValue("Draft that must survive");
    await expect(page).toHaveURL(end(`${EDIT}/projects/11`));
  });

  test("removal with a draft: held; refused it keeps the draft, a clean form's removal may leave at once", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects`);
    await tiles(page).nth(1).getByRole("link").click();
    const release = hold(page, /\/api\/student\/profile\/projects\/12\?/, 500);
    await page.getByLabel("What it does").fill("A draft next to the removal");
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await page.goBack(); // the dialog covers the page: the browser's Back is the way out
    await expect(leaveDialog(page)).toBeHidden();
    await expect(page).toHaveURL(end(`${EDIT}/projects/12`)); // held
    release();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByTestId("remove-dialog")).toBeHidden();
    await expect(page.getByLabel("What it does")).toHaveValue("A draft next to the removal");
    await expect(page).toHaveURL(end(`${EDIT}/projects/12`));
    expect(server.current().projects).toEqual(PROJECTS);
  });

  test("removal from a clean form leaves at once while the request runs", async ({ page }) => {
    await open(page, `${EDIT}/projects`);
    await tiles(page).nth(1).getByRole("link").click();
    const release = hold(page, /\/api\/student\/profile\/projects\/12\?/);
    await page.getByTestId("remove-entry").click();
    await page.getByTestId("confirm-remove").click();
    await page.goBack();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    release();
    await expect(toast(page).filter({ hasText: "Project removed" })).toBeVisible();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
  });
});

test.describe("gone is its own state", () => {
  test("gone, then a refused Save as new: the message changes, the entry stays gone; the retry is a POST", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Typed while gone");
    server.elsewhere({ projects: [PROJECTS[1]] });
    await saveButton(page).click();
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    server.failNext("server");
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page.getByTestId("save-error")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save as new project" })).toBeVisible();
    await expect(page.getByTestId("remove-entry")).toHaveCount(0);
    await page.getByLabel("Title").fill("Typed while gone, again"); // typing clears the "Couldn't save"
    await expect(page.getByTestId("save-error")).toHaveCount(0);
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes.map((w) => w.method)).toEqual(["PUT", "POST", "POST"]);
    expect((server.current().projects as { title: string }[]).map((p) => p.title)).toEqual(["Library API", "Typed while gone, again"]);
  });

  test("gone, then a full list: the limit shows, Save as new stays, Remove does not come back", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Typed while gone");
    server.elsewhere({ projects: ten }); // 10 projects, none of them 11
    await saveButton(page).click();
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page.getByTestId("limit-alert")).toBeVisible();
    await expect(page.getByRole("button", { name: "Save as new project" })).toBeVisible();
    await expect(page.getByTestId("remove-entry")).toHaveCount(0);
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect.poll(() => server.writes.map((w) => w.method)).toEqual(["PUT", "POST", "POST"]); // never a PUT to the deleted id again
    await expect(page.getByTestId("limit-alert")).toBeVisible();
  });
});

test.describe("what the form is compared with after a conflict", () => {
  test("typing the old stored text again is a change; typing the newer stored text is none", async ({ page }) => {
    const analysis = "/app/profile/analysis?step=s1&made=1";
    const server = await open(page, `${EDIT}/projects/11?back=${encodeURIComponent(analysis)}`);
    await page.getByLabel("Title").fill("Zed");
    server.elsewhere({ projects: [{ ...PROJECTS[0], title: "Why" }, PROJECTS[1]] });
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await page.getByLabel("Title").fill("Campus timetable bot"); // what was stored before: the other tab changed it since
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis/);
    expect(server.writes.map((w) => `${w.method}:${w.body.version}`)).toEqual(["PUT:2", "PUT:3"]);
    expect(server.writes[1].body).toMatchObject({ title: "Campus timetable bot" });

    // typing exactly what the other tab stored: nothing to send, no toast, no mark
    const second = await open(page, `${EDIT}/projects/11?back=${encodeURIComponent(analysis)}`);
    await page.getByLabel("Title").fill("Zed");
    second.elsewhere({ projects: [{ ...PROJECTS[0], title: "Why" }, PROJECTS[1]] });
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await page.getByLabel("Title").fill("Why");
    await saveButton(page).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis/);
    await expect(toast(page).filter({ hasText: "Changes saved" })).toHaveCount(0); // (the `edited` mark itself: profile-analysis.spec.ts)
    expect(second.writes).toHaveLength(1);
  });
});

test.describe("an answer that comes late", () => {
  const B = studentProfileFixture({ full_name: "Bea Other", projects: [{ id: 51, title: "B's own project", description: null, url: null }], version: 7 });
  const answers = {
    stored: { status: 200, body: { ...studentProfileFixture({ full_name: "Maya Akhmetova" }), projects: [{ id: 11, title: "A late save", description: null, url: null }], version: 3 } },
    conflict: { status: 409, body: { detail: { code: "version_conflict", message: "x", profile: { ...studentProfileFixture({ full_name: "Maya Akhmetova" }), projects: [{ id: 11, title: "A late save", description: null, url: null }], version: 3 } } } },
    gone: { status: 404, body: { detail: { code: "entry_not_found", message: "x" } } },
  } as const;

  const session = (page: Page, kind: "changed") =>
    page.evaluate((k) => { const c = new BroadcastChannel("novio-session"); c.postMessage(k); c.close(); }, kind);
  const asAccount = async (page: Page, id: number, profile?: object) => {
    await page.route("**/api/auth/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: { id, email: id === 42 ? EMAIL : "bea@sdu.edu.kz", role: "student", has_profile: true } }) }));
    await page.route(/\/api\/student\/profile$/, (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return profile ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(profile) }) : new Promise(() => undefined); // none: the read never ends
    });
  };

  for (const [name, answer] of Object.entries(answers)) {
    test(`${name}: after the account changed it writes no cache, shows no toast, moves nobody, reads nothing`, async ({ page }) => {
      await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
      await open(page, `${EDIT}/projects/11`);
      let gate!: () => void;
      const held = new Promise<void>((resolve) => { gate = resolve; });
      await page.route(/\/api\/student\/profile\/projects\/11$/, async (route) => {
        if (route.request().method() !== "PUT") return route.fallback();
        await held;
        await route.fulfill({ status: answer.status, contentType: "application/json", body: JSON.stringify(answer.body) });
      });
      await page.getByLabel("Title").fill("A late save");
      await saveButton(page).click();

      // account B signs in elsewhere in this browser; this tab finds out
      let reads = 0;
      page.on("request", (r) => { if (r.method() === "GET" && /\/api\/student\/profile$/.test(r.url())) reads += 1; });
      await asAccount(page, 43, B);
      await session(page, "changed");
      await expect(tiles(page).first()).toContainText("B's own project"); // B's data, on B's list
      reads = 0;
      gate();
      await page.waitForTimeout(500);
      await expect(toast(page)).toHaveCount(0);
      await expect(page).toHaveURL(end(`${EDIT}/projects`));
      await expect(tiles(page)).toHaveCount(1);
      await expect(tiles(page).first()).toContainText("B's own project");
      expect(reads).toBe(0); // the old answer caused no read (a 404 would have asked for the profile again)

      // A's cache was not written either: back as A, with the read never ending, nothing of the late answer is there
      await asAccount(page, 42);
      await page.clock.fastForward(120_000);
      await page.getByRole("link", { name: "Profile", exact: true }).click();
      await page.waitForTimeout(500);
      await expect(page.getByText("A late save")).toHaveCount(0);
    });
  }

  test("another account signed in: the save is refused, nothing is stored, B's data is shown", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("For the wrong account");
    server.signInAs(43);
    await page.route("**/api/auth/me", (route) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ account: { id: 43, email: "bea@sdu.edu.kz", role: "student", has_profile: true } }) }));
    await page.route(/\/api\/student\/profile$/, (route) =>
      (route.request().method() === "GET" ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(B) }) : route.fallback()));
    await saveButton(page).click();
    await expect(tiles(page).first()).toContainText("B's own project");
    await expect(page.getByText("For the wrong account")).toHaveCount(0);
    expect(server.current()).toMatchObject({ version: 2, projects: PROJECTS });
    expect(server.writes).toHaveLength(1);
  });
});

test.describe("a Hide or Show that happens while a write is on its way", () => {
  for (const kind of ["stored", "conflict"] as const) {
    test(`${kind}: the late answer keeps the visibility the student chose meanwhile`, async ({ page }) => {
      await signedInAs(page, "student", EMAIL);
      await mockProfileCatalog.ok(page);
      const server = await studentServer(page, { ...FULL, visible_to_employers: true, visibility_changed_at: null, visibility_notice: false });
      await mockVisibility(page);
      await page.goto(PROFILE);
      await page.getByRole("button", { name: "Edit projects", exact: true }).click();
      await tiles(page).nth(1).getByRole("link").click();
      const current = { ...server.current(), version: 3, projects: [PROJECTS[0]], visible_to_employers: true, visibility_changed_at: null };
      let gate!: () => void;
      const held = new Promise<void>((resolve) => { gate = resolve; });
      await page.route(/\/api\/student\/profile\/projects\/12\?/, async (route) => {
        await held;
        await (kind === "stored"
          ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(current) })
          : route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ detail: { code: "version_conflict", message: "x", profile: current } }) }));
      });
      await page.getByTestId("remove-entry").click();
      await page.getByTestId("confirm-remove").click();
      await page.goBack(); // a clean form may leave at once
      await page.goBack();
      await expect(page).toHaveURL(end(PROFILE));
      await page.getByTestId("visibility-toggle").click();
      await expect(page.getByTestId("visibility-status")).toHaveText("Hidden from employers");
      gate();
      await expect(page.getByTestId("profile-projects")).not.toContainText("Library API"); // the answer was stored
      await page.waitForTimeout(300);
      await expect(page.getByTestId("visibility-status")).toHaveText("Hidden from employers");
    });
  }
});

test.describe("equivalent values are no change", () => {
  test("GPA 3.4, 3,4 and 3.40, and a Telegram handle with spaces around the @, send nothing; an invalid GPA stays as typed", async ({ page }) => {
    const server = await open(page, `${EDIT}/studies`, { ...FULL, gpa: "3.40" });
    for (const typed of ["3.4", "3,4", " 3.40 "]) {
      await page.getByLabel(/GPA/).fill(typed);
      await saveButton(page).click();
      await expect(page).toHaveURL(end(PROFILE));
      await page.getByRole("button", { name: "Edit education", exact: true }).click();
    }
    await page.getByLabel(/GPA/).fill("4.5");
    await saveButton(page).click();
    await expect(page.getByText("Enter a GPA from 0.00 to 4.00, like 3.45")).toBeVisible();
    await page.goto(`${EDIT}/contacts`);
    await page.getByLabel("Telegram").fill("  @maya_akh ");
    await saveButton(page).click();
    await expect(page).toHaveURL(end(PROFILE));
    expect(server.writes).toHaveLength(0);
  });

  test("an entry: padded text and an address without https:// send nothing", async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("  Campus timetable bot ");
    await page.getByLabel(/^Link/).fill("github.com/maya-akh/bot");
    await page.getByLabel("What it does").fill(" Telegram bot for timetables.\n");
    await saveButton(page).click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    expect(server.writes).toHaveLength(0);
  });
});

test.describe("arrival focus", () => {
  test("a list takes the heading once it is shown, also coming back from an entry, and a refetch does not take it again", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
    const server = await open(page, `${EDIT}/projects`);
    const heading = page.getByRole("heading", { level: 1, name: "Projects" });
    await expect(heading).toBeFocused();
    await tiles(page).first().getByRole("link").click();
    await page.getByTestId("form-cancel").click();
    await expect(page).toHaveURL(end(`${EDIT}/projects`));
    await expect(heading).toBeFocused();
    // a profile read that ends later does not take the focus again
    await tiles(page).first().getByRole("link").click();
    await page.clock.fastForward(120_000); // the cached profile is old now: the list reads it again when it is shown
    const release = server.holdNextGet();
    await page.getByTestId("form-cancel").click();
    await expect(heading).toBeFocused();
    await page.getByTestId("add-entry").focus();
    release();
    await page.waitForTimeout(400);
    await expect(page.getByTestId("add-entry")).toBeFocused();
  });

  test("another field of the same section in the address takes the focus and keeps what was typed", async ({ page }) => {
    await open(page, `${EDIT}/about-you#city`);
    await expect(city(page)).toBeFocused();
    await page.getByLabel("Full name").fill("Typed, not saved");
    await page.evaluate(() => { window.location.hash = "#about"; });
    await expect(page.getByLabel(/About me/)).toBeFocused();
    await expect(page.getByLabel("Full name")).toHaveValue("Typed, not saved");
  });
});

/* ── design QA round 1 ───────────────────────────────────────────────────── */

const QA = "C:/Users/roman/AppData/Local/Temp/claude/s/580424541184/scratchpad/qa016";
const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth === document.documentElement.clientWidth);

test.describe("long labels in a row on a phone", () => {
  for (const width of [390, 320]) {
    for (const kind of ["projects/11", "experience/21"]) {
      test(`${kind} gone at ${width}: Cancel and Save are equal, inside the card, no sideways scroll`, { tag: "@mobile" }, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        const server = await open(page, `${EDIT}/${kind}`);
        if (kind.startsWith("projects")) {
          await page.getByLabel("Title").fill("Typed while gone");
          server.elsewhere({ projects: [PROJECTS[1]] });
        } else {
          await page.getByLabel("Organisation").fill("Typed while gone");
          server.elsewhere({ experiences: [] });
        }
        await saveButton(page).click();
        await expect(page.getByTestId("gone-alert")).toBeVisible();
        expect(await noSideways(page)).toBe(true);
        const cancel = (await page.getByTestId("form-cancel").boundingBox())!;
        const save = (await page.getByTestId("form-save").boundingBox())!;
        const card = (await page.getByTestId("entry-form").boundingBox())!;
        console.log(`${kind} @${width}: cancel ${cancel.width.toFixed(1)}x${cancel.height.toFixed(1)} save ${save.width.toFixed(1)}x${save.height.toFixed(1)} card right ${(card.x + card.width).toFixed(1)} save right ${(save.x + save.width).toFixed(1)}`);
        expect(Math.abs(cancel.width - save.width)).toBeLessThan(1);
        expect(Math.abs(cancel.height - save.height)).toBeLessThan(1);
        expect(cancel.height).toBeGreaterThanOrEqual(40);
        expect(save.x + save.width).toBeLessThanOrEqual(card.x + card.width + 0.5);
        expect(cancel.x).toBeGreaterThanOrEqual(card.x - 0.5);
        if (width === 390) await page.screenshot({ path: `${QA}/fixed-${kind.split("/")[0]}-gone.png`, fullPage: true });
      });
    }
  }

  test("dialogs and alerts at 390 and 320 do not push the page sideways", { tag: "@mobile" }, async ({ page }) => {
    const server = await open(page, `${EDIT}/projects/11`);
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 800 });
      await page.getByTestId("remove-entry").click();
      await expect(page.getByTestId("remove-dialog")).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      await page.getByRole("button", { name: /^Keep/ }).click();
      await page.getByLabel("Title").fill(`Typed at ${width}`);
      await page.getByTestId("form-cancel").click();
      await expect(leaveDialog(page)).toBeVisible();
      expect(await noSideways(page)).toBe(true);
      const box = (await leaveDialog(page).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await leaveDialog(page).getByRole("button").first().click();
    }
    server.elsewhere({ projects: ten });
    await saveButton(page).click();
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect(page.getByTestId("limit-alert")).toBeVisible();
    expect(await noSideways(page)).toBe(true);
    await page.setViewportSize({ width: 320, height: 800 });
    expect(await noSideways(page)).toBe(true);
    await open(page, `${EDIT}/experience`);
    expect(await noSideways(page)).toBe(true);
  });
});

test.describe("QA follow-ups", () => {
  test("leaving during a save at 390 (browser Back): held without a question, goes on when stored", { tag: "@mobile" }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    const back = encodeURIComponent(PROFILE);
    const server = await open(page, `${EDIT}/projects?back=${back}`);
    await tiles(page).nth(0).getByRole("link").click();
    await page.getByLabel("Title").fill("Saved while leaving");
    const release = hold(page, /\/api\/student\/profile\/projects\/11$/);
    await saveButton(page).click();
    await page.goBack();
    await expect(leaveDialog(page)).toBeHidden();
    await expect(page).toHaveURL(end(`${EDIT}/projects/11?back=${back}`));
    release();
    await expect(page).toHaveURL(end(`${EDIT}/projects?back=${back}`));
    expect((server.current().projects as { title: string }[])[0].title).toBe("Saved while leaving");
  });

  test("an existing entry's back link names the list in every phase, with back kept", async ({ page }) => {
    const back = encodeURIComponent(PROFILE);
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await page.route(/\/api\/student\/profile$/, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ detail: { code: "server_error", message: "x" } }) }));
    await page.goto(`${EDIT}/projects/11?back=${back}`);
    const link = page.getByRole("link", { name: "Projects" }).first();
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", new RegExp(`/app/profile/edit/projects\\?back=${back}$`));
    await page.goto(`${EDIT}/experience/21?back=${back}`);
    await expect(page.getByRole("link", { name: "Work experience" }).first()).toHaveAttribute("href", new RegExp(`/app/profile/edit/experience\\?back=${back}$`));
  });

  test("a conflict on screen, then fresh data without the entry: the gone message replaces it, no Load latest, Save as new is a POST", async ({ page }) => {
    await page.clock.install({ time: new Date("2026-12-01T10:00:00Z") });
    const server = await open(page, `${EDIT}/projects/11`);
    await page.getByLabel("Title").fill("Typed");
    server.elsewhere({ city: "astana" });
    await saveButton(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await page.clock.fastForward(120_000);
    server.elsewhere({ projects: [PROJECTS[1]] });
    await page.evaluate(() => { window.dispatchEvent(new Event("offline")); window.dispatchEvent(new Event("online")); }); // a read of the profile
    await expect(page.getByTestId("gone-alert")).toBeVisible();
    await expect(page.getByTestId("conflict-alert")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Load latest version" })).toHaveCount(0);
    await page.getByRole("button", { name: "Save as new project" }).click();
    await expect.poll(() => server.writes.at(-1)).toMatchObject({ method: "POST", target: "projects" });
  });
});
