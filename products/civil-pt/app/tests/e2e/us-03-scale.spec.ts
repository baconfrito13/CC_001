import AxeBuilder from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";
import { demoFixtures } from "../../src/lib/data/fixtures";
import {
  chooseFile,
  createProject,
  devState,
  fileOf,
  newEmail,
  pdf,
  plan,
  processedSheets,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";

const copy = T.projects.pt;
const NOT_DETECTED = "Escala não detetada. Escolha a escala para continuar.";

const card = (page: Page, pageNo: number) =>
  page.locator(`[data-testid="sheet-card"][data-page="${pageNo}"]`);
const process = (sheet: Locator) =>
  sheet.getByRole("button", { name: copy.process.button });
const select = (sheet: Locator) => sheet.getByLabel(copy.scale.select, { exact: true });

async function projectWithPlan(page: Page, pages: (string | null)[]) {
  await signInViaApi(page, newEmail());
  const project = await createProject(page, "Moradia T3");
  await page.goto(project.url);
  await chooseFile(page, fileOf("planta.pdf", pdf(pages)));
  await expect(page.getByTestId("sheet-card")).toHaveCount(pages.length, {
    timeout: 15_000,
  });
  return project;
}

test.describe("US-03: the scale of a sheet", () => {
  test("US-03.1: 'ESC. 1/100' in the title block is suggested as 1:100 and marked 'detetada'", async ({
    page,
  }) => {
    await projectWithPlan(page, ["PLANTA DO PISO 0   ESC. 1/100", "ESCALA 1:50", null]);

    await expect(card(page, 1).getByTestId("scale-summary")).toContainText(
      "Escala: 1:100",
    );
    await expect(card(page, 1).getByTestId("scale-summary")).toContainText(
      copy.scale.detected,
    );
    await expect(card(page, 2).getByTestId("scale-summary")).toContainText(
      "Escala: 1:50",
    );
    await expect(select(card(page, 1))).toHaveValue("100");
    await expect(select(card(page, 2))).toHaveValue("50");
    // a detected scale is enough to process
    await expect(process(card(page, 1))).toBeEnabled();
    await expect(process(card(page, 2))).toBeEnabled();
    // and nothing is shown as "not detected" for them
    await expect(card(page, 1).getByText(NOT_DETECTED)).toHaveCount(0);
  });

  test("US-03.1: confirming the detected scale keeps it 'detetada' and records source=detected", async ({
    page,
  }) => {
    await projectWithPlan(page, ["ESC. 1/100"]);
    const sheet = card(page, 1);
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByText("Escala 1:100 guardada.")).toBeVisible();
    await expect(sheet.getByTestId("scale-summary")).toContainText(copy.scale.detected);
    expect(
      (await devState(page)).events.some(
        (e) =>
          e.name === "scale_set" &&
          e.props.source === "detected" &&
          e.props.ratio === 100,
      ),
    ).toBe(true);
  });

  test("US-03.2: a sheet with no scale text says so, 'Processar' stays disabled until a scale is chosen", async ({
    page,
  }) => {
    const project = await projectWithPlan(page, ["PLANTA SEM ESCALA", null]);
    const sheet = card(page, 1);

    await expect(sheet.getByText(NOT_DETECTED)).toBeVisible();
    await expect(process(sheet)).toBeDisabled();
    await expect(sheet.getByText(copy.process.needsScale)).toBeVisible();

    // the choices: 1:50, 1:100, 1:200, 1:500 and a custom value
    const options = await select(sheet).locator("option").allTextContents();
    expect(options).toEqual([
      copy.scale.choose,
      "1:50",
      "1:100",
      "1:200",
      "1:500",
      copy.scale.custom,
    ]);
    // nothing to confirm until something is chosen
    await expect(sheet.getByRole("button", { name: copy.scale.confirm })).toBeDisabled();

    await select(sheet).selectOption("50");
    await expect(process(sheet)).toBeDisabled(); // chosen but not confirmed yet
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByTestId("scale-summary")).toContainText("Escala: 1:50");
    await expect(sheet.getByTestId("scale-summary")).toContainText(copy.scale.manual);
    await expect(process(sheet)).toBeEnabled();
    await expect(sheet.getByText(NOT_DETECTED)).toHaveCount(0);

    // the other sheet is still waiting
    await expect(card(page, 2).getByText(NOT_DETECTED)).toBeVisible();
    await expect(process(card(page, 2))).toBeDisabled();

    // it is saved: still there after a reload
    await page.goto(project.url);
    await expect(card(page, 1).getByTestId("scale-summary")).toContainText(
      "Escala: 1:50",
    );
    await expect(process(card(page, 1))).toBeEnabled();
    await expect(process(card(page, 2))).toBeDisabled();
  });

  test("US-03.2: a custom scale from 1:1 to 1:10000 is accepted, anything else is refused with a message", async ({
    page,
  }) => {
    await projectWithPlan(page, [null]);
    const sheet = card(page, 1);
    await select(sheet).selectOption("custom");
    const custom = sheet.getByLabel(copy.scale.customLabel);
    const confirm = sheet.getByRole("button", { name: copy.scale.confirm });

    for (const bad of ["0", "10001", "abc", "", "12.5", "-3"]) {
      await custom.fill(bad);
      await confirm.click();
      await expect(sheet.getByText(copy.scale.invalid), bad).toBeVisible();
      await expect(process(sheet)).toBeDisabled();
    }
    for (const good of ["1", "10000", "250"]) {
      await custom.fill(good);
      await confirm.click();
      await expect(sheet.getByText(`Escala 1:${good} guardada.`)).toBeVisible();
      await expect(sheet.getByTestId("scale-summary")).toContainText(`Escala: 1:${good}`);
    }
    await expect(process(sheet)).toBeEnabled();
  });

  test("US-03.2: 'Processar' on a sheet with a scale starts processing it (the sheet leaves 'Carregada')", async ({
    page,
  }) => {
    await projectWithPlan(page, ["ESC. 1/200"]);
    const sheet = card(page, 1);
    await expect(sheet.getByTestId("sheet-status")).toHaveText(
      copy.process.status.uploaded,
    );
    await process(sheet).click();
    // The sheet has one pen only, so the engine refuses it (US-04.6); what matters here is that
    // the request was accepted and the sheet moved on.
    await expect(sheet.getByTestId("sheet-status")).not.toHaveText(
      copy.process.status.uploaded,
    );
  });

  test("US-03.3: a manual value prevails over the detected one and is recorded as manual", async ({
    page,
  }) => {
    await projectWithPlan(page, ["ESC. 1/100"]);
    const sheet = card(page, 1);
    await select(sheet).selectOption("200");
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByTestId("scale-summary")).toContainText("Escala: 1:200");
    await expect(sheet.getByTestId("scale-summary")).toContainText(copy.scale.manual);
    await expect(sheet.getByTestId("scale-summary")).not.toContainText(
      copy.scale.detected,
    );
    // no quantities exist yet for this sheet, so there is nothing to recalculate
    await expect(sheet.getByTestId("scale-summary")).not.toContainText(
      copy.scale.needsRecalc,
    );
    expect(
      (await devState(page)).events.some(
        (e) =>
          e.name === "scale_set" && e.props.source === "manual" && e.props.ratio === 200,
      ),
    ).toBe(true);
  });

  test("US-03.3: quantities already computed are marked 'a recalcular' when the scale changes (a sheet processed at the detected 1:100)", async ({
    page,
  }) => {
    // The account, the project and the processed sheet are this test's own: the scale of a shared
    // demo sheet would stay at 1:200 after the first run and make every repetition fail (D-005).
    const { project, sheets } = await processedSheets(page, plan(2), {
      pages: 2,
      process: false,
    });
    const first = sheets[0];
    expect(first, "the first sheet of the upload").toBeDefined();
    // Processed with the scale the page announced, never confirmed by hand: "detected", not manual.
    const queued = await page.request.post(`/api/sheets/${first?.id}/process`, {
      headers: { "content-type": "application/json", origin: new URL(page.url()).origin },
    });
    expect([200, 202]).toContain(queued.status());
    await expect
      .poll(
        async () =>
          (await sheetStates(page, project.id)).find((s) => s.id === first?.id)?.status,
        { timeout: 60_000, intervals: [500] },
      )
      .toBe("ready");
    await page.goto(project.url);

    const sheet = card(page, 1);
    await expect(sheet.getByTestId("scale-summary")).toContainText("Escala: 1:100");
    await expect(sheet.getByTestId("scale-summary")).toContainText(copy.scale.detected);
    await expect(sheet.getByTestId("scale-summary")).not.toContainText(
      copy.scale.needsRecalc,
    );

    await select(sheet).selectOption("200");
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByTestId("scale-summary")).toContainText("Escala: 1:200");
    await expect(sheet.getByTestId("scale-summary")).toContainText(copy.scale.manual);
    await expect(sheet.getByTestId("scale-summary")).toContainText(
      copy.scale.needsRecalc,
    );
    expect(
      (await devState(page)).events.some(
        (e) =>
          e.name === "scale_set" && e.props.source === "manual" && e.props.ratio === 200,
      ),
    ).toBe(true);

    // the mark survives a reload; the other sheet of the file (not processed) is not marked
    await page.reload();
    await expect(card(page, 1).getByTestId("scale-summary")).toContainText(
      copy.scale.needsRecalc,
    );
    await select(card(page, 2)).selectOption("500");
    await card(page, 2).getByRole("button", { name: copy.scale.confirm }).click();
    await expect(card(page, 2).getByTestId("scale-summary")).toContainText(
      "Escala: 1:500",
    );
    await expect(card(page, 2).getByTestId("scale-summary")).not.toContainText(
      copy.scale.needsRecalc,
    );
  });

  test("US-03: the scale can be chosen and confirmed from the keyboard", async ({
    page,
  }) => {
    await projectWithPlan(page, [null]);
    const sheet = card(page, 1);
    await select(sheet).focus();
    await page.keyboard.press("ArrowDown"); // 1:50
    await page.keyboard.press("ArrowDown"); // 1:100
    await page.keyboard.press("Tab");
    await expect(sheet.getByRole("button", { name: copy.scale.confirm })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(sheet.getByTestId("scale-summary")).toContainText("Escala: 1:100");
  });

  test("US-03: the English interface says the same in English", async ({ page }) => {
    await signInViaApi(page, newEmail(), "en");
    const project = await createProject(page, "House", "en");
    await page.goto(project.url);
    await chooseFile(page, fileOf("plan.pdf", pdf([null])), "en");
    const en = T.projects.en;
    const sheet = card(page, 1);
    await expect(
      sheet.getByText("Scale not detected. Choose the scale to continue."),
    ).toBeVisible();
    await expect(sheet.getByRole("button", { name: en.process.button })).toBeDisabled();
  });
});

