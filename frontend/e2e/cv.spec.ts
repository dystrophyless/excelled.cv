import { expect, test, type Page } from "@playwright/test";
import { expectNoA11yViolations, trackConsoleErrors } from "./support/a11y";
import { mockSignOut, signedInAs } from "./support/auth-api";
import {
  bigPdf, cvFixture, cvServer, docxFile, emptyFile, fakePdf, mockCv, pdfFile, textFile, type ApiCvFixture, type TestFile,
} from "./support/cv-api";
import { mockOpportunities } from "./support/opportunities-api";
import { mockProfileCatalog, mockStudentProfile } from "./support/profiles-api";

/*
 * Feature 006-cv, US1 (upload and download): the CV block on My profile (ui-spec S1).
 * The API is mocked with page.route (support/cv-api.ts); contract: specs/006-cv/contracts/cv-api.md.
 * US2 replace (S1a), US3 remove (S1b) and the races follow.
 */

const EMAIL = "maya@sdu.edu.kz";

const block = (page: Page) => page.getByTestId("cv-block");
const zoneInput = (page: Page) => page.getByTestId("cv-zone").locator("input[type=file]");
const upload = (page: Page) => page.getByRole("button", { name: "Upload CV", exact: true });
const toast = (page: Page) => page.getByTestId("toast");

/** Student with a profile; the CV server starts with `cv` (none by default). The CV mock goes last so it wins. */
async function open(page: Page, cv: ApiCvFixture | null = null, bytes?: Buffer) {
  await signedInAs(page, "student", EMAIL);
  await mockProfileCatalog.ok(page);
  await mockStudentProfile.ok(page);
  const server = await cvServer(page, cv, bytes);
  await page.goto("/app/profile");
  await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
  await expect(block(page)).not.toHaveAttribute("aria-busy", "true");
  return server;
}

const choose = (page: Page, file: TestFile) => zoneInput(page).setInputFiles(file);

async function expectNoHorizontalScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
}

