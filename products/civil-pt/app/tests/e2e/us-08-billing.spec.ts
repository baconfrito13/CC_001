import { expect, type Page } from "@playwright/test";
import { formatLongDate } from "../../src/lib/billing/dates";
import {
  balanceOf,
  newEmail,
  plan,
  processedSheets,
  seriousViolations,
  sheetStates,
  signInViaApi,
  test,
  wcagViolations,
} from "./app-helpers";
import {
  buy,
  buyer,
  chooseButton,
  chooseOffer,
  copyOf,
  eventsMatching,
  guardLaunchPlaces,
  inDays,
  launchPlaces,
  lotLine,
  payments,
  payOnTestPage,
} from "./billing-helpers";
import { COPY } from "./helpers";

const pt = copyOf("pt");
const en = copyOf("en");

guardLaunchPlaces();

const status = (page: Page) => page.getByTestId("subscription-status");
const sameOrigin = (page: Page) => new URL(page.url()).origin;

async function process(page: Page, sheetId: string) {
  const headers = { "content-type": "application/json", origin: sameOrigin(page) };
  await page.request.put(`/api/sheets/${sheetId}/scale`, {
    headers,
    data: { ratio: 100 },
  });
  return page.request.post(`/api/sheets/${sheetId}/process`, { headers });
}

// The launch places are global to the server: each of these sets the state it needs first and
// runs while no other test buys Company (see launchPlaces in billing-helpers.ts).
test.describe("US-08: Company at the launch price", () => {
  test(
    "US-08.1: Company at the founder price: the plan is active after the webhook, 50 sheets valid for 90 days, 79 EUR with founder_price",
    launchPlaces("free"),
    async ({ page }) => {
      const email = await buyer(page);
      const before = (
        await eventsMatching(page, "purchase_completed", {
          kind: "subscription",
          plan: "empresa",
          amount_eur: 79,
          founder_price: true,
        })
      ).length;

      await page.goto("/pt/precos");
      // the launch offer is announced without a struck-through price or a countdown
      await expect(page.getByTestId("founder-notice")).toHaveText(
        "Preço de lançamento: €79/mês para as primeiras 10 empresas",
      );
      expect(await seriousViolations(page), "pricing page").toEqual([]);
      await chooseButton(page, "empresa").click();
      await expect(page).toHaveURL(/\/pt\/pagamento-teste\?sessao=/);
      await expect(page.getByTestId("mock-offer")).toHaveText("Empresa");
      await expect(page.getByTestId("mock-amount")).toContainText("79");
      await payOnTestPage(page, { vatId: "PT501964843" });

      await expect(page).toHaveURL(/\/pt\/app\/conta\?pagamento=ok/);
      await expect(page.getByTestId("lot-line")).toHaveText(
        lotLine("pt", 50, inDays(90)),
        {
          timeout: 10_000,
        },
      );
      await expect(status(page)).toHaveText(pt.account.subscription.status.active);
      await expect(page.getByTestId("subscription")).toContainText("Plano Empresa");
      expect(await balanceOf(page, email)).toBe(50);
      const after = await eventsMatching(page, "purchase_completed", {
        kind: "subscription",
        plan: "empresa",
        amount_eur: 79,
        founder_price: true,
      });
      expect(after.length).toBe(before + 1);
      expect(after.at(-1)?.props).toEqual({
        kind: "subscription",
        plan: "empresa",
        interval: "month",
        amount_eur: 79,
        founder_price: true,
      });
      expect(await wcagViolations(page), "account page with a subscription").toEqual([]);
    },
  );

  test(
    "US-08.2: once the launch places are taken, Company costs 99 EUR and founder_price is false",
    launchPlaces("taken"),
    async ({ page }) => {
      await buyer(page);
      await page.goto("/pt/precos");
      // the offer is gone from the page
      await expect(chooseButton(page, "empresa")).toBeVisible();
      await expect(page.getByTestId("founder-notice")).toHaveCount(0);

      const before = (
        await eventsMatching(page, "purchase_completed", {
          kind: "subscription",
          plan: "empresa",
          amount_eur: 99,
          founder_price: false,
        })
      ).length;
      await chooseButton(page, "empresa").click();
      await expect(page.getByTestId("mock-amount")).toContainText("99");
      await payOnTestPage(page);
      await expect(page).toHaveURL(/\/pt\/app\/conta\?pagamento=ok/);
      await expect(page.getByTestId("lot-line")).toHaveText(
        lotLine("pt", 50, inDays(90)),
      );
      const after = await eventsMatching(page, "purchase_completed", {
        kind: "subscription",
        plan: "empresa",
        amount_eur: 99,
        founder_price: false,
      });
      expect(after.length).toBe(before + 1);
    },
  );
});

