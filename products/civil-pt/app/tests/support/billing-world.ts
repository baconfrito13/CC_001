import { randomUUID } from "node:crypto";
import { catalog } from "@/lib/billing/catalog";
import { PLAN_KEYS } from "@/lib/billing/plans";
import { lotExpiry } from "@/lib/billing/rules";
import {
  chargeObject,
  checkoutSession,
  disputeObject,
  type EventJson,
  eventOf,
  invoiceObject,
  subscriptionObject,
} from "@/lib/billing/stripe-events";
import { envelopeSchema } from "@/lib/billing/stripe-schemas";
import {
  createWebhookProcessor,
  type WebhookDeps,
  type WebhookProcessor,
} from "@/lib/billing/webhook";
import { createLogger } from "@/lib/core/logger";
import { MemoryDataStore } from "@/lib/data/memory";
import { ConsoleEmailSender } from "@/lib/email/console";
import { createTracker, MemoryEventSink } from "@/lib/events";

export const T0 = new Date("2026-03-01T10:00:00.000Z");
export const days = (n: number, from: Date = T0) =>
  new Date(from.getTime() + n * 86_400_000);

/**
 * A memory store, an account with a Stripe customer, the webhook processor over them and the
 * builders of the events Stripe would send for that account. The clock is the event's own.
 */