test.describe("US-03: accessibility (axe)", () => {
  const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  const serious = async (page: Page) =>
    (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`${scheme} mode`, () => {
      test.use({ colorScheme: scheme });

      test("sheet cards with a detected scale, no scale, a custom field and an error have no serious or critical violations", async ({
        page,
      }) => {
        await projectWithPlan(page, ["ESC. 1/100", null]);
        await page.getByRole("button", { name: /Reject|Rejeitar/ }).click();
        await expect(page.getByTestId("sheet-thumbnail")).toHaveCount(2, {
          timeout: 15_000,
        });
        expect(await serious(page), "cards").toEqual([]);

        const sheet = card(page, 2);
        await select(sheet).selectOption("custom");
        expect(await serious(page), "custom field").toEqual([]);
        await sheet.getByLabel(copy.scale.customLabel).fill("0");
        await sheet.getByRole("button", { name: copy.scale.confirm }).click();
        await expect(sheet.getByText(copy.scale.invalid)).toBeVisible();
        expect(await serious(page), "error").toEqual([]);

        // The demo project of "bruno" (a processed sheet, a missing file behind it). One test
        // only: two tests signing in as the same demo account at once would share its code.
        if (scheme === "light") {
          const bruno = demoFixtures.users[1];
          await page.context().clearCookies();
          await signInViaApi(page, bruno?.email ?? "");
          await page.goto(`/pt/app/projetos/${demoFixtures.projects[2]?.id}`);
          await expect(page.getByTestId("sheet-card").first()).toBeVisible();
          await expect(page.getByTestId("sheet-card").first()).toContainText(
            copy.process.status.ready,
          );
          expect(await serious(page), "demo project").toEqual([]);
        }
      });
    });
  }
});
