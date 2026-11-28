import { expect, type Locator, type Page } from "@playwright/test";
import {
  balanceOf,
  chooseFile,
  controlSheet,
  createProject,
  devState,
  fileOf,
  newEmail,
  plan,
  seriousViolations,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";
import { endTrial } from "./billing-helpers";

const copy = T.projects.pt;
const status = (sheet: Locator) => sheet.getByTestId("sheet-status");
const card = (page: Page, pageNo = 1) =>
  page.locator(`[data-testid="sheet-card"][data-page="${pageNo}"]`);
const processButton = (sheet: Locator) =>
  sheet.getByRole("button", { name: copy.process.button, exact: true });

async function uploadPlan(page: Page, email: string, pages: number) {
  await signInViaApi(page, email);
  const project = await createProject(page, "Armazém");
  await page.goto(project.url);
  await chooseFile(page, fileOf("planta.pdf", plan(pages)));
  await expect(page.getByTestId("sheet-card")).toHaveCount(pages, { timeout: 15_000 });
  return { project, sheets: await sheetStates(page, project.id) };
}

test.describe("US-08: quota messages and free reprocessing", () => {
  test("US-08.6: the 6th sheet of a trial shows the trial message with a link to the prices, is not processed, and fires quota_reached", async ({
    page,
  }) => {
    const email = newEmail();
    await uploadPlan(page, email, 6);
    for (let n = 1; n <= 5; n += 1) await processButton(card(page, n)).click();
    for (let n = 1; n <= 5; n += 1) {
      await expect(status(card(page, n))).toHaveAttribute("data-status", "ready", {
        timeout: 30_000,
      });
    }
    expect(await balanceOf(page, email)).toBe(0);

    const sixth = card(page, 6);
    await processButton(sixth).click();
    const notice = sixth.getByTestId("process-notice");
    await expect(notice).toContainText(
      "Atingiu as 5 folhas da avaliação. Escolha um Passe ou um plano para continuar.",
    );
    await expect(status(sixth)).toHaveAttribute("data-status", "uploaded");
    expect(await seriousViolations(page), "trial message").toEqual([]);

    const link = notice.getByRole("link", { name: copy.process.refused.pricing });
    await expect(link).toHaveAttribute("href", "/pt/precos");
    const { events } = await devState(page);
    expect(
      events.some((e) => e.name === "quota_reached" && e.props.kind === "trial"),
    ).toBe(true);

    // The refused sheet was not charged.
    expect(await balanceOf(page, email)).toBe(0);
    await link.click();
    await expect(page).toHaveURL(/\/pt\/pricing$/);
  });

  test("US-08.5: with a zero balance the message says there are no sheets, links to /pt/precos, and the sheet is not processed", async ({
    page,
  }) => {
    // An account whose 14-day trial is over and that bought nothing, like the demo account
    // "daniel", but made here: a shared demo account would hit the sign-in limit of its e-mail
    // and share its code with the same test running twice at once (D-005).
    const email = newEmail();
    const { project } = await uploadPlan(page, email, 1);
    await endTrial(page, email);
    const sheet = card(page);
    expect(await balanceOf(page, email)).toBe(0);

    await processButton(sheet).click();
    const notice = sheet.getByTestId("process-notice");
    await expect(notice).toContainText(
      "Não tem folhas disponíveis. Compre um Passe ou escolha um plano para continuar.",
    );
    await expect(notice.getByRole("link")).toHaveAttribute("href", "/pt/precos");
    await expect(status(sheet)).toHaveAttribute("data-status", "uploaded");
    expect((await sheetStates(page, project.id))[0]?.status).toBe("uploaded");
    const { events } = await devState(page);
    expect(
      events.some((e) => e.name === "quota_reached" && e.props.kind === "trial"),
    ).toBe(true);
    expect(await seriousViolations(page), "no sheets").toEqual([]);
  });

  test("US-08.7: processing a processed sheet again charges nothing, and really runs it again", async ({
    page,
  }) => {
    const email = newEmail();
    const { sheets } = await uploadPlan(page, email, 1);
    const sheetId = sheets[0]?.id ?? "";
    const sheet = card(page);
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 10_000,
    });
    expect(await balanceOf(page, email)).toBe(4);
    await expect(sheet.getByTestId("process-hint")).toHaveText(copy.process.againHint);

    // The second time it is held half way, which proves it ran again; the balance does not move.
    await controlSheet(page, sheetId, "hold");
    await sheet.getByRole("button", { name: copy.process.again, exact: true }).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "processing", {
      timeout: 8_000,
    });
    expect(await balanceOf(page, email)).toBe(4);
    await controlSheet(page, sheetId, "release");
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 8_000,
    });
    expect(await balanceOf(page, email)).toBe(4);
    await expect(sheet.getByTestId("sheet-result")).toHaveText("3 grupos · 3 elementos");
  });

  test("US-03.3: after a scale change the quantities are 'a recalcular' until the sheet is processed again, for free", async ({
    page,
  }) => {
    const email = newEmail();
    await uploadPlan(page, email, 1);
    const sheet = card(page);
    await processButton(sheet).click();
    await expect(status(sheet)).toHaveAttribute("data-status", "ready", {
      timeout: 10_000,
    });

    await sheet.getByLabel(copy.scale.select, { exact: true }).selectOption("200");
    await sheet.getByRole("button", { name: copy.scale.confirm }).click();
    await expect(sheet.getByTestId("scale-summary")).toContainText(
      copy.scale.needsRecalc,
    );
    await expect(sheet.getByTestId("process-hint")).toHaveText(copy.process.recalcHint);

    await sheet.getByRole("button", { name: copy.process.again, exact: true }).click();
    await expect(sheet.getByTestId("scale-summary")).not.toContainText(
      copy.scale.needsRecalc,
      { timeout: 10_000 },
    );
    await expect(status(sheet)).toHaveAttribute("data-status", "ready");
    await expect(sheet.getByTestId("process-hint")).toHaveText(copy.process.againHint);
    expect(await balanceOf(page, email)).toBe(4);
  });

  test("US-08.5: the messages are in English too", async ({ page }) => {
    const email = newEmail();
    await signInViaApi(page, email, "en");
    const project = await createProject(page, "Warehouse", "en");
    await page.goto(project.url);
    await chooseFile(page, fileOf("plan.pdf", plan(6)), "en");
    await expect(page.getByTestId("sheet-card")).toHaveCount(6, { timeout: 15_000 });
    for (let n = 1; n <= 5; n += 1) {
      await card(page, n)
        .getByRole("button", { name: T.projects.en.process.button, exact: true })
        .click();
    }
    for (let n = 1; n <= 5; n += 1) {
      await expect(status(card(page, n))).toHaveAttribute("data-status", "ready", {
        timeout: 30_000,
      });
    }
    await card(page, 6)
      .getByRole("button", { name: T.projects.en.process.button, exact: true })
      .click();
    await expect(card(page, 6).getByTestId("process-notice")).toContainText(
      "You have used the 5 sheets of the trial. Choose a Pass or a plan to continue.",
    );
    await expect(
      card(page, 6).getByRole("link", { name: T.projects.en.process.refused.pricing }),
    ).toHaveAttribute("href", "/en/pricing");
    expect(await balanceOf(page, email)).toBe(0);
  });
});