test.describe("US1 upload", () => {
  test("no CV: the drop zone with the rules, nothing is sent", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    const server = await open(page);
    await expect(block(page).getByRole("heading", { name: "CV" })).toBeVisible();
    await expect(page.getByTestId("cv-none")).toHaveText("No CV yet");
    await expect(page.getByTestId("cv-zone")).toContainText("Choose a file");
    await expect(page.getByTestId("cv-zone")).toContainText("PDF only, up to 5 MB.");
    await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Replace" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Remove" })).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
    expect(errors).toEqual([]);
  });

  test("choosing a file stores nothing; Upload CV stores it, announces it and moves focus to the stored CV", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile("Maya_Akhmetova_CV_2026.pdf", 530 * 1024));
    const chosen = page.getByTestId("cv-chosen");
    await expect(chosen).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expect(chosen).not.toContainText("KB"); // only the file name
    await expect(chosen).not.toContainText("PDF ·");
    await expect(upload(page)).toBeFocused(); // file chosen -> Upload CV
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);

    await upload(page).click();
    await expect(toast(page)).toContainText("CV uploaded");
    const stored = page.getByTestId("cv-stored");
    await expect(stored).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expect(page.getByTestId("cv-status")).toContainText("Uploaded 25 Nov 2026");
    await expect(page.getByTestId("cv-status").locator("svg")).toHaveCount(0); // no check icon
    await expect(stored).not.toContainText("KB"); // format and size are not shown for the stored CV
    await expect(stored).toBeFocused();
    await expect(stored).toHaveAccessibleName("Your CV: Maya_Akhmetova_CV_2026.pdf");
    await expect(page.getByTestId("cv-none")).toHaveCount(0);
    expect(server.posts).toEqual([{ name: "Maya_Akhmetova_CV_2026.pdf", size: 530 * 1024, contentType: "application/octet-stream" }]);
    await expectNoA11yViolations(page);

    await page.reload();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV_2026.pdf"); // survives a reload
  });

  test("a PDF with a Cyrillic name travels percent-encoded and comes back whole", async ({ page }) => {
    const server = await open(page);
    const name = "Резюме Майя Ахметова 2026.pdf";
    await choose(page, pdfFile(name, 4096));
    await expect(page.getByTestId("cv-chosen")).not.toContainText("KB");
    await upload(page).click();
    await expect(page.getByTestId("cv-stored")).toHaveAccessibleName(`Your CV: ${name}`);
    expect(server.posts[0].name).toBe(name);
  });

  test("Cancel drops the chosen file and returns focus to the zone", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile());
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(zoneInput(page)).toBeFocused();
    expect(server.posts).toHaveLength(0);
  });

  test("a double click sends one request", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile());
    await upload(page).dblclick();
    await expect(page.getByTestId("cv-stored")).toBeVisible();
    expect(server.posts).toHaveLength(1);
    await expect(toast(page)).toHaveCount(1);
  });

  test("a second choice replaces a first that is still being read", async ({ page }) => {
    await open(page);
    await zoneInput(page).setInputFiles(fakePdf("first.pdf"));
    await zoneInput(page).setInputFiles(pdfFile("second.pdf"));
    await expect(page.getByTestId("cv-chosen")).toContainText("second.pdf");
    await expect(page.getByTestId("cv-error")).toHaveCount(0);
    await expect(block(page)).not.toContainText("damaged");
  });

  test("an unreadable file is refused with the damaged-file wording and no unhandled error", async ({ page }) => {
    const errors = trackConsoleErrors(page);
    await open(page);
    // a File whose bytes cannot be read: slice().arrayBuffer() rejects
    await page.evaluate(() => {
      const bad = new File(["%PDF-1.4"], "locked.pdf", { type: "application/pdf" });
      bad.slice = () => ({ arrayBuffer: () => Promise.reject(new DOMException("not readable", "NotReadableError")) }) as unknown as Blob;
      const input = document.querySelector<HTMLInputElement>("[data-testid=cv-zone] input[type=file]")!;
      const dt = new DataTransfer();
      dt.items.add(bad);
      input.files = dt.files;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await expect(block(page)).toContainText("This file is damaged or not a real PDF.");
    await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
});

test.describe("US1 refusals", () => {
  test("a DOCX is refused by the client, whatever it contains: nothing is sent, the rules stay", async ({ page }) => {
    const server = await open(page);
    await choose(page, docxFile("Maya_Akhmetova_CV.docx"));
    await expect(block(page).getByRole("alert")).toContainText("This isn't a PDF. Save your CV as a PDF and upload that.");
    await expect(page.getByTestId("cv-zone")).toContainText("PDF only, up to 5 MB.");
    await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
    expect(server.posts).toHaveLength(0);
    await expectNoA11yViolations(page);
  });

  test("a DOCX beside a stored CV: refused, the stored CV is unchanged, no dialog", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, docxFile("New.docx"));
    await expect(page.getByTestId("cv-error")).toContainText("This isn't a PDF. Save your CV as a PDF and upload that.");
    await expect(block(page)).toContainText("PDF only, up to 5 MB.");
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(replaceDialog(page)).toBeHidden();
    expect(server.puts).toHaveLength(0);
  });

  test("the server refuses a DOCX that got past the client (cv_format_unsupported): damaged-PDF wording", async ({ page }) => {
    const server = await open(page);
    server.failPost("format");
    await choose(page, pdfFile("Renamed.pdf"));
    await upload(page).click();
    await expect(block(page).getByRole("alert")).toContainText("This file is damaged or not a real PDF.");
    expect(server.posts).toHaveLength(1);
  });

  const CLIENT: [string, () => TestFile, string][] = [
    ["format", () => textFile("cv.txt"), "This isn't a PDF. Save your CV as a PDF and upload that."],
    ["empty", () => emptyFile(), "This file is empty."],
    ["too large", () => bigPdf(), "This file is larger than 5 MB."],
    ["content", () => fakePdf(), "This file is damaged or not a real PDF."],
  ];

  for (const [label, make, text] of CLIENT) {
    test(`client check, ${label}: refused beside the zone, rules stay visible, nothing is sent`, async ({ page }) => {
      const server = await open(page);
      await choose(page, make());
      await expect(page.getByTestId("cv-zone")).toContainText("PDF only, up to 5 MB.");
      await expect(block(page).getByRole("alert")).toContainText(text);
      await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
      expect(server.posts).toHaveLength(0);
      if (label === "format") await expectNoA11yViolations(page);
    });
  }

  test("a refusal is replaced by the next good choice", async ({ page }) => {
    await open(page);
    await choose(page, textFile());
    await expect(block(page).getByRole("alert")).toBeVisible();
    await choose(page, pdfFile());
    await expect(page.getByTestId("cv-chosen")).toBeVisible();
    await expect(block(page).getByRole("alert")).toHaveCount(0);
  });

  const SERVER: [string, "empty" | "format" | "too-large" | "name", string][] = [
    ["cv_empty", "empty", "This file is empty."],
    ["cv_format_unsupported", "format", "This file is damaged or not a real PDF."],
    ["cv_too_large", "too-large", "This file is larger than 5 MB."],
    ["cv_name_invalid", "name", "This isn't a PDF. Save your CV as a PDF and upload that."],
  ];

  for (const [code, kind, text] of SERVER) {
    test(`server ${code}: the pending file is dropped and the refusal shows in the zone`, async ({ page }) => {
      const server = await open(page);
      server.failPost(kind);
      await choose(page, pdfFile());
      await upload(page).click();
      await expect(block(page).getByRole("alert")).toContainText(text);
      await expect(page.getByTestId("cv-zone")).toContainText("PDF only, up to 5 MB.");
      await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
      await expect(zoneInput(page)).toBeFocused();
      expect(server.posts).toHaveLength(1);
      expect(server.current()).toBeNull(); // nothing stored
      await expect(toast(page)).toHaveCount(0);
    });
  }
});

