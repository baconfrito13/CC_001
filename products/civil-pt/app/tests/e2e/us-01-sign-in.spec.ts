import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";
import { devState, newEmail, readLogin, T, test } from "./app-helpers";

const pt = T.auth.pt;
const en = T.auth.en;

async function askForCode(page: Page, email: string, locale: "pt" | "en" = "pt") {
  const copy = T.auth[locale].login;
  await page.goto(`/${locale}/entrar`);
  await page.getByLabel(copy.emailLabel).fill(email);
  await page.getByRole("button", { name: copy.sendCode }).click();
  await expect(page.getByLabel(copy.codeLabel)).toBeVisible();
}

async function typeCode(page: Page, code: string, locale: "pt" | "en" = "pt") {
  const copy = T.auth[locale].login;
  await page.getByLabel(copy.codeLabel).fill(code);
  await page.getByRole("button", { name: copy.verify }).click();
}

const wrong = (code: string) => (code === "000000" ? "111111" : "000000");

test.describe("US-01: sign in with the email", () => {
  test("US-01.1: asking for a code emails a 6-digit code and a link; the link shows 'Confirmar entrada' and only its button signs in", async ({
    page,
  }) => {
    const email = newEmail();
    const before = (await devState(page)).events.filter(
      (e) => e.name === "signup_completed",
    ).length;
    await askForCode(page, email);

    const { code, link } = await readLogin(page, email);
    expect(code).toMatch(/^\d{6}$/);

    // Opening the link shows the confirmation page, and nobody is signed in yet.
    await page.goto(link);
    await expect(
      page.getByRole("heading", { level: 1, name: pt.confirm.title }),
    ).toBeVisible();
    expect(await page.context().cookies()).toEqual([]);
    const toProjects = await page.request.get("/pt/app/projetos", { maxRedirects: 0 });
    expect(toProjects.status()).toBe(302);

    // Only the button creates the session, and it lands in the signed-in area in a moment.
    await page.getByRole("button", { name: pt.confirm.button }).click();
    await expect(page).toHaveURL(/\/pt\/app(\/projetos)?$/, { timeout: 3_000 });
    await expect(
      page.getByRole("heading", { level: 1, name: T.projects.pt.list.title }),
    ).toBeVisible();
    const session = (await page.context().cookies()).find((c) => c.name === "rp_session");
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");

    // signup_completed was recorded for this sign-up. Other tests sign up at the same time, so
    // the exact count ("fires once") is proved in the unit tests of the auth service.
    const after = (await devState(page)).events.filter(
      (e) => e.name === "signup_completed",
    );
    expect(after.length).toBeGreaterThanOrEqual(before + 1);
    expect(after.some((e) => e.props.method === "link" && e.props.locale === "pt")).toBe(
      true,
    );
  });

  test("US-01.2: typing the code on the page signs in without opening the link", async ({
    page,
  }) => {
    const email = newEmail();
    await askForCode(page, email);
    const { code } = await readLogin(page, email);
    await typeCode(page, code);
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/, { timeout: 3_000 });
    await expect(page.getByText(email)).toBeVisible();
  });

  test("US-01.3: a mail scanner that fetches the link (and follows redirects) does not use the token", async ({
    page,
    playwright,
  }) => {
    const email = newEmail();
    await askForCode(page, email);
    const { link } = await readLogin(page, email);

    // The scanner has its own HTTP client: no cookies, GET only, follows redirects.
    const scanner = await playwright.request.newContext({
      extraHTTPHeaders: { "user-agent": "SafeLinks/1.0" },
    });
    for (let i = 0; i < 3; i += 1) {
      const scanned = await scanner.get(link, { maxRedirects: 10 });
      expect(scanned.status()).toBe(200);
      expect(await scanned.text()).toContain(pt.confirm.button);
    }
    await scanner.dispose();

    // The person opens the link afterwards and signs in with the button.
    await page.goto(link);
    await page.getByRole("button", { name: pt.confirm.button }).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/, { timeout: 3_000 });
  });

  test("US-01.4: an incomplete email shows the message and nothing is sent", async ({
    page,
  }) => {
    await page.goto("/pt/entrar");
    await page.getByLabel(pt.login.emailLabel).fill("ana@empresa");
    await page.getByRole("button", { name: pt.login.sendCode }).click();
    await expect(page.locator("#login-error")).toHaveText(
      "Introduza um endereço de email válido.",
    );
    await expect(page.getByLabel(pt.login.codeLabel)).toHaveCount(0);
    const mailbox = await page.request.get("/api/dev/mailbox?to=ana%40empresa.pt");
    expect(mailbox.status()).toBe(404); // and nothing was sent to anything that looks like it
    // the same in English
    await page.goto("/en/entrar");
    await page.getByLabel(en.login.emailLabel).fill("ana");
    await page.getByRole("button", { name: en.login.sendCode }).click();
    await expect(page.locator("#login-error")).toHaveText(en.login.invalidEmail);
  });

  test("US-01.5: a code that was already used shows the message and gives no session", async ({
    page,
  }) => {
    const email = newEmail();
    await askForCode(page, email);
    const { code } = await readLogin(page, email);
    await typeCode(page, code);
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);

    // use it a second time in a fresh browser context: it is dead
    const other = await page
      .context()
      .browser()
      ?.newContext({ extraHTTPHeaders: { "x-forwarded-for": "10.9.9.9" } });
    if (!other) throw new Error("no browser");
    const second = await other.newPage();
    await second.goto("http://localhost:3100/pt/entrar");
    await second.getByLabel(pt.login.emailLabel).fill(email);
    await second.getByRole("button", { name: pt.login.sendCode }).click();
    await typeCode(second, code);
    await expect(second.locator("#login-error")).toHaveText(
      "Este código expirou ou já foi usado. Peça um novo.",
    );
    expect((await other.cookies()).find((c) => c.name === "rp_session")).toBeUndefined();
    await other.close();
  });

  test("US-01.5: the link of an email cannot be used twice either", async ({ page }) => {
    const email = newEmail();
    await askForCode(page, email);
    const { link } = await readLogin(page, email);
    await page.goto(link);
    await page.getByRole("button", { name: pt.confirm.button }).click();
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);
    await page.context().clearCookies();

    await page.goto(link);
    await page.getByRole("button", { name: pt.confirm.button }).click();
    await expect(page).toHaveURL(/\/pt\/entrar\?erro=expired$/);
    await expect(page.locator("#login-error")).toHaveText(
      "Este código expirou ou já foi usado. Peça um novo.",
    );
    expect(
      (await page.context().cookies()).find((c) => c.name === "rp_session"),
    ).toBeUndefined();
  });

  test("US-01.6: five wrong codes lock the email, the sixth try is refused even with the right code", async ({
    page,
  }) => {
    const email = newEmail();
    await askForCode(page, email);
    const { code } = await readLogin(page, email);
    for (let attempt = 1; attempt <= 4; attempt += 1) {
      await typeCode(page, wrong(code));
      await expect(page.locator("#login-error")).toHaveText(pt.login.codeExpired);
    }
    await typeCode(page, wrong(code));
    await expect(page.locator("#login-error")).toHaveText(
      "Demasiadas tentativas. Peça um novo código dentro de 15 minutos.",
    );
    // the sixth, with the code that WAS valid
    await typeCode(page, code);
    await expect(page.locator("#login-error")).toHaveText(pt.login.tooManyAttempts);
    expect(
      (await page.context().cookies()).find((c) => c.name === "rp_session"),
    ).toBeUndefined();
  });

  test("US-01.7: without a session /pt/app/projetos redirects (302) to /pt/entrar", async ({
    request,
  }) => {
    const response = await request.get("/pt/app/projetos", { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    const location = new URL(response.headers().location ?? "", "http://x");
    expect(location.pathname).toBe("/pt/entrar");
    expect(location.searchParams.get("next")).toBe("/pt/app/projetos");
    for (const path of [
      "/pt/app",
      "/en/app/projetos",
      "/pt/app/projetos/3f2a1c9e-0000-4000-8000-000000000001",
    ]) {
      expect((await request.get(path, { maxRedirects: 0 })).status(), path).toBe(302);
    }
  });

  test("US-01.7 / T-14: after signing in you land where you were going, and a foreign next is ignored", async ({
    page,
  }) => {
    const email = newEmail();
    await page.goto("/pt/app/projetos");
    await expect(page).toHaveURL(/\/pt\/entrar\?next=%2Fpt%2Fapp%2Fprojetos$/);
    await page.getByLabel(pt.login.emailLabel).fill(email);
    await page.getByRole("button", { name: pt.login.sendCode }).click();
    await typeCode(page, (await readLogin(page, email)).code);
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);

    // a hostile next in the address is never followed
    const second = newEmail();
    await page.context().clearCookies();
    await page.goto("/pt/entrar?next=https%3A%2F%2Fevil.example%2F");
    await page.getByLabel(pt.login.emailLabel).fill(second);
    await page.getByRole("button", { name: pt.login.sendCode }).click();
    await typeCode(page, (await readLogin(page, second)).code);
    await expect(page).toHaveURL(/localhost:3100\/pt\/app\/projetos$/);
  });

  test("signing out ends the session and the signed-in area is closed again", async ({
    page,
  }) => {
    const email = newEmail();
    await askForCode(page, email);
    await typeCode(page, (await readLogin(page, email)).code);
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);
    await page.getByRole("button", { name: pt.shell.signOut }).click();
    await expect(page).toHaveURL(/\/pt\/entrar$/);
    const response = await page.request.get("/pt/app/projetos", { maxRedirects: 0 });
    expect(response.status()).toBe(302);
  });

  test("the whole form works from the keyboard", async ({ page }) => {
    const email = newEmail();
    await page.goto("/pt/entrar");
    await page.getByLabel(pt.login.emailLabel).focus();
    await page.keyboard.type(email);
    await page.keyboard.press("Enter");
    const codeField = page.getByLabel(pt.login.codeLabel);
    await expect(codeField).toBeFocused();
    await page.keyboard.type((await readLogin(page, email)).code);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/pt\/app\/projetos$/);
  });

  test("the English page uses the English copy and the email arrives in English", async ({
    page,
  }) => {
    const email = newEmail();
    await askForCode(page, email, "en");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      /Sign in to Rastoplan/,
    );
    const response = await page.request.get(
      `/api/dev/mailbox?to=${encodeURIComponent(email)}`,
    );
    expect(((await response.json()) as { subject: string }).subject).toContain(
      "sign-in code",
    );
    await typeCode(page, (await readLogin(page, email)).code, "en");
    await expect(page).toHaveURL(/\/en\/app\/projetos$/);
  });
});

