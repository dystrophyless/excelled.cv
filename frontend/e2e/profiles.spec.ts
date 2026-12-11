import { expect, test, type Page } from "@playwright/test";
import { mockSkills as mockStudentSkills } from "./support/skills-api";
import { expectNoA11yViolations } from "./support/a11y";
import { mockCv } from "./support/cv-api";
import { mockSignIn, mockSignOut, signedInAs, signedOut } from "./support/auth-api";
import {
  companyServer, mockCompanyCreate, mockProfileCatalog, mockStudentCreate, mockStudentProfile, mockVisibility, newEmployer, newStudent,
  studentProfileFixture, studentServer, type Sink,
} from "./support/profiles-api";
import { mockOpportunities } from "./support/opportunities-api";
import { MADE_AT, analysisFixture, analysisServer, mockAnalysis } from "./support/profile-analysis-api";
import { mockCatalog, mockCompanyProfile, mockSkills } from "./support/vacancies-api";

/*
 * Feature 003-profiles — US1 block: S1 (student onboarding, 5 steps), S2 (My profile) and the account menu.
 * The API is mocked with page.route (support/profiles-api.ts); contract: specs/003-profiles/contracts/profiles-api.md.
 */

const EMAIL = "maya@sdu.edu.kz";

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

/* ── onboarding helpers ──────────────────────────────────────────────────── */

const step = (page: Page) => page.getByTestId("student-onboarding-step");
const h1 = (page: Page) => page.getByRole("heading", { level: 1 });
const cont = (page: Page) => page.getByRole("button", { name: "Continue", exact: true });
const save = (page: Page) => page.getByRole("button", { name: "Save", exact: true });

async function expectStep(page: Page, label: string) {
  await expect(step(page)).toHaveAttribute("data-step", label);
}

/** A new student (no profile) with the catalog, on /onboarding (or `path`, which the guard sends there). */
async function startOnboarding(page: Page, path = "/onboarding") {
  const api = await newStudent(page, { email: EMAIL });
  await mockProfileCatalog.ok(page);
  await page.goto(path);
  await expectStep(page, "Name");
  return api;
}

/** After Continue the page moves focus to the heading on the next tick; typing into a combobox before that closes its list. */
const headingFocused = (page: Page) => expect(h1(page)).toBeFocused();

async function pickOption(page: Page, combobox: string, typed: string, option: RegExp) {
  await page.getByRole("combobox", { name: combobox }).fill(typed);
  await page.getByRole("option", { name: option }).first().click();
}

async function fillName(page: Page) {
  await page.getByLabel("Full name").fill("Maya Akhmetova");
  await cont(page).click();
  await expectStep(page, "University");
}

async function fillUniversity(page: Page) {
  await headingFocused(page);
  await pickOption(page, "University", "Satbayev", /^Satbayev University/);
  await page.getByRole("radio", { name: "Bachelor's" }).check();
  await cont(page).click();
  await expectStep(page, "Major");
}

async function fillMajor(page: Page) {
  await headingFocused(page);
  await pickOption(page, "Major", "Computer Sci", /^Computer Science$/);
  await page.getByRole("radio", { name: "3rd year" }).check();
  await cont(page).click();
  await expectStep(page, "Looking for");
}

/** 014: the fields are a Combobox "Pick up to 3 fields" (chips + a list with headings), not cards. Type to find, click the option. */
const fieldsBox = (page: Page) => page.getByRole("combobox", { name: "Pick up to 3 fields" });
async function pickField(page: Page, typed: string, option: RegExp) {
  await fieldsBox(page).fill(typed);
  await page.getByRole("option", { name: option }).first().click();
}

async function fillLookingFor(page: Page) {
  await page.getByRole("checkbox", { name: "Internship" }).check();
  await page.getByRole("radio", { name: "I know which field" }).check();
  await pickField(page, "Back", /^Backend/);
  await pickField(page, "Data Eng", /^Data Engineering/);
  await cont(page).click();
  await expectStep(page, "About");
}

/* ── US1 ─────────────────────────────────────────────────────────────────── */