test.describe("US1 failure and retry", () => {
  for (const kind of ["network", "server", "timeout"] as const) {
    test(`${kind}: the file stays selected and Upload CV tries again without choosing it again`, async ({ page }) => {
      const server = await open(page);
      server.failPost(kind);
      await choose(page, pdfFile("Maya_Akhmetova_CV.pdf"));
      await upload(page).click();
      const error = page.getByTestId("cv-error");
      await expect(error).toContainText("Couldn't upload your CV. Your file is still selected, so you can try again.");
      await expect(page.getByTestId("cv-chosen")).toContainText("Maya_Akhmetova_CV.pdf");
      await expect(upload(page)).toBeEnabled();
      if (kind === "network") await expectNoA11yViolations(page);

      await upload(page).click();
      await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
      await expect(toast(page)).toContainText("CV uploaded");
      expect(server.posts).toHaveLength(2);
      expect(server.posts[1]).toEqual(server.posts[0]);
    });
  }

  test("the answer is lost, the retry gets cv_exists for the same file: it counts as uploaded", async ({ page }) => {
    const server = await open(page);
    server.failPost("lose-answer");
    await choose(page, pdfFile("Maya_Akhmetova_CV.pdf", 3000));
    await upload(page).click();
    await expect(page.getByTestId("cv-error")).toBeVisible();
    await upload(page).click();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(toast(page)).toContainText("CV uploaded");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
    await expect(page.getByTestId("cv-error")).toHaveCount(0);
  });

  test("another tab added a CV meanwhile: the current CV is shown with a notice, the draft is dropped", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile("Maya_Akhmetova_CV_2026.pdf"));
    server.elsewhere(cvFixture({ id: "cv-9", file_name: "Other_tab_CV.pdf", format: "pdf", size_bytes: 20_000 }));
    await upload(page).click();
    const notice = page.getByTestId("cv-notice");
    await expect(notice).toContainText("A CV was added in another tab");
    await expect(notice).toContainText("This is the current CV. Nothing was overwritten.");
    await expect(page.getByTestId("cv-stored")).toContainText("Other_tab_CV.pdf");
    await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
    expect(server.current()!.id).toBe("cv-9"); // not overwritten
    await expectNoA11yViolations(page);
    await notice.getByRole("button", { name: /dismiss|close/i }).click();
    await expect(notice).toHaveCount(0);
  });

  test("a 401 on upload goes to sign-in like the rest of the app", async ({ page }) => {
    const server = await open(page);
    await mockSignOut.ok(page);
    server.failPost("unauthorized");
    await choose(page, pdfFile());
    await upload(page).click();
    await expect(page).toHaveURL(/\/sign-in/);
  });

  test("a 403 student_profile_required goes to onboarding like a missing profile", async ({ page }) => {
    const server = await open(page);
    server.failPost("no-profile");
    await choose(page, pdfFile());
    await upload(page).click();
    await expect(page).toHaveURL(/\/onboarding/);
  });
});