test.describe("US-08: the life of a subscription", () => {
  test("US-08.3: the same Stripe event delivered twice makes one subscription, one lot and one purchase_completed", async ({
    page,
  }) => {
    const email = await buyer(page);
    const where = { kind: "subscription", plan: "gabinete" } as const;
    const before = (await eventsMatching(page, "purchase_completed", where)).length;
    await buy(page, "gabinete");
    await payments(page, { action: "redeliver", email });
    await payments(page, { action: "redeliver", email });
    await page.reload();
    await expect(page.getByTestId("lot")).toHaveCount(1);
    await expect(page.getByTestId("purchase")).toHaveCount(1);
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("pt", 120, inDays(90)));
    expect((await eventsMatching(page, "purchase_completed", where)).length).toBe(
      before + 1,
    );
  });

  test("US-08.4: a renewal adds a lot to what is left, and on day 91 the first month's leftovers are gone", async ({
    page,
  }) => {
    // Individual plan (15 sheets a month): 3 used, 12 left; the renewal makes 27; day 91 leaves 15.
    const email = await buyer(page);
    await buy(page, "independente");
    await processedSheets(page, plan(3), { pages: 3, email, signedIn: true });
    expect(await balanceOf(page, email)).toBe(12);

    await payments(page, { action: "age", email, days: 30 });
    await payments(page, { action: "renew", email });
    expect(await balanceOf(page, email)).toBe(27);
    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("lot")).toHaveCount(2);
    await expect(page.getByTestId("purchase")).toHaveCount(2);

    await payments(page, { action: "age", email, days: 61 });
    expect(await balanceOf(page, email)).toBe(15);
    await page.reload();
    await expect(page.getByTestId("lot")).toHaveCount(1);
    await expect(page.getByTestId("lot-line")).toHaveText(
      lotLine("pt", 15, inDays(90 - 61)),
    );
  });

  test(
    "US-08.8: a failed payment says so with the date, sends one email and keeps the balance usable",
    launchPlaces("any"),
    async ({ page }) => {
      const email = await buyer(page);
      await buy(page, "empresa");
      const failed = { plan: "empresa" } as const;
      const before = {
        failed: (await eventsMatching(page, "payment_failed", failed)).length,
        grace: (await eventsMatching(page, "grace_period_started", failed)).length,
      };

      await payments(page, { action: "fail_payment", email });
      // Stripe retries the card: the second failure is not a second email
      await payments(page, { action: "fail_payment", email });
      await page.goto("/pt/app/conta");
      const until = formatLongDate(inDays(7), "pt");
      await expect(page.getByTestId("past-due")).toHaveText(
        `O pagamento falhou. Atualize o cartão até ${until}; o acesso mantém-se até lá.`,
      );
      await expect(status(page)).toHaveText(pt.account.subscription.status.past_due);
      expect(await balanceOf(page, email)).toBe(50);
      expect((await eventsMatching(page, "payment_failed", failed)).length).toBe(
        before.failed + 1,
      );
      expect((await eventsMatching(page, "grace_period_started", failed)).length).toBe(
        before.grace + 1,
      );
      expect(await wcagViolations(page), "account page past due").toEqual([]);

      const mail = await page.request.get(
        `/api/dev/mailbox?to=${encodeURIComponent(email)}`,
      );
      const body = (await mail.json()) as {
        subject: string;
        text: string;
        count: number;
      };
      expect(body.subject).toContain("falhou");
      expect(body.text).toContain(`Atualize o cartão até ${until}`);
      expect(body.text).toContain("/pt/app/conta");
      // the sign-in code and the payment notice: no more than one payment email
      expect(body.count).toBe(2);
    },
  );

  test("US-08.9: paying inside the grace makes the plan active again, with one lot for that period", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "independente");
    await payments(page, { action: "fail_payment", email });
    await payments(page, { action: "pay_invoice", email });
    await payments(page, { action: "redeliver", email });
    await page.goto("/pt/app/conta");
    await expect(status(page)).toHaveText(pt.account.subscription.status.active);
    await expect(page.getByTestId("past-due")).toHaveCount(0);
    // the first month and the month paid late: two lots, not three
    await expect(page.getByTestId("lot")).toHaveCount(2);
    expect(await balanceOf(page, email)).toBe(30);
  });

  test("US-08.10: after 7 days without payment the plan is cancelled, no new lot is made, and the paid sheets stay usable", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "independente");
    await payments(page, { action: "fail_payment", email });
    await payments(page, { action: "age", email, days: 8 });

    await page.goto("/pt/app/conta");
    await expect(status(page)).toHaveText(pt.account.subscription.status.canceled);
    await expect(page.getByTestId("canceled")).toHaveText(
      pt.account.subscription.canceled,
    );
    const canceled = { plan: "independente", reason: "payment_failed" } as const;
    const before = (await eventsMatching(page, "subscription_canceled", canceled)).length;
    await payments(page, { action: "expire_graces", email });
    expect((await eventsMatching(page, "subscription_canceled", canceled)).length).toBe(
      before + 1,
    );
    await page.reload();
    await expect(status(page)).toHaveText(pt.account.subscription.status.canceled);
    await expect(page.getByTestId("purchase")).toHaveCount(1);
    // the sheets paid for are still there, and can be used
    expect(await balanceOf(page, email)).toBe(15);
    const made = await processedSheets(page, plan(1), {
      pages: 1,
      email,
      signedIn: true,
    });
    expect((await sheetStates(page, made.project.id))[0]?.status).toBe("ready");
  });

  test("US-08.11: a full refund of an invoice takes back the unused sheets, keeps the used ones, and the balance is never negative", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "independente");
    const made = await processedSheets(page, plan(3), {
      pages: 3,
      email,
      signedIn: true,
    });
    expect(await balanceOf(page, email)).toBe(12);

    await payments(page, { action: "refund", email });
    expect(await balanceOf(page, email)).toBe(0);
    expect((await sheetStates(page, made.project.id)).map((s) => s.status)).toEqual([
      "ready",
      "ready",
      "ready",
    ]);
    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("purchase").first()).toContainText(
      pt.account.purchases.statuses.refunded,
    );
    await expect(page.getByTestId("balance-none")).toHaveText(pt.account.balance.none);
  });

  test("US-08.12: a dispute freezes the account until it is closed", async ({ page }) => {
    const email = await buyer(page);
    await buy(page, "pass-20");
    const made = await processedSheets(page, plan(2), {
      pages: 2,
      email,
      signedIn: true,
      process: false,
    });
    await payments(page, { action: "dispute_open", email });

    await page.goto("/pt/app/conta");
    await expect(page.getByTestId("account-frozen")).toContainText(
      "A conta está suspensa por uma disputa de pagamento. Contacte o apoio.",
    );
    expect(await wcagViolations(page), "account page frozen").toEqual([]);
    // nothing is processed while it lasts
    const refused = await process(page, made.sheets[0]?.id ?? "");
    expect(refused.status()).toBe(403);
    expect(await balanceOf(page, email)).toBe(20);

    await payments(page, { action: "dispute_won", email });
    await page.reload();
    await expect(page.getByTestId("account-frozen")).toHaveCount(0);
    const allowed = await process(page, made.sheets[0]?.id ?? "");
    expect([200, 202]).toContain(allowed.status());
  });

  test("US-08.13: cancelling in the portal takes two clicks, and the access and the sheets stay until the end of the period", async ({
    page,
  }) => {
    const email = await buyer(page);
    await buy(page, "gabinete");
    const reason = { plan: "gabinete", reason: "missing_features" } as const;
    const before = (await eventsMatching(page, "subscription_canceled", reason)).length;

    await page.getByRole("button", { name: pt.account.subscription.manage }).click();
    await expect(page).toHaveURL(/\/pt\/portal-teste\?cliente=cus_mock_/);
    expect(await seriousViolations(page), "test portal").toEqual([]);
    // two clicks: cancel, then confirm
    await page.getByRole("button", { name: pt.mock.portal.cancel }).click();
    await page
      .getByLabel(pt.mock.portal.reasonLabel)
      .selectOption({ label: pt.mock.portal.reasons.missing_features });
    await page.getByRole("button", { name: pt.mock.portal.confirm }).click();
    await expect(page.getByTestId("mock-portal-message")).toHaveText(
      pt.mock.portal.scheduled,
    );

    await page.getByRole("link", { name: pt.mock.portal.back }).click();
    await expect(page).toHaveURL(/\/pt\/app\/conta$/);
    await expect(status(page)).toHaveText(pt.account.subscription.status.active);
    await expect(page.getByTestId("period")).toContainText("Termina a");
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("pt", 120, inDays(90)));
    expect(await balanceOf(page, email)).toBe(120);
    expect((await eventsMatching(page, "subscription_canceled", reason)).length).toBe(
      before + 1,
    );
  });

  test("a second subscription is refused while one is running: the plan is managed instead", async ({
    page,
  }) => {
    await buyer(page);
    await buy(page, "independente");
    await page.goto("/pt/precos");
    await chooseButton(page, "gabinete").click();
    await expect(
      page.getByRole("status").filter({ hasText: pt.pricing.errors.alreadySubscribed }),
    ).toBeVisible();
    await expect(page).toHaveURL(/\/pt\/pricing$/);
    // a Pass is still welcome next to a subscription
    await chooseOffer(page, "pass-20");
  });

  test("the account in English, with the prices page and the portal in English too", async ({
    page,
  }) => {
    const email = newEmail();
    await signInViaApi(page, email, "en");
    await payments(page, { action: "age", email, days: 15 });
    await page.goto("/en/precos");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      COPY.en.pricing.title,
    );
    await chooseButton(page, "independente", "en").click();
    await expect(page).toHaveURL(/\/en\/pagamento-teste/);
    await payOnTestPage(page, { locale: "en" });
    await expect(page).toHaveURL(/\/en\/app\/conta\?pagamento=ok/);
    await expect(page.getByTestId("lot-line")).toHaveText(lotLine("en", 15, inDays(90)));
    await expect(page.getByTestId("subscription")).toContainText("Freelancer plan");
    await page.getByRole("button", { name: en.account.subscription.manage }).click();
    await expect(page).toHaveURL(/\/en\/portal-teste/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(
      en.mock.portal.title,
    );
  });

  test(
    "the account page fits a phone: no sideways scrolling at 360 px, with lots and purchases",
    launchPlaces("any"),
    async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 780 });
      const email = await buyer(page);
      await buy(page, "empresa");
      await payments(page, { action: "renew", email });
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      await page.goto("/pt/app/conta");
      expect(overflow).toBeLessThanOrEqual(0);
      await expect(page.getByTestId("purchase")).toHaveCount(2);
      const after = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(after).toBeLessThanOrEqual(0);
    },
  );
});
