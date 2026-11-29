import {
  chooseFile,
  controlSheet,
  createProject,
  expect,
  fileOf,
  newEmail,
  plan,
  scannedPlan,
  seriousViolations,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";

/**
 * QA gap fill (docs/06-qa-report.md, section 4): the processing story (US-04) had its end-to-end
 * tests in Portuguese only. Same journeys in English: the status goes through Queued, Processing
 * and Ready without a reload; an image-only sheet says why it has no vectors; a failed run says
 * nothing was deducted; the page stays accessible in each state.
 */
const copy = T.projects.en;

test.describe("US-04 in English", () => {
  test("a sheet goes Queued, Processing, Ready, and the page is accessible in each state", async ({
    page,
  }) => {
    await signInViaApi(page, newEmail(), "en");
    const project = await createProject(page, "House T3", "en");
    await page.goto(project.url);
    await chooseFile(page, fileOf("plan.pdf", plan(1)), "en");
    await expect(page.getByTestId("sheet-card")).toHaveCount(1, { timeout: 15_000 });
    const sheetId = (await sheetStates(page, project.id))[0]?.id ?? "";
    const sheet = page.getByTestId("sheet-card");
    const status = sheet.getByTestId("sheet-status");
    await expect(status).toHaveText(copy.process.status.uploaded);

    await controlSheet(page, sheetId, "hold");
    await sheet.getByRole("button", { name: copy.process.button, exact: true }).click();
    await expect(status).toHaveAttribute("data-status", "queued");
    await expect(status).toHaveText(copy.process.status.queued);
    expect(await seriousViolations(page)).toEqual([]);
    await expect(status).toHaveAttribute("data-status", "processing", { timeout: 8_000 });
    await expect(status).toHaveText(copy.process.status.processing);

    await controlSheet(page, sheetId, "release");
    await expect(status).toHaveAttribute("data-status", "ready", { timeout: 8_000 });
    await expect(status).toHaveText(copy.process.status.ready);
    await expect(sheet.getByTestId("sheet-result")).toHaveText("3 groups · 3 elements");
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("an image-only sheet says in English why it has no vectors", async ({ page }) => {
    await signInViaApi(page, newEmail(), "en");
    const project = await createProject(page, "Scans", "en");
    await page.goto(project.url);
    await chooseFile(page, fileOf("scan.pdf", scannedPlan()), "en");
    const sheet = page.getByTestId("sheet-card");
    await expect(sheet).toHaveCount(1, { timeout: 15_000 });
    await sheet.getByLabel(copy.scale.select, { exact: true }).selectOption("100");
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByText("Scale 1:100 saved.")).toBeVisible();

    await sheet.getByRole("button", { name: copy.process.button, exact: true }).click();
    const status = sheet.getByTestId("sheet-status");
    await expect(status).toHaveText(copy.process.status.unsupported_raster, {
      timeout: 15_000,
    });
    await expect(sheet).toContainText(copy.process.outcome.raster);
  });

  test("a failed run says in English that nothing was deducted", async ({ page }) => {
    await signInViaApi(page, newEmail(), "en");
    const project = await createProject(page, "House T3", "en");
    await page.goto(project.url);
    await chooseFile(page, fileOf("plan.pdf", plan(1)), "en");
    const sheet = page.getByTestId("sheet-card");
    await expect(sheet).toHaveCount(1, { timeout: 15_000 });
    const sheetId = (await sheetStates(page, project.id))[0]?.id ?? "";
    await controlSheet(page, sheetId, "fail");
    await sheet.getByRole("button", { name: copy.process.button, exact: true }).click();
    await expect(sheet.getByTestId("sheet-status")).toHaveText(
      copy.process.status.failed,
      {
        timeout: 15_000,
      },
    );
    await expect(sheet).toContainText(copy.process.outcome.failed);
    expect(await seriousViolations(page)).toEqual([]);
  });
});
