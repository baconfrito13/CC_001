import { expect, type Page } from "@playwright/test";
import {
  balanceOf,
  createProject,
  devState,
  newEmail,
  objectExists,
  seriousViolations,
  signInViaApi,
  T,
  test,
  wcagViolations,
} from "./app-helpers";
import { buy, endTrial, payments } from "./billing-helpers";

const pt = T.account.pt;
const en = T.account.en;

/** The files an account owns, as `<bucket>/<path>` (test mode only). */
async function filesOf(page: Page, email: string): Promise<string[]> {
  const response = await page.request.get(
    `/api/dev/state?files=${encodeURIComponent(email)}`,
  );
  expect(response.status(), `files of ${email}`).toBe(200);
  return ((await response.json()) as { objects: string[] }).objects;
}

async function lastMail(page: Page, to: string) {
  const response = await page.request.get(
    `/api/dev/mailbox?to=${encodeURIComponent(to)}`,
  );
  expect(response.status()).toBe(200);
  return (await response.json()) as { subject: string; text: string; count: number };
}

const eraseButton = (page: Page) => page.getByTestId("erase-account");
const confirmField = (page: Page, email: string) =>
  page.getByLabel(pt.data.erase.confirmLabel.replace("{email}", email), { exact: true });

/** A new account with the sample project (one PDF, one geometry package) and a second, empty project. */
async function accountWithData(page: Page, locale: "pt" | "en" = "pt") {
  const email = newEmail();
  await page.goto(`/${locale}`);
  await signInViaApi(page, email, locale);
  await page.goto(`/${locale}/app/projetos`);
  await page.getByTestId("open-sample").click();
  await expect(page).toHaveURL(/\/app\/projetos\/[0-9a-f-]{36}$/);
  await createProject(page, "Segundo projeto", locale);
  return email;
}