test.describe("US1 load", () => {
  test("loading: the skeleton, busy block, the profile is already real", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    let release!: () => void;
    const held = new Promise<void>((r) => { release = r; });
    await page.route(/\/api\/student\/cv(\?.*)?$/, async (r) => {
      await held;
      await r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cv: cvFixture(), limits: { formats: ["pdf"], max_bytes: 5242880 } }) });
    });
    await page.goto("/app/profile");
    await expect(block(page)).toHaveAttribute("aria-busy", "true");
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    await expect(page.getByTestId("cv-none")).toHaveCount(0); // loading never says "no CV"
    await expectNoA11yViolations(page);
    release();
    await expect(page.getByTestId("cv-stored")).toBeVisible();
  });

  test("the CV request failing: an error with Try again, never 'No CV yet'; the profile is intact", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    const server = await cvServer(page, cvFixture());
    server.failGetUntilRecovered("server"); // fails every GET until the error is asserted
    await page.goto("/app/profile");
    const failed = page.getByTestId("cv-load-error");
    await expect(failed).toContainText("Couldn't load your CV");
    await expect(failed).toContainText("Check your connection and try again.");
    await expect(page.getByTestId("cv-none")).toHaveCount(0);
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
    await expect(page.getByRole("button", { name: "Edit profile" })).toBeEnabled();
    await expectNoA11yViolations(page);
    const again = failed.getByRole("button", { name: "Try again" });
    await again.focus();
    await again.click(); // still failing: the control stays, focus stays on it
    await expect(again).toHaveAttribute("aria-busy", "true"); // the control stays mounted, loading
    await expect(again).not.toHaveAttribute("aria-busy", "true"); // the request failed
    await expect(failed).toBeVisible();
    await expect(again).toBeFocused();
    server.recover();
    await again.click();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("cv-stored")).toBeFocused(); // recovery moves focus to the stored CV
    await expect(failed).toHaveCount(0);
  });

  test("a network failure of the CV request is the same error state", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    const server = await cvServer(page, null);
    server.failGetUntilRecovered("network");
    await page.goto("/app/profile");
    await expect(page.getByTestId("cv-load-error")).toBeVisible();
    await expect(page.getByTestId("profile-identity")).toContainText("Maya Akhmetova");
  });

  test("offline: Try again is not stuck loading, focus stays, and the CV loads when the network is back", async ({ page, context }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockStudentProfile.ok(page);
    const server = await cvServer(page, cvFixture());
    server.failGetUntilRecovered("server");
    await page.goto("/app/profile");
    const failed = page.getByTestId("cv-load-error");
    await expect(failed).toBeVisible();
    const again = failed.getByRole("button", { name: "Try again" });
    server.recover();
    await context.setOffline(true);
    await again.focus();
    await again.click(); // the read waits for the network (paused)
    await expect(failed).toBeVisible();
    await expect(again).toBeEnabled();
    await expect(again).not.toHaveAttribute("aria-busy", "true");
    await expect(again).toBeFocused();
    await expect(page.getByTestId("cv-none")).toHaveCount(0);
    await expectNoA11yViolations(page);
    await context.setOffline(false);
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("cv-stored")).toBeFocused();
    await expect(failed).toHaveCount(0);
  });

  test("a profile that fails to load leaves the CV block working", async ({ page }) => {
    await signedInAs(page, "student", EMAIL);
    await mockProfileCatalog.ok(page);
    await mockCv.stored(page);
    await mockStudentProfile.serverError(page);
    await page.goto("/app/profile");
    await expect(page.getByText("Couldn't load your profile")).toBeVisible();
  });
});

test.describe("US1 download", () => {
  test("Download saves the file under the stored name with the stored bytes", async ({ page }) => {
    const bytes = pdfFile("x.pdf", 777).buffer;
    const server = await open(page, cvFixture({ id: "cv-1", file_name: "Maya_Akhmetova_CV.pdf", size_bytes: 777 }), bytes);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toBe("Maya_Akhmetova_CV.pdf");
    const { readFile } = await import("node:fs/promises");
    expect(Buffer.compare(await readFile((await download.path())!), bytes)).toBe(0);
    expect(server.downloads).toEqual(["cv-1"]);
    await expect(page.getByTestId("cv-error")).toHaveCount(0);
  });

  test("the file name from the metadata is used, Cyrillic included", async ({ page }) => {
    const name = "Резюме_Майя_Ахметова.pdf";
    await open(page, cvFixture({ file_name: name }));
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toBe(name);
  });

  test("a failed download shows an inline error, the CV stays, and it can be dismissed", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failFile("server");
    await page.getByRole("button", { name: "Download" }).click();
    const error = page.getByTestId("cv-error");
    await expect(error).toContainText("Couldn't download your CV. Try again.");
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expectNoA11yViolations(page);
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download" }).click()]);
    expect(download.suggestedFilename()).toBe("Maya_Akhmetova_CV.pdf");
    await expect(error).toHaveCount(0);
  });

  test("the network fails during download: same inline error", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failFile("network");
    await page.getByRole("button", { name: "Download" }).click();
    await expect(page.getByTestId("cv-error")).toContainText("Couldn't download your CV.");
  });

  test("cv_changed (replaced in another tab): the current CV and a notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.elsewhere(cvFixture({ id: "cv-7", file_name: "Newer_CV.pdf", format: "pdf" }));
    await page.getByRole("button", { name: "Download" }).click();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was replaced in another tab");
    await expect(page.getByTestId("cv-stored")).toContainText("Newer_CV.pdf");
    await expectNoA11yViolations(page);
  });

  test("cv_changed (removed in another tab): the drop zone and a notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.elsewhere(null);
    await page.getByRole("button", { name: "Download" }).click();
    const notice = page.getByTestId("cv-notice");
    await expect(notice).toContainText("Your CV was removed in another tab");
    await expect(notice).toContainText("There is no CV now. You can upload a new one.");
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(page.getByTestId("cv-stored")).toHaveCount(0);
    await expect(zoneInput(page)).toBeFocused();
  });
});

