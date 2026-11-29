import { expect, type Page } from "@playwright/test";
import {
  activationOf,
  balanceOf,
  devState,
  newEmail,
  signInViaApi,
  T,
  test,
  wcagViolations,
} from "./app-helpers";

const pt = T.account.pt.sample;
const en = T.account.en.sample;

const openButton = (page: Page, name = pt.open) =>
  page.getByRole("button", { name, exact: true });

/** A new account, signed in, on the project list. */
async function newAccount(page: Page, locale: "pt" | "en" = "pt") {
  const email = newEmail();
  await page.goto(`/${locale}`);
  await signInViaApi(page, email, locale);
  await page.goto(`/${locale}/app/projetos`);
  return email;
}

test.describe("US-11: the sample project", () => {
  test("US-11.1: a new account opens a measured project with one sheet and 8 groups in under 3 s, without spending a sheet", async ({
    page,
  }) => {
    const email = await newAccount(page);
    const before = await balanceOf(page, email);
    expect(before).toBe(5);

    const started = Date.now();
    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(pt.projectName);
    // The sheet is already processed: no queue, no "Processar".
    await expect(page.getByTestId("sheet-card")).toHaveCount(1);
    await expect(page.getByTestId("sheet-status")).toHaveText("Pronta");
    await expect(page.getByTestId("sheet-result")).toContainText("8 grupos");
    expect(Date.now() - started).toBeLessThan(3_000);

    expect(await balanceOf(page, email), "the sample costs nothing").toBe(before);
    const { events } = await devState(page);
    expect(
      events.some((e) => e.name === "sample_project_opened" && e.props.created === true),
    ).toBe(true);
    expect(
      events.some((e) => e.name === "sheet_processed" && e.props.groups === 8),
      "nothing was measured: the result is stored with the app",
    ).toBe(false);
  });

  test("US-11.1: the sheet opens for review with its 8 groups drawn over the PDF, and the trust answer there never activates the account", async ({
    page,
  }) => {
    const email = await newAccount(page);
    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\//);
    await page.getByTestId("sheet-review-link").click();
    await expect(page.getByTestId("group-row")).toHaveCount(8);
    await expect(page.getByTestId("sheet-viewer")).toHaveAttribute(
      "data-status",
      "ready",
      {
        timeout: 30_000,
      },
    );
    expect(await wcagViolations(page), "the review page of the sample").toEqual([]);

    for (let n = 1; n <= 3; n += 1) {
      await page.getByRole("button", { name: `Aceitar Grupo ${n}`, exact: true }).click();
    }
    const dialog = page.getByTestId("trust-dialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Sim", exact: true }).click();
    await expect(page.getByTestId("trust-answered")).toContainText("Sim");
    expect((await activationOf(page, email)).activated).toBe(false);
    const { events } = await devState(page);
    expect(
      events.some((e) => e.name === "trust_check_answered" && e.props.sample === true),
    ).toBe(true);
  });

  test("US-11: opening it again goes to the same project, and the list keeps one", async ({
    page,
  }) => {
    await newAccount(page);
    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    const first = page.url();

    await page.goto("/pt/app/projetos");
    await openButton(page).click();
    await expect(page).toHaveURL(first);
    await page.goto("/pt/app/projetos");
    await expect(
      page.getByRole("heading", { name: pt.projectName, level: 2 }),
    ).toHaveCount(1);
  });

  test("US-11.2: deleting the sample removes only that copy and it can be opened again", async ({
    page,
  }) => {
    await newAccount(page);
    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    const first = page.url();

    await page.getByRole("button", { name: "Apagar projeto", exact: true }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Apagar projeto", exact: true })
      .click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);
    await expect(
      page.getByRole("heading", { name: pt.projectName, level: 2 }),
    ).toHaveCount(0);

    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    expect(page.url()).not.toBe(first);
    await expect(page.getByTestId("sheet-status")).toHaveText("Pronta");
  });

  test("US-02.6: another account cannot open the sample of this one", async ({
    page,
    browser,
  }) => {
    await newAccount(page);
    await openButton(page).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos\/[0-9a-f-]{36}$/);
    const url = page.url();

    const other = await browser.newContext();
    const stranger = await other.newPage();
    await stranger.goto("/pt");
    await signInViaApi(stranger, newEmail());
    const response = await stranger.goto(url);
    expect(response?.status()).toBe(404);
    await other.close();
  });

  test("it works in English, on a phone, and without a session the route says 401", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await newAccount(page, "en");
    expect(await wcagViolations(page), "the project list with the sample offer").toEqual(
      [],
    );
    await openButton(page, en.open).click();
    await expect(page).toHaveURL(/\/en\/app\/projetos\/[0-9a-f-]{36}$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(en.projectName);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "no horizontal scroll at 360 px",
    ).toBe(true);

    const anonymous = await page.context().browser()?.newContext();
    const response = await anonymous?.request.post(
      new URL("/api/account/sample", page.url()).href,
      { data: { locale: "pt" } },
    );
    expect(response?.status()).toBe(401);
    await anonymous?.close();
  });
});
