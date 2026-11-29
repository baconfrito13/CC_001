import { expect, type Page } from "@playwright/test";
import {
  balanceOf,
  devState,
  newEmail,
  plan,
  processedSheets,
  readLogin,
  seriousViolations,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";
import {
  buy,
  buyer,
  chooseButton,
  chooseOffer,
  copyOf,
  endTrial,
  eventsMatching,
  inDays,
  lotLine,
  payments,
  payOnTestPage,
} from "./billing-helpers";

const pt = copyOf("pt");

const passEvents = (page: Page, size: number) =>
  eventsMatching(page, "purchase_completed", { kind: "pass", pass_size: size });

test.describe("US-12: the Pass Concurso", () => {
  test("US-12.1: Pass 60 paid with the test card and a VAT number becomes 60 sheets valid for 90 days, announced by the server", async ({
    page,
  }) => {
    const email = await buyer(page);
    const before = (await passEvents(page, 60)).length;

    await chooseOffer(page, "pass-60");
    // the test payment page shows what is being bought and its price without VAT
    await expect(page.getByTestId("mock-offer")).toHaveText("Passe 60");
    await expect(page.getByTestId("mock-amount")).toContainText("129");
    expect(await seriousViolations(page), "test payment page").toEqual([]);
    await payOnTestPage(page, { vatId: "PT501964843" });

    await expect(page).toHaveURL(/\/pt\/app\/conta\?pagamento=ok/);
    await expect(page.getByTestId("payment-confirmed")).toHaveText(
      pt.account.payment.confirmed,
    );
    const expires = inDays(90);
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("pt", 60, expires), {
      timeout: 10_000,
    });
    await expect(page.getByTestId("balance-available")).toHaveText(
      "60 folhas disponíveis",
    );
    await expect(page.getByTestId("purchase")).toHaveCount(1);
    await expect(page.getByTestId("purchase").first()).toContainText("Passe 60");
    await expect(page.getByTestId("purchase").first()).toContainText("129");
    expect(await balanceOf(page, email)).toBe(60);

    // purchase_completed left the server, with the Pass size and the price without VAT
    const after = await passEvents(page, 60);
    expect(after.length).toBe(before + 1);
    expect(after.at(-1)?.props).toEqual({
      kind: "pass",
      pass_size: 60,
      amount_eur: 129,
      founder_price: false,
    });
    expect(await seriousViolations(page), "account page after a purchase").toEqual([]);
  });

  test("US-12.2: Stripe delivering the same event again makes no second lot and no second purchase_completed", async ({
    page,
  }) => {
    const email = await buyer(page);
    const before = (await passEvents(page, 150)).length;
    await buy(page, "pass-150");
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("pt", 150, inDays(90)));

    await payments(page, { action: "redeliver", email });
    await payments(page, { action: "redeliver", email });
    await page.reload();
    await expect(page.getByTestId("lot")).toHaveCount(1);
    await expect(page.getByTestId("purchase")).toHaveCount(1);
    expect(await balanceOf(page, email)).toBe(150);
    expect((await passEvents(page, 150)).length).toBe(before + 1);
  });

  test("US-12.3: a visitor without a session who chooses Pass 60 signs in and comes back to the payment with Pass 60 chosen", async ({
    page,
  }) => {
    await page.goto("/pt/precos");
    await chooseButton(page, "pass-60").click();
    await expect(page).toHaveURL(
      /\/pt\/entrar\?next=%2Fpt%2Fpricing%3Fescolha%3Dpass-60$/,
    );

    const email = newEmail();
    const login = T.auth.pt.login;
    await page.getByLabel(login.emailLabel).fill(email);
    await page.getByRole("button", { name: login.sendCode }).click();
    const { code } = await readLogin(page, email);
    await page.getByLabel(login.codeLabel).fill(code);
    await page.getByRole("button", { name: login.verify }).click();

    // back on the pricing page the choice is resumed: the payment page of Pass 60
    await expect(page).toHaveURL(/\/pt\/pagamento-teste\?sessao=/, { timeout: 15_000 });
    await expect(page.getByTestId("mock-offer")).toHaveText("Passe 60");
    await expect(page.getByTestId("mock-amount")).toContainText("129");
  });

  test("US-12.4: a partial refund by the founder takes the unused sheets of the Pass and leaves the used ones", async ({
    page,
  }) => {
    // Pass 20 (59 EUR) with 4 sheets used: the founder refunds 59 x 16/20 = 47.20 EUR.
    const email = await buyer(page);
    await buy(page, "pass-20");
    const made = await processedSheets(page, plan(4), {
      pages: 4,
      email,
      signedIn: true,
    });
    expect(await balanceOf(page, email)).toBe(16);

    await payments(page, { action: "refund", email, amountMinor: 4_720 });
    expect(await balanceOf(page, email)).toBe(0);
    // the sheets already measured stay measured
    expect((await sheetStates(page, made.project.id)).map((s) => s.status)).toEqual([
      "ready",
      "ready",
      "ready",
      "ready",
    ]);
    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("balance-none")).toHaveText(pt.account.balance.none);
  });

  test("US-12.5: two Pass 20 bought the same day add up and the one that expires first is used first", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "pass-20");
    await buy(page, "pass-20");
    expect(await balanceOf(page, email)).toBe(40);

    await processedSheets(page, plan(3), { pages: 3, email, signedIn: true });
    expect(await balanceOf(page, email)).toBe(37);
    await page.goto("/pt/app/conta");
    // the first lot gave the three sheets; both end on the same day, the older one is used first
    const lines = page.getByTestId("lot-line");
    await expect(lines).toHaveCount(2);
    await expect(lines.nth(0)).toHaveText(lotLine("pt", 17, inDays(90)));
    await expect(lines.nth(1)).toHaveText(lotLine("pt", 20, inDays(90)));
    await expect(page.getByTestId("balance-available")).toHaveText(
      "37 folhas disponíveis",
    );
  });

  test("US-12.6: on day 91 the unused sheets of a Pass are gone, and an expired lot consumes nothing", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "pass-20");
    const made = await processedSheets(page, plan(5), {
      pages: 5,
      email,
      signedIn: true,
      process: false,
    });
    // use 4 of the 20, then let 91 days pass
    for (const sheet of made.sheets.slice(0, 4)) {
      const headers = {
        "content-type": "application/json",
        origin: new URL(page.url()).origin,
      };
      await page.request.put(`/api/sheets/${sheet.id}/scale`, {
        headers,
        data: { ratio: 100 },
      });
      const queued = await page.request.post(`/api/sheets/${sheet.id}/process`, {
        headers,
      });
      expect([200, 202]).toContain(queued.status());
    }
    await expect
      .poll(
        async () =>
          (await sheetStates(page, made.project.id)).filter((s) => s.status === "ready")
            .length,
        {
          timeout: 60_000,
        },
      )
      .toBe(4);
    expect(await balanceOf(page, email)).toBe(16);

    await payments(page, { action: "age", email, days: 91 });
    expect(await balanceOf(page, email)).toBe(0);
    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("lot")).toHaveCount(0);
    await expect(page.getByTestId("balance-none")).toHaveText(pt.account.balance.none);

    // the fifth sheet is refused: nothing is consumed from a lot that expired
    const fifth = made.sheets[4];
    const headers = {
      "content-type": "application/json",
      origin: new URL(page.url()).origin,
    };
    await page.request.put(`/api/sheets/${fifth?.id}/scale`, {
      headers,
      data: { ratio: 100 },
    });
    const refused = await page.request.post(`/api/sheets/${fifth?.id}/process`, {
      headers,
    });
    expect(refused.status()).toBe(402);
    expect(await balanceOf(page, email)).toBe(0);
  });
});