test.describe("US1 layout", () => {
  test("a 100-character Cyrillic name does not scroll the page sideways", async ({ page }) => {
    const name = `${"Резюме_Майя_Ахметова_".repeat(5).slice(0, 95)}.pdf`;
    await open(page, cvFixture({ file_name: name, format: "pdf" }));
    await expect(page.getByTestId("cv-stored")).toHaveAccessibleName(`Your CV: ${name}`);
    await expectNoHorizontalScroll(page);
    await expectNoA11yViolations(page);
  });

  test("below 1024 the identity link jumps to the CV block and focuses it", async ({ page }) => {
    test.skip(!page.viewportSize() || page.viewportSize()!.width >= 1024, "mobile only");
    await open(page);
    const jump = page.getByTestId("cv-jump");
    await expect(jump).toHaveText("Add CV");
    await jump.click();
    await expect(block(page)).toBeFocused();
    await expectNoHorizontalScroll(page);
  });

  test("from 1024 the identity link is hidden", async ({ page }) => {
    test.skip(!page.viewportSize() || page.viewportSize()!.width < 1024, "desktop only");
    await open(page, cvFixture());
    await expect(page.getByTestId("cv-jump")).toBeHidden();
  });

  test("the identity link says Manage CV when one is stored", async ({ page }) => {
    test.skip(!page.viewportSize() || page.viewportSize()!.width >= 1024, "mobile only");
    await open(page, cvFixture());
    await expect(page.getByTestId("cv-jump")).toHaveText("Manage CV");
  });
});

/* ── US2 replace (S1a) ───────────────────────────────────────────────────── */

const replaceInput = (page: Page) => page.getByTestId("cv-replace-input");
const replaceDialog = (page: Page) => page.getByTestId("cv-replace-dialog");
const removeDialog = (page: Page) => page.getByTestId("cv-remove-dialog");
/** What the "Replace" button does for the user: the hidden input receives the file. */
const chooseReplacement = (page: Page, file: TestFile) => replaceInput(page).setInputFiles(file);
const confirmReplace = (page: Page) => replaceDialog(page).getByRole("button", { name: "Replace CV" });
const confirmRemove = (page: Page) => removeDialog(page).getByRole("button", { name: "Remove CV" });
const askRemove = (page: Page) => page.getByRole("button", { name: "Remove", exact: true });
/** The browser coming back online: the stale CV query refetches (the app has no window-focus refetch). */
const refetchNow = (page: Page) => page.evaluate(() => {
  window.dispatchEvent(new Event("offline"));
  window.dispatchEvent(new Event("online"));
});
const OTHER = () => cvFixture({ id: "cv-9", file_name: "Other_tab_CV.pdf", format: "pdf", size_bytes: 20_000 });

