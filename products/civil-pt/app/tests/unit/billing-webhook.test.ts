import { describe, expect, it } from "vitest";
import { eventOf } from "@/lib/billing/stripe-events";
import { envelopeSchema } from "@/lib/billing/stripe-schemas";
import {
  HANDLED_EVENT_TYPES,
  RetryableEvent,
  UnprocessableEvent,
} from "@/lib/billing/webhook";
import { billingWorld, days, T0 } from "../support/billing-world";

/** Reserve and commit `n` fresh sheets of the account. */
async function consume(world: ReturnType<typeof billingWorld>, n: number, at: Date) {
  for (let i = 0; i < n; i += 1) {
    const sheetId = `sheet-${Math.random().toString(16).slice(2)}`;
    world.store.addSheet(sheetId, world.userId);
    const reserved = await world.store.ledger.reserveSheet({
      userId: world.userId,
      sheetId,
      now: at,
    });
    expect(reserved.ok).toBe(true);
    await world.store.ledger.commitSheet({ sheetId, now: at });
  }
}

describe("US-12: the Pass Concurso", () => {
  it("US-12.1: a paid Pass 60 puts 60 sheets in the balance for 90 days and emits purchase_completed", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60");
    expect(await world.deliver(event)).toBe("handled");

    const lots = await world.lots(T0);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ origin: "pass", remaining: 60 });
    expect(lots[0]?.expiresAt.toISOString()).toBe(days(90).toISOString());
    expect(world.events("purchase_completed").map((e) => e.props)).toEqual([
      { kind: "pass", pass_size: 60, amount_eur: 129, founder_price: false },
    ]);
    const { purchases, hasCustomer } = await world.store.billing.overview({
      userId: world.userId,
    });
    expect(purchases[0]).toMatchObject({
      kind: "pass",
      passSize: 60,
      sheets: 60,
      amountMinor: 12_900,
      taxMinor: 0,
      currency: "EUR",
    });
    expect(hasCustomer).toBe(true);
  });

  it("US-12.1 with VAT: the amount in the event and in the ledger is the price without VAT", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60", { taxMinor: 2_967 });
    await world.deliver(event);
    expect(world.events("purchase_completed")[0]?.props.amount_eur).toBe(129);
    const { purchases } = await world.store.billing.overview({ userId: world.userId });
    expect(purchases[0]).toMatchObject({ amountMinor: 12_900, taxMinor: 2_967 });
  });

  it("US-12.2: the same event delivered twice makes one lot and one purchase_completed", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60");
    expect(await world.deliver(event)).toBe("handled");
    expect(await world.deliver(event)).toBe("duplicate");
    expect(await world.lots(T0)).toHaveLength(1);
    expect(await world.available(T0)).toBe(60);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("US-12.2: two different events about the same payment make one lot too", async () => {
    const world = billingWorld();
    const { event, paymentIntent } = world.passCheckout("pass-60");
    await world.deliver(event);
    // Stripe resends the session as a new event (another id) for the same payment intent.
    const again = eventOf("checkout.session.completed", event.data.object, {
      id: world.eventId(),
      created: T0,
    });
    expect(again.data.object.payment_intent).toBe(paymentIntent);
    expect(await world.deliver(again)).toBe("handled");
    expect(await world.available(T0)).toBe(60);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("US-12.4: a refund of 107.50 of 129 on a Pass 60 with 10 sheets used takes the 50 unused", async () => {
    const world = billingWorld();
    const { event, paymentIntent } = world.passCheckout("pass-60");
    await world.deliver(event);
    await consume(world, 10, days(1));
    await world.deliver(
      world.refund({ paymentIntent, amount: 12_900, refunded: 10_750, at: days(5) }),
    );
    expect(await world.available(days(5))).toBe(0);
    const { purchases } = await world.store.billing.overview({ userId: world.userId });
    expect(purchases[0]).toMatchObject({ refundedMinor: 10_750 });
  });

  it("US-12.5: two Pass 20 bought the same day are used by the one that expires first, then the oldest", async () => {
    const world = billingWorld();
    await world.deliver(world.passCheckout("pass-20", { at: T0 }).event);
    await world.deliver(world.passCheckout("pass-20", { at: T0 }).event);
    expect(await world.available(T0)).toBe(40);
    await consume(world, 25, T0);
    const lots = await world.lots(T0);
    // the first lot is used up, the second has 15 left, and the balance is the sum
    expect(lots.map((lot) => lot.remaining)).toEqual([15]);
    expect(await world.available(T0)).toBe(15);
  });

  it("US-12.6: the sheets of a Pass left on day 91 are gone and an expired lot consumes nothing", async () => {
    const world = billingWorld();
    await world.deliver(world.passCheckout("pass-20").event);
    await consume(world, 12, days(10));
    expect(await world.available(days(89))).toBe(8);
    expect(await world.available(days(91))).toBe(0);
    const sheetId = "late-sheet";
    world.store.addSheet(sheetId, world.userId);
    expect(
      await world.store.ledger.reserveSheet({
        userId: world.userId,
        sheetId,
        now: days(91),
      }),
    ).toEqual({ ok: false, reason: "no_balance" });
  });
});

describe("D-001: a Pass paid with a delayed method (Multibanco, SEPA debit)", () => {
  /** What Stripe sends when the customer chose a method whose money arrives later. */
  function delayedPass(world: ReturnType<typeof billingWorld>, offerId = "pass-60") {
    const { event, paymentIntent } = world.passCheckout(offerId, {
      paymentStatus: "unpaid",
    });
    const confirmed = (init: { id?: string; at?: Date } = {}) =>
      eventOf(
        "checkout.session.async_payment_succeeded",
        { ...event.data.object, payment_status: "paid" },
        { id: init.id ?? world.eventId(), created: init.at ?? world.at(3) },
      );
    return { event, paymentIntent, confirmed };
  }

  it("an unpaid checkout grants nothing, and is acknowledged so Stripe stops retrying it", async () => {
    const world = billingWorld();
    const { event } = delayedPass(world);
    expect(await world.deliver(event)).toBe("handled");
    expect(await world.available(T0)).toBe(0);
    expect(await world.lots(T0)).toHaveLength(0);
    expect(world.events("purchase_completed")).toHaveLength(0);
    const { purchases } = await world.store.billing.overview({ userId: world.userId });
    expect(purchases).toHaveLength(0);
    // The customer is linked already: the later events find the account through it.
    expect(
      (await world.store.billing.overview({ userId: world.userId })).hasCustomer,
    ).toBe(true);
  });

  it("when the money arrives, checkout.session.async_payment_succeeded grants the Pass once, from the day it was confirmed", async () => {
    const world = billingWorld();
    const { event, confirmed } = delayedPass(world);
    await world.deliver(event);
    expect(await world.deliver(confirmed({ at: world.at(3) }))).toBe("handled");

    const lots = await world.lots(world.at(3));
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ origin: "pass", remaining: 60 });
    // The 90 days start when the customer has the sheets, not when the checkout was opened.
    expect(lots[0]?.expiresAt.toISOString()).toBe(days(3 + 90).toISOString());
    expect(world.events("purchase_completed").map((e) => e.props)).toEqual([
      { kind: "pass", pass_size: 60, amount_eur: 129, founder_price: false },
    ]);
    const { purchases } = await world.store.billing.overview({ userId: world.userId });
    expect(purchases[0]).toMatchObject({
      kind: "pass",
      passSize: 60,
      sheets: 60,
      amountMinor: 12_900,
    });
  });

  it("the confirmation delivered twice, or as a second event for the same payment, grants one lot", async () => {
    const world = billingWorld();
    const { event, confirmed } = delayedPass(world);
    await world.deliver(event);
    const success = confirmed();
    expect(await world.deliver(success)).toBe("handled");
    expect(await world.deliver(success)).toBe("duplicate");
    expect(await world.deliver(confirmed())).toBe("handled");
    expect(await world.available(world.at(3))).toBe(60);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("a confirmation that arrives before its checkout still grants once, and the late checkout adds nothing", async () => {
    const world = billingWorld();
    const { event, confirmed } = delayedPass(world);
    await world.deliver(confirmed());
    await world.deliver(event);
    expect(await world.available(world.at(3))).toBe(60);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("a failed delayed payment grants nothing and is only logged, without naming anybody", async () => {
    const world = billingWorld();
    const { event } = delayedPass(world);
    await world.deliver(event);
    const failed = eventOf(
      "checkout.session.async_payment_failed",
      { ...event.data.object, payment_status: "unpaid" },
      { id: world.eventId(), created: world.at(2) },
    );
    expect(await world.deliver(failed)).toBe("handled");
    expect(await world.available(world.at(2))).toBe(0);
    expect(world.events("purchase_completed")).toHaveLength(0);
    expect(world.warnings.join("\n")).toContain("async_payment_failed");
    expect(world.warnings.join("\n")).not.toContain(world.address);
  });

  it("a confirmation for an account that was erased in the meantime grants nothing and is not retried", async () => {
    const world = billingWorld();
    const { event, confirmed } = delayedPass(world);
    await world.deliver(event);
    await world.store.account.deleteAccount({
      userId: world.userId,
      auditRef: "ref-d001",
      now: T0,
    });
    expect(await world.deliver(confirmed())).toBe("ignored");
    expect(world.events("purchase_completed")).toHaveLength(0);
  });

  it("a confirmation that is not a valid checkout session is refused and never retried", async () => {
    const world = billingWorld();
    const event = eventOf(
      "checkout.session.async_payment_succeeded",
      { id: "cs_1", mode: "payment" },
      { id: "evt_bad_async", created: T0 },
    );
    await expect(world.deliver(event)).rejects.toBeInstanceOf(UnprocessableEvent);
  });

  it("the reconciliation script knows both events, so a missed confirmation can be replayed", () => {
    expect(HANDLED_EVENT_TYPES).toEqual(
      expect.arrayContaining([
        "checkout.session.async_payment_succeeded",
        "checkout.session.async_payment_failed",
      ]),
    );
  });
});

describe("US-08: the monthly subscription", () => {
  const subscribe = async (
    world: ReturnType<typeof billingWorld>,
    offerId: string,
    options: { founder: boolean; subscriptionId: string; at?: Date; invoiceId?: string },
  ) => {
    const at = options.at ?? T0;
    await world.deliver(
      world.subscriptionCreated(offerId, {
        subscriptionId: options.subscriptionId,
        at,
        founder: options.founder,
      }),
    );
    await world.deliver(
      world.invoice("invoice.paid", offerId, {
        id: options.invoiceId ?? `in_${options.subscriptionId}`,
        subscriptionId: options.subscriptionId,
        at,
        founder: options.founder,
      }),
    );
  };

  it("US-08.1: Company at the founder price is active in one step: 50 sheets for 90 days, 79 EUR, founder_price", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: true, subscriptionId: "sub_1" });
    const lots = await world.lots(T0);
    expect(lots).toHaveLength(1);
    expect(lots[0]).toMatchObject({ origin: "subscription", remaining: 50 });
    expect(lots[0]?.expiresAt.toISOString()).toBe(days(90).toISOString());
    expect(world.events("purchase_completed").map((e) => e.props)).toEqual([
      {
        kind: "subscription",
        plan: "empresa",
        interval: "month",
        amount_eur: 79,
        founder_price: true,
      },
    ]);
    const { subscription } = await world.store.billing.overview({ userId: world.userId });
    expect(subscription).toMatchObject({
      plan: "empresa",
      status: "active",
      founderPrice: true,
      stripeSubscriptionId: "sub_1",
    });
    // the founder slot is taken
    expect(
      (await world.store.ledger.tryFounderPrice({ userId: world.userId, slots: 1 }))
        .already,
    ).toBe(true);
  });

  it("US-08.2: without a founder price the same plan is 99 EUR and founder_price is false", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    expect(world.events("purchase_completed")[0]?.props).toMatchObject({
      amount_eur: 99,
      founder_price: false,
    });
    expect(
      (await world.store.billing.overview({ userId: world.userId })).subscription,
    ).toMatchObject({ founderPrice: false });
  });

  it("US-08.3: an invoice delivered twice makes one subscription, one lot and one purchase_completed", async () => {
    const world = billingWorld();
    const created = world.subscriptionCreated("empresa", {
      subscriptionId: "sub_1",
      founder: true,
    });
    const paid = world.invoice("invoice.paid", "empresa", {
      id: "in_1",
      subscriptionId: "sub_1",
      at: T0,
      founder: true,
    });
    await world.deliver(created);
    await world.deliver(paid);
    expect(await world.deliver(paid)).toBe("duplicate");
    expect(await world.deliver(created)).toBe("duplicate");
    // the same invoice under a new event id (Stripe resends) is still one lot
    const resent = world.invoice("invoice.paid", "empresa", {
      id: "in_1",
      subscriptionId: "sub_1",
      at: T0,
      founder: true,
    });
    expect(await world.deliver(resent)).toBe("handled");
    expect(await world.lots(T0)).toHaveLength(1);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("US-08.4: a renewal adds a lot (20 + 50 = 70) and on day 91 the first month's leftovers expire (50)", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    await consume(world, 30, days(1));
    expect(await world.available(days(1))).toBe(20);
    const month2 = days(30);
    await world.deliver(
      world.invoice("invoice.paid", "empresa", {
        subscriptionId: "sub_1",
        at: month2,
      }),
    );
    expect(await world.available(month2)).toBe(70);
    expect(await world.available(days(91))).toBe(50);
    expect(world.events("purchase_completed")).toHaveLength(2);
  });

  it("an invoice that arrives before its subscription still starts the subscription", async () => {
    const world = billingWorld();
    await world.deliver(
      world.invoice("invoice.paid", "independente", { subscriptionId: "sub_9", at: T0 }),
    );
    expect(await world.available(T0)).toBe(15);
    expect(
      (await world.store.billing.overview({ userId: world.userId })).subscription,
    ).toMatchObject({
      plan: "independente",
      status: "active",
      stripeSubscriptionId: "sub_9",
    });
    // the subscription snapshot that was overtaken applies afterwards without harm
    await world.deliver(
      world.subscriptionCreated("independente", { subscriptionId: "sub_9", at: T0 }),
    );
    expect(await world.lots(T0)).toHaveLength(1);
  });

  it("the invoice receipt of a Pass (no subscription) grants nothing: the checkout did", async () => {
    const world = billingWorld();
    const receipt = world.invoice("invoice.paid", "pass-60", {
      subscriptionId: "x",
      at: T0,
    });
    // a Stripe invoice without a subscription: same event with the parent removed
    const object = { ...receipt.data.object, parent: null };
    expect(
      await world.deliver(
        eventOf("invoice.paid", object, { id: world.eventId(), created: T0 }),
      ),
    ).toBe("handled");
    expect(await world.available(T0)).toBe(0);
  });

  it("US-08.8: a failed payment opens a 7-day grace, tells the customer once and keeps the balance usable", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    const failedAt = days(30);
    await world.deliver(
      world.invoice("invoice.payment_failed", "empresa", {
        id: "in_2",
        subscriptionId: "sub_1",
        at: failedAt,
      }),
    );
    const { subscription } = await world.store.billing.overview({ userId: world.userId });
    expect(subscription).toMatchObject({ status: "past_due" });
    expect(subscription?.graceUntil?.toISOString()).toBe(days(37).toISOString());
    expect(world.events("payment_failed").map((e) => e.props)).toEqual([
      { plan: "empresa" },
    ]);
    expect(world.events("grace_period_started").map((e) => e.props)).toEqual([
      { plan: "empresa" },
    ]);
    // the sheets already paid for stay usable
    expect(await world.available(days(31))).toBe(50);

    expect(world.email.outbox).toHaveLength(1);
    const mail = world.email.outbox[0];
    expect(mail?.to).toBe(world.address);
    expect(mail?.subject).toContain("falhou");
    expect(mail?.text).toContain("Atualize o cartão até 7 de abril de 2026");
    expect(mail?.text).toContain("https://rastoplan.test/pt/app/conta");

    // Stripe retries the card: a second failure is neither a second event nor a second email
    await world.deliver(
      world.invoice("invoice.payment_failed", "empresa", {
        id: "in_2",
        subscriptionId: "sub_1",
        at: days(32),
      }),
    );
    expect(world.events("payment_failed")).toHaveLength(1);
    expect(world.email.outbox).toHaveLength(1);
    expect(
      (
        await world.store.billing.overview({ userId: world.userId })
      ).subscription?.graceUntil?.toISOString(),
    ).toBe(days(37).toISOString());
  });

  it("US-08.8: an email that cannot be sent does not make Stripe replay the event", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    world.email.send = async () => {
      throw new Error("smtp down");
    };
    const failed = world.invoice("invoice.payment_failed", "empresa", {
      subscriptionId: "sub_1",
      at: days(30),
    });
    expect(await world.deliver(failed)).toBe("handled");
    expect(
      (await world.store.billing.overview({ userId: world.userId })).subscription?.status,
    ).toBe("past_due");
  });

  it("US-08.9: paying inside the grace makes it active again with one lot for that period", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    await world.deliver(
      world.invoice("invoice.payment_failed", "empresa", {
        id: "in_2",
        subscriptionId: "sub_1",
        at: days(30),
      }),
    );
    expect(await world.available(days(31))).toBe(50);
    const paid = (eventId?: string) =>
      world.invoice("invoice.paid", "empresa", {
        id: "in_2",
        ...(eventId ? { eventId } : {}),
        subscriptionId: "sub_1",
        at: days(33),
      });
    await world.deliver(paid());
    const { subscription } = await world.store.billing.overview({ userId: world.userId });
    expect(subscription).toMatchObject({ status: "active", graceUntil: null });
    expect(await world.available(days(33))).toBe(100);
    // the same invoice again changes nothing
    await world.deliver(paid());
    expect(await world.lots(days(33))).toHaveLength(2);
  });

  it("US-08.11: a full refund of a subscription invoice takes back that month's unused sheets and keeps the used ones", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    await consume(world, 15, days(1));
    // Stripe names the charge by its payment intent; we kept the invoice, and ask Stripe which.
    world.invoiceOfPayment.set("pi_month_1", "in_sub_1");
    await world.deliver(
      world.refund({
        paymentIntent: "pi_month_1",
        amount: 9_900,
        refunded: 9_900,
        at: days(3),
      }),
    );
    expect(await world.available(days(3))).toBe(0);
    const { purchases } = await world.store.billing.overview({ userId: world.userId });
    expect(purchases[0]).toMatchObject({ status: "refunded", refundedMinor: 9_900 });
    // the same refund again takes nothing and the balance is not negative
    await world.deliver(
      world.refund({
        paymentIntent: "pi_month_1",
        amount: 9_900,
        refunded: 9_900,
        at: days(3),
      }),
    );
    expect(await world.available(days(3))).toBe(0);
  });

  it("a refund of a charge we never sold is logged and acknowledged, not retried forever", async () => {
    const world = billingWorld();
    const outcome = await world.deliver(
      world.refund({
        paymentIntent: "pi_foreign",
        amount: 100,
        refunded: 100,
        at: days(1),
      }),
    );
    expect(outcome).toBe("handled");
    expect(world.warnings.join("\n")).toContain("refund_without_purchase");
  });

  it("US-08.12: a dispute freezes the account until it is closed, and won gives it back", async () => {
    const world = billingWorld();
    const { event, paymentIntent } = world.passCheckout("pass-20");
    await world.deliver(event);
    await world.deliver(
      world.dispute("charge.dispute.created", {
        paymentIntent,
        status: "needs_response",
        at: days(2),
      }),
    );
    expect(
      await world.store.ledger.balance({ userId: world.userId, now: days(2) }),
    ).toMatchObject({
      frozen: true,
      available: 20,
    });
    await world.deliver(
      world.dispute("charge.dispute.closed", {
        paymentIntent,
        status: "won",
        at: days(20),
      }),
    );
    expect(
      (await world.store.ledger.balance({ userId: world.userId, now: days(20) })).frozen,
    ).toBe(false);
  });

  it("US-08.12: a dispute that is lost takes the unused sheets; one still under review keeps the freeze", async () => {
    const world = billingWorld();
    const { event, paymentIntent } = world.passCheckout("pass-20");
    await world.deliver(event);
    await consume(world, 4, days(1));
    await world.deliver(
      world.dispute("charge.dispute.created", {
        paymentIntent,
        status: "needs_response",
        at: days(2),
      }),
    );
    // not a final answer: nothing changes
    await world.deliver(
      world.dispute("charge.dispute.closed", {
        paymentIntent,
        status: "under_review",
        at: days(3),
      }),
    );
    expect(
      (await world.store.ledger.balance({ userId: world.userId, now: days(3) })).frozen,
    ).toBe(true);
    await world.deliver(
      world.dispute("charge.dispute.closed", {
        paymentIntent,
        status: "lost",
        at: days(30),
      }),
    );
    expect(
      await world.store.ledger.balance({ userId: world.userId, now: days(30) }),
    ).toMatchObject({
      frozen: false,
      available: 0,
    });
  });

  it("a dispute on a subscription charge is found through its invoice", async () => {
    const world = billingWorld();
    await subscribe(world, "independente", { founder: false, subscriptionId: "sub_3" });
    world.invoiceOfPayment.set("pi_sub_3", "in_sub_3");
    await world.deliver(
      world.dispute("charge.dispute.created", {
        paymentIntent: "pi_sub_3",
        status: "needs_response",
        at: days(2),
      }),
    );
    expect(
      (await world.store.ledger.balance({ userId: world.userId, now: days(2) })).frozen,
    ).toBe(true);
  });

  it("US-08.13: cancelling in the portal keeps the access and the balance, and reports the reason once", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", { founder: false, subscriptionId: "sub_1" });
    await world.deliver(
      world.subscriptionUpdated("empresa", {
        subscriptionId: "sub_1",
        at: days(5),
        cancelAtPeriodEnd: true,
        feedback: "too_expensive",
        reason: "cancellation_requested",
      }),
    );
    const { subscription } = await world.store.billing.overview({ userId: world.userId });
    expect(subscription).toMatchObject({ status: "active", cancelAtPeriodEnd: true });
    expect(await world.available(days(5))).toBe(50);
    expect(world.events("subscription_canceled").map((e) => e.props)).toEqual([
      { plan: "empresa", reason: "too_expensive" },
    ]);
    // a later snapshot that still says "cancelling" does not report it again
    await world.deliver(
      world.subscriptionUpdated("empresa", {
        subscriptionId: "sub_1",
        at: days(6),
        cancelAtPeriodEnd: true,
        feedback: "too_expensive",
      }),
    );
    // and the end of the period closes it without a second report
    await world.deliver(
      world.subscriptionDeleted("empresa", {
        subscriptionId: "sub_1",
        at: days(30),
        reason: "cancellation_requested",
      }),
    );
    expect(world.events("subscription_canceled")).toHaveLength(1);
    expect(
      (await world.store.billing.overview({ userId: world.userId })).subscription?.status,
    ).toBe("canceled");
    // the sheets paid for are still there until their own validity ends
    expect(await world.available(days(60))).toBe(50);
  });

  it("a subscription that Stripe ends on its own (grace over) is reported with Stripe's reason", async () => {
    const world = billingWorld();
    await subscribe(world, "gabinete", { founder: false, subscriptionId: "sub_2" });
    await world.deliver(
      world.subscriptionDeleted("gabinete", {
        subscriptionId: "sub_2",
        at: days(40),
        reason: "payment_failed",
      }),
    );
    expect(world.events("subscription_canceled").map((e) => e.props)).toEqual([
      { plan: "gabinete", reason: "payment_failed" },
    ]);
  });

  it("an old snapshot that arrives late cannot un-cancel a subscription", async () => {
    const world = billingWorld();
    await subscribe(world, "empresa", {
      founder: false,
      subscriptionId: "sub_1",
      at: days(1),
    });
    await world.deliver(
      world.subscriptionUpdated("empresa", {
        subscriptionId: "sub_1",
        at: days(10),
        cancelAtPeriodEnd: true,
      }),
    );
    await world.deliver(
      world.subscriptionUpdated("empresa", {
        subscriptionId: "sub_1",
        at: days(8),
        cancelAtPeriodEnd: false,
      }),
    );
    expect(
      (await world.store.billing.overview({ userId: world.userId })).subscription
        ?.cancelAtPeriodEnd,
    ).toBe(true);
    expect(world.events("subscription_canceled")).toHaveLength(1);
  });

  it("reads the older Stripe API shape too (the subscription on the invoice, the period on the subscription)", async () => {
    const world = billingWorld();
    const created = world.subscriptionCreated("independente", {
      subscriptionId: "sub_old",
    });
    const object = {
      ...created.data.object,
      current_period_end: 1_900_000_000,
      items: null,
    };
    await world.deliver(
      eventOf("customer.subscription.created", object, {
        id: world.eventId(),
        created: T0,
      }),
    );
    const invoice = world.invoice("invoice.paid", "independente", {
      subscriptionId: "sub_old",
      at: T0,
    });
    const parent = invoice.data.object.parent as {
      subscription_details: { metadata: Record<string, string> };
    };
    const legacy = {
      ...invoice.data.object,
      parent: {
        subscription_details: {
          subscription: null,
          metadata: parent.subscription_details.metadata,
        },
      },
      subscription: "sub_old",
    };
    expect(
      await world.deliver(
        eventOf("invoice.paid", legacy, { id: world.eventId(), created: T0 }),
      ),
    ).toBe("handled");
    expect(await world.available(T0)).toBe(15);
    const { subscription } = await world.store.billing.overview({ userId: world.userId });
    expect(subscription?.currentPeriodEnd?.getTime()).toBe(1_900_000_000_000);
  });
});