test.describe("US1 student profile", () => {
  test("US5QATest 1: all 5 steps → Save → My profile shows the data (axe on every step)", async ({ page }) => {
    const { posted } = await startOnboarding(page);
    await expect(h1(page)).toHaveText("Welcome to Novio. What's your name?");
    await expectNoA11yViolations(page);
    await fillName(page);
    // a step change moves focus to the new h1
    await expect(h1(page)).toBeFocused();
    await expect(page.getByText("Nice to meet you, Maya.", { exact: false })).toBeVisible();
    await expectNoA11yViolations(page);
    await fillUniversity(page);
    await expectNoA11yViolations(page);
    await fillMajor(page);
    await expectNoA11yViolations(page);
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("radio", { name: "I know which field" }).check();
    await expect(page.getByTestId("field-choices")).toBeVisible();
    await expectNoA11yViolations(page);
    await pickField(page, "Back", /^Backend/);
    await pickField(page, "Data Eng", /^Data Engineering/);
    await cont(page).click();
    await expectStep(page, "About");
    await page.getByRole("radio", { name: "Almaty" }).check();
    await expectNoA11yViolations(page);
    await save(page).click();

    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
    await expect(page.getByTestId("toast").filter({ hasText: "Profile saved" })).toBeVisible();
    const identity = page.getByTestId("profile-identity");
    await expect(identity).toContainText("Maya Akhmetova");
    await expect(identity).toContainText("Computer Science · Bachelor's, 3rd year");
    await expect(identity).toContainText("Almaty");
    await expect(page.getByTestId("profile-looking-for")).toContainText("Backend, Data Engineering");
    await expect(page.getByTestId("profile-looking-for")).toContainText("Internship");
    await expect(page.getByTestId("profile-education")).toContainText("Satbayev University");
    await expectNoA11yViolations(page);

    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({
      full_name: "Maya Akhmetova", university: "Satbayev University", degree: "bachelor", major: "Computer Science",
      study_year: 3, graduated: false, gpa: null, looking_for_fields: ["backend", "data_engineering"],
      position_types: ["internship"], city: "almaty", about: null, projects: [], languages: [],
      visibility_line_shown: true,
    });
  });

  test("US5QATest 2: Continue with empty or invalid answers shows the field messages; nothing is POSTed", async ({ page }) => {
    const { posted } = await startOnboarding(page);

    // step 1: empty, then one character
    await cont(page).click();
    await expect(page.getByText("Enter your full name")).toBeVisible();
    await expect(page.getByLabel("Full name")).toBeFocused();
    await page.getByLabel("Full name").fill("A");
    await cont(page).click();
    await expect(page.getByText("Enter at least 2 characters")).toBeVisible();
    await expectStep(page, "Name");
    await page.getByLabel("Full name").fill("Maya Akhmetova");
    await cont(page).click();
    await expectStep(page, "University");

    // step 2: nothing → both messages + summary; then a 1-character university
    await cont(page).click();
    await expect(page.getByText("Choose or enter your university")).toBeVisible();
    await expect(page.getByText("Choose your degree")).toBeVisible();
    await expect(page.getByTestId("error-summary")).toContainText("Fix 2 fields to continue");
    await expect(page.getByTestId("error-summary")).toContainText("University · Degree");
    await expect(page.getByRole("combobox", { name: "University" })).toBeFocused();
    await expectNoA11yViolations(page);
    await page.getByRole("combobox", { name: "University" }).fill("A");
    await page.getByRole("radio", { name: "Bachelor's" }).check();
    await cont(page).click();
    await expect(page.getByText("Enter at least 2 characters")).toBeVisible();
    await expectStep(page, "University");
    await pickOption(page, "University", "Satbayev", /^Satbayev University/);
    await cont(page).click();
    await expectStep(page, "Major");

    // step 3: a major but no year of study
    await headingFocused(page);
    await pickOption(page, "Major", "Computer Sci", /^Computer Science$/);
    await cont(page).click();
    await expect(page.getByText("Choose your year of study")).toBeVisible();
    await expectStep(page, "Major");
    await page.getByRole("radio", { name: "3rd year" }).check();
    await cont(page).click();
    await expectStep(page, "Looking for");

    // step 4: nothing → both messages, focus on the first answer; "I know" without a field → the list's message
    await cont(page).click();
    await expect(page.getByText("Choose at least one position type")).toBeVisible();
    await expect(page.getByText("Choose one: I know which field, or I'm not sure yet")).toBeVisible();
    await expect(page.getByTestId("error-summary")).toContainText("Fix 2 fields to continue");
    await expect(page.getByRole("checkbox", { name: "Internship" })).toBeFocused();
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("radio", { name: "I know which field" }).check();
    await cont(page).click();
    await expect(page.getByText("Pick at least one field, or choose I'm not sure yet")).toBeVisible();
    await expect(fieldsBox(page)).toBeFocused();
    await expectStep(page, "Looking for");
    await expectNoA11yViolations(page);

    // Back never validates and keeps the answers
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expectStep(page, "Major");
    await expect(page.getByRole("radio", { name: "3rd year" })).toBeChecked();

    expect(posted).toHaveLength(0);
  });

  test("/onboarding with a profile goes to /app/profile", async ({ page }) => {
    await signedInAs(page, "student");
    await mockStudentProfile.ok(page);
    await mockProfileCatalog.ok(page);
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByRole("heading", { level: 1, name: "My profile" })).toBeVisible();
  });

  test("a refused Continue focuses the empty University without opening its list; Continue stays in view at 390", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startOnboarding(page);
    await fillName(page);
    await cont(page).click();
    await expect(page.getByText("Choose or enter your university")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "University" })).toBeFocused();
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(cont(page)).toBeInViewport();
    // a press on the field (or typing) still opens it
    await page.getByRole("combobox", { name: "University" }).click();
    await expect(page.getByRole("listbox")).toBeVisible();
  });

  test("an employer opening /onboarding goes to the company pages", async ({ page }) => {
    await signedInAs(page, "employer");
    await mockCompanyProfile.ok(page);
    await page.goto("/onboarding");
    await expect(page).toHaveURL(/\/company(\/vacancies)?$/);
  });

  test("Tab picks the highlighted university after typing", async ({ page }) => {
    await startOnboarding(page);
    await fillName(page);
    const university = page.getByRole("combobox", { name: "University" });
    await university.pressSequentially("Kazakh-Brit");
    await expect(page.getByRole("option", { name: /^Kazakh-British Technical University/ })).toBeVisible();
    await university.press("Tab");
    await expect(university).toHaveValue("Kazakh-British Technical University");
    // a listed university shows its city in the hint
    await expect(step(page)).toContainText("Almaty");
  });

  test("\"I'm not sure yet\" hides the fields, keeps them in memory and sends looking_for_fields: []", async ({ page }) => {
    const { posted } = await startOnboarding(page);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("radio", { name: "I know which field" }).check();
    await pickField(page, "Back", /^Backend/);
    await page.getByRole("radio", { name: "I'm not sure yet" }).check();
    await expect(page.getByTestId("field-choices")).toHaveCount(0);
    // switching back shows the ticked field again
    await page.getByRole("radio", { name: "I know which field" }).check();
    await expect(page.getByTestId("field-choices")).toContainText("Backend");
    await page.getByRole("radio", { name: "I'm not sure yet" }).check();
    await cont(page).click();
    await expectStep(page, "About");
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByTestId("profile-looking-for")).toContainText("Open to any field");
    await expect(page.getByTestId("profile-looking-for")).toContainText("Still exploring · Internship");
    expect(posted[0]).toMatchObject({ looking_for_fields: [], position_types: ["internship"], city: null });
  });

  test("014: three fields across IT and non-IT sections; at 3 the list closes and the input is read-only, a removed chip frees a slot", async ({ page }) => {
    const { posted } = await startOnboarding(page);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await expect(page.getByText("Pick up to 3 of 25 fields, each explained")).toBeVisible();
    await page.getByRole("radio", { name: "I know which field" }).check();
    const box = fieldsBox(page);
    await expect(box).toHaveAttribute("placeholder", "Type or choose a field");
    await expect(page.getByText("0 of 3 chosen")).toBeVisible();
    // the list opens on a press and has both headings, from the real catalog's `group`
    await box.click();
    await expect(page.getByText("IT fields", { exact: true })).toBeVisible();
    await expect(page.getByText("Non-IT fields", { exact: true })).toBeVisible();
    await expectNoA11yViolations(page);
    await box.fill("fin");
    await expect(page.getByRole("option").first()).toContainText("Finance and Accounting");
    await page.getByRole("option", { name: /^Finance and Accounting/ }).click();
    await pickField(page, "Law", /^Law/);
    await pickField(page, "Back", /^Backend/);
    await expect(page.getByText("3 of 3 chosen")).toBeVisible();
    // the approved Combobox at its limit: the list is closed and the input is read-only
    await expect(page.getByRole("option")).toHaveCount(0);
    await expect(box).toHaveAttribute("readonly", "");
    // removing a chip makes picking possible again
    await page.getByRole("button", { name: "Remove Law" }).click();
    await expect(box).not.toHaveAttribute("readonly", "");
    await expect(page.getByText("2 of 3 chosen")).toBeVisible();
    await pickField(page, "Trans", /^Translation and Languages/);
    await expect(page.getByText("3 of 3 chosen")).toBeVisible();
    await cont(page).click();
    await expectStep(page, "About");
    await page.getByRole("radio", { name: "Almaty" }).check();
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(posted[0]).toMatchObject({ looking_for_fields: ["finance", "backend", "translation"] });
    await expect(page.getByTestId("profile-looking-for")).toContainText("Finance and Accounting, Backend, Translation and Languages");
  });

  test("save error: the alert shows, the answers stay, Save again works", async ({ page }) => {
    const { posted } = await startOnboarding(page);
    const failed: Sink = [];
    await mockStudentCreate.serverError(page, failed, 1);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await fillLookingFor(page);
    await page.getByRole("radio", { name: "Almaty" }).check();
    await save(page).click();
    await expect(page.getByTestId("save-error")).toContainText("Couldn't save your profile");
    await expect(page.getByTestId("save-error")).toContainText("Nothing you typed is lost.");
    await expectStep(page, "About");
    await expect(page.getByRole("radio", { name: "Almaty" })).toBeChecked();
    await expectNoA11yViolations(page);
    expect(failed).toHaveLength(1);
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(posted).toHaveLength(1);
  });

  test("a 422 from the API jumps back to the step of the refused field", async ({ page }) => {
    await startOnboarding(page);
    await mockStudentCreate.validation(page, ["body", "study_year"]);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await fillLookingFor(page);
    await save(page).click();
    await expectStep(page, "Major");
    await expect(page.getByText("Choose a year from 1 to 4, or Graduated")).toBeVisible();
  });

  test("409 profile_exists goes to My profile", async ({ page }) => {
    await startOnboarding(page);
    await mockStudentCreate.exists(page);
    await mockStudentProfile.ok(page);
    // the profile was made in another tab: from now on the server says so
    await signedInAs(page, "student", EMAIL);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await fillLookingFor(page);
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("catalog error: the form offers Try again, which loads it", async ({ page }) => {
    await newStudent(page);
    await mockProfileCatalog.ok(page);
    await mockProfileCatalog.network(page, 2); // the query retries once by itself
    await page.goto("/onboarding");
    await expect(page.getByText("Couldn't load the form")).toBeVisible();
    await expect(cont(page)).toBeDisabled();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Full name")).toBeVisible();
  });

  test("Log out from onboarding goes to /sign-in", async ({ page }) => {
    await startOnboarding(page);
    await mockSignOut.ok(page);
    await signedOut(page);
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/sign-in$/);
  });

  test("390 px: no step scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startOnboarding(page);
    await expectNoHorizontalScroll(page);
    await fillName(page);
    await expectNoHorizontalScroll(page);
    await fillUniversity(page);
    await expectNoHorizontalScroll(page);
    await fillMajor(page);
    await page.getByRole("radio", { name: "I know which field" }).check();
    await expectNoHorizontalScroll(page);
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await pickField(page, "Back", /^Backend/);
    await cont(page).click();
    await expectStep(page, "About");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByTestId("student-profile")).toBeVisible();
    await expectNoHorizontalScroll(page);
  });
});

/* ── S2 My profile ───────────────────────────────────────────────────────── */

const FULL = studentProfileFixture({
  university: "Suleyman Demirel University", gpa: "3.45", looking_for_fields: ["backend", "data_engineering"],
  position_types: ["internship", "part_time"], city: "almaty", about: "Third-year CS student who likes building APIs.",
  contacts: { phone: "+7 701 123 45 67", whatsapp: null, telegram: "maya_akh", linkedin_url: null, github_url: "https://github.com/maya-akh", website_url: null },
  projects: [{ title: "Campus timetable bot", description: "Telegram bot for timetables.", url: "https://github.com/maya-akh/bot" }],
  languages: [{ language: "Kazakh", level: "native" }, { language: "English", level: "intermediate" }],
  version: 2, updated_at: "2026-11-20T08:15:00Z",
});

