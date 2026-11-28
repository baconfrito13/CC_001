import type { Locale } from "@/config/site";
import { errorCode, type Logger } from "@/lib/core/logger";
import type { DataStore, PurchaseRefs } from "@/lib/data/types";
import type { EmailSender } from "@/lib/email/types";
import type { Tracker } from "@/lib/events";
import { localizedPath } from "@/lib/locale-path";
import type { Catalog, Offer } from "./catalog";
import { paymentFailedEmail } from "./emails";
import type { BillingProvider } from "./provider";
import { eurOf, lotExpiry } from "./rules";
import {
  type CheckoutSession,
  cancellationReason,
  chargeSchema,
  checkoutMetadataSchema,
  checkoutSessionSchema,
  disputeSchema,
  type Envelope,
  invoiceSchema,
  periodEndOf,
  type StripeInvoice,
  subscriptionSchema,
} from "./stripe-schemas";

/**
 * The Stripe webhook, after the signature: one function per event type that changes what an
 * account may use. The rules:
 *
 *  - an event id is handled once (`claimEvent`); if its handling fails the claim is released and
 *    the error rethrown, so the endpoint answers 500 and Stripe retries (T-02);
 *  - every step is idempotent by itself (a purchase per Stripe payment, a lot per purchase, a
 *    status that only moves forward), so two different events about one payment, or a retry
 *    after a crash, never grant sheets twice;
 *  - an event that cannot be tied to an account yet (events arrive out of order) is retried;
 *    one that is malformed is refused and never retried;
 *  - what we emit (`purchase_completed`, ...) is emitted only when the step really changed
 *    something, so a replay emits nothing.
 */

/** The event is malformed or names something we do not sell: retrying cannot fix it. */
export class UnprocessableEvent extends Error {
  constructor(public readonly reason: string) {
    super(`unprocessable stripe event (${reason})`);
    this.name = "UnprocessableEvent";
  }
}

/**
 * The event is about an account that was erased (US-15): Stripe still sends the follow-ups of what
 * we cancelled, and a payment page opened before the erasure can still complete. There is nobody
 * left to apply them to; they are acknowledged (not retried) and nothing is granted.
 */
export class ErasedAccount extends Error {
  constructor() {
    super("stripe event for an erased account");
    this.name = "ErasedAccount";
  }
}

/** The event is fine but cannot be applied yet (its account is not known): Stripe should retry. */
export class RetryableEvent extends Error {
  constructor(public readonly reason: string) {
    super(`stripe event not applicable yet (${reason})`);
    this.name = "RetryableEvent";
  }
}

export const HANDLED_EVENT_TYPES = [
  "checkout.session.completed",
  // Delayed-notification methods (Multibanco, SEPA debit, ...): `completed` arrives while the
  // money is still on its way (`payment_status: "unpaid"`) and Stripe confirms it later with one
  // of these two. Without them a customer could pay and never be given the sheets (D-001).
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.paid",
  "invoice.payment_failed",
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
] as const;

export type EventOutcome = "handled" | "duplicate" | "ignored";

export interface WebhookDeps {
  store: DataStore;
  events: Tracker;
  log: Logger;
  provider: Pick<BillingProvider, "invoiceOfPayment">;
  catalog: Catalog;
  email: EmailSender;
  now: () => Date;
  /** `https://host` of this site: the link in the payment email. */
  siteUrl: string;
  limits: { lotValidityDays: number; graceDays: number; founderSlots: number };
}

export interface WebhookProcessor {
  handle(event: Envelope): Promise<EventOutcome>;
}

const parse = <T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
  what: string,
): T => {
  const result = schema.safeParse(value);
  if (!result.success) throw new UnprocessableEvent(what);
  return result.data;
};

function purchaseProps(offer: Offer, netMinor: number, founderPrice: boolean) {
  return offer.kind === "pass"
    ? {
        kind: "pass" as const,
        pass_size: offer.passSize,
        amount_eur: eurOf(netMinor),
        founder_price: false,
      }
    : {
        kind: "subscription" as const,
        plan: offer.plan,
        interval: offer.interval,
        amount_eur: eurOf(netMinor),
        founder_price: founderPrice,
      };
}