export function billingWorld(
  overrides: Partial<Pick<WebhookDeps, "provider" | "limits">> = {},
) {
  const store = new MemoryDataStore();
  const sink = new MemoryEventSink();
  const email = new ConsoleEmailSender(() => {});
  const warnings: string[] = [];
  const log = createLogger((level, line) => {
    if (level === "warn") warnings.push(line);
  });
  const invoiceOfPayment = new Map<string, string>();
  const userId = randomUUID();
  const address = `compras-${userId.slice(0, 8)}@empresa.pt`;
  store.addUser(userId, { email: address, locale: "pt" });
  const customerId = `cus_${randomUUID().slice(0, 12)}`;

  const processor: WebhookProcessor = createWebhookProcessor({
    store,
    events: createTracker([sink]),
    log,
    email,
    catalog,
    provider: overrides.provider ?? {
      invoiceOfPayment: async (paymentIntent) =>
        invoiceOfPayment.get(paymentIntent) ?? null,
    },
    now: () => T0,
    siteUrl: "https://rastoplan.test",
    limits: overrides.limits ?? { lotValidityDays: 90, graceDays: 7, founderSlots: 10 },
  });

  const deliver = (event: EventJson) => {
    const parsed = envelopeSchema.parse(JSON.parse(JSON.stringify(event)));
    return processor.handle(parsed);
  };

  let sequence = 0;
  const eventId = () => `evt_${++sequence}_${randomUUID().slice(0, 8)}`;

  const who = (offerId: string, founder?: boolean) => {
    const offer = catalog.get(offerId);
    if (!offer) throw new Error(`no offer ${offerId}`);
    const plan = offer.kind === "subscription" ? offer.plan : undefined;
    return {
      userId,
      customerId,
      offerId,
      ...(plan ? { plan } : {}),
      ...(founder === undefined ? {} : { founder }),
    };
  };

  const net = (offerId: string, founder: boolean) => {
    const offer = catalog.get(offerId);
    if (!offer) throw new Error(`no offer ${offerId}`);
    return founder
      ? (catalog.founderPriceMinor(offerId) ?? offer.priceMinor)
      : offer.priceMinor;
  };

  return {
    store,
    sink,
    email,
    warnings,
    userId,
    address,
    customerId,
    invoiceOfPayment,
    deliver,
    eventId,
    at: (n: number) => days(n),

    /** `checkout.session.completed` of a Pass. Returns the payment intent. */
    passCheckout(
      offerId: string,
      init: {
        id?: string;
        at?: Date;
        taxMinor?: number;
        /** "unpaid": a delayed method (Multibanco, SEPA debit) whose money is still on its way. */
        paymentStatus?: "paid" | "unpaid";
      } = {},
    ) {
      const paymentIntent = `pi_${randomUUID().slice(0, 12)}`;
      const event = eventOf(
        "checkout.session.completed",
        checkoutSession({
          ...who(offerId),
          id: `cs_${randomUUID().slice(0, 8)}`,
          mode: "payment",
          paymentIntent,
          netMinor: net(offerId, false),
          taxMinor: init.taxMinor ?? 0,
          ...(init.paymentStatus ? { paymentStatus: init.paymentStatus } : {}),
        }),
        { id: init.id ?? eventId(), created: init.at ?? T0 },
      );
      return { paymentIntent, event };
    },

    subscriptionCreated(
      offerId: string,
      init: {
        id?: string;
        subscriptionId: string;
        at?: Date;
        founder?: boolean;
        periodEnd?: Date;
      },
    ) {
      return eventOf(
        "customer.subscription.created",
        subscriptionObject({
          ...who(offerId, init.founder ?? false),
          id: init.subscriptionId,
          periodEnd: init.periodEnd ?? days(30, init.at ?? T0),
        }),
        { id: init.id ?? eventId(), created: init.at ?? T0 },
      );
    },

    subscriptionUpdated(
      offerId: string,
      init: {
        subscriptionId: string;
        at: Date;
        cancelAtPeriodEnd?: boolean;
        feedback?: string;
        reason?: string;
        founder?: boolean;
        periodEnd?: Date;
      },
    ) {
      return eventOf(
        "customer.subscription.updated",
        subscriptionObject({
          ...who(offerId, init.founder ?? false),
          id: init.subscriptionId,
          periodEnd: init.periodEnd ?? days(30, init.at),
          cancelAtPeriodEnd: init.cancelAtPeriodEnd ?? false,
          ...(init.feedback || init.reason
            ? {
                cancellation: {
                  ...(init.feedback ? { feedback: init.feedback } : {}),
                  ...(init.reason ? { reason: init.reason } : {}),
                },
              }
            : {}),
        }),
        { id: eventId(), created: init.at },
      );
    },

    subscriptionDeleted(
      offerId: string,
      init: { subscriptionId: string; at: Date; reason?: string },
    ) {
      return eventOf(
        "customer.subscription.deleted",
        subscriptionObject({
          ...who(offerId, false),
          id: init.subscriptionId,
          periodEnd: init.at,
          status: "canceled",
          ...(init.reason ? { cancellation: { reason: init.reason } } : {}),
        }),
        { id: eventId(), created: init.at },
      );
    },

    invoice(
      type: "invoice.paid" | "invoice.payment_failed",
      offerId: string,
      init: {
        id?: string;
        eventId?: string;
        subscriptionId: string;
        at: Date;
        founder?: boolean;
        taxMinor?: number;
      },
    ) {
      const founder = init.founder ?? false;
      return eventOf(
        type,
        invoiceObject({
          ...who(offerId, founder),
          id: init.id ?? `in_${randomUUID().slice(0, 12)}`,
          subscriptionId: init.subscriptionId,
          netMinor: net(offerId, founder),
          taxMinor: init.taxMinor ?? 0,
          periodEnd: days(30, init.at),
          paid: type === "invoice.paid",
        }),
        { id: init.eventId ?? eventId(), created: init.at },
      );
    },

    refund(input: { paymentIntent: string; amount: number; refunded: number; at: Date }) {
      return eventOf(
        "charge.refunded",
        chargeObject({
          id: `ch_${randomUUID().slice(0, 8)}`,
          paymentIntent: input.paymentIntent,
          amount: input.amount,
          refunded: input.refunded,
        }),
        { id: eventId(), created: input.at },
      );
    },

    dispute(
      type: "charge.dispute.created" | "charge.dispute.closed",
      input: { paymentIntent: string; status: string; at: Date },
    ) {
      return eventOf(
        type,
        disputeObject({
          id: `dp_${randomUUID().slice(0, 8)}`,
          charge: `ch_${randomUUID().slice(0, 8)}`,
          paymentIntent: input.paymentIntent,
          status: input.status,
        }),
        { id: eventId(), created: input.at },
      );
    },

    available: async (at: Date) =>
      (await store.ledger.balance({ userId, now: at })).available,
    lots: async (at: Date) => (await store.ledger.balance({ userId, now: at })).lots,
    events: (name: string) => sink.events.filter((event) => event.name === name),
    lotExpiry,
    PLAN_KEYS,
  };
}