test.describe("S2 My profile", () => {
  test.beforeEach(async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockCv.none(page); // 006-cv: My profile also asks for the CV
  });

  test("default: every section, Looking for above About, no completeness block", async ({ page }) => {
    await mockStudentProfile.ok(page, FULL);
    await page.goto("/app/profile");
    const card = page.getByTestId("student-profile");
    await expect(card).toContainText("Computer Science · Bachelor's, 3rd year");
    await expect(page.getByTestId("profile-gpa")).toHaveText("GPA 3.45");
    await expect(page.getByTestId("profile-looking-for")).toContainText("Internship or part-time");
    await expect(page.getByTestId("profile-about")).toBeVisible();
    await expect(page.getByTestId("profile-projects")).toContainText("Campus timetable bot");
    await expect(page.getByTestId("profile-languages")).toContainText("Intermediate");
    await expect(page.getByRole("link", { name: /GitHub/ })).toHaveAttribute("href", "https://github.com/maya-akh");
    await expect(page.getByTestId("contact-telegram")).toHaveAttribute("href", "https://t.me/maya_akh");
    await expect(page.getByTestId("profile-completeness")).toHaveCount(0);
    await expect(page.getByTestId("owner-panel")).toContainText("Profile updated 20 Nov 2026");
    // round 16: Looking for sits above About
    const lookingForY = (await page.getByTestId("profile-looking-for").boundingBox())!.y;
    const aboutY = (await page.getByTestId("profile-about").boundingBox())!.y;
    expect(lookingForY).toBeLessThan(aboutY);
    await expectNoA11yViolations(page);
  });

  test("minimal: About prompt and Add buttons lead to the edit sections", async ({ page }) => {
    await mockStudentProfile.ok(page, studentProfileFixture({ looking_for_fields: [] }));
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-looking-for")).toContainText("Open to any field");
    await expect(page.getByTestId("profile-about-empty")).toBeVisible();
    await expect(page.getByTestId("profile-completeness")).toContainText("0 of 6 added");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Add city" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit#city$/);
    await page.goBack();
    await page.getByRole("button", { name: "Write about yourself" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit#about$/);
  });

  test("Edit profile opens the edit page", async ({ page }) => {
    await mockStudentProfile.ok(page);
    await page.goto("/app/profile");
    await page.getByRole("button", { name: "Edit profile" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit$/);
  });

  test("loading shows the skeleton with Edit disabled", async ({ page }) => {
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await mockStudentSkills.none(page); // 007: My profile also asks for the skills
    await mockAnalysis.none(page); // 008: and for the profile analysis (the entry's target)
    await page.route("**/api/student/profile", async (r) => {
      await held;
      await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(studentProfileFixture()) });
    });
    await page.goto("/app/profile");
    await expect(page.getByTestId("student-profile")).toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("button", { name: "Edit profile" })).toBeDisabled();
    await expectNoA11yViolations(page);
    release();
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
  });

  test("error: Try again reloads the profile", async ({ page }) => {
    await mockStudentProfile.ok(page);
    await mockStudentProfile.serverError(page, 2); // the query retries once by itself
    await page.goto("/app/profile");
    await expect(page.getByText("Couldn't load your profile")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
  });

  test("390 px: the profile does not scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockStudentProfile.ok(page, FULL);
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-contacts")).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── Short texts: line breaks, paragraphs, "- " lists, project rows (2026-12-01) ── */

const LONG_URL = "https://github.com/maya-akh/campus-timetable-bot/tree/main/docs/architecture/overview?ref=portfolio#deployment";
const ABOUT_TEXT = "First line.\nSecond line.\n\n\n\nWhat I want:\n- a backend internship\n- a team that reviews code\n\nClosing paragraph.";
const DESCRIPTION_TEXT = "Bot for timetables.\nFastAPI + PostgreSQL.\n\nBuilt:\n- a parser\n- daily digests";
const TEXTS = studentProfileFixture({
  university: "Suleyman Demirel University", about: ABOUT_TEXT,
  projects: [
    { title: "Campus timetable bot", description: DESCRIPTION_TEXT, url: LONG_URL },
    { title: "Description only", description: "Just a description.", url: null },
    { title: "Link only", description: null, url: "https://github.com/maya-akh/notes?tab=readme#top" },
    { title: "Title only", description: null, url: null },
  ],
});

test.describe("S2 short texts", () => {
  test.beforeEach(async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockCv.none(page);
  });

  test("About: a line break stays, a blank-line run is one paragraph, '- ' lines are a list", async ({ page }) => {
    await mockStudentProfile.ok(page, TEXTS);
    await page.goto("/app/profile");
    const about = page.getByTestId("profile-about");
    await expect(about.locator("p")).toHaveCount(3);
    await expect(about.locator("p").first().locator("br")).toHaveCount(1);
    await expect(about.getByRole("list").getByRole("listitem")).toHaveText(["a backend internship", "a team that reviews code"]);
    await expect(about.locator("p").nth(1)).toHaveText("What I want:");
    const p1 = (await about.locator("p").nth(0).boundingBox())!;
    const p2 = (await about.locator("p").nth(1).boundingBox())!;
    expect(Math.round(p2.y - (p1.y + p1.height))).toBe(12);
    await expectNoA11yViolations(page);
  });

  test("projects: native list, h3 titles, rhythm title 8, description 12, link, rows 24 apart", { tag: "@mobile" }, async ({ page, isMobile }) => {
    await mockStudentProfile.ok(page, TEXTS);
    await page.goto("/app/profile");
    const list = page.getByTestId("profile-projects");
    await expect(list.getByRole("heading", { level: 3 })).toHaveCount(4);
    const first = list.locator("> li").first();
    await expect(first.getByRole("heading", { level: 3, name: "Campus timetable bot" })).toBeVisible();
    await expect(first.getByRole("list").getByRole("listitem")).toHaveText(["a parser", "daily digests"]);
    // on phones the header row is the 40px tile (the title is centred on it); on desktop it is the title itself
    const bottomOf = async (li: typeof first) => {
      const box = (await (isMobile ? li.locator("span").first() : li.getByRole("heading", { level: 3 })).boundingBox())!;
      return box.y + box.height;
    };
    const titleBottom = await bottomOf(first);
    const text = (await first.locator("p").first().boundingBox())!;
    const link = (await first.getByRole("link").boundingBox())!;
    const lastBlock = (await first.locator("ul").last().boundingBox())!;
    expect(Math.round(text.y - titleBottom)).toBe(8);
    expect(Math.round(link.y - (lastBlock.y + lastBlock.height))).toBe(12);
    const second = (await list.locator("> li").nth(1).boundingBox())!;
    const firstBox = (await first.boundingBox())!;
    expect(Math.round(second.y - (firstBox.y + firstBox.height))).toBe(24);
    // link only: 8 below the title; description only and title only: no link; title only: no more than the tile
    const linkOnly = list.locator("> li").nth(2);
    const ll = (await linkOnly.getByRole("link").boundingBox())!;
    expect(Math.round(ll.y - (await bottomOf(linkOnly)))).toBe(8);
    await expect(list.locator("> li").nth(1).getByRole("link")).toHaveCount(0);
    await expect(list.locator("> li").nth(3).getByRole("link")).toHaveCount(0);
    expect((await list.locator("> li").nth(3).boundingBox())!.height).toBeLessThanOrEqual(40);
    await expectNoA11yViolations(page);
  });

  test("project link: label is host + path, href is untouched, name carries the project, focus is visible", async ({ page }) => {
    await mockStudentProfile.ok(page, TEXTS);
    await page.goto("/app/profile");
    const link = page.getByRole("link", { name: /Campus timetable bot/ });
    await expect(link).toHaveAttribute("href", LONG_URL);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toContainText("github.com/maya-akh/campus-timetable-bot/tree/main/docs/architecture/overview");
    await expect(link).not.toContainText("portfolio");
    await expect(link).not.toContainText("https://");
    await expect(link).toHaveAccessibleName(/github\.com\/maya-akh\/campus-timetable-bot.*Campus timetable bot.*opens in a new tab/);
    const notes = page.getByRole("link", { name: /Link only/ });
    await expect(notes).toHaveAttribute("href", "https://github.com/maya-akh/notes?tab=readme#top");
    await expect(notes).toContainText("github.com/maya-akh/notes");
    await expect(notes).not.toContainText("readme");
    await link.focus();
    await expect(link).toBeFocused();
    expect(await link.evaluate((el) => getComputedStyle(el).outlineStyle)).not.toBe("none");
  });

  test("390 px: description and link start at the content edge, the title stays by its tile, no sideways scroll", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mockStudentProfile.ok(page, TEXTS);
    await page.goto("/app/profile");
    const first = page.getByTestId("profile-projects").locator("> li").first();
    const row = (await first.boundingBox())!;
    const tile = (await first.locator("span").first().boundingBox())!;
    const title = (await first.getByRole("heading", { level: 3 }).boundingBox())!;
    const text = (await first.locator("p").first().boundingBox())!;
    const link = (await first.getByRole("link").boundingBox())!;
    expect(Math.round(tile.x)).toBe(Math.round(row.x));
    expect(title.x).toBeGreaterThan(tile.x + tile.width);
    expect(Math.abs(title.y - tile.y)).toBeLessThanOrEqual(20);
    expect(Math.round(text.x)).toBe(Math.round(row.x));
    expect(Math.round(link.x)).toBe(Math.round(row.x));
    expect(link.height).toBeGreaterThanOrEqual(40);
    expect(link.x + link.width).toBeLessThanOrEqual(row.x + row.width + 1);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("authored breaks survive Save and a reload, and the counters count to 2000 and 1500", async ({ page }) => {
    const server = await startEdit(page);
    await page.getByLabel(/^About me/).fill(ABOUT_TEXT);
    const description = page.getByTestId("project-row").first().getByLabel(/^What it does/);
    await expect(description).toHaveAttribute("rows", "4");
    await description.fill(DESCRIPTION_TEXT);
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts[0]).toMatchObject({ about: ABOUT_TEXT, projects: [{ description: DESCRIPTION_TEXT }] });
    await page.reload();
    await expect(page.getByTestId("profile-about").locator("p")).toHaveCount(3);
    await expect(page.getByTestId("profile-about").getByRole("listitem")).toHaveCount(2);
    await expect(page.getByTestId("profile-projects").locator("> li").filter({ hasText: "daily digests" })).toHaveCount(1);

    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await page.getByLabel(/^About me/).fill("a".repeat(2000));
    await expect(page.getByText("2000 of 2000 characters")).toBeVisible();
    await page.getByLabel(/^About me/).pressSequentially("b");
    await expect(page.getByLabel(/^About me/)).toHaveValue("a".repeat(2000));
    await page.getByTestId("project-row").first().getByLabel(/^What it does/).fill("c".repeat(1500));
    await expect(page.getByText("1500 of 1500 characters")).toBeVisible();
    await expectNoA11yViolations(page);
  });
});

/* ── US2 company profile ─────────────────────────────────────────────────── */

const companyStep = (page: Page) => page.getByTestId("company-onboarding-step");
async function expectCompanyStep(page: Page, label: string) {
  await expect(companyStep(page)).toHaveAttribute("data-step", label);
}

/** A new employer (no company profile) with the catalog, on `path` (the guard sends every company page to the step). */
async function startCompany(page: Page, path = "/company/onboarding") {
  const api = await newEmployer(page);
  await mockProfileCatalog.ok(page);
  await mockSkills.ok(page);
  await page.goto(path);
  await expectCompanyStep(page, "Name");
  return api;
}

/** Name · Industry · Size, then optional Details (website) → About. */
async function fillCompany(page: Page, { website = "kaspi.kz" } = {}) {
  await page.getByLabel("Company name").fill("Kaspi.kz");
  await cont(page).click();
  await expectCompanyStep(page, "Industry");
  await page.getByRole("radio", { name: "Finance & banking" }).check();
  await cont(page).click();
  await expectCompanyStep(page, "Size");
  await page.getByRole("radio", { name: "1000+ employees" }).check();
  await cont(page).click();
  await expectCompanyStep(page, "Details");
  await page.getByLabel(/Website/).fill(website);
  await page.getByTestId("city-choices").getByRole("radio", { name: "Almaty" }).check();
  await cont(page).click();
  await expectCompanyStep(page, "About");
}

test.describe("US2 company profile", () => {
  test("US6QATest 1: the wizard → Save → vacancies list, the company name in the account menu (axe on every step)", async ({ page, isMobile }) => {
    const { posted } = await startCompany(page);
    await expect(h1(page)).toHaveText("Welcome to Novio. What's your company called?");
    await expectNoA11yViolations(page);
    await page.getByLabel("Company name").fill("Kaspi.kz");
    await cont(page).click();
    await expectCompanyStep(page, "Industry");
    await expect(h1(page)).toBeFocused();
    await expect(page.getByText("Thanks, Kaspi.kz. Pick the closest one.")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("radio", { name: "Finance & banking" }).check();
    await cont(page).click();
    await expectCompanyStep(page, "Size");
    await expectNoA11yViolations(page);
    await page.getByRole("radio", { name: "1000+ employees" }).check();
    await cont(page).click();
    await expectCompanyStep(page, "Details");
    await expectNoA11yViolations(page);
    await page.getByLabel(/Website/).fill("kaspi.kz");
    await page.getByTestId("city-choices").getByRole("radio", { name: "Almaty" }).check();
    await cont(page).click();
    await expectCompanyStep(page, "About");
    await page.getByTestId("description-starters").getByRole("button").first().click();
    await expect(page.getByLabel(/Description/)).toHaveValue(/^We build /);
    await expectNoA11yViolations(page);
    await save(page).click();

    await expect(page).toHaveURL(/\/company\/vacancies$/);
    await expect(page.getByTestId("toast").filter({ hasText: "Company profile saved" })).toBeVisible();
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ name: "Kaspi.kz", industry: "finance", size: "1000_plus", website: "kaspi.kz", city: "almaty" });
    expect(String(posted[0].description)).toMatch(/^We build/);
    if (!isMobile) {
      await page.getByTestId("account-menu").click();
      await expect(page.locator(".ui-pm__name")).toHaveText("Kaspi.kz");
    }
    // the completed company profile can be viewed (S5)
    await page.goto("/company/profile");
    await expect(page.getByLabel("Company name")).toHaveValue("Kaspi.kz");
    await expect(page.getByRole("combobox", { name: /^Industry/ })).toContainText("Finance & banking");
    await expect(page.getByRole("combobox", { name: /^Company size/ })).toContainText("1000+ employees");
    await expect(page.getByLabel(/Website/)).toHaveValue("https://kaspi.kz");
    await expect(page.getByLabel(/Description/)).toHaveValue(/^We build/);
  });

  test("US6QATest 2: empty required answers and a bad website are refused on their step; nothing is POSTed", async ({ page }) => {
    const { posted } = await startCompany(page);
    await cont(page).click();
    await expect(page.getByText("Enter the company name")).toBeVisible();
    await expect(page.getByLabel("Company name")).toBeFocused();
    await page.getByLabel("Company name").fill("K");
    await cont(page).click();
    await expect(page.getByText("Enter at least 2 characters")).toBeVisible();
    await page.getByLabel("Company name").fill("Kaspi.kz");
    await cont(page).click();
    await expectCompanyStep(page, "Industry");
    await cont(page).click();
    await expect(page.getByText("Choose an industry")).toBeVisible();
    await expect(page.getByRole("radio", { name: "IT & software" })).toBeFocused();
    await expectNoA11yViolations(page);
    await page.getByRole("radio", { name: "Finance & banking" }).check();
    await cont(page).click();
    await cont(page).click();
    await expect(page.getByText("Choose the company size")).toBeVisible();
    await expectCompanyStep(page, "Size");
    await page.getByRole("radio", { name: "1000+ employees" }).check();
    await cont(page).click();
    await page.getByLabel(/Website/).fill("kaspi kz");
    await cont(page).click();
    await expect(page.getByText("Enter a website like kaspi.kz or https://kaspi.kz")).toBeVisible();
    await expect(page.getByLabel(/Website/)).toBeFocused();
    await expectCompanyStep(page, "Details");
    await expectNoA11yViolations(page);
    expect(posted).toHaveLength(0);
  });

  test("US6QATest 3: an employer without a profile opening /company/vacancies/new is sent to the company step and back; the preview shows the name", async ({ page }) => {
    const { posted } = await startCompany(page, "/company/vacancies/new");
    await expect(page).toHaveURL(/\/company\/onboarding\?next=%2Fcompany%2Fvacancies%2Fnew$/);
    await fillCompany(page);
    await save(page).click();
    await expect(page).toHaveURL(/\/company\/vacancies\/new$/);
    expect(posted).toHaveLength(1);
    // the wizard preview reads the company profile (T028)
    await page.getByLabel("Title").fill("Backend Intern (Python)");
    await cont(page).click();
    await cont(page).click();
    await cont(page).click();
    await expect(page.getByTestId("vacancy-preview")).toContainText("Kaspi.kz");
  });

  test("a 403 company_profile_required from the vacancies API also sends the employer to the company step", async ({ page }) => {
    // the cached account still says it has a profile (e.g. an old session); the API knows better
    await signedInAs(page, "employer", "hr@kaspi.kz");
    await mockCompanyProfile.ok(page);
    await mockProfileCatalog.ok(page);
    await page.route(/\/api\/company\/vacancies(\?.*)?$/, (r) =>
      r.fulfill({ status: 403, contentType: "application/json", body: JSON.stringify({ detail: { code: "company_profile_required", message: "mock" } }) }));
    await page.goto("/company/vacancies");
    await expect(page).toHaveURL(/\/company\/onboarding\?next=%2Fcompany%2Fvacancies$/);
    await expectCompanyStep(page, "Name");
  });

  test("a company profile already there: /company/onboarding goes to the profile page; a student goes home", async ({ page }) => {
    await signedInAs(page, "employer");
    await mockCompanyProfile.ok(page);
    await page.goto("/company/onboarding");
    await expect(page).toHaveURL(/\/company\/profile$/);
    await signedInAs(page, "student");
    await mockStudentProfile.ok(page);
    await mockOpportunities.empty(page);
    await page.goto("/company/onboarding");
    await expect(page).toHaveURL(/\/app\/opportunities$/);
  });

  test("save error: the alert shows, the answers stay, Save again works", async ({ page }) => {
    const { posted } = await startCompany(page);
    await mockCompanyCreate.serverError(page, [], 1);
    await fillCompany(page);
    await save(page).click();
    await expect(page.getByTestId("save-error")).toContainText("Couldn't save your company profile");
    await expectCompanyStep(page, "About");
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page.getByLabel(/Website/)).toHaveValue("kaspi.kz");
    await cont(page).click();
    await save(page).click();
    await expect(page).toHaveURL(/\/company\/vacancies$/);
    expect(posted).toHaveLength(1);
  });

  test("catalog error: Try again loads the form", async ({ page }) => {
    await newEmployer(page);
    await mockProfileCatalog.ok(page);
    await mockProfileCatalog.network(page, 2);
    await page.goto("/company/onboarding");
    await expect(page.getByText("Couldn't load the form")).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Company name")).toBeVisible();
  });

  test("the vacancy wizard waits for the company profile and retries it with the catalog", async ({ page }) => {
    await signedInAs(page, "employer");
    await mockCatalog.ok(page);
    await mockSkills.ok(page);
    await mockCompanyProfile.ok(page);
    await page.route("**/api/company/profile", (r) => r.fulfill({ status: 500, contentType: "application/json", body: "{}" }), { times: 2 });
    await page.goto("/company/vacancies/new");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Title")).toBeVisible();
  });

  test("390 px: no company step scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startCompany(page);
    await expectNoHorizontalScroll(page);
    await page.getByLabel("Company name").fill("Kaspi.kz");
    await cont(page).click();
    await expectCompanyStep(page, "Industry");
    await expectNoHorizontalScroll(page);
    await page.getByRole("radio", { name: "Finance & banking" }).check();
    await cont(page).click();
    await expectNoHorizontalScroll(page);
    await page.getByRole("radio", { name: "1000+ employees" }).check();
    await cont(page).click();
    await expectNoHorizontalScroll(page);
    await cont(page).click();
    await expectCompanyStep(page, "About");
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── US3 edit ────────────────────────────────────────────────────────────── */

const EDIT = "/app/profile/edit";
const bar = (page: Page) => page.getByTestId("unsaved-bar");
const barSave = (page: Page) => bar(page).getByRole("button", { name: "Save", exact: true });
const select = (page: Page, name: string) => page.getByRole("combobox", { name: new RegExp(`^${name}`) });

async function choose(page: Page, combobox: string, option: string | RegExp, within = page.locator("body")) {
  await within.getByRole("combobox", { name: new RegExp(`^${combobox}`) }).click();
  await page.getByRole("option", { name: option }).first().click();
}

/** A signed-in student with the full profile stored on a stateful mock server, on the edit page. */
async function startEdit(page: Page, path = EDIT) {
  await signedInAs(page, "student", EMAIL);
  await mockProfileCatalog.ok(page);
  const server = await studentServer(page, FULL);
  await page.goto(path);
  await expect(page.getByTestId("student-profile-form")).toBeVisible();
  return server;
}

test.describe("US3 edit (student)", () => {
  test("US7QATest 1: the form is prefilled with the stored profile", async ({ page }) => {
    await startEdit(page);
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
    await expect(page.getByRole("combobox", { name: "University" })).toHaveValue("Suleyman Demirel University");
    await expect(page.getByRole("combobox", { name: "Major" })).toHaveValue("Computer Science");
    await expect(select(page, "Degree")).toContainText("Bachelor's");
    await expect(select(page, "Year of study")).toContainText("3rd year");
    await expect(page.getByLabel(/GPA/)).toHaveValue("3.45");
    await expect(page.getByRole("checkbox", { name: "Internship" })).toBeChecked();
    await expect(page.getByRole("checkbox", { name: "Part-time" })).toBeChecked();
    await expect(page.getByTestId("fields-input")).toContainText("Backend");
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await expect(page.getByTestId("language-row")).toHaveCount(2);
    await expect(page.getByLabel(/Telegram/)).toHaveValue("@maya_akh");
    await expect(bar(page)).toHaveCount(0);
    await expectNoA11yViolations(page);
  });

  test("US7QATest 2: change the year, add a project and a language → Save → the profile shows them after a reload", async ({ page }) => {
    const server = await startEdit(page);
    await choose(page, "Year of study", "4th year");
    await expect(bar(page)).toBeVisible();

    await page.getByRole("button", { name: "Add project" }).click();
    const project = page.getByTestId("project-row").nth(1);
    await expect(project.getByLabel("Title")).toBeFocused();
    await project.getByLabel("Title").fill("Almaty air quality dashboard");
    await project.getByLabel(/^Link/).fill("github.com/maya-akh/aqi");

    await page.getByRole("button", { name: "Add language" }).click();
    const language = page.getByTestId("language-row").nth(2);
    await expect(language.getByRole("combobox", { name: "Language 3" })).toBeFocused();
    await language.getByRole("combobox", { name: "Language 3" }).fill("Turk");
    await page.getByRole("option", { name: /^Turkish/ }).click();
    await choose(page, "Level", "Basic", language);
    await expectNoA11yViolations(page);

    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByTestId("toast").filter({ hasText: "Changes saved" })).toBeVisible();
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0]).toMatchObject({
      version: 2, study_year: 4, graduated: false,
      projects: [{ title: "Campus timetable bot" }, { title: "Almaty air quality dashboard", url: "https://github.com/maya-akh/aqi" }],
      languages: [{ language: "Kazakh" }, { language: "English" }, { language: "Turkish", level: "basic" }],
    });

    await page.reload();
    await expect(page.getByTestId("profile-identity")).toContainText("Computer Science · Bachelor's, 4th year");
    await expect(page.getByTestId("profile-projects")).toContainText("Almaty air quality dashboard");
    await expect(page.getByTestId("profile-languages")).toContainText("Turkish");
  });

  test("US7QATest 3: clearing the full name is refused on the field; the stored profile is unchanged", async ({ page }) => {
    const server = await startEdit(page);
    await page.getByLabel("Full name").fill("");
    await page.getByLabel(/GPA/).fill("4.5");
    await barSave(page).click();
    await expect(page.getByText("Enter your full name")).toBeVisible();
    await expect(page.getByText("Enter a GPA from 0.00 to 4.00, like 3.45")).toBeVisible();
    await expect(page.getByTestId("error-summary")).toContainText("Fix 2 fields to save");
    await expect(page.getByLabel("Full name")).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.puts).toHaveLength(0);
    expect(server.current().full_name).toBe("Maya Akhmetova");
    // Discard brings the stored values back
    await bar(page).getByRole("button", { name: "Discard" }).click();
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
    await expect(bar(page)).toHaveCount(0);
  });

  test("US7QATest 4: leaving with unsaved changes asks first (router blocker and beforeunload)", async ({ page }) => {
    await startEdit(page);
    await page.getByLabel("Full name").fill("Maya A.");
    await page.getByRole("link", { name: "Profile" }).click();
    const dialog = page.getByRole("dialog", { name: "Leave without saving?" });
    await expect(dialog).toBeVisible();
    await expectNoA11yViolations(page);
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/profile\/edit$/);
    await expect(page.getByLabel("Full name")).toHaveValue("Maya A.");

    // a reload / tab close asks the browser's question
    const asked = page.waitForEvent("dialog");
    await page.close({ runBeforeUnload: true });
    const beforeUnload = await asked;
    expect(beforeUnload.type()).toBe("beforeunload");
    await beforeUnload.dismiss();
  });

  test("US7QATest 4b: Leave without saving goes on and keeps the stored profile", async ({ page }) => {
    const server = await startEdit(page);
    await page.getByLabel("Full name").fill("Maya A.");
    await page.getByRole("link", { name: "Profile" }).click();
    await page.getByTestId("confirm-leave").click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    expect(server.puts).toHaveLength(0);
  });

  test("US7QATest 5: a save after another tab saved shows the conflict alert; Load latest loads the newer version", async ({ page }) => {
    const server = await startEdit(page);
    server.elsewhere({ study_year: 4 });
    await page.getByLabel("Full name").fill("Maya Akhmetova-Sultan");
    await barSave(page).click();
    const conflict = page.getByTestId("conflict-alert");
    await expect(conflict).toContainText("Your profile was changed elsewhere");
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova-Sultan");
    await expectNoA11yViolations(page);
    expect(server.current().full_name).toBe("Maya Akhmetova");
    await conflict.getByRole("button", { name: "Load latest version" }).click();
    await expect(page.getByTestId("toast").filter({ hasText: "Loaded the latest version" })).toBeVisible();
    await expect(select(page, "Year of study")).toContainText("4th year");
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
    await expect(bar(page)).toHaveCount(0);
  });

  test("conflict → Save again replaces the newer version with the edits (the 409's version is the base)", async ({ page }) => {
    const server = await startEdit(page);
    server.elsewhere({ study_year: 4 });
    await page.getByLabel("Full name").fill("Maya Akhmetova-Sultan");
    await barSave(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts.map((p) => p.version)).toEqual([2, 3]);
    expect(server.current()).toMatchObject({ full_name: "Maya Akhmetova-Sultan", version: 4 });
  });

  test("Add buttons on My profile open the section and focus its first field", async ({ page }) => {
    await startEdit(page, `${EDIT}#gpa`);
    await expect(page.getByLabel(/GPA/)).toBeFocused();
    await page.goto(`${EDIT}#contacts`);
    await expect(page.getByLabel(/^Phone/)).toBeFocused();
    await page.goto(`${EDIT}#city`);
    await expect(select(page, "City")).toBeFocused();
  });

  test("removing a row hands focus to Add; Discard brings it back", async ({ page }) => {
    await startEdit(page);
    await page.getByRole("button", { name: "Remove project 1" }).click();
    await expect(page.getByTestId("project-row")).toHaveCount(0);
    await expect(page.getByText("No projects yet.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Add project" })).toBeFocused();
    await page.getByRole("button", { name: "Remove language 1" }).click();
    await expect(page.getByTestId("language-row")).toHaveCount(1);
    await expect(page.getByRole("button", { name: "Add language" })).toBeFocused();
    await bar(page).getByRole("button", { name: "Discard" }).click();
    await expect(page.getByTestId("project-row")).toHaveCount(1);
    await expect(page.getByTestId("language-row")).toHaveCount(2);
  });

  test("a 422 row error from the API shows on the row", async ({ page }) => {
    const server = await startEdit(page);
    server.failNext("validation", ["body", "projects", 0, "url"]);
    await page.getByTestId("project-row").first().getByLabel(/^Link/).fill("github.com/maya-akh/bot2");
    await barSave(page).click();
    await expect(page.getByTestId("project-row").first().getByText("Enter a link like github.com/you/project")).toBeVisible();
    await expect(page).toHaveURL(/\/app\/profile\/edit$/);
  });

  test("save error: the alert shows and the edits stay", async ({ page }) => {
    const server = await startEdit(page);
    server.failNext("server");
    await page.getByLabel("Full name").fill("Maya A.");
    await barSave(page).click();
    await expect(page.getByTestId("save-error")).toContainText("Couldn't save your profile");
    await expect(page.getByLabel("Full name")).toHaveValue("Maya A.");
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
  });

  test("\"I'm not sure yet\" keeps the fields in memory; saving it sends looking_for_fields: []", async ({ page }) => {
    const server = await startEdit(page);
    const unsure = page.getByRole("checkbox", { name: "I'm not sure yet" });
    await unsure.check();
    await expect(page.getByRole("combobox", { name: /^Fields of work/ })).toBeDisabled();
    await unsure.uncheck();
    await expect(page.getByTestId("fields-input")).toContainText("Backend");
    await expect(page.getByTestId("fields-input")).toContainText("Data Engineering");
    await unsure.check();
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts[0]).toMatchObject({ looking_for_fields: [] });
  });

  test("the fields Combobox keeps focus when the 3rd field is picked", async ({ page }) => {
    await startEdit(page);
    const fields = page.getByRole("combobox", { name: /^Fields of work/ });
    await fields.click();
    await fields.fill("Dev");
    await page.getByRole("option", { name: /^DevOps/ }).click();
    await expect(page.getByTestId("fields-input")).toContainText("DevOps");
    await expect(fields).toBeFocused();
  });

  test("014: the Looking for section replaces Law with Marketing and saves it", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    const server = await studentServer(page, { ...FULL, looking_for_fields: ["finance", "law", "backend"] });
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    const fields = page.getByTestId("fields-input");
    await expect(fields).toContainText("Finance and Accounting");
    await expect(fields).toContainText("Law");
    await page.getByRole("button", { name: "Remove Law" }).click();
    const box = page.getByRole("combobox", { name: /^Fields of work/ });
    await box.fill("Market");
    await page.getByRole("option", { name: /^Marketing/ }).click();
    await expect(fields).toContainText("Marketing");
    await expect(fields).not.toContainText("Law");
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts[0]).toMatchObject({ looking_for_fields: ["finance", "backend", "marketing"] });
    await expect(page.getByTestId("profile-looking-for")).toContainText("Finance and Accounting, Backend, Marketing");
  });

  test("load error: Try again loads the form", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page, FULL);
    await mockStudentProfile.serverError(page, 2);
    await page.goto(EDIT);
    await expect(page.getByText("Couldn't load your profile")).toBeVisible();
    await expectNoA11yViolations(page);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
  });

  test("390 px: the edit form does not scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startEdit(page);
    await page.getByLabel("Full name").fill("Maya A.");
    await expect(bar(page)).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

const COMPANY_STORED = {
  name: "Kaspi.kz", industry: "finance", size: "1000_plus", website: "https://kaspi.kz", city: "almaty",
  description: "Payments, marketplace and banking in one app.", version: 4,
  created_at: "2026-11-01T10:00:00Z", updated_at: "2026-11-18T10:00:00Z",
};

async function startCompanyEdit(page: Page) {
  await signedInAs(page, "employer", "hr@kaspi.kz");
  await mockProfileCatalog.ok(page);
  await mockSkills.ok(page);
  const server = await companyServer(page, COMPANY_STORED);
  await page.goto("/company/profile");
  await expect(page.getByTestId("company-profile-form")).toBeVisible();
  return server;
}

test.describe("US3 edit (company)", () => {
  test("rename → Save stays on the page with the rename toast; the vacancy wizard preview shows the new name", async ({ page }) => {
    const server = await startCompanyEdit(page);
    await expect(page.getByText("Updated 18 Nov 2026")).toBeVisible();
    await expect(page.getByLabel("Company name")).toHaveValue("Kaspi.kz");
    await expect(select(page, "Industry")).toContainText("Finance & banking");
    await expectNoA11yViolations(page);
    await page.getByLabel("Company name").fill("Kaspi Bank");
    await barSave(page).click();
    const toastEl = page.getByTestId("toast").filter({ hasText: "Changes saved" });
    await expect(toastEl).toContainText("Your vacancies now show “Kaspi Bank”.");
    await expect(page).toHaveURL(/\/company\/profile$/);
    await expect(bar(page)).toHaveCount(0);
    await expect(page.getByText("Updated 23 Nov 2026")).toBeVisible();
    expect(server.puts[0]).toMatchObject({ name: "Kaspi Bank", version: 4 });

    await page.goto("/company/vacancies/new");
    await page.getByLabel("Title").fill("Backend Intern (Python)");
    await cont(page).click();
    await cont(page).click();
    await cont(page).click();
    await expect(page.getByTestId("vacancy-preview")).toContainText("Kaspi Bank");
  });

  test("an empty name and a bad website are refused; nothing is saved", async ({ page }) => {
    const server = await startCompanyEdit(page);
    await page.getByLabel("Company name").fill("");
    await page.getByLabel(/Website/).fill("kaspi kz");
    await barSave(page).click();
    await expect(page.getByText("Enter the company name")).toBeVisible();
    await expect(page.getByText("Enter a website like kaspi.kz or https://kaspi.kz")).toBeVisible();
    await expect(page.getByTestId("error-summary")).toContainText("Fix 2 fields to save");
    await expect(page.getByLabel("Company name")).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.puts).toHaveLength(0);
  });

  test("conflict: Load latest loads the newer version", async ({ page }) => {
    const server = await startCompanyEdit(page);
    server.elsewhere({ size: "201_1000" });
    await page.getByLabel("Company name").fill("Kaspi Bank");
    await barSave(page).click();
    await expect(page.getByTestId("conflict-alert")).toContainText("Your company profile was changed elsewhere");
    await page.getByRole("button", { name: "Load latest version" }).click();
    await expect(select(page, "Company size")).toContainText("201–1000 employees");
    await expect(page.getByLabel("Company name")).toHaveValue("Kaspi.kz");
  });

  test("leaving with unsaved changes asks first", async ({ page, isMobile }) => {
    test.skip(isMobile, "the nav collapses into the sheet");
    await startCompanyEdit(page);
    await page.getByLabel("Company name").fill("Kaspi Bank");
    await page.getByRole("link", { name: "Vacancies" }).click();
    await expect(page.getByRole("dialog", { name: "Leave without saving?" })).toBeVisible();
    await page.getByTestId("confirm-leave").click();
    await expect(page).toHaveURL(/\/company\/vacancies$/);
  });

  test("390 px: the company profile does not scroll sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startCompanyEdit(page);
    await page.getByLabel("Company name").fill("Kaspi Bank");
    await expect(bar(page)).toBeVisible();
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });
});

