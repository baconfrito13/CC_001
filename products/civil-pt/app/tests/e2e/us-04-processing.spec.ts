import { expect, type Locator, type Page } from "@playwright/test";
import {
  balanceOf,
  chooseFile,
  controlSheet,
  createProject,
  devState,
  dominantStylePlan,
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

const copy = T.projects.pt;
const status = (sheet: Locator) => sheet.getByTestId("sheet-status");
const card = (page: Page, pageNo = 1) =>
  page.locator(`[data-testid="sheet-card"][data-page="${pageNo}"]`);
const processButton = (sheet: Locator) =>
  sheet.getByRole("button", { name: copy.process.button, exact: true });

/** A new account (5 trial sheets) with a project holding `bytes`, as the person would do it. */
async function startWith(page: Page, bytes: Buffer, pages = 1) {
  const email = newEmail();
  await signInViaApi(page, email);
  const project = await createProject(page, "Moradia T3");
  await page.goto(project.url);
  await chooseFile(page, fileOf("planta.pdf", bytes));
  await expect(page.getByTestId("sheet-card")).toHaveCount(pages, { timeout: 15_000 });
  const sheets = await sheetStates(page, project.id);
  return { email, project, sheets };
}

/** The sheets that have no scale in their title block: choose 1:100 as a person would. */
async function chooseScale(sheet: Locator, value = "100") {
  await sheet.getByLabel(copy.scale.select, { exact: true }).selectOption(value);
  await sheet.getByRole("button", { name: copy.scale.confirm }).click();
  await expect(sheet.getByText(`Escala 1:${value} guardada.`)).toBeVisible();
}

test.describe("US-04: processing a sheet", () => {
  test("US-04.5: the sheet goes through 'Em fila', 'A processar' and 'Pronta' without reloading the page, and shows what it found", async ({
    page,
  }) => {
    const { email, sheets } = await startWith(page, plan(1));
    const sheetId = sheets[0]?.id ?? "";
    const sheet = card(page);
    await expect(status(sheet)).toHaveText(copy.process.status.uploaded);
    await controlSheet(page, sheetId, "hold");
    // A mark that a reload would erase: the page below is the same page throughout.
    await page.evaluate(() => Reflect.set(window, "__same_page", true));

    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "queued");
    await expect(status(sheet)).toHaveText("Em fila");
    await expect(processButton(sheet)).toBeDisabled();

    // The run is held after it was claimed: the page learns it within its 3 s poll.
    await expect(status(sheet)).toHaveAttribute("data-status", "processing", {
      timeout: 8_000,
    });
    await expect(status(sheet)).toHaveText("A processar");
    expect(await balanceOf(page, email)).toBe(4);

    await controlSheet(page, sheetId, "release");
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 8_000,
    });
    await expect(status(sheet)).toHaveText("Pronta");
    await expect(sheet.getByTestId("sheet-result")).toHaveText("3 grupos · 3 elementos");
    await expect(
      sheet.getByRole("button", { name: copy.process.again, exact: true }),
    ).toBeEnabled();
    expect(await page.evaluate(() => Reflect.get(window, "__same_page"))).toBe(true);
    expect(await balanceOf(page, email)).toBe(4);

    const { events } = await devState(page);
    expect(
      events.some(
        (e) =>
          e.name === "sheet_processed" &&
          e.props.groups === 3 &&
          e.props.elements === 3 &&
          e.props.dominant_share_bucket === "30-40",
      ),
    ).toBe(true);
  });

  test("US-04.5: closing the tab does not stop the sheet; the state and the result are there when coming back", async ({
    page,
    context,
  }) => {
    const { project, sheets } = await startWith(page, plan(1));
    const sheetId = sheets[0]?.id ?? "";
    await controlSheet(page, sheetId, "hold");
    await processButton(card(page)).click();
    await expect(status(card(page))).toHaveAttribute("data-status", "queued");
    await page.close();

    // Later, from a new tab of the same signed-in browser.
    const back = await context.newPage();
    await controlSheet(back, sheetId, "release");
    await back.goto(project.url);
    await expect(status(card(back))).toHaveAttribute("data-status", "ready", {
      timeout: 10_000,
    });
    await expect(card(back).getByTestId("sheet-result")).toHaveText(
      "3 grupos · 3 elementos",
    );

    // And it stays: a fresh load of the page shows it straight away.
    await back.reload();
    await expect(status(card(back))).toHaveAttribute("data-status", "ready");
    await expect(card(back).getByTestId("sheet-result")).toBeVisible();
  });

  test("US-04.4: an internal failure shows the exact message, the sheet is not charged, and it can be tried again", async ({
    page,
  }) => {
    const { email, sheets } = await startWith(page, plan(1));
    const sheetId = sheets[0]?.id ?? "";
    const sheet = card(page);
    await controlSheet(page, sheetId, "fail");

    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "failed", {
      timeout: 10_000,
    });
    await expect(status(sheet)).toHaveText("Falhou");
    await expect(sheet.getByTestId("sheet-outcome")).toHaveText(
      "Não foi possível processar esta folha. Tente de novo; não foi descontada nenhuma folha.",
    );
    expect(await balanceOf(page, email)).toBe(5);
    expect(await seriousViolations(page), "failed sheet").toEqual([]);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) => e.name === "sheet_processing_failed" && e.props.reason === "internal",
      ),
    ).toBe(true);

    // Nothing was kept against the sheet: asking again works and charges once.
    await expect(processButton(sheet)).toBeEnabled();
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 10_000,
    });
    await expect(sheet.getByTestId("sheet-outcome")).toHaveCount(0);
    expect(await balanceOf(page, email)).toBe(4);
  });

  test("US-04.2: an image-only sheet shows the exact message and is not charged", async ({
    page,
  }) => {
    const { email } = await startWith(page, scannedPlan());
    const sheet = card(page);
    await chooseScale(sheet);
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "unsupported_raster", {
      timeout: 10_000,
    });
    await expect(sheet.getByTestId("sheet-outcome")).toHaveText(
      "Esta folha é uma imagem e não tem geometria vetorial. O MVP mede apenas PDF vetorial exportado de CAD.",
    );
    expect(await balanceOf(page, email)).toBe(5);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) =>
          e.name === "sheet_unsupported_raster" &&
          e.props.pages === 1 &&
          e.props.reason === "raster",
      ),
    ).toBe(true);
  });

  test("US-04.6: a sheet with one dominant style shows its share, is not charged, and fires the event with dominant_share 0.95", async ({
    page,
  }) => {
    const { email } = await startWith(page, dominantStylePlan());
    const sheet = card(page);
    await chooseScale(sheet);
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "low_diversity", {
      timeout: 15_000,
    });
    await expect(sheet.getByTestId("sheet-outcome")).toHaveText(
      "Esta folha tem um grupo dominante (95 % dos elementos): os estilos não a separam em itens medíveis.",
    );
    expect(await balanceOf(page, email)).toBe(5);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) =>
          e.name === "sheet_low_style_diversity" &&
          e.props.dominant_share === 0.95 &&
          e.props.dominant_share_bucket === "90-100",
      ),
    ).toBe(true);
    expect(await seriousViolations(page), "refused sheet").toEqual([]);
  });

  test("US-04.5: the state of a sheet is announced to assistive technology and the pages stay accessible in every state", async ({
    page,
  }) => {
    const { sheets } = await startWith(page, plan(1));
    const sheetId = sheets[0]?.id ?? "";
    const sheet = card(page);
    // The status is a live region, so a screen reader hears "Em fila" -> "A processar" -> "Pronta".
    await expect(status(sheet)).toHaveAttribute("role", "status");
    await expect(status(sheet)).toHaveAttribute("aria-live", "polite");
    expect(await seriousViolations(page), "uploaded").toEqual([]);

    await controlSheet(page, sheetId, "hold");
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "processing", {
      timeout: 8_000,
    });
    expect(await seriousViolations(page), "processing").toEqual([]);

    await controlSheet(page, sheetId, "release");
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 8_000,
    });
    expect(await seriousViolations(page), "ready").toEqual([]);

    // Keyboard only: the button of a processed sheet is reachable and Enter starts it again.
    const again = sheet.getByRole("button", { name: copy.process.again });
    await controlSheet(page, sheetId, "hold");
    await again.focus();
    await expect(again).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(status(sheet)).toHaveAttribute("data-status", "queued");
    await controlSheet(page, sheetId, "release");
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 8_000,
    });
  });
});
