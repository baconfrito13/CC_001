import { describe, expect, it } from "vitest";
import { createLogger } from "@/lib/core/logger";
import { billingStack } from "../support/billing-stack";

describe("starting a checkout (US-12.1, US-12.3, US-08.1, US-08.2)", () => {
  it("US-12.1: a Pass 60 checkout is a hosted page for 129 EUR, and checkout_started says so", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    const result = await stack.service.startCheckout({
      user,
      offerId: "pass-60",
      locale: "pt",
    });
    expect(result).toMatchObject({ ok: true });
    const url = result.ok ? new URL(result.url) : null;
    expect(url?.pathname).toBe("/pt/pagamento-teste");
    const session = stack.mock.session(url?.searchParams.get("sessao") ?? "");
    expect(session).toMatchObject({ netMinor: 12_900, taxMinor: 0, founder: false });
    expect(stack.events("checkout_started").map((e) => e.props)).toEqual([
      { kind: "pass", pass_size: 60 },
    ]);
  });

  it("US-08.1: Company is offered at 79 EUR while founder slots remain, and says so in the event", async () => {
    const stack = billingStack({ founderSlots: 2 });
    const user = stack.newUser();
    const result = await stack.service.startCheckout({
      user,
      offerId: "empresa",
      locale: "pt",
    });
    const id = result.ok ? new URL(result.url).searchParams.get("sessao") : null;
    expect(stack.mock.session(id ?? "")).toMatchObject({
      netMinor: 7_900,
      founder: true,
    });
    expect(stack.events("checkout_started").map((e) => e.props)).toEqual([
      { kind: "subscription", plan: "empresa", interval: "month" },
    ]);
  });

  it("US-08.2: once the founder slots are taken the next customer pays 99 EUR", async () => {
    const stack = billingStack({ founderSlots: 2 });
    for (const _ of [1, 2]) {
      const founder = stack.newUser();
      expect(await stack.buy(founder, "empresa")).toMatchObject({ ok: true });
    }
    const late = stack.newUser();
    const checkout = await stack.service.startCheckout({
      user: late,
      offerId: "empresa",
      locale: "pt",
    });
    const id = checkout.ok ? new URL(checkout.url).searchParams.get("sessao") : null;
    expect(stack.mock.session(id ?? "")).toMatchObject({
      netMinor: 9_900,
      founder: false,
    });
    await stack.mock.pay({ sessionId: id ?? "", card: "4242424242424242" });
    const prices = stack.events("purchase_completed").map((e) => e.props);
    expect(prices.map((p) => [p.amount_eur, p.founder_price])).toEqual([
      [79, true],
      [79, true],
      [99, false],
    ]);
  });

  it("the launch price is for Company only, and a founder keeps it when they subscribe again", async () => {
    const stack = billingStack({ founderSlots: 1 });
    const founder = stack.newUser();
    await stack.buy(founder, "empresa");
    // other plans never get it
    const other = stack.newUser();
    const indep = await stack.service.startCheckout({
      user: other,
      offerId: "independente",
      locale: "pt",
    });
    const indepId = indep.ok ? new URL(indep.url).searchParams.get("sessao") : null;
    expect(stack.mock.session(indepId ?? "")).toMatchObject({
      netMinor: 4_900,
      founder: false,
    });
    // the founder who cancelled and comes back still has their slot
    const sub = (await stack.store.billing.overview({ userId: founder.id })).subscription;
    await stack.store.billing.cancelSubscription({
      userId: founder.id,
      subscriptionId: sub?.stripeSubscriptionId ?? "",
      now: stack.clock.now,
    });
    expect(await stack.service.founderAvailable(founder.id)).toBe(true);
    expect(await stack.service.founderAvailable(other.id)).toBe(false);
    expect(await stack.service.founderAvailable()).toBe(false);
  });

  it("refuses an offer we do not sell and a second subscription while one is running", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    expect(
      await stack.service.startCheckout({ user, offerId: "pass-61", locale: "pt" }),
    ).toEqual({ ok: false, reason: "unknown_offer" });
    expect(await stack.buy(user, "independente")).toMatchObject({ ok: true });
    expect(
      await stack.service.startCheckout({ user, offerId: "empresa", locale: "pt" }),
    ).toEqual({ ok: false, reason: "already_subscribed" });
    // a Pass is fine alongside a subscription
    expect(
      await stack.service.startCheckout({ user, offerId: "pass-20", locale: "pt" }),
    ).toMatchObject({ ok: true });
  });

  it("allows a new subscription once the old one is cancelled, with the same customer", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "independente");
    const customer = await stack.store.billing.customerOf({ userId: user.id });
    expect(customer).toMatch(/^cus_mock_/);
    const sub = (await stack.store.billing.overview({ userId: user.id })).subscription;
    await stack.mock.cancelSubscription(sub?.stripeSubscriptionId ?? "");
    expect(
      await stack.service.startCheckout({ user, offerId: "empresa", locale: "pt" }),
    ).toMatchObject({ ok: true });
  });

  it("limits checkouts per account per hour", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    let last: Awaited<ReturnType<typeof stack.service.startCheckout>> | undefined;
    for (let i = 0; i < 21; i += 1) {
      last = await stack.service.startCheckout({
        user,
        offerId: "pass-20",
        locale: "pt",
      });
    }
    expect(last).toMatchObject({ ok: false, reason: "rate_limited" });
    expect(last && !last.ok ? last.retryAfterSeconds : 0).toBeGreaterThan(0);
  });

  it("answers 'unavailable' and logs without details when the provider is down", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    stack.mock.createCheckout = async () => {
      throw new Error("stripe is down for ana@empresa.pt");
    };
    expect(
      await stack.service.startCheckout({ user, offerId: "pass-20", locale: "pt" }),
    ).toEqual({ ok: false, reason: "unavailable" });
    expect(stack.logs.map((l) => l.line).join("\n")).not.toContain("ana@empresa.pt");
    expect(stack.events("checkout_started")).toHaveLength(0);
  });
});