test.describe("US2 replace", () => {
  test("a valid file opens the dialog naming both files; Replace CV replaces, announces and focuses the new CV", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("Maya_Akhmetova_CV_2026.pdf", 530 * 1024));
    const dialog = replaceDialog(page);
    await expect(dialog).toContainText("Replace your CV?");
    await expect(dialog).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(dialog).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expect(dialog).not.toContainText("PDF ·");
    await expect(dialog).not.toContainText("Uploaded"); // no dates in the dialog
    await expect(dialog).not.toContainText("482 KB");
    await expect(dialog.getByRole("button", { name: "Keep current CV" })).toBeFocused();
    expect(server.puts).toHaveLength(0); // choosing stores nothing
    await expectNoA11yViolations(page);

    await confirmReplace(page).click();
    await expect(toast(page)).toContainText("CV replaced");
    await expect(dialog).toBeHidden();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expect(page.getByTestId("cv-stored")).toBeFocused();
    expect(server.puts).toEqual([{ id: "cv-1", name: "Maya_Akhmetova_CV_2026.pdf", size: 530 * 1024 }]);
    await page.reload();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV_2026.pdf");
    await expectNoA11yViolations(page);
  });

  test("Keep current CV and Esc cancel without sending anything", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New.pdf"));
    await replaceDialog(page).getByRole("button", { name: "Keep current CV" }).click();
    await expect(replaceDialog(page)).toBeHidden();
    await chooseReplacement(page, pdfFile("New.pdf"));
    await expect(replaceDialog(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(replaceDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    expect(server.puts).toHaveLength(0);
  });

  test("an invalid file: error in the block, the old CV stays, no dialog", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, textFile());
    await expect(page.getByTestId("cv-error")).toContainText("This isn't a PDF. Save your CV as a PDF and upload that.");
    await expect(block(page)).toContainText("PDF only, up to 5 MB.");
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(replaceDialog(page)).toBeHidden();
    await expectNoA11yViolations(page);
    await page.getByTestId("cv-error").getByRole("button", { name: /dismiss|close/i }).click();
    await expect(page.getByTestId("cv-error")).toHaveCount(0);
    expect(server.puts).toHaveLength(0);
  });

  test("a failed replace keeps the dialog with an error and the old CV; retry works", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failPut("server");
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    await confirmReplace(page).click();
    await expect(replaceDialog(page)).toContainText("Couldn't replace your CV. Your current CV is unchanged.");
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expectNoA11yViolations(page);
    await confirmReplace(page).click();
    await expect(page.getByTestId("cv-stored")).toContainText("New_CV.pdf");
    expect(server.puts.map((p) => p.id)).toEqual(["cv-1", "cv-1"]);
  });

  for (const [kind, text] of [["empty", "This file is empty."], ["format", "This file is damaged or not a real PDF."], ["too-large", "This file is larger than 5 MB."]] as const) {
    test(`the server refuses (${kind}): the dialog closes, the refusal shows in the block, the old CV stays`, async ({ page }) => {
      const server = await open(page, cvFixture());
      server.failPut(kind);
      await chooseReplacement(page, pdfFile("New_CV.pdf"));
      await confirmReplace(page).click();
      await expect(replaceDialog(page)).toBeHidden();
      await expect(page.getByTestId("cv-error")).toContainText(text);
      await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
      expect(server.current()!.id).toBe("cv-1");
    });
  }

  test("the answer is lost, the retry gets cv_changed showing our own file: it counts as replaced", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failPut("lose-answer");
    await chooseReplacement(page, pdfFile("New_CV.pdf", 3000));
    await confirmReplace(page).click();
    await expect(replaceDialog(page)).toContainText("Couldn't replace your CV.");
    await confirmReplace(page).click();
    await expect(toast(page)).toContainText("CV replaced");
    await expect(page.getByTestId("cv-stored")).toContainText("New_CV.pdf");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
  });

  test("the answer is lost, then a refresh shows our own file: success, not a notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failPut("lose-answer");
    await chooseReplacement(page, pdfFile("New_CV.pdf", 3000));
    await confirmReplace(page).click();
    await expect(replaceDialog(page)).toContainText("Couldn't replace your CV.");
    await refetchNow(page);
    await expect(toast(page)).toContainText("CV replaced");
    await expect(replaceDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-stored")).toContainText("New_CV.pdf");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
  });

  test("replaced in another tab: confirming overwrites nothing, shows the current CV and a notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    server.elsewhere(OTHER());
    await confirmReplace(page).click();
    await expect(replaceDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was replaced in another tab");
    await expect(page.getByTestId("cv-stored")).toContainText("Other_tab_CV.pdf");
    expect(server.current()!.id).toBe("cv-9");
    await expectNoA11yViolations(page);
  });

  test("removed in another tab: the zone and the removed notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    server.elsewhere(null);
    await confirmReplace(page).click();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was removed in another tab");
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    expect(server.current()).toBeNull();
  });

  test("a refresh while the dialog is open shows another CV: the dialog closes, a notice, no request", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    await expect(replaceDialog(page)).toBeVisible();
    server.elsewhere(OTHER());
    await refetchNow(page);
    await expect(replaceDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was replaced in another tab");
    await expect(page.getByTestId("cv-stored")).toContainText("Other_tab_CV.pdf");
    expect(server.puts).toHaveLength(0);
  });

  test("a refresh while a file is chosen (no CV) drops it with the added notice; no dialog ever opens", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile("Mine.pdf"));
    server.elsewhere(OTHER());
    await refetchNow(page);
    await expect(page.getByTestId("cv-notice")).toContainText("A CV was added in another tab");
    await expect(page.getByTestId("cv-stored")).toContainText("Other_tab_CV.pdf");
    await expect(page.getByTestId("cv-chosen")).toHaveCount(0);
    await expect(replaceDialog(page)).toBeHidden();
    expect(server.posts).toHaveLength(0);
  });

  test("upload answer lost, then a refresh shows our own file: success, not 'added'", async ({ page }) => {
    const server = await open(page);
    server.failPost("lose-answer");
    await choose(page, pdfFile("Maya_Akhmetova_CV.pdf", 3000));
    await upload(page).click();
    await expect(page.getByTestId("cv-error")).toBeVisible();
    await refetchNow(page);
    await expect(toast(page)).toContainText("CV uploaded");
    await expect(page.getByTestId("cv-stored")).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
    await expect(page.getByTestId("cv-error")).toHaveCount(0);
  });

  test("a refresh during our own request raises no notice and cannot overwrite the result", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    const release = server.hold();
    await confirmReplace(page).click();
    await expect.poll(() => server.puts.length).toBe(1);
    await refetchNow(page);
    release();
    await expect(page.getByTestId("cv-stored")).toContainText("New_CV.pdf");
    await expect(toast(page)).toContainText("CV replaced");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
  });

  test("a double click sends one PUT; the dialog cannot be dismissed while it runs", async ({ page }) => {
    const server = await open(page, cvFixture());
    await chooseReplacement(page, pdfFile("New_CV.pdf"));
    const release = server.hold();
    await confirmReplace(page).dblclick();
    await expect.poll(() => server.puts.length).toBe(1);
    await expect(replaceDialog(page).getByRole("button", { name: "Keep current CV" })).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(replaceDialog(page)).toBeVisible();
    release();
    await expect(replaceDialog(page)).toBeHidden();
    expect(server.puts).toHaveLength(1);
    await expect(page.getByTestId("cv-stored")).toContainText("New_CV.pdf");
  });
});