export function createWebhookProcessor(deps: WebhookDeps): WebhookProcessor {
  const { store, events, log, catalog } = deps;
  const { billing, ledger } = store;

  const offerOf = (id: string, kind: Offer["kind"]): Offer => {
    const offer = catalog.get(id);
    if (!offer || offer.kind !== kind) throw new UnprocessableEvent("unknown_offer");
    return offer;
  };

  /** Is the account still there? An erased one has no contact (its email went with it). */
  async function assertAccountExists(userId: string): Promise<string> {
    if (!(await billing.contact({ userId }))) throw new ErasedAccount();
    return userId;
  }

  /** The account an object belongs to: our metadata first, the customer mapping second. */
  async function userOf(
    metadata: Record<string, string> | null | undefined,
    customer: string | null | undefined,
  ): Promise<string> {
    const ours = checkoutMetadataSchema.safeParse(metadata ?? {});
    if (ours.success) return assertAccountExists(ours.data.userId);
    if (customer) {
      const user = await billing.userOfCustomer({ customerId: customer });
      if (user) return assertAccountExists(user);
      if (await billing.customerDeleted({ customerId: customer }))
        throw new ErasedAccount();
    }
    throw new RetryableEvent("unknown_account");
  }

  const metadataOf = (metadata: Record<string, string> | null | undefined) =>
    parse(checkoutMetadataSchema, metadata ?? {}, "metadata");

  /**
   * Run an operation that names a charge by its payment intent. A Pass is keyed by the payment
   * intent; a subscription month by its invoice, which Stripe only tells us when we ask.
   */
  async function byPayment<T extends { found: boolean }>(
    paymentIntent: string | null | undefined,
    operation: (refs: PurchaseRefs) => Promise<T>,
  ): Promise<T | null> {
    if (!paymentIntent) return null;
    const direct = await operation([paymentIntent]);
    if (direct.found) return direct;
    const invoice = await deps.provider.invoiceOfPayment(paymentIntent);
    if (!invoice) return direct;
    return operation([invoice, paymentIntent]);
  }

  async function onCheckoutCompleted(raw: unknown, at: Date): Promise<void> {
    const session = parse<CheckoutSession>(
      checkoutSessionSchema,
      raw,
      "checkout_session",
    );
    if (session.mode === "setup") return;
    const meta = metadataOf(session.metadata);
    const userId = await assertAccountExists(meta.userId);
    if (session.customer) {
      await billing.linkCustomer({ userId, customerId: session.customer });
    }
    // A subscription is granted by its first invoice (`invoice.paid`), once Stripe has the money.
    if (session.mode !== "payment") return;
    // Not paid yet (a delayed method): nothing is granted now. Stripe says when the money arrives
    // with `checkout.session.async_payment_succeeded`, which comes back through this function with
    // `payment_status: "paid"`; the purchase and the lot are keyed by the payment, so the two
    // events can never grant twice.
    if (session.payment_status !== "paid") return;

    const offer = offerOf(meta.offer, "pass");
    if (offer.kind !== "pass") return;
    const gross = session.amount_total ?? offer.priceMinor;
    const tax = session.total_details?.amount_tax ?? 0;
    const net = gross - tax;
    const purchase = await billing.recordPurchase({
      userId,
      kind: "pass",
      passSize: offer.passSize,
      sheets: offer.sheets,
      amountMinor: net,
      taxMinor: tax,
      currency: (session.currency ?? "eur").toUpperCase(),
      stripeRef: session.payment_intent ?? session.id,
      paymentRef: null,
      now: at,
    });
    const lot = await ledger.grantLot({
      userId,
      origin: "pass",
      sheets: offer.sheets,
      expiresAt: lotExpiry(at, deps.limits.lotValidityDays),
      purchaseId: purchase.purchaseId,
      now: at,
    });
    if (lot.created) events.track("purchase_completed", purchaseProps(offer, net, false));
  }

  /**
   * A delayed payment that Stripe could not collect: nothing was granted (see
   * `onCheckoutCompleted`), so there is nothing to take back. Acknowledged and logged, without
   * naming anybody, so the operator can see it in the logs.
   */
  async function onAsyncPaymentFailed(raw: unknown): Promise<void> {
    parse<CheckoutSession>(checkoutSessionSchema, raw, "checkout_session");
    log.warn("async_payment_failed", { route: "/api/webhooks/stripe" });
  }

  async function onSubscriptionSnapshot(raw: unknown, at: Date): Promise<void> {
    const sub = parse(subscriptionSchema, raw, "subscription");
    const meta = metadataOf(sub.metadata);
    const offer = offerOf(meta.offer, "subscription");
    if (offer.kind !== "subscription") return;
    await assertAccountExists(meta.userId);
    const founder = meta.founder === "1" && offer.plan === "empresa";
    await billing.linkCustomer({ userId: meta.userId, customerId: sub.customer });
    const result = await billing.upsertSubscription({
      userId: meta.userId,
      subscriptionId: sub.id,
      plan: offer.plan,
      founderPrice: founder,
      currentPeriodEnd: periodEndOf(sub),
      cancelAtPeriodEnd: sub.cancel_at_period_end,
      eventAt: at,
      now: deps.now(),
    });
    if (founder) {
      await ledger.tryFounderPrice({
        userId: meta.userId,
        slots: deps.limits.founderSlots,
      });
    }
    const wasCanceling = result.previous?.cancelAtPeriodEnd ?? false;
    if (result.applied && result.current.cancelAtPeriodEnd && !wasCanceling) {
      events.track("subscription_canceled", {
        plan: offer.plan,
        reason: cancellationReason(sub.cancellation_details),
      });
    }
  }

  async function onSubscriptionDeleted(raw: unknown, at: Date): Promise<void> {
    const sub = parse(subscriptionSchema, raw, "subscription");
    const userId = await userOf(sub.metadata, sub.customer);
    const before = (await billing.overview({ userId })).subscription;
    const result = await billing.cancelSubscription({
      userId,
      subscriptionId: sub.id,
      now: at,
    });
    // Already reported when the customer asked for it (cancel at period end): not twice.
    if (result.ok && result.changed && !before?.cancelAtPeriodEnd) {
      events.track("subscription_canceled", {
        plan: result.plan,
        reason: cancellationReason(sub.cancellation_details),
      });
    }
  }

  const subscriptionOf = (invoice: StripeInvoice) =>
    invoice.parent?.subscription_details?.subscription ?? invoice.subscription ?? null;

  async function onInvoicePaid(raw: unknown, at: Date): Promise<void> {
    const invoice = parse(invoiceSchema, raw, "invoice");
    const subscriptionId = subscriptionOf(invoice);
    // An invoice without a subscription is the receipt of a Pass (its checkout grants it).
    if (!subscriptionId || invoice.amount_paid <= 0) return;
    const subMeta = invoice.parent?.subscription_details?.metadata;
    const userId = await userOf(subMeta, invoice.customer);
    const meta = metadataOf(subMeta);
    const offer = offerOf(meta.offer, "subscription");
    if (offer.kind !== "subscription") return;
    const founder = meta.founder === "1" && offer.plan === "empresa";
    const net = invoice.total_excluding_tax ?? invoice.total;
    const tax = invoice.total - net;
    const periodEnd = invoice.lines?.data[0]?.period?.end;

    const purchase = await billing.recordPurchase({
      userId,
      kind: "subscription",
      passSize: null,
      sheets: offer.sheets,
      amountMinor: net,
      taxMinor: tax,
      currency: invoice.currency.toUpperCase(),
      stripeRef: invoice.id,
      paymentRef: null,
      now: at,
    });
    const lot = await ledger.grantLot({
      userId,
      origin: "subscription",
      sheets: offer.sheets,
      expiresAt: lotExpiry(at, deps.limits.lotValidityDays),
      purchaseId: purchase.purchaseId,
      now: at,
    });

    // The subscription row normally exists (customer.subscription.created came first); when
    // the invoice won the race, build it from the invoice's own metadata.
    const paid = await billing.paymentSucceeded({ userId, subscriptionId, now: at });
    if (!paid.ok) {
      await billing.upsertSubscription({
        userId,
        subscriptionId,
        plan: offer.plan,
        founderPrice: founder,
        currentPeriodEnd: periodEnd ? new Date(periodEnd * 1000) : null,
        cancelAtPeriodEnd: false,
        eventAt: at,
        now: deps.now(),
      });
      await billing.paymentSucceeded({ userId, subscriptionId, now: at });
    }
    if (founder) {
      await ledger.tryFounderPrice({ userId, slots: deps.limits.founderSlots });
    }
    if (lot.created)
      events.track("purchase_completed", purchaseProps(offer, net, founder));
  }

  async function onInvoicePaymentFailed(raw: unknown, at: Date): Promise<void> {
    const invoice = parse(invoiceSchema, raw, "invoice");
    const subscriptionId = subscriptionOf(invoice);
    if (!subscriptionId) return;
    const userId = await userOf(
      invoice.parent?.subscription_details?.metadata,
      invoice.customer,
    );
    const result = await billing.paymentFailed({
      userId,
      subscriptionId,
      graceDays: deps.limits.graceDays,
      now: at,
    });
    if (!result.ok) {
      // The first payment of a subscription that never started: nothing was granted.
      log.warn("payment_failed_without_subscription", { route: "/api/webhooks/stripe" });
      return;
    }
    // Stripe retries a failed card several times: only the first failure opens the grace.
    if (!result.changed) return;
    events.track("payment_failed", { plan: result.plan });
    events.track("grace_period_started", { plan: result.plan });
    const contact = await billing.contact({ userId });
    if (contact && result.graceUntil) {
      try {
        await deps.email.send(
          paymentFailedEmail({
            to: contact.email,
            locale: contact.locale as Locale,
            plan: result.plan,
            graceUntil: result.graceUntil,
            accountUrl: `${deps.siteUrl}${localizedPath(contact.locale, "/app/conta")}`,
          }),
        );
      } catch (error) {
        // The state is saved: a lost email must not make Stripe replay the whole event.
        log.error("payment_failed_email_failed", { error_code: errorCode(error) });
      }
    }
  }

  async function onChargeRefunded(raw: unknown, at: Date): Promise<void> {
    const charge = parse(chargeSchema, raw, "charge");
    if (charge.amount <= 0 || charge.amount_refunded <= 0) return;
    const result = await byPayment(charge.payment_intent, (refs) =>
      billing.applyRefund({
        refs,
        chargedMinor: charge.amount,
        refundedMinor: charge.amount_refunded,
        now: at,
      }),
    );
    if (!result?.found)
      log.warn("refund_without_purchase", { route: "/api/webhooks/stripe" });
  }

  async function onDisputeCreated(raw: unknown, at: Date): Promise<void> {
    const dispute = parse(disputeSchema, raw, "dispute");
    const result = await byPayment(dispute.payment_intent, (refs) =>
      billing.disputeOpened({ refs, now: at }),
    );
    if (!result?.found)
      log.warn("dispute_without_purchase", { route: "/api/webhooks/stripe" });
  }

  async function onDisputeClosed(raw: unknown, at: Date): Promise<void> {
    const dispute = parse(disputeSchema, raw, "dispute");
    // `won` and `warning_closed` (an inquiry that never became a chargeback) give the money
    // back to us; `lost` takes it away. Anything else is not a final answer: stay frozen.
    const won =
      dispute.status === "won" || dispute.status === "warning_closed"
        ? true
        : dispute.status === "lost"
          ? false
          : null;
    if (won === null) return;
    const result = await byPayment(dispute.payment_intent, (refs) =>
      billing.disputeClosed({ refs, won, now: at }),
    );
    if (!result?.found)
      log.warn("dispute_without_purchase", { route: "/api/webhooks/stripe" });
  }

  async function dispatch(event: Envelope, at: Date): Promise<void> {
    const object = event.data.object;
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
        return onCheckoutCompleted(object, at);
      case "checkout.session.async_payment_failed":
        return onAsyncPaymentFailed(object);
      case "customer.subscription.created":
      case "customer.subscription.updated":
        return onSubscriptionSnapshot(object, at);
      case "customer.subscription.deleted":
        return onSubscriptionDeleted(object, at);
      case "invoice.paid":
        return onInvoicePaid(object, at);
      case "invoice.payment_failed":
        return onInvoicePaymentFailed(object, at);
      case "charge.refunded":
        return onChargeRefunded(object, at);
      case "charge.dispute.created":
        return onDisputeCreated(object, at);
      case "charge.dispute.closed":
        return onDisputeClosed(object, at);
    }
  }

  return {
    async handle(event) {
      if (!(HANDLED_EVENT_TYPES as readonly string[]).includes(event.type))
        return "ignored";
      const claimed = await billing.claimEvent({
        eventId: event.id,
        type: event.type,
        now: deps.now(),
      });
      if (!claimed) return "duplicate";
      try {
        await dispatch(event, new Date(event.created * 1000));
        return "handled";
      } catch (error) {
        // An erased account: the claim stays, so a replay is a plain duplicate.
        if (error instanceof ErasedAccount) return "ignored";
        await billing.releaseEvent({ eventId: event.id });
        throw error;
      }
    },
  };
}