test.describe("US-01: accessibility (axe)", () => {
  const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];
  const serious = async (page: Page) =>
    (await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => ({ id: v.id, nodes: v.nodes.map((n) => n.target.join(" ")) }));

  for (const scheme of ["light", "dark"] as const) {
    test.describe(`${scheme} mode`, () => {
      test.use({ colorScheme: scheme });

      test("sign-in, code step, error state and confirmation page have no serious or critical violations", async ({
        page,
      }) => {
        for (const locale of ["pt", "en"] as const) {
          await page.goto(`/${locale}/entrar`);
          // the answer to the banner is remembered, so it is asked once per test
          if (locale === "pt")
            await page.getByRole("button", { name: /Reject|Rejeitar/ }).click();
          expect(await serious(page), `${locale} email step`).toEqual([]);

          await page.getByLabel(T.auth[locale].login.emailLabel).fill("ana@empresa");
          await page.getByRole("button", { name: T.auth[locale].login.sendCode }).click();
          await expect(page.locator("#login-error")).toContainText(
            T.auth[locale].login.invalidEmail,
          );
          expect(await serious(page), `${locale} error state`).toEqual([]);

          const email = newEmail();
          await page.getByLabel(T.auth[locale].login.emailLabel).fill(email);
          await page.getByRole("button", { name: T.auth[locale].login.sendCode }).click();
          await expect(page.getByLabel(T.auth[locale].login.codeLabel)).toBeVisible();
          expect(await serious(page), `${locale} code step`).toEqual([]);

          await page.goto(
            `/${locale}/auth/confirm?token_hash=${"a".repeat(64)}&type=email`,
          );
          await expect(
            page.getByRole("button", { name: T.auth[locale].confirm.button }),
          ).toBeVisible();
          expect(await serious(page), `${locale} confirm`).toEqual([]);
        }
      });
    });
  }
});