/* ── US3 remove (S1b) ────────────────────────────────────────────────────── */

test.describe("US3 remove", () => {
  test("Remove asks first, naming the file; Remove CV deletes, announces, shows the zone and survives a reload", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    const dialog = removeDialog(page);
    await expect(dialog).toContainText("Remove your CV?");
    await expect(dialog).toContainText("Maya_Akhmetova_CV.pdf");
    await expect(dialog.getByRole("button", { name: "Keep CV" })).toBeFocused();
    expect(server.deletes).toHaveLength(0);
    await expectNoA11yViolations(page);
    await confirmRemove(page).click();
    await expect(toast(page)).toContainText("CV removed");
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(zoneInput(page)).toBeFocused();
    await expect(page.getByRole("button", { name: "Download" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Replace" })).toHaveCount(0);
    await expect(askRemove(page)).toHaveCount(0);
    expect(server.deletes).toEqual(["cv-1"]);
    await page.reload();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(page.getByTestId("cv-none")).toBeVisible();
  });

  test("Keep CV and Esc cancel; nothing is sent and the CV stays", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    await removeDialog(page).getByRole("button", { name: "Keep CV" }).click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(askRemove(page)).toBeFocused(); // focus returns to the opener
    await askRemove(page).click();
    await page.keyboard.press("Escape");
    await expect(removeDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-stored")).toBeVisible();
    expect(server.deletes).toHaveLength(0);
  });

  test("a failed removal keeps the dialog with an error and the CV; retry works", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failDelete("server");
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toContainText("Couldn't remove your CV. It is still saved.");
    await expect(page.getByTestId("cv-stored")).toBeVisible();
    expect(server.current()).not.toBeNull();
    await expectNoA11yViolations(page);
    await confirmRemove(page).click();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    expect(server.deletes).toEqual(["cv-1", "cv-1"]);
  });

  test("the network fails: same error, the CV is intact", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failDelete("network");
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toContainText("Couldn't remove your CV.");
    await expect(page.getByTestId("cv-stored")).toBeVisible();
  });

  test("already removed elsewhere (409 cv_changed, no CV): the removed notice and the zone", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    server.elsewhere(null);
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was removed in another tab");
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(toast(page)).toHaveCount(0);
  });

  test("replaced elsewhere (409 cv_changed with another CV): the dialog closes, the replaced notice, that CV is kept", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    server.elsewhere(OTHER());
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was replaced in another tab");
    await expect(page.getByTestId("cv-stored")).toContainText("Other_tab_CV.pdf");
    expect(server.current()!.id).toBe("cv-9"); // never deleted
    await expectNoA11yViolations(page);
  });

  test("a refresh while the dialog is open shows another CV: the dialog closes, a notice, nothing deleted", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    await expect(removeDialog(page)).toBeVisible();
    server.elsewhere(OTHER());
    await refetchNow(page);
    await expect(removeDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was replaced in another tab");
    expect(server.deletes).toHaveLength(0);
    expect(server.current()!.id).toBe("cv-9");
  });

  test("the answer is lost, the retry finds it already removed: the CV is gone", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failDelete("lose-answer");
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toContainText("Couldn't remove your CV.");
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toBeHidden();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(page.getByTestId("cv-stored")).toHaveCount(0);
    await expect(toast(page)).toContainText("CV removed"); // our own earlier attempt did it: not "removed in another tab"
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
  });

  test("the answer is lost, then a refresh shows it gone: CV removed, no notice", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failDelete("lose-answer");
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toContainText("Couldn't remove your CV.");
    await refetchNow(page);
    await expect(removeDialog(page)).toBeHidden();
    await expect(toast(page)).toContainText("CV removed");
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
  });

  test("after cancelling the failed removal, a refresh showing it gone is a notice again", async ({ page }) => {
    const server = await open(page, cvFixture());
    server.failDelete("lose-answer");
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(removeDialog(page)).toContainText("Couldn't remove your CV.");
    await removeDialog(page).getByRole("button", { name: "Keep CV" }).click();
    await refetchNow(page);
    await expect(page.getByTestId("cv-notice")).toContainText("Your CV was removed in another tab");
    await expect(toast(page)).toHaveCount(0);
  });

  test("the Close X is disabled while a request runs and enabled otherwise", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    const close = removeDialog(page).getByRole("button", { name: "Close" });
    await expect(close).toBeEnabled();
    const release = server.hold();
    await confirmRemove(page).click();
    await expect.poll(() => server.deletes.length).toBe(1);
    await expect(close).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(removeDialog(page)).toBeVisible();
    release();
    await expect(removeDialog(page)).toBeHidden();
  });

  test("a double click sends one DELETE; the dialog cannot be dismissed while it runs", async ({ page }) => {
    const server = await open(page, cvFixture());
    await askRemove(page).click();
    const release = server.hold();
    await confirmRemove(page).dblclick();
    await expect.poll(() => server.deletes.length).toBe(1);
    await page.keyboard.press("Escape");
    await expect(removeDialog(page)).toBeVisible();
    release();
    await expect(removeDialog(page)).toBeHidden();
    expect(server.deletes).toHaveLength(1);
  });

  test("upload after removal works", async ({ page }) => {
    await open(page, cvFixture());
    await askRemove(page).click();
    await confirmRemove(page).click();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
    await choose(page, pdfFile("Fresh.pdf"));
    await upload(page).click();
    await expect(page.getByTestId("cv-stored")).toContainText("Fresh.pdf");
  });
});