test.describe("US-12: the page, in English and from the keyboard", () => {
  test("a Pass is bought from the keyboard in English and the account says so in English", async ({
    page,
  }) => {
    const email = newEmail();
    await signInViaApi(page, email, "en");
    await endTrial(page, email);
    await page.goto("/en/precos");
    const choose = chooseButton(page, "pass-20", "en");
    await choose.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/en\/pagamento-teste\?sessao=/);
    const copy = copyOf("en").mock.checkout;
    await page.getByLabel(copy.card).focus();
    await page.keyboard.type("4242424242424242");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/en\/app\/conta\?pagamento=ok/);
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("en", 20, inDays(90)));
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      copyOf("en").account.title,
    );
    expect(await seriousViolations(page), "account page in English").toEqual([]);
  });

  test("a declined card says so and the payment can be tried again", async ({ page }) => {
    await buyer(page);
    await chooseOffer(page, "pass-20");
    await payOnTestPage(page, { card: "4000 0000 0000 0002" });
    await expect(page.getByTestId("mock-checkout-message")).toHaveText(
      pt.mock.checkout.declined,
    );
    await expect(page).toHaveURL(/\/pt\/pagamento-teste/);
    await payOnTestPage(page);
    await expect(page).toHaveURL(/\/pt\/app\/conta\?pagamento=ok/);
  });

  test("the payment page of a session that does not exist says so", async ({ page }) => {
    await page.goto("/pt/pagamento-teste?sessao=cs_nope");
    await expect(page.getByText(pt.mock.checkout.unknownSession)).toBeVisible();
    expect(await seriousViolations(page)).toEqual([]);
  });

  test("the plans can be reached at 360 px without sideways scrolling", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/pt/precos");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(chooseButton(page, "pass-60")).toBeVisible();
    expect(await devState(page)).toBeTruthy();
  });
});