test.describe("US-15.1: exporting my data", () => {
  test("US-15.1: an account with 2 projects downloads a JSON with projects, sheets, groups and a link to each PDF in under 60 s", async ({
    page,
  }) => {
    const email = await accountWithData(page);
    await page.goto("/pt/app/conta");
    expect(await seriousViolations(page), "the account page").toEqual([]);
    expect(await wcagViolations(page), "the account page, WCAG").toEqual([]);

    const started = Date.now();
    const downloading = page.waitForEvent("download");
    await page.getByTestId("export-data").click();
    const download = await downloading;
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(download.suggestedFilename()).toMatch(
      /^rastoplan-dados-\d{4}-\d{2}-\d{2}\.json$/,
    );
    await expect(page.getByTestId("export-status")).toHaveText(pt.data.export.done);

    const path = await download.path();
    const { readFile } = await import("node:fs/promises");
    const data = JSON.parse(await readFile(path, "utf8"));
    expect(data.format).toBe("rastoplan-account-export");
    expect(data.account.email).toBe(email);
    expect(data.projects).toHaveLength(2);
    const sample = data.projects.find(
      (project: { name: string }) => project.name === pt.sample.projectName,
    );
    expect(sample.documents[0].sheets[0].groups).toHaveLength(8);
    expect(sample.documents[0].sheets[0].status).toBe("ready");
    expect(data.sheetBalance.available).toBe(5);

    // The original PDF comes as a download link, and the link works.
    const link = sample.documents[0].download.url as string;
    const pdf = await page.request.get(link);
    expect(pdf.status()).toBe(200);
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    // Nothing internal leaks into the file.
    // (The download link itself is the one place a file's address appears, and it is signed.)
    const withoutLinks = JSON.stringify(data).replace(/"url":"[^"]*"/g, '"url":"…"');
    expect(withoutLinks).not.toMatch(/storagePath|styleKey|\.rgeo|uploads\//);

    const { events } = await devState(page);
    expect(
      events.some((e) => e.name === "account_export_requested" && e.props.projects === 2),
    ).toBe(true);
  });

  test("US-15.1: the export is for the signed-in account only, and needs a session and the same origin", async ({
    page,
    request,
  }) => {
    await accountWithData(page);
    const anonymous = await request.post("/api/account/export", {
      data: { locale: "pt" },
    });
    expect(anonymous.status()).toBe(401);
    const forged = await page.request.post("/api/account/export", {
      headers: { origin: "https://evil.example" },
      data: { locale: "pt" },
    });
    expect(forged.status()).toBe(403);
  });
});

test.describe("US-15.2: erasing the account", () => {
  test("US-15.2: with an active subscription, confirming the email cancels it, removes the data and the files, signs out and emails the confirmation", async ({
    page,
  }) => {
    const email = await accountWithData(page);
    await endTrial(page, email);
    await buy(page, "independente");
    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("subscription")).toHaveAttribute(
      "data-status",
      "active",
    );
    const files = await filesOf(page, email);
    expect(files.length).toBe(2);

    await confirmField(page, email).fill(email.toUpperCase());
    await expect(eraseButton(page)).toBeEnabled();
    await confirmField(page, email).fill("outra@pessoa.pt");
    await expect(eraseButton(page)).toBeDisabled();

    await confirmField(page, email).fill(email);
    await eraseButton(page).click();
    await expect(page.getByTestId("account-deleted")).toContainText(
      pt.data.erase.done.replace("{email}", email),
    );

    // The session is gone: the account area asks to sign in.
    await page.goto("/pt/app/conta");
    await expect(page).toHaveURL(/\/pt\/entrar/);

    // The data, the files, the subscription: gone.
    for (const key of files) {
      expect(await objectExists(page, key), key).toBe(false);
    }
    const gone = await page.request.get(
      `/api/dev/state?balance=${encodeURIComponent(email)}`,
    );
    expect(gone.status()).toBe(404);
    const mail = await lastMail(page, email);
    expect(mail.subject).toBe("A sua conta Rastoplan foi apagada");
    expect(mail.text).toContain("foi apagada");
    expect(mail.text).not.toContain(pt.sample.projectName);

    const { events } = await devState(page);
    expect(
      events.some(
        (e) => e.name === "account_deleted" && e.props.had_subscription === true,
      ),
    ).toBe(true);
  });

  test("US-15.2: an account without a subscription is erased too, with its sample, its second project and every file", async ({
    page,
  }) => {
    const email = await accountWithData(page);
    const files = await filesOf(page, email);
    expect(files.length).toBe(2);
    await page.goto("/pt/app/conta");
    await confirmField(page, email).fill(email);
    await eraseButton(page).click();
    await expect(page.getByTestId("account-deleted")).toBeVisible();

    for (const key of files) {
      expect(await objectExists(page, key), key).toBe(false);
    }
    // The cookie that was valid a moment ago opens nothing: not the pages, not the API.
    const api = await page.request.post("/api/projects", {
      headers: { origin: new URL(page.url()).origin },
      data: { name: "Depois de apagar" },
    });
    expect(api.status()).toBe(401);
    await page.goto("/pt/app/projetos");
    await expect(page).toHaveURL(/\/pt\/entrar/);
    const { events } = await devState(page);
    expect(
      events.some(
        (e) => e.name === "account_deleted" && e.props.had_subscription === false,
      ),
    ).toBe(true);
  });

  test("US-08.12: while a payment dispute is open the account cannot be erased, and nothing is lost", async ({
    page,
  }) => {
    const email = await accountWithData(page);
    await endTrial(page, email);
    await buy(page, "pass-20");
    await payments(page, { action: "dispute_open", email });
    await page.goto("/pt/app/conta");
    await confirmField(page, email).fill(email);
    await eraseButton(page).click();
    await expect(page.getByTestId("erase-error")).toHaveText(pt.data.erase.errors.frozen);
    expect((await filesOf(page, email)).length).toBe(2);
    await page.goto("/pt/app/projetos");
    await expect(
      page.getByRole("heading", { name: pt.sample.projectName, level: 2 }),
    ).toHaveCount(1);
  });

  test("US-15.2: the server asks for the email again: a wrong one is refused with 422 and nothing is erased", async ({
    page,
  }) => {
    const email = await accountWithData(page);
    const refused = await page.request.post("/api/account/delete", {
      headers: { origin: new URL(page.url()).origin },
      data: { locale: "pt", confirmEmail: "outra@pessoa.pt" },
    });
    expect(refused.status()).toBe(422);
    expect(await balanceOf(page, email)).toBe(5);
    const noOrigin = await page.request.post("/api/account/delete", {
      headers: { origin: "https://evil.example" },
      data: { locale: "pt", confirmEmail: email },
    });
    expect(noOrigin.status()).toBe(403);
    expect(await balanceOf(page, email)).toBe(5);
  });

  test("the account page works in English, with the keyboard and on a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    const email = await accountWithData(page, "en");
    await page.goto("/en/app/conta");
    await expect(
      page.getByRole("heading", { name: en.data.title, level: 2 }),
    ).toBeVisible();
    expect(await wcagViolations(page), "the account page in English").toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
      "no horizontal scroll at 360 px",
    ).toBe(true);

    // Keyboard: tab to the field, type, tab to the button, press Enter on the form.
    const field = page.getByLabel(en.data.erase.confirmLabel.replace("{email}", email), {
      exact: true,
    });
    await field.focus();
    await page.keyboard.type(email);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("account-deleted")).toContainText(
      en.data.erase.done.replace("{email}", email),
    );
  });
});
