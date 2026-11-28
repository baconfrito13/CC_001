import { describe, expect, it } from "vitest";
import { MOCK_CARD } from "@/lib/billing/mock-stripe";
import { billingStack } from "../support/billing-stack";

/**
 * The test-mode Stripe end to end, through the REAL webhook handler (signature included): what a
 * person does on the test pages, and what the account looks like afterwards. These are the same
 * journeys as tests/e2e/us-08-billing.spec.ts and us-12-pass.spec.ts, without a browser.
 */

describe("paying on the test checkout", () => {
  it("US-12.1: a Pass 60 paid with the test card becomes 60 sheets for 90 days, in one webhook", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    const paid = await stack.buy(user, "pass-60");
    expect(paid).toEqual({
      ok: true,
      redirect: "https://rastoplan.test/pt/app/conta?pagamento=ok",
    });
    expect(await stack.available(user.id)).toBe(60);
    expect(stack.statuses).toEqual([200]);
    expect(stack.events("purchase_completed").map((e) => e.props)).toEqual([
      { kind: "pass", pass_size: 60, amount_eur: 129, founder_price: false },
    ]);
  });

  it("US-08.1: Company paid at the founder price: active, 50 sheets, 79 EUR", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    const view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({
      plan: "empresa",
      status: "active",
      founderPrice: true,
    });
    expect(view.balance.lots.map((l) => [l.origin, l.remaining])).toEqual([
      ["subscription", 50],
    ]);
    expect(stack.events("purchase_completed")[0]?.props).toMatchObject({
      kind: "subscription",
      amount_eur: 79,
      founder_price: true,
    });
    // checkout.session.completed, customer.subscription.created, invoice.paid: all acknowledged
    expect(stack.statuses).toEqual([200, 200, 200]);
  });

  it("with VAT (F2) the event and the ledger carry the price without VAT", async () => {
    const stack = billingStack({ taxMode: "stripe_tax" });
    const user = stack.newUser();
    await stack.buy(user, "pass-60");
    expect(stack.events("purchase_completed")[0]?.props.amount_eur).toBe(129);
    const { purchases } = await stack.store.billing.overview({ userId: user.id });
    expect(purchases[0]).toMatchObject({ amountMinor: 12_900, taxMinor: 2_967 });
  });

  it("a declined card pays nothing and the session can be tried again", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    const checkout = await stack.service.startCheckout({
      user,
      offerId: "pass-20",
      locale: "pt",
    });
    const sessionId = checkout.ok
      ? (new URL(checkout.url).searchParams.get("sessao") ?? "")
      : "";
    expect(await stack.mock.pay({ sessionId, card: "4000 0000 0000 0002" })).toEqual({
      ok: false,
      error: "card_declined",
    });
    expect(await stack.available(user.id)).toBe(0);
    expect(await stack.mock.pay({ sessionId, card: MOCK_CARD })).toMatchObject({
      ok: true,
    });
    expect(await stack.available(user.id)).toBe(20);
    // a session pays once
    expect(await stack.mock.pay({ sessionId, card: MOCK_CARD })).toEqual({
      ok: false,
      error: "unknown_session",
    });
    expect(await stack.mock.pay({ sessionId: "cs_nope", card: MOCK_CARD })).toEqual({
      ok: false,
      error: "unknown_session",
    });
  });

  it("US-12.2 / US-08.3: Stripe delivering the last event again changes nothing", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    expect(await stack.mock.redeliverLast()).toBe(200);
    expect(await stack.mock.redeliverLast()).toBe(200);
    expect(await stack.available(user.id)).toBe(50);
    expect(stack.events("purchase_completed")).toHaveLength(1);
    const { purchases } = await stack.store.billing.overview({ userId: user.id });
    expect(purchases).toHaveLength(1);
  });
});