test.describe("SR-02 and T-02: payments cannot be forged", () => {
  const headers = (page: Page) => ({
    "content-type": "application/json",
    origin: new URL(page.url() === "about:blank" ? "http://localhost:3100" : page.url())
      .origin,
  });

  test("the checkout needs a session, the same origin and a known offer", async ({
    page,
  }) => {
    const anonymous = await page.request.post("/api/checkout", {
      headers: headers(page),
      data: { offer: "pass-60", locale: "pt" },
    });
    expect(anonymous.status()).toBe(401);

    await signInViaApi(page, newEmail());
    const foreign = await page.request.post("/api/checkout", {
      headers: { ...headers(page), origin: "https://evil.example" },
      data: { offer: "pass-60", locale: "pt" },
    });
    expect(foreign.status()).toBe(403);
    const unknown = await page.request.post("/api/checkout", {
      headers: headers(page),
      data: { offer: "pass-61", locale: "pt" },
    });
    expect(unknown.status()).toBe(404);
    const extra = await page.request.post("/api/checkout", {
      headers: headers(page),
      data: { offer: "pass-60", locale: "pt", price: 1 },
    });
    expect(extra.status()).toBe(400);
  });

  test("an unsigned or forged webhook grants nothing", async ({ page }) => {
    const email = await buyer(page);
    const event = JSON.stringify({
      id: "evt_forged",
      type: "checkout.session.completed",
      created: Math.floor(Date.now() / 1000),
      data: { object: { id: "cs_x", mode: "payment", payment_status: "paid" } },
    });
    const unsigned = await page.request.post("/api/webhooks/stripe", {
      headers: { "content-type": "application/json" },
      data: event,
    });
    expect(unsigned.status()).toBe(400);
    const forged = await page.request.post("/api/webhooks/stripe", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": `t=${Math.floor(Date.now() / 1000)},v1=${"0".repeat(64)}`,
      },
      data: event,
    });
    expect(forged.status()).toBe(400);
    expect(await balanceOf(page, email)).toBe(0);
  });

  test("the account page is closed without a session", async ({ request }) => {
    const response = await request.get("/pt/app/conta", { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    expect(new URL(response.headers().location ?? "", "http://x").pathname).toBe(
      "/pt/entrar",
    );
  });
});