/* ── Account menu ────────────────────────────────────────────────────────── */

test.describe("account menu", () => {
  test.skip(({ isMobile }) => isMobile, "header actions collapse on mobile");

  test("student: the menu shows the profile name and the sign-in email", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page, studentProfileFixture({ full_name: "Maya Akhmetova" }));
    await page.goto("/app/profile");
    await expect(page.getByTestId("profile-identity")).toBeVisible();
    await page.getByTestId("account-menu").click();
    await expect(page.locator(".ui-pm__name")).toHaveText("Maya Akhmetova");
    await expect(page.locator(".ui-pm__email")).toHaveText(EMAIL);
    await expect(page.getByText("Add your CV")).toHaveCount(0);
  });

  test("employer: the menu shows the company name", async ({ page }) => {
    await signedInAs(page, "employer", "hr@kaspi.kz");
    await mockCompanyProfile.ok(page);
    await page.route(/\/api\/company\/vacancies(\?.*)?$/, (r) =>
      r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], counts: { all: 0, draft: 0, open: 0, paused: 0, closed: 0 } }) }));
    await page.goto("/company/vacancies");
    await page.getByTestId("account-menu").click();
    await expect(page.locator(".ui-pm__name")).toHaveText("Kaspi.kz");
    await expect(page.locator(".ui-pm__email")).toHaveText("hr@kaspi.kz");
  });

  test("the sign-in email stands in while the profile can't be read", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockStudentProfile.network(page);
    await mockOpportunities.empty(page);
    await page.goto("/app/opportunities");
    await page.getByTestId("account-menu").click();
    await expect(page.locator(".ui-pm__name")).toHaveText(EMAIL);
  });
});