describe("the webhook refuses what it cannot trust or apply", () => {
  it("ignores event types it has no use for, without recording them", async () => {
    const world = billingWorld();
    const event = eventOf(
      "customer.created",
      { id: "cus_1" },
      { id: "evt_x", created: T0 },
    );
    expect(await world.deliver(event)).toBe("ignored");
    expect(
      await world.store.billing.claimEvent({ eventId: "evt_x", type: "x", now: T0 }),
    ).toBe(true);
  });

  it("refuses a malformed object (400, never retried) and lets the same id be tried again", async () => {
    const world = billingWorld();
    const event = eventOf(
      "charge.refunded",
      { id: "ch_1", amount: "lots" },
      { id: "evt_bad", created: T0 },
    );
    await expect(world.deliver(event)).rejects.toBeInstanceOf(UnprocessableEvent);
    expect(
      await world.store.billing.claimEvent({ eventId: "evt_bad", type: "x", now: T0 }),
    ).toBe(true);
  });

  it("refuses a checkout for an offer we do not sell", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60");
    const object = {
      ...event.data.object,
      metadata: { userId: world.userId, offer: "pass-9999" },
    };
    await expect(
      world.deliver(
        eventOf("checkout.session.completed", object, {
          id: world.eventId(),
          created: T0,
        }),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEvent);
    expect(await world.available(T0)).toBe(0);
  });

  it("an offer of the wrong kind is refused: a Pass checkout cannot name a subscription plan", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60");
    const object = {
      ...event.data.object,
      metadata: { userId: world.userId, offer: "empresa", plan: "empresa" },
    };
    await expect(
      world.deliver(
        eventOf("checkout.session.completed", object, {
          id: world.eventId(),
          created: T0,
        }),
      ),
    ).rejects.toBeInstanceOf(UnprocessableEvent);
  });

  it("asks Stripe to retry an event whose account it cannot find yet, and keeps nothing of it", async () => {
    const world = billingWorld();
    const paid = world.invoice("invoice.paid", "empresa", {
      subscriptionId: "sub_1",
      at: T0,
    });
    const stranger = {
      ...paid.data.object,
      customer: "cus_unknown",
      parent: { subscription_details: { subscription: "sub_1", metadata: {} } },
    };
    const event = eventOf("invoice.paid", stranger, { id: "evt_early", created: T0 });
    await expect(world.deliver(event)).rejects.toBeInstanceOf(RetryableEvent);
    expect(await world.available(T0)).toBe(0);
    // the claim was released: when the customer is known the retry goes through
    await world.store.billing.linkCustomer({
      userId: world.userId,
      customerId: "cus_unknown",
    });
    const retry = {
      ...stranger,
      parent: {
        subscription_details: {
          subscription: "sub_1",
          metadata: {
            userId: world.userId,
            offer: "empresa",
            plan: "empresa",
            founder: "0",
          },
        },
      },
    };
    expect(
      await world.deliver(
        eventOf("invoice.paid", retry, { id: "evt_early", created: T0 }),
      ),
    ).toBe("handled");
    expect(await world.available(T0)).toBe(50);
  });

  it("when a step throws, the event can be delivered again and finishes (T-02)", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-60");
    const real = world.store.ledger.grantLot.bind(world.store.ledger);
    let failures = 1;
    world.store.ledger.grantLot = async (input) => {
      if (failures-- > 0) throw new Error("database down");
      return real(input);
    };
    await expect(world.deliver(event)).rejects.toThrow("database down");
    expect(await world.available(T0)).toBe(0);
    expect(await world.deliver(event)).toBe("handled");
    expect(await world.available(T0)).toBe(60);
    expect(world.events("purchase_completed")).toHaveLength(1);
  });

  it("the envelope of an event must name an id, a type, a time and an object", () => {
    expect(envelopeSchema.safeParse({ type: "x" }).success).toBe(false);
    expect(
      envelopeSchema.safeParse({ id: "e", type: "x", created: 1, data: { object: {} } })
        .success,
    ).toBe(true);
  });
});