/* ── races and mapping ───────────────────────────────────────────────────── */

test.describe("races", () => {
  test("a refresh during our own upload raises no notice and the result is kept", async ({ page }) => {
    const server = await open(page);
    await choose(page, pdfFile("Mine.pdf"));
    const release = server.hold();
    await upload(page).click();
    await expect.poll(() => server.posts.length).toBe(1);
    await refetchNow(page);
    release();
    await expect(page.getByTestId("cv-stored")).toContainText("Mine.pdf");
    await expect(page.getByTestId("cv-notice")).toHaveCount(0);
    await expect(toast(page)).toHaveCount(1);
  });

  test("an upload that finishes after sign-out never reaches the next account's cache", async ({ page }) => {
    test.skip(page.viewportSize()!.width < 1024, "the account menu is in the header on desktop only");
    const server = await open(page);
    await mockSignOut.ok(page);
    await mockOpportunities.empty(page);
    await choose(page, pdfFile("Maya_Akhmetova_CV.pdf"));
    const release = server.hold();
    await upload(page).click();
    await expect.poll(() => server.posts.length).toBe(1);

    await page.getByTestId("account-menu").click();
    await page.getByRole("menuitem", { name: /log out|sign out/i }).click();
    await expect(page).not.toHaveURL(/\/app\/profile/);

    // the next session's CV request is held, so what the page shows meanwhile can only come from the cache
    let releaseGet!: () => void;
    const gate = new Promise<void>((r) => { releaseGet = r; });
    await page.route(/\/api\/student\/cv(\?.*)?$/, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await gate;
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cv: null, limits: { formats: ["pdf"], max_bytes: 5242880 } }) });
    });
    release();
    await page.waitForTimeout(500); // the stale response arrives here
    await page.evaluate(() => {
      history.pushState({}, "", "/app/profile");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(block(page)).toHaveAttribute("aria-busy", "true");
    await expect(page.getByTestId("cv-stored")).toHaveCount(0);
    await expect(toast(page).filter({ hasText: "CV uploaded" })).toHaveCount(0);
    releaseGet();
    await expect(page.getByTestId("cv-zone")).toBeVisible();
  });

  test("a server cv_format_unsupported after the client check means the content does not match: damaged wording", async ({ page }) => {
    const server = await open(page);
    server.failPost("format");
    await choose(page, pdfFile());
    await upload(page).click();
    await expect(block(page).getByRole("alert")).toContainText("This file is damaged or not a real PDF.");
  });
});

test.describe("layout and drop", () => {
  test("the mobile identity link is at least 24px high", async ({ page }) => {
    test.skip(page.viewportSize()!.width >= 1024, "mobile only");
    await open(page);
    const box = (await page.getByTestId("cv-jump").boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(24);
    await expectNoA11yViolations(page);
  });

  /** Fires a drag event carrying (or not) a file at `selector`; returns whether the page prevented the default. */
  const fire = (page: Page, selector: string, type: "dragover" | "drop", withFile: boolean) =>
    page.evaluate(([sel, kind, file]) => {
      const dt = new DataTransfer();
      if (file) dt.items.add(new File(["%PDF-1.4"], "Dropped.pdf", { type: "application/pdf" }));
      const event = new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: dt });
      document.querySelector(sel)!.dispatchEvent(event);
      return event.defaultPrevented;
    }, [selector, type, withFile] as const);

  test("a file dropped beside the zone does not navigate away; other drags are left alone; the zone still takes its drop", async ({ page }) => {
    await open(page);
    expect(await fire(page, "h1", "dragover", true)).toBe(true);
    expect(await fire(page, "h1", "drop", true)).toBe(true);
    expect(await fire(page, "h1", "dragover", false)).toBe(false); // text and links are not touched
    await fire(page, "[data-testid=cv-zone]", "drop", true);
    await expect(page.getByTestId("cv-chosen")).toContainText("Dropped.pdf");
    // the zone is gone: the guard is removed with it
    expect(await fire(page, "h1", "drop", true)).toBe(false);
  });
});