/* ── Implicit submit and sticky chrome on the edit forms ─────────────────────────────────────────────── */

test.describe("edit forms: Enter and sticky chrome", () => {
  test("student: Enter on a clean form does nothing; with changes it saves", async ({ page }) => {
    const server = await startEdit(page);
    const name = page.getByLabel("Full name");
    await name.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    expect(server.puts).toHaveLength(0);
    await expect(page).toHaveURL(/\/app\/profile\/edit$/);

    await name.fill("Maya A. Akhmetova");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts).toHaveLength(1);
  });

  test("student from Profile analysis: Enter on a clean form neither returns nor marks the step edited", async ({ page }) => {
    const madeMs = Date.parse(MADE_AT);
    await signedInAs(page, "student", EMAIL);
    const server = await studentServer(page, FULL);
    await mockProfileCatalog.ok(page);
    await analysisServer(page, { analysis: analysisFixture(), has_saved: true });
    await page.goto(`${EDIT}?back=${encodeURIComponent(`/app/profile/analysis?step=s1&made=${madeMs}`)}#projects`);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await page.getByLabel("Full name").focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    expect(server.puts).toHaveLength(0);
    await expect(page).toHaveURL(/\/app\/profile\/edit\?back=/);

    await page.getByRole("link", { name: "Profile analysis" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/analysis$/);
    await expect(page.locator("#step-s1")).toHaveAttribute("data-state", "open");
  });

  test("student at 390 width: tabbing through Studies keeps focus clear of the header and the unsaved bar", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await startEdit(page);
    await page.getByLabel("Full name").fill("Maya A. Akhmetova");
    await expect(bar(page)).toBeVisible();
    // the next control sits just below the bar: the browser scrolls it into view by the least distance
    await select(page, "Degree").focus();
    await page.evaluate(() => {
      const r = document.activeElement!.getBoundingClientRect();
      const barTop = document.querySelector('[data-testid="unsaved-bar"]')!.getBoundingClientRect().top;
      window.scrollBy(0, r.bottom - barTop + 1);
    });
    let checked = 0;
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      await page.waitForTimeout(150);
      const geo = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement;
        const r = el.getBoundingClientRect();
        const header = document.querySelector("header")!.getBoundingClientRect();
        const barEl = document.querySelector('[data-testid="unsaved-bar"]')!;
        return {
          top: r.top, bottom: r.bottom, headerBottom: header.bottom, barTop: barEl.getBoundingClientRect().top,
          inBar: barEl.contains(el), inStudies: Boolean(el.closest("#studies")),
        };
      });
      if (geo.inBar || !geo.inStudies) break;
      expect(geo.top, `control ${i} below the header`).toBeGreaterThanOrEqual(geo.headerBottom);
      expect(geo.bottom, `control ${i} above the bar`).toBeLessThanOrEqual(geo.barTop);
      checked++;
    }
    expect(checked).toBeGreaterThanOrEqual(2);
  });

  test("company: Enter on a clean form does nothing; with changes it saves", async ({ page }) => {
    const server = await startCompanyEdit(page);
    const name = page.getByLabel("Company name");
    await name.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    expect(server.puts).toHaveLength(0);

    await name.fill("Kaspi Bank");
    await page.keyboard.press("Enter");
    await expect(bar(page)).toHaveCount(0);
    expect(server.puts).toHaveLength(1);
  });
});