describe("the life of a subscription", () => {
  it("US-08.4: month 2 adds a lot and day 91 drops the leftovers of month 1", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    for (let i = 0; i < 30; i += 1) {
      const sheetId = `s-${i}`;
      stack.store.addSheet(sheetId, user.id);
      await stack.store.ledger.reserveSheet({
        userId: user.id,
        sheetId,
        now: stack.clock.now,
      });
      await stack.store.ledger.commitSheet({ sheetId, now: stack.clock.now });
    }
    expect(await stack.available(user.id)).toBe(20);
    stack.advance(30);
    await stack.mock.renew(user.id);
    expect(await stack.available(user.id)).toBe(70);
    stack.advance(61); // day 91 from month 1
    expect(await stack.available(user.id)).toBe(50);
  });

  it("US-08.8 and US-08.9: the card fails, one email, the sheets stay usable; paying in time restores the status", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    stack.advance(30);
    await stack.mock.failPayment(user.id);
    let view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({ status: "past_due" });
    expect(view.balance.available).toBe(50);
    expect(stack.email.outbox).toHaveLength(1);
    expect(stack.email.outbox[0]?.to).toBe(user.email);
    expect(stack.events("payment_failed")).toHaveLength(1);
    expect(stack.events("grace_period_started")).toHaveLength(1);

    stack.advance(3);
    expect(await stack.mock.payOpenInvoice(user.id)).toBe(true);
    view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({ status: "active", graceUntil: null });
    expect(view.balance.available).toBe(100);
    expect(view.purchases).toHaveLength(2);
    // nothing left to pay
    expect(await stack.mock.payOpenInvoice(user.id)).toBe(false);
  });

  it("US-08.13: cancelling in the portal keeps the sheets and the access until the period ends", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "independente");
    await stack.mock.cancelAtPeriodEnd(user.id, "too_expensive");
    const view = await stack.service.account({ userId: user.id });
    expect(view.subscription).toMatchObject({
      status: "active",
      cancelAtPeriodEnd: true,
      effectiveStatus: "active",
    });
    expect(view.balance.available).toBe(15);
    expect(stack.events("subscription_canceled").map((e) => e.props)).toEqual([
      { plan: "independente", reason: "too_expensive" },
    ]);
  });
});

describe("refunds and disputes through Stripe", () => {
  it("US-12.4: the founder refunds 107.50 of a Pass 60 with 10 sheets used; the 50 unused go", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "pass-60");
    for (let i = 0; i < 10; i += 1) {
      const sheetId = `p-${i}`;
      stack.store.addSheet(sheetId, user.id);
      await stack.store.ledger.reserveSheet({
        userId: user.id,
        sheetId,
        now: stack.clock.now,
      });
      await stack.store.ledger.commitSheet({ sheetId, now: stack.clock.now });
    }
    stack.advance(5);
    expect(await stack.mock.refund(user.id, 10_750)).toBe(true);
    expect(await stack.available(user.id)).toBe(0);
  });

  it("US-08.11: a full refund of a month, named by its payment and found through its invoice", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "empresa");
    expect(await stack.mock.refund(user.id)).toBe(true);
    expect(await stack.available(user.id)).toBe(0);
    const { purchases } = await stack.store.billing.overview({ userId: user.id });
    expect(purchases[0]).toMatchObject({ status: "refunded" });
  });

  it("US-08.12: a dispute freezes the account until it is decided", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "pass-20");
    await stack.mock.dispute(user.id, "open");
    expect((await stack.service.account({ userId: user.id })).balance).toMatchObject({
      frozen: true,
      available: 20,
    });
    await stack.mock.dispute(user.id, "won");
    expect((await stack.service.account({ userId: user.id })).balance.frozen).toBe(false);
  });

  it("an account that never paid has nothing to refund, dispute, renew or cancel", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    expect(await stack.mock.refund(user.id)).toBe(false);
    expect(await stack.mock.dispute(user.id, "open")).toBe(false);
    expect(await stack.mock.renew(user.id)).toBe(false);
    expect(await stack.mock.failPayment(user.id)).toBe(false);
    expect(await stack.mock.cancelAtPeriodEnd(user.id, "other")).toBe(false);
    expect(await stack.mock.redeliverLast()).toBeNull();
  });

  it("the test pages read the session and the portal from the mock", async () => {
    const stack = billingStack();
    const user = stack.newUser();
    await stack.buy(user, "gabinete");
    const customer = await stack.store.billing.customerOf({ userId: user.id });
    expect(stack.mock.portal(customer ?? "")).toMatchObject({
      plan: "gabinete",
      cancelAtPeriodEnd: false,
      locale: "pt",
    });
    expect(stack.mock.portal("cus_unknown")).toBeUndefined();
    expect(stack.mock.session("cs_unknown")).toBeUndefined();
  });
});