describe("US-15: events that still arrive for an erased account", () => {
  it("US-15.2: Stripe's follow-up events are acknowledged and ignored, not retried for days", async () => {
    const world = billingWorld();
    await world.deliver(
      world.subscriptionCreated("empresa", { subscriptionId: "sub_gone", at: T0 }),
    );
    await world.deliver(
      world.invoice("invoice.paid", "empresa", { subscriptionId: "sub_gone", at: T0 }),
    );
    expect(await world.lots(T0)).toHaveLength(1);

    await world.store.account.deleteAccount({
      userId: world.userId,
      auditRef: "ref",
      now: days(1),
    });

    // What Stripe sends after we cancel the subscription on erasure, and a late renewal.
    const deleted = world.subscriptionDeleted("empresa", {
      subscriptionId: "sub_gone",
      at: days(1),
    });
    expect(await world.deliver(deleted)).toBe("ignored");
    expect(await world.deliver(deleted)).toBe("duplicate");
    expect(
      await world.deliver(
        world.invoice("invoice.paid", "empresa", {
          subscriptionId: "sub_gone",
          at: days(31),
        }),
      ),
    ).toBe("ignored");
    expect(
      await world.deliver(
        world.subscriptionUpdated("empresa", { subscriptionId: "sub_gone", at: days(2) }),
      ),
    ).toBe("ignored");
    // Nothing came back to life: no lot, no subscription, no customer, no new purchase.
    expect(await world.lots(days(31))).toHaveLength(0);
    const overview = await world.store.billing.overview({ userId: world.userId });
    expect(overview.subscription).toBeNull();
    expect(overview.hasCustomer).toBe(false);
  });

  it("US-15.2: a checkout that completes after the erasure grants nothing", async () => {
    const world = billingWorld();
    const { event } = world.passCheckout("pass-20");
    await world.store.account.deleteAccount({
      userId: world.userId,
      auditRef: "ref",
      now: T0,
    });
    expect(await world.deliver(event)).toBe("ignored");
    expect(world.events("purchase_completed")).toHaveLength(0);
  });
});