describe("the portal and the account page", () => {
  it("opens the portal only for an account that has a Stripe customer", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    expect(await stack.service.openPortal({ userId: user.id, locale: "pt" })).toEqual({
      ok: false,
      reason: "no_customer",
    });
    await stack.buy(user, "independente");
    const portal = await stack.service.openPortal({ userId: user.id, locale: "en" });
    expect(portal.ok && new URL(portal.url).pathname).toBe("/en/portal-teste");
  });

  it("US-08.1: the account shows the balance with its lots and the subscription", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    const view = await stack.service.account({ userId: user.id });
    expect(view.balance.available).toBe(50);
    expect(view.balance.lots[0]?.expiresAt.toISOString()).toBe(
      "2026-05-30T10:00:00.000Z",
    );
    expect(view.subscription).toMatchObject({
      plan: "empresa",
      effectiveStatus: "active",
      founderPrice: true,
    });
    expect(view.purchases).toHaveLength(1);
    expect(view.hasCustomer).toBe(true);
  });
});

describe("US-08.8 to US-08.10: payment fails, the grace runs, then the subscription ends", () => {
  it("US-08.10: after 7 days without payment the subscription is cancelled, no new lot is made, the paid sheets stay usable", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    stack.advance(30);
    await stack.mock.failPayment(user.id);
    let view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({
      status: "past_due",
      effectiveStatus: "past_due",
    });
    expect(view.subscription?.graceUntil?.toISOString()).toBe("2026-04-07T10:00:00.000Z");

    stack.advance(6.9);
    expect(await stack.service.expireGraces({ limit: 10 })).toBe(0);
    stack.advance(0.2);
    // the page says "cancelled" the moment the grace is over, before the maintenance run
    view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({
      status: "past_due",
      effectiveStatus: "canceled",
    });
    expect(await stack.service.expireGraces({ limit: 10 })).toBe(1);
    expect(await stack.service.expireGraces({ limit: 10 })).toBe(0);

    view = await stack.service.account({ userId: user.id });
    expect(view.subscription?.status).toBe("canceled");
    expect(view.purchases).toHaveLength(1); // no lot for the month that never paid
    expect(view.balance.available).toBe(50); // the month paid on day 0 is valid until day 90
    expect(stack.events("subscription_canceled").map((e) => e.props)).toEqual([
      { plan: "empresa", reason: "payment_failed" },
    ]);
    // the provider's own "deleted" event followed and added nothing
    expect(stack.statuses.every((status) => status === 200)).toBe(true);
  });
});

describe("GET /api/cron/maintenance (US-08 criterion 10)", () => {
  it("cancels the subscriptions whose grace ended and says how many", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "gabinete");
    stack.advance(30);
    await stack.mock.failPayment(user.id);
    stack.advance(8);
    const { handleMaintenance } = await import("@/lib/documents/maintenance");
    const secret = "cron-secret-0123456789abcdef0123456789";
    const response = await handleMaintenance(
      new Request("https://rastoplan.test/api/cron/maintenance", {
        headers: { authorization: `Bearer ${secret}` },
      }),
      {
        documents: async () => ({ reapAllStale: async () => 0 }) as never,
        processing: async () =>
          ({
            service: { sweepStuck: async () => 0, depth: async () => ({ queued: 0 }) },
            executor: { drain: async () => 0 },
          }) as never,
        billing: async () => stack.service,
        secret: () => secret,
        log: createLogger(() => {}),
      },
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ expiredSubscriptions: 1 });
    const { subscription } = await stack.service.account({ userId: user.id });
    expect(subscription?.status).toBe("canceled");
  });
});