/* ── 011 S4–S6: visible to employers ─────────────────────────────────────── */

test.describe("011 visibility", () => {
  test.skip(({ isMobile }) => isMobile, "the widths are set inside the tests (1440 and 390)");
  const toggle = (page: Page) => page.getByTestId("visibility-toggle");
  const status = (page: Page) => page.getByTestId("visibility-status");
  const notice = (page: Page) => page.getByTestId("visibility-notice");

  test.beforeEach(async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockCv.none(page);
  });

  test.describe("S4 My profile", () => {
    test("visible: status, sentence and the button are in the first viewport at 1440 (SC-006)", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockStudentProfile.ok(page, { ...FULL, visible_to_employers: true, visibility_changed_at: null, visibility_notice: false });
      await page.goto("/app/profile");
      await expect(status(page)).toHaveText("Visible to employers");
      await expect(status(page)).toHaveAttribute("data-visible", "true");
      await expect(page.getByTestId("visibility-block")).toContainText("Employers whose open vacancies you match see your profile, contacts, sign-in email and CV.");
      await expect(toggle(page)).toHaveText("Hide from employers");
      const box = (await toggle(page).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(900);
      await expect(page.getByTestId("visibility-notice")).toHaveCount(0);
    });

    test("hide, then show again: saved at once, toast, the header and the sentence flip", async ({ page }) => {
      await mockStudentProfile.ok(page, FULL);
      const ctl = await mockVisibility(page);
      await page.goto("/app/profile");
      await toggle(page).click();
      await expect(status(page)).toHaveText("Hidden from employers");
      await expect(status(page)).toHaveAttribute("data-visible", "false");
      await expect(page.getByTestId("visibility-block")).toContainText("Employers can't see your profile, contacts, email or CV. Your matches stay the same.");
      await expect(page.getByTestId("toast").filter({ hasText: "Hidden from employers" })).toBeVisible();
      await expect(toggle(page)).toHaveText("Show to employers");
      await toggle(page).click();
      await expect(status(page)).toHaveText("Visible to employers");
      await expect(page.getByTestId("toast").filter({ hasText: "Visible to employers" })).toBeVisible();
      expect(ctl.puts).toEqual([{ visible: false }, { visible: true }]);
      // the answer was merged: the rest of the profile and its version are untouched
      await expect(page.getByTestId("owner-panel")).toContainText("Profile updated 20 Nov 2026");
      await expect(page.getByTestId("student-profile")).toContainText("Suleyman Demirel University");
    });

    test("loading: a neutral skeleton in the panel heading, no privacy claim yet", async ({ page }) => {
      await mockStudentProfile.ok(page, FULL);
      await page.route("**/api/student/profile", async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        await new Promise((resolve) => setTimeout(resolve, 800));
        return route.fallback();
      });
      await page.goto("/app/profile");
      await expect(page.getByTestId("owner-panel")).toHaveAttribute("aria-busy", "true");
      await expect(page.getByTestId("owner-panel")).not.toContainText("Only you can see your profile");
      await expect(status(page)).toHaveText("Visible to employers");
    });

    test("hidden profile loads hidden", async ({ page }) => {
      await mockStudentProfile.ok(page, { ...FULL, visible_to_employers: false, visibility_changed_at: "2026-12-06T10:00:00Z", visibility_notice: false });
      await page.goto("/app/profile");
      await expect(status(page)).toHaveText("Hidden from employers");
      await expect(toggle(page)).toHaveText("Show to employers");
    });

    test("saving shows loading on the button; a failure changes nothing and says so", async ({ page }) => {
      await mockStudentProfile.ok(page, FULL);
      const ctl = await mockVisibility(page, { delayMs: 500, fail: true });
      await page.goto("/app/profile");
      await toggle(page).click();
      await expect(toggle(page)).toHaveAttribute("aria-busy", "true");
      await expect(page.getByTestId("toast").filter({ hasText: "Couldn't save" })).toContainText("Your setting didn't change. Try again.");
      await expect(status(page)).toHaveText("Visible to employers");
      await expect(toggle(page)).toHaveText("Hide from employers");
      ctl.fail = false;
      ctl.delayMs = 0;
      await toggle(page).click();
      await expect(status(page)).toHaveText("Hidden from employers");
    });

    for (const width of [1440, 390]) {
      test(`axe at ${width}: visible and hidden`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await mockStudentProfile.ok(page, FULL);
        await mockVisibility(page);
        await page.goto("/app/profile");
        await expect(status(page)).toBeVisible();
        await expectNoHorizontalScroll(page);
        await expectNoA11yViolations(page);
        await toggle(page).click();
        await expect(status(page)).toHaveText("Hidden from employers");
        await expectNoA11yViolations(page);
      });
    }
  });

  test("S5 onboarding: the line is on the last step and the POST says it was shown", async ({ page }) => {
    const { posted } = await startOnboarding(page);
    await fillName(page);
    await fillUniversity(page);
    await fillMajor(page);
    await page.getByRole("checkbox", { name: "Internship" }).check();
    await page.getByRole("radio", { name: "I'm not sure yet" }).check();
    await cont(page).click();
    await expectStep(page, "About");
    await expect(page.getByText("Employers whose open vacancies you match see your profile, contacts, email and CV. You can hide it on My profile.")).toBeVisible();
    await expectNoA11yViolations(page);
    await save(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(posted).toHaveLength(1);
    expect(posted[0]).toMatchObject({ visibility_line_shown: true });
    // a student created with the line shown never gets the notice
    await expect(notice(page)).toHaveCount(0);
  });

  test.describe("S6 notice", () => {
    const OLD = { ...FULL, visible_to_employers: true, visibility_changed_at: null, visibility_notice: true };

    test("shows once on a student page; OK records it and keeps the profile visible", async ({ page }) => {
      await mockStudentProfile.ok(page, OLD);
      const ctl = await mockVisibility(page);
      await page.goto("/app/profile");
      await expect(notice(page)).toBeVisible();
      await expect(notice(page)).toContainText("Employers can now see your profile");
      await expect(notice(page)).toContainText("When you match one of their open vacancies, employers see your profile, contacts, sign-in email and CV.");
      await expect(page.getByTestId("notice-ok")).toBeFocused();
      await page.getByTestId("notice-ok").click();
      await expect(notice(page)).toHaveCount(0);
      expect(ctl.notices).toBe(1);
      expect(ctl.puts).toEqual([]);
      await expect(status(page)).toHaveText("Visible to employers");
    });

    test("Hide from employers hides and records it, with a toast", async ({ page }) => {
      await mockStudentProfile.ok(page, OLD);
      const ctl = await mockVisibility(page);
      await page.goto("/app/profile");
      await page.getByTestId("notice-hide").click();
      await expect(notice(page)).toHaveCount(0);
      expect(ctl.puts).toEqual([{ visible: false }]);
      expect(ctl.notices).toBe(0);
      await expect(page.getByTestId("toast").filter({ hasText: "Hidden from employers" })).toBeVisible();
      await expect(status(page)).toHaveText("Hidden from employers");
    });

    test("Esc closes it without a request, it stays closed on the next page and returns on the next visit", async ({ page }) => {
      await mockStudentProfile.ok(page, OLD);
      const ctl = await mockVisibility(page);
      await page.goto("/app/profile");
      await expect(notice(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(notice(page)).toHaveCount(0);
      expect(ctl.puts).toEqual([]);
      expect(ctl.notices).toBe(0);
      // nothing was saved and the server does not list the student yet: the panel stays private, as behind the notice
      await expect(page.getByTestId("owner-panel")).toContainText("Only you can see your profile for now");
      await expect(page.getByTestId("visibility-block")).toHaveCount(0);
      await expect(status(page)).toHaveCount(0);
      await page.reload();
      await expect(notice(page)).toBeVisible();
      await expect(page.getByTestId("student-profile")).toBeVisible();
    });

    test("a notice closed with Esc comes back after signing out and in again in the same tab", async ({ page }) => {
      await mockStudentProfile.ok(page, OLD);
      await mockVisibility(page);
      await mockSignOut.ok(page);
      await page.goto("/app/profile");
      await expect(notice(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(notice(page)).toHaveCount(0);
      await signedOut(page);
      await page.getByTestId("account-menu").click();
      await page.getByRole("menuitem", { name: "Log out" }).click();
      await expect(page).toHaveURL(/\/sign-in/);
      await mockSignIn.ok(page, "student");
      await page.getByLabel("Email").fill(EMAIL);
      await page.getByLabel("Password", { exact: true }).fill("Correct-horse-1");
      await page.getByRole("button", { name: "Log in" }).click();
      await signedInAs(page, "student", EMAIL);
      // the first student page of the new session shows the notice again
      await expect(notice(page)).toBeVisible();
    });

    test("a profile read that was in flight cannot put the old visibility back after Hide", async ({ page }) => {
      await mockStudentProfile.ok(page, { ...FULL, visible_to_employers: true, visibility_changed_at: null, visibility_notice: false });
      await mockVisibility(page);
      await page.route("**/api/student/profile", async (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        return route.fallback();
      });
      await page.goto("/app/profile");
      await expect(status(page)).toHaveText("Visible to employers");
      // the profile is asked again (the tab regains focus), slowly, and the student hides themselves meanwhile
      await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
      await toggle(page).click();
      await expect(status(page)).toHaveText("Hidden from employers");
      await page.waitForTimeout(1500);
      await expect(status(page)).toHaveText("Hidden from employers");
    });

    test("saving: both buttons wait; a failure keeps it open with the error, then OK works", async ({ page }) => {
      await mockStudentProfile.ok(page, OLD);
      const ctl = await mockVisibility(page, { delayMs: 400, fail: true });
      await page.goto("/app/profile");
      await page.getByTestId("notice-ok").click();
      await expect(page.getByTestId("notice-hide")).toBeDisabled();
      await expect(notice(page).getByText("Couldn't save")).toBeVisible();
      await expect(notice(page)).toContainText("Your choice wasn't saved. Try again.");
      ctl.fail = false;
      await page.getByTestId("notice-ok").click();
      await expect(notice(page)).toHaveCount(0);
    });

    test("an account that has been told never sees it", async ({ page }) => {
      await mockStudentProfile.ok(page, { ...FULL, visible_to_employers: true, visibility_changed_at: null, visibility_notice: false });
      await page.goto("/app/profile");
      await expect(page.getByTestId("student-profile")).toBeVisible();
      await expect(notice(page)).toHaveCount(0);
    });

    for (const width of [1440, 390]) {
      test(`axe at ${width}: the notice and its error`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await mockStudentProfile.ok(page, OLD);
        await mockVisibility(page, { fail: true });
        await page.goto("/app/profile");
        await expect(notice(page)).toBeVisible();
        await expectNoA11yViolations(page);
        await page.getByTestId("notice-ok").click();
        await expect(notice(page).getByText("Couldn't save")).toBeVisible();
        await expectNoA11yViolations(page);
      });
    }
  });
});

/* ── 015 work experience (S1 My profile, S2 Edit profile) ─────────────────── */

test.describe("015 work experience", () => {
  const Y = new Date().getFullYear();
  const exp = (role: string, start: string, end: string | null, extra: Record<string, unknown> = {}) =>
    ({ role, organisation: "Brightline Soft", kind: "internship", start, end, description: null, ...extra });
  const WITH_EXPERIENCE = { ...FULL, experiences: [] as unknown[] };
  const row = (page: Page, i: number) => page.getByTestId("experience-row").nth(i);

  /** Pick a month and a year in the Start / End group of one entry. */
  async function period(page: Page, i: number, group: "Start" | "End", month: string, year: string) {
    await choose(page, `${group} month`, month, row(page, i));
    await choose(page, `${group} year`, year, row(page, i));
  }

  async function addEntry(page: Page, i: number, role: string) {
    await page.getByTestId("add-experience").click();
    await expect(row(page, i).getByLabel("Role")).toBeFocused();
    await row(page, i).getByLabel("Role").fill(role);
    await row(page, i).getByLabel("Organisation").fill("Brightline Soft");
    await choose(page, "Kind", "Internship", row(page, i));
  }

  test.beforeEach(async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
  });

  test("S1 empty section shows the invitation; its action opens the editor section; axe", async ({ page }) => {
    await mockStudentProfile.ok(page, studentProfileFixture({ ...WITH_EXPERIENCE }));
    await page.goto("/app/profile");
    const empty = page.getByTestId("profile-experience-empty");
    await expect(empty).toContainText("Internships, part-time jobs, volunteering and freelance work go here, if you have any.");
    await expectNoA11yViolations(page);
    await empty.getByRole("button", { name: "Add work experience" }).click();
    await expect(page).toHaveURL(/\/app\/profile\/edit#experience$/);
  });

  test("S1 filled: entries current-first with the period text; axe", async ({ page }) => {
    await mockStudentProfile.ok(page, studentProfileFixture({
      ...FULL,
      experiences: [
        exp("QA intern", `${Y - 1}-09`, null, { description: "Wrote regression checks." }),
        exp("Support volunteer", `${Y - 2}-06`, `${Y - 2}-08`, { kind: "volunteering" }),
      ],
    }));
    await page.goto("/app/profile");
    const entries = page.getByTestId("experience-entry");
    await expect(entries).toHaveCount(2);
    await expect(entries.nth(0)).toContainText("QA intern");
    await expect(entries.nth(0)).toContainText(`Sep ${Y - 1} – present`);
    await expect(entries.nth(0)).toContainText("Wrote regression checks.");
    await expect(entries.nth(1)).toContainText(`Jun ${Y - 2} – Aug ${Y - 2}`);
    await expect(entries.nth(1)).toContainText("Volunteering");
    await expectNoA11yViolations(page);
  });

  test("add two entries (one current) → Save → My profile shows them current-first; remove one → Save → gone", async ({ page }) => {
    test.slow(); // about ten select pickers and two saves: ~20 s on a quiet machine, over the 30 s default when the machine is busy
    const server = await studentServer(page, studentProfileFixture({ ...WITH_EXPERIENCE }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await expect(page.getByTestId("experience-rows")).toContainText("No work experience added.");

    // the older, finished entry first; the current one second: the saved order must flip them
    await addEntry(page, 0, "Support volunteer");
    await period(page, 0, "Start", "June", String(Y - 2));
    await period(page, 0, "End", "August", String(Y - 2));
    await addEntry(page, 1, "QA intern");
    await period(page, 1, "Start", "September", String(Y - 1));
    await row(page, 1).getByRole("checkbox", { name: "I currently work here" }).check();
    await barSave(page).click();

    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0].experiences).toEqual([
      { role: "Support volunteer", organisation: "Brightline Soft", kind: "internship", start: `${Y - 2}-06`, end: `${Y - 2}-08`, description: null },
      { role: "QA intern", organisation: "Brightline Soft", kind: "internship", start: `${Y - 1}-09`, end: null, description: null },
    ]);
    const entries = page.getByTestId("experience-entry");
    await expect(entries.nth(0)).toContainText("QA intern");
    await expect(entries.nth(0)).toContainText(`Sep ${Y - 1} – present`);
    await expect(entries.nth(1)).toContainText(`Jun ${Y - 2} – Aug ${Y - 2}`);

    await page.goto(EDIT);
    await expect(page.getByTestId("experience-row")).toHaveCount(2);
    await expect(row(page, 0).getByLabel("Role")).toHaveValue("QA intern"); // the editor shows the saved order
    await page.getByRole("button", { name: "Remove Support volunteer" }).click();
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts[1].experiences).toHaveLength(1);
    await expect(page.getByTestId("experience-entry")).toHaveCount(1);
    await expect(page.getByTestId("profile-experience")).not.toContainText("Support volunteer");
  });

  test("a profile read without the experiences key is saved without it", async ({ page }) => {
    const server = await studentServer(page, studentProfileFixture({ ...FULL }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await page.getByLabel("Full name").fill("Maya A.");
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts).toHaveLength(1);
    expect(server.puts[0]).not.toHaveProperty("experiences");
  });

  test("a conflict does not make a form that never saw the entries send them (first read had no experiences key)", async ({ page }) => {
    const server = await studentServer(page, studentProfileFixture({ ...FULL }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    server.elsewhere({ experiences: [exp("QA intern", `${Y - 1}-03`, null)] });
    await page.getByLabel("Full name").fill("Maya A.");
    await barSave(page).click();
    await expect(page.getByTestId("conflict-alert")).toBeVisible();
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.puts).toHaveLength(2);
    expect(server.puts[0]).not.toHaveProperty("experiences");
    expect(server.puts[1]).not.toHaveProperty("experiences");
    expect(server.current().experiences).toHaveLength(1);
  });

  test("10 entries: no Add button, the limit line instead", async ({ page }) => {
    const ten = Array.from({ length: 10 }, (_, i) => exp(`Role ${i + 1}`, `${Y - 3}-0${(i % 9) + 1}`, `${Y - 2}-0${(i % 9) + 1}`));
    await studentServer(page, studentProfileFixture({ ...FULL, experiences: ten }));
    await page.goto(EDIT);
    await expect(page.getByTestId("experience-row")).toHaveCount(10);
    await expect(page.getByTestId("add-experience")).toHaveCount(0);
    await expect(page.getByTestId("experience-limit")).toContainText("You've added 10, the maximum. Remove one to add another.");
  });

  test("a saved month outside the year list still shows in its select", async ({ page }) => {
    await studentServer(page, studentProfileFixture({ ...FULL, experiences: [exp("Lab assistant", "2005-03", "2005-09")] }));
    await page.goto(EDIT);
    await expect(row(page, 0).getByRole("combobox", { name: "Start year" })).toContainText("2005");
    await expect(row(page, 0).getByRole("combobox", { name: "End year" })).toContainText("2005");
  });

  test("S2 validation: empty entry shows field messages and the Experience summary; axe", async ({ page }) => {
    const server = await studentServer(page, studentProfileFixture({ ...WITH_EXPERIENCE }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await page.getByTestId("add-experience").click();
    await page.getByTestId("add-experience").click();
    await barSave(page).click();
    await expect(page.getByText("Enter your role")).toHaveCount(2);
    await expect(page.getByText("Enter the organisation")).toHaveCount(2);
    for (const i of [0, 1]) {
      await expect(row(page, i).getByText("Choose a start month and year").first()).toBeVisible();
      await expect(row(page, i).getByText("Choose an end month and year").first()).toBeVisible();
    }
    await expect(page.getByTestId("error-summary")).toContainText("Experience 1 · Experience 2");
    await expect(row(page, 0).getByLabel("Role")).toBeFocused();
    await expectNoA11yViolations(page);
    expect(server.puts).toHaveLength(0);
  });

  test("422 at an entry shows the field message; 422 at the section shows the section message", async ({ page }) => {
    const server = await studentServer(page, studentProfileFixture({ ...WITH_EXPERIENCE, experiences: [exp("QA intern", `${Y - 1}-03`, null)] }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    await row(page, 0).getByLabel("Role").fill("QA engineer");
    server.failNext("validation", ["body", "experiences", 0, "organisation"]);
    await barSave(page).click();
    await expect(row(page, 0).getByText("Enter the organisation")).toBeVisible();
    server.failNext("validation", ["body", "experiences"]);
    await row(page, 0).getByLabel("Role").fill("QA engineer 2");
    await barSave(page).click();
    await expect(page.getByTestId("experience-section-error")).toContainText("up to 10");
  });

  test("409: Load latest version keeps the entry another tab added", async ({ page }) => {
    const server = await studentServer(page, studentProfileFixture({ ...WITH_EXPERIENCE }));
    await page.goto(EDIT);
    await expect(page.getByTestId("student-profile-form")).toBeVisible();
    server.elsewhere({ experiences: [exp("Data intern", `${Y - 1}-04`, `${Y - 1}-08`)] });
    await page.getByLabel("Full name").fill("Maya Akhmetova-Sultan");
    await barSave(page).click();
    const conflict = page.getByTestId("conflict-alert");
    await expect(conflict).toBeVisible();
    await conflict.getByRole("button", { name: "Load latest version" }).click();
    await expect(page.getByTestId("experience-row")).toHaveCount(1);
    await expect(row(page, 0).getByLabel("Role")).toHaveValue("Data intern");
    await expect(page.getByLabel("Full name")).toHaveValue("Maya Akhmetova");
    // and a later save still carries the key (the 409 profile had it)
    await page.getByLabel("Full name").fill("Maya A.");
    await barSave(page).click();
    await expect(page).toHaveURL(/\/app\/profile$/);
    expect(server.current().experiences).toHaveLength(1);
  });
});
