import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Harness } from "./harness";
import { days, T0 } from "./ledger.contract";

/**
 * The billing contract (slice S-07): purchases, subscriptions, handled events, refunds and
 * disputes. Runs against the in-memory store and against the SQL functions of
 * supabase/migrations/20261203100000_billing.sql (memory.test.ts, sql.test.ts), so test mode
 * cannot drift from the real thing. Story ids point at docs/02-product.md.
 */
export function defineBillingContract(label: string, create: () => Promise<Harness>) {
  describe(`billing contract: ${label}`, () => {
    let h: Harness;
    beforeAll(async () => {
      h = await create();
    });
    afterAll(async () => {
      await h.close();
    });

    const billing = () => h.store.billing;
    const ledger = () => h.store.ledger;

    /** A Pass bought and granted: the purchase, its lot and the references of its charge. */
    const buyPass = async (userId: string, size = 60, amountMinor = 12_900, now = T0) => {
      const stripeRef = `pi_${randomUUID()}`;
      const purchase = await billing().recordPurchase({
        userId,
        kind: "pass",
        passSize: size,
        sheets: size,
        amountMinor,
        taxMinor: 0,
        currency: "EUR",
        stripeRef,
        paymentRef: null,
        now,
      });
      const lot = await ledger().grantLot({
        userId,
        origin: "pass",
        sheets: size,
        expiresAt: days(90, now),
        purchaseId: purchase.purchaseId,
        now,
      });
      return { stripeRef, purchaseId: purchase.purchaseId, lotId: lot.lotId };
    };

    /** A month of a subscription: paid by an invoice, charged by a payment intent. */
    const buyMonth = async (
      userId: string,
      sheets = 50,
      amountMinor = 9_900,
      now = T0,
    ) => {
      const invoice = `in_${randomUUID()}`;
      const payment = `pi_${randomUUID()}`;
      const purchase = await billing().recordPurchase({
        userId,
        kind: "subscription",
        passSize: null,
        sheets,
        amountMinor,
        taxMinor: 0,
        currency: "EUR",
        stripeRef: invoice,
        paymentRef: payment,
        now,
      });
      const lot = await ledger().grantLot({
        userId,
        origin: "subscription",
        sheets,
        expiresAt: days(90, now),
        purchaseId: purchase.purchaseId,
        now,
      });
      return { invoice, payment, purchaseId: purchase.purchaseId, lotId: lot.lotId };
    };

    /** Reserve and commit `n` fresh sheets. */
    const consume = async (userId: string, n: number, now = T0) => {
      const ids: string[] = [];
      for (let i = 0; i < n; i += 1) {
        const sheetId = await h.newSheet(userId);
        expect((await ledger().reserveSheet({ userId, sheetId, now })).ok).toBe(true);
        await ledger().commitSheet({ sheetId, now });
        ids.push(sheetId);
      }
      return ids;
    };

    const available = async (userId: string, now = T0) =>
      (await ledger().balance({ userId, now })).available;

    const subscribe = (
      userId: string,
      subscriptionId: string,
      extra: Partial<{
        plan: "independente" | "empresa" | "gabinete";
        founderPrice: boolean;
        cancelAtPeriodEnd: boolean;
        eventAt: Date;
        currentPeriodEnd: Date | null;
      }> = {},
    ) =>
      billing().upsertSubscription({
        userId,
        subscriptionId,
        plan: extra.plan ?? "empresa",
        founderPrice: extra.founderPrice ?? false,
        currentPeriodEnd: extra.currentPeriodEnd ?? days(30),
        cancelAtPeriodEnd: extra.cancelAtPeriodEnd ?? false,
        eventAt: extra.eventAt ?? T0,
        now: T0,
      });

    describe("handled events (idempotency)", () => {
      it("US-08.3 / US-12.2: an event id is claimed once; a released one is claimed again", async () => {
        const eventId = `evt_${randomUUID()}`;
        expect(
          await billing().claimEvent({ eventId, type: "invoice.paid", now: T0 }),
        ).toBe(true);
        expect(
          await billing().claimEvent({ eventId, type: "invoice.paid", now: T0 }),
        ).toBe(false);
        await billing().releaseEvent({ eventId });
        expect(
          await billing().claimEvent({ eventId, type: "invoice.paid", now: T0 }),
        ).toBe(true);
        // releasing an event nobody claimed is harmless
        await billing().releaseEvent({ eventId: `evt_${randomUUID()}` });
      });

      it("T-02: two deliveries at the same time are claimed by exactly one", async () => {
        const eventId = `evt_${randomUUID()}`;
        const results = await Promise.all(
          Array.from({ length: 4 }, () =>
            billing().claimEvent({ eventId, type: "charge.refunded", now: T0 }),
          ),
        );
        expect(results.filter(Boolean)).toHaveLength(1);
      });
    });

    describe("customers and contact", () => {
      it("an account has one customer and a customer one account: the first link stays", async () => {
        const a = await h.newUser();
        const b = await h.newUser();
        const customer = `cus_${randomUUID()}`;
        expect(await billing().customerOf({ userId: a })).toBeNull();
        await billing().linkCustomer({ userId: a, customerId: customer });
        await billing().linkCustomer({ userId: a, customerId: customer });
        await billing().linkCustomer({ userId: a, customerId: `cus_${randomUUID()}` });
        await billing().linkCustomer({ userId: b, customerId: customer });
        expect(await billing().customerOf({ userId: a })).toBe(customer);
        expect(await billing().userOfCustomer({ customerId: customer })).toBe(a);
        expect(await billing().customerOf({ userId: b })).toBeNull();
        expect(await billing().userOfCustomer({ customerId: "cus_unknown" })).toBeNull();
      });

      it("knows where to write to an account, and to nobody else", async () => {
        const email = `contact-${randomUUID().slice(0, 8)}@empresa.pt`;
        const user = await h.newUser({ email });
        expect(await billing().contact({ userId: user })).toEqual({
          email,
          locale: "pt",
        });
        expect(await billing().contact({ userId: randomUUID() })).toBeNull();
      });
    });

    describe("purchases", () => {
      it("US-12.2: a payment is one purchase however many times it is recorded", async () => {
        const user = await h.newUser();
        const stripeRef = `pi_${randomUUID()}`;
        const input = {
          userId: user,
          kind: "pass" as const,
          passSize: 60,
          sheets: 60,
          amountMinor: 12_900,
          taxMinor: 0,
          currency: "EUR",
          stripeRef,
          paymentRef: null,
          now: T0,
        };
        const first = await billing().recordPurchase(input);
        const second = await billing().recordPurchase(input);
        expect(first.created).toBe(true);
        expect(second).toEqual({ purchaseId: first.purchaseId, created: false });
        const lots = await Promise.all(
          [1, 2].map(() =>
            ledger().grantLot({
              userId: user,
              origin: "pass",
              sheets: 60,
              expiresAt: days(90),
              purchaseId: first.purchaseId,
              now: T0,
            }),
          ),
        );
        expect(lots.filter((lot) => lot.created)).toHaveLength(1);
        expect(await available(user)).toBe(60);
        const { purchases } = await billing().overview({ userId: user });
        expect(purchases).toHaveLength(1);
      });

      it("the payment reference of an invoice is learned later and then finds the purchase", async () => {
        const user = await h.newUser();
        const invoice = `in_${randomUUID()}`;
        const base = {
          userId: user,
          kind: "subscription" as const,
          passSize: null,
          sheets: 15,
          amountMinor: 4_900,
          taxMinor: 0,
          currency: "EUR",
          stripeRef: invoice,
          now: T0,
        };
        const first = await billing().recordPurchase({ ...base, paymentRef: null });
        const payment = `pi_${randomUUID()}`;
        const again = await billing().recordPurchase({ ...base, paymentRef: payment });
        expect(again.purchaseId).toBe(first.purchaseId);
        await ledger().grantLot({
          userId: user,
          origin: "subscription",
          sheets: 15,
          expiresAt: days(90),
          purchaseId: first.purchaseId,
          now: T0,
        });
        const refund = await billing().applyRefund({
          refs: [payment],
          chargedMinor: 4_900,
          refundedMinor: 4_900,
          now: T0,
        });
        expect(refund).toMatchObject({ found: true, kind: "subscription", revoked: 15 });
      });

      it("the overview lists purchases newest first, with the subscription and the customer", async () => {
        const user = await h.newUser();
        expect(await billing().overview({ userId: user })).toEqual({
          subscription: null,
          purchases: [],
          hasCustomer: false,
        });
        await buyPass(user, 20, 5_900, T0);
        await buyPass(user, 60, 12_900, days(2));
        await billing().linkCustomer({ userId: user, customerId: `cus_${randomUUID()}` });
        await subscribe(user, `sub_${randomUUID()}`);
        const overview = await billing().overview({ userId: user });
        expect(overview.purchases.map((p) => p.passSize)).toEqual([60, 20]);
        expect(overview.purchases[0]).toMatchObject({
          kind: "pass",
          sheets: 60,
          amountMinor: 12_900,
          currency: "EUR",
          status: "paid",
          refundedMinor: 0,
        });
        expect(overview.hasCustomer).toBe(true);
        expect(overview.subscription).toMatchObject({
          plan: "empresa",
          status: "active",
        });
      });

      it("keeps only the 20 newest purchases in the overview", async () => {
        const user = await h.newUser();
        for (let i = 0; i < 22; i += 1) await buyPass(user, 20, 5_900, days(i));
        const { purchases } = await billing().overview({ userId: user });
        expect(purchases).toHaveLength(20);
        expect(purchases[0]?.createdAt.getTime()).toBe(days(21).getTime());
      });
    });

    describe("refunds (US-12.4, US-08.11)", () => {
      it("US-12.4: a Pass 60 with 10 sheets used, refunded 107.50 of 129, loses its 50 unused sheets", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user);
        await consume(user, 10);
        const refund = await billing().applyRefund({
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 10_750,
          now: days(5),
        });
        expect(refund).toEqual({
          found: true,
          userId: user,
          kind: "pass",
          status: "paid",
          revoked: 50,
          keptUsed: 10,
        });
        expect(await available(user, days(5))).toBe(0);
        const { purchases } = await billing().overview({ userId: user });
        expect(purchases[0]).toMatchObject({ refundedMinor: 10_750, status: "paid" });
      });

      it("a replayed refund takes nothing twice", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user);
        await consume(user, 10);
        const event = {
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 10_750,
          now: days(5),
        };
        await billing().applyRefund(event);
        const again = await billing().applyRefund(event);
        expect(again).toMatchObject({ found: true, revoked: 0, keptUsed: 10 });
        expect(await available(user, days(5))).toBe(0);
      });

      it("US-08.11: a full refund of a subscription invoice revokes the unused sheets, keeps the used ones, and the balance is never negative", async () => {
        const user = await h.newUser();
        const month = await buyMonth(user, 50, 9_900);
        const used = await consume(user, 20);
        const refund = await billing().applyRefund({
          refs: [month.invoice],
          chargedMinor: 9_900,
          refundedMinor: 9_900,
          now: days(3),
        });
        expect(refund).toMatchObject({
          found: true,
          kind: "subscription",
          status: "refunded",
          revoked: 30,
          keptUsed: 20,
        });
        expect(await available(user, days(3))).toBe(0);
        // The used sheets stay used: giving one back (the user said "it did not work") does not
        // bring the refunded lot back to life.
        await ledger().releaseSheet({
          sheetId: used[0] as string,
          reason: "returned",
          now: days(3),
        });
        expect(await available(user, days(3))).toBe(0);
        const sheet = await h.newSheet(user);
        expect(
          await ledger().reserveSheet({ userId: user, sheetId: sheet, now: days(3) }),
        ).toEqual({
          ok: false,
          reason: "no_balance",
        });
      });

      it("refunds add up: half first, everything later", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 60, 12_900);
        const half = await billing().applyRefund({
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 6_450,
          now: days(1),
        });
        expect(half).toMatchObject({ revoked: 30, status: "paid" });
        expect(await available(user, days(1))).toBe(30);
        const rest = await billing().applyRefund({
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 12_900,
          now: days(2),
        });
        expect(rest).toMatchObject({ revoked: 30, status: "refunded" });
        expect(await available(user, days(2))).toBe(0);
        // an older, smaller snapshot arriving late changes nothing
        const late = await billing().applyRefund({
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 6_450,
          now: days(3),
        });
        expect(late).toMatchObject({ found: true, revoked: 0, status: "refunded" });
      });

      it("successive partial refunds each take only what is new: 50 % then 75 % of a Pass 60", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 60, 12_900);
        const refund = (refundedMinor: number, at: number) =>
          billing().applyRefund({
            refs: [pass.stripeRef],
            chargedMinor: 12_900,
            refundedMinor,
            now: days(at),
          });
        expect(await refund(6_450, 1)).toMatchObject({ revoked: 30 });
        expect(await refund(9_675, 2)).toMatchObject({ revoked: 15, status: "paid" });
        expect(await available(user, days(2))).toBe(15);
        expect(await refund(9_675, 3)).toMatchObject({ revoked: 0 });
        expect(await available(user, days(3))).toBe(15);
      });

      it("a small goodwill refund does not empty the balance", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 60, 12_900);
        const refund = await billing().applyRefund({
          refs: [pass.stripeRef],
          chargedMinor: 12_900,
          refundedMinor: 2_000,
          now: days(1),
        });
        expect(refund).toMatchObject({ found: true, revoked: 9, status: "paid" });
        expect(await available(user, days(1))).toBe(51);
      });

      it("a charge we do not know is not found", async () => {
        expect(
          await billing().applyRefund({
            refs: [`pi_${randomUUID()}`, `in_${randomUUID()}`],
            chargedMinor: 100,
            refundedMinor: 100,
            now: T0,
          }),
        ).toEqual({ found: false });
      });

      it("only one of two Passes is touched by the refund of the other", async () => {
        const user = await h.newUser();
        const first = await buyPass(user, 20, 5_900);
        await buyPass(user, 60, 12_900);
        await billing().applyRefund({
          refs: [first.stripeRef],
          chargedMinor: 5_900,
          refundedMinor: 5_900,
          now: days(1),
        });
        expect(await available(user, days(1))).toBe(60);
      });
    });

    describe("disputes (US-08.12)", () => {
      it("US-08.12: a dispute freezes the balance and nothing is reserved until it is won", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 20, 5_900);
        const opened = await billing().disputeOpened({
          refs: [pass.stripeRef],
          now: days(2),
        });
        expect(opened).toEqual({ found: true, userId: user, status: "disputed" });
        const balance = await ledger().balance({ userId: user, now: days(2) });
        expect(balance).toMatchObject({ frozen: true, available: 20 });
        const sheet = await h.newSheet(user);
        expect(
          await ledger().reserveSheet({ userId: user, sheetId: sheet, now: days(2) }),
        ).toEqual({
          ok: false,
          reason: "frozen",
        });

        const won = await billing().disputeClosed({
          refs: [pass.stripeRef],
          won: true,
          now: days(10),
        });
        expect(won).toEqual({ found: true, userId: user, status: "paid" });
        expect((await ledger().balance({ userId: user, now: days(10) })).frozen).toBe(
          false,
        );
        expect(
          (await ledger().reserveSheet({ userId: user, sheetId: sheet, now: days(10) }))
            .ok,
        ).toBe(true);
      });

      it("a lost dispute is a refund of everything: the unused sheets go, the account thaws", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 20, 5_900);
        await consume(user, 5);
        await billing().disputeOpened({ refs: [pass.stripeRef], now: days(2) });
        const lost = await billing().disputeClosed({
          refs: [pass.stripeRef],
          won: false,
          now: days(20),
        });
        expect(lost).toEqual({ found: true, userId: user, status: "refunded" });
        const balance = await ledger().balance({ userId: user, now: days(20) });
        expect(balance).toMatchObject({ frozen: false, available: 0 });
      });

      it("with two disputes open, closing one keeps the account frozen", async () => {
        const user = await h.newUser();
        const one = await buyPass(user, 20, 5_900);
        const two = await buyPass(user, 60, 12_900);
        await billing().disputeOpened({ refs: [one.stripeRef], now: days(1) });
        await billing().disputeOpened({ refs: [two.stripeRef], now: days(1) });
        await billing().disputeClosed({ refs: [one.stripeRef], won: true, now: days(5) });
        expect((await ledger().balance({ userId: user, now: days(5) })).frozen).toBe(
          true,
        );
        await billing().disputeClosed({ refs: [two.stripeRef], won: true, now: days(6) });
        expect((await ledger().balance({ userId: user, now: days(6) })).frozen).toBe(
          false,
        );
      });

      it("a dispute on a charge we do not know is not found and freezes nobody", async () => {
        expect(
          await billing().disputeOpened({ refs: [`pi_${randomUUID()}`], now: T0 }),
        ).toEqual({ found: false });
        expect(
          await billing().disputeClosed({
            refs: [`pi_${randomUUID()}`],
            won: true,
            now: T0,
          }),
        ).toEqual({ found: false });
      });

      it("closing a dispute twice is harmless", async () => {
        const user = await h.newUser();
        const pass = await buyPass(user, 20, 5_900);
        await billing().disputeOpened({ refs: [pass.stripeRef], now: days(1) });
        const first = await billing().disputeClosed({
          refs: [pass.stripeRef],
          won: false,
          now: days(2),
        });
        const second = await billing().disputeClosed({
          refs: [pass.stripeRef],
          won: false,
          now: days(2),
        });
        expect(first).toMatchObject({ status: "refunded" });
        expect(second).toMatchObject({ found: true, status: "refunded" });
        expect((await ledger().balance({ userId: user, now: days(2) })).frozen).toBe(
          false,
        );
      });
    });

    describe("subscriptions", () => {
      it("US-08.1: the first snapshot creates an active subscription; the next one updates it", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        const created = await subscribe(user, sub, { founderPrice: true });
        expect(created.applied).toBe(true);
        expect(created.previous).toBeNull();
        expect(created.current).toMatchObject({
          userId: user,
          stripeSubscriptionId: sub,
          plan: "empresa",
          status: "active",
          founderPrice: true,
          cancelAtPeriodEnd: false,
          graceUntil: null,
        });
        expect(created.current.currentPeriodEnd?.getTime()).toBe(days(30).getTime());

        const updated = await subscribe(user, sub, {
          eventAt: days(1),
          currentPeriodEnd: days(60),
          founderPrice: false,
        });
        expect(updated.applied).toBe(true);
        expect(updated.previous?.currentPeriodEnd?.getTime()).toBe(days(30).getTime());
        expect(updated.current.currentPeriodEnd?.getTime()).toBe(days(60).getTime());
        // the founder price, once given, is kept
        expect(updated.current.founderPrice).toBe(true);
      });

      it("a snapshot older than the one already applied is ignored (events can arrive out of order)", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub, { eventAt: days(5), cancelAtPeriodEnd: true });
        const stale = await subscribe(user, sub, {
          eventAt: days(4),
          cancelAtPeriodEnd: false,
        });
        expect(stale.applied).toBe(false);
        expect(stale.current.cancelAtPeriodEnd).toBe(true);
        expect(stale.previous).toEqual(stale.current);
      });

      it("US-08.13: cancelling at the end of the period keeps the subscription active until then", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub);
        const result = await subscribe(user, sub, {
          eventAt: days(1),
          cancelAtPeriodEnd: true,
        });
        expect(result.previous?.cancelAtPeriodEnd).toBe(false);
        expect(result.current).toMatchObject({
          status: "active",
          cancelAtPeriodEnd: true,
        });
      });

      it("US-08.8: a failed payment makes the subscription past due with a 7-day grace, and a second failure does not extend it", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub);
        const failed = await billing().paymentFailed({
          userId: user,
          subscriptionId: sub,
          graceDays: 7,
          now: days(30),
        });
        expect(failed).toMatchObject({ ok: true, changed: true, plan: "empresa" });
        expect(failed.ok && failed.graceUntil?.getTime()).toBe(days(37).getTime());

        const retry = await billing().paymentFailed({
          userId: user,
          subscriptionId: sub,
          graceDays: 7,
          now: days(32),
        });
        expect(retry).toMatchObject({ ok: true, changed: false });
        expect(retry.ok && retry.graceUntil?.getTime()).toBe(days(37).getTime());
        const { subscription } = await billing().overview({ userId: user });
        expect(subscription).toMatchObject({ status: "past_due" });
        expect(subscription?.graceUntil?.getTime()).toBe(days(37).getTime());
      });

      it("US-08.9: paying inside the grace makes the subscription active again and ends the grace", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub);
        await billing().paymentFailed({
          userId: user,
          subscriptionId: sub,
          graceDays: 7,
          now: days(30),
        });
        const paid = await billing().paymentSucceeded({
          userId: user,
          subscriptionId: sub,
          now: days(33),
        });
        expect(paid).toEqual({ ok: true, changed: true, plan: "empresa" });
        expect((await billing().overview({ userId: user })).subscription).toMatchObject({
          status: "active",
          graceUntil: null,
        });
        // a second invoice.paid for an active subscription changes nothing
        expect(
          await billing().paymentSucceeded({
            userId: user,
            subscriptionId: sub,
            now: days(34),
          }),
        ).toMatchObject({ ok: true, changed: false });
      });

      it("US-08.10: when the grace ends the subscription is cancelled; the paid sheets stay usable", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub);
        await buyMonth(user, 50, 9_900, T0);
        await billing().paymentFailed({
          userId: user,
          subscriptionId: sub,
          graceDays: 7,
          now: days(30),
        });

        expect(await billing().expireGraces({ now: days(36), limit: 10 })).toEqual([]);
        const expired = await billing().expireGraces({ now: days(37), limit: 10 });
        expect(expired).toContainEqual({
          userId: user,
          stripeSubscriptionId: sub,
          plan: "empresa",
        });
        expect((await billing().overview({ userId: user })).subscription).toMatchObject({
          status: "canceled",
          graceUntil: null,
        });
        // the same sweep again finds nothing: it is idempotent
        const again = await billing().expireGraces({ now: days(40), limit: 10 });
        expect(again.filter((row) => row.userId === user)).toEqual([]);
        // the month paid on day 0 is valid until day 90
        expect(await available(user, days(60))).toBe(50);
      });

      it("a cancelled subscription is not revived by a late payment event, nor sent to grace", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        await subscribe(user, sub);
        const cancelled = await billing().cancelSubscription({
          userId: user,
          subscriptionId: sub,
          now: days(10),
        });
        expect(cancelled).toEqual({ ok: true, changed: true, plan: "empresa" });
        expect(
          await billing().cancelSubscription({
            userId: user,
            subscriptionId: sub,
            now: days(11),
          }),
        ).toMatchObject({ ok: true, changed: false });
        expect(
          await billing().paymentSucceeded({
            userId: user,
            subscriptionId: sub,
            now: days(12),
          }),
        ).toMatchObject({ ok: true, changed: false });
        expect(
          await billing().paymentFailed({
            userId: user,
            subscriptionId: sub,
            graceDays: 7,
            now: days(12),
          }),
        ).toMatchObject({ ok: true, changed: false });
        expect((await billing().overview({ userId: user })).subscription?.status).toBe(
          "canceled",
        );
      });

      it("an event about a subscription we do not have is 'not found', never an error", async () => {
        const user = await h.newUser();
        const sub = `sub_${randomUUID()}`;
        expect(
          await billing().paymentFailed({
            userId: user,
            subscriptionId: sub,
            graceDays: 7,
            now: T0,
          }),
        ).toEqual({ ok: false, reason: "not_found" });
        expect(
          await billing().paymentSucceeded({
            userId: user,
            subscriptionId: sub,
            now: T0,
          }),
        ).toEqual({ ok: false, reason: "not_found" });
        expect(
          await billing().cancelSubscription({
            userId: user,
            subscriptionId: sub,
            now: T0,
          }),
        ).toEqual({ ok: false, reason: "not_found" });
      });

      it("subscribing again after a cancellation replaces the old subscription with an active one", async () => {
        const user = await h.newUser();
        const first = `sub_${randomUUID()}`;
        await subscribe(user, first, { plan: "independente" });
        await billing().cancelSubscription({
          userId: user,
          subscriptionId: first,
          now: days(10),
        });
        const second = `sub_${randomUUID()}`;
        const result = await subscribe(user, second, {
          plan: "empresa",
          eventAt: days(20),
        });
        expect(result.previous?.status).toBe("canceled");
        expect(result.current).toMatchObject({
          stripeSubscriptionId: second,
          plan: "empresa",
          status: "active",
          graceUntil: null,
        });
        // the old subscription's late events no longer find it
        expect(
          await billing().paymentFailed({
            userId: user,
            subscriptionId: first,
            graceDays: 7,
            now: days(21),
          }),
        ).toEqual({ ok: false, reason: "not_found" });
      });
    });

    describe("founder price (US-08.1 and US-08.2)", () => {
      it("is available while slots remain, stays with whoever has it, and is gone once they are taken", async () => {
        // This harness is its own database: the claims below are the only ones.
        const slots = 2;
        const [a, b, c] = [await h.newUser(), await h.newUser(), await h.newUser()] as [
          string,
          string,
          string,
        ];
        expect(await ledger().founderPriceAvailable({ userId: a, slots })).toBe(true);
        expect((await ledger().tryFounderPrice({ userId: a, slots })).granted).toBe(true);
        expect(await ledger().founderPriceAvailable({ userId: b, slots })).toBe(true);
        expect((await ledger().tryFounderPrice({ userId: b, slots })).granted).toBe(true);
        // the cap is reached: a newcomer has no slot, the holders keep theirs
        expect(await ledger().founderPriceAvailable({ userId: c, slots })).toBe(false);
        expect(await ledger().founderPriceAvailable({ userId: a, slots })).toBe(true);
        expect((await ledger().tryFounderPrice({ userId: c, slots })).granted).toBe(
          false,
        );
        // asking is free: it never takes a slot
        expect(await ledger().founderPriceAvailable({ userId: c, slots: 3 })).toBe(true);
        expect(await ledger().founderPriceAvailable({ userId: c, slots })).toBe(false);
      });
    });
  });
}
