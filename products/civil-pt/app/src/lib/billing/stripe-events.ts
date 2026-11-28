import Stripe from "stripe";

/**
 * Stripe-shaped events, built by hand: the signed fixtures of the tests and the payloads the
 * test-mode Stripe (mock-stripe.ts) sends to the same webhook the real Stripe does. The shapes
 * follow the Stripe API reference for the fields `stripe-schemas.ts` reads, so a fixture that
 * parses here parses the real thing. Nothing in this file talks to Stripe.
 */

export interface EventJson {
  id: string;
  object: "event";
  type: string;
  created: number;
  livemode: false;
  data: { object: Record<string, unknown> };
}

const seconds = (date: Date) => Math.floor(date.getTime() / 1000);

export function eventOf(
  type: string,
  object: Record<string, unknown>,
  init: { id: string; created: Date },
): EventJson {
  return {
    id: init.id,
    object: "event",
    type,
    created: seconds(init.created),
    livemode: false,
    data: { object },
  };
}

/** The `Stripe-Signature` header for a payload, as the real Stripe computes it (SR-03). */
export function signPayload(
  payload: string,
  secret: string,
  at: Date = new Date(),
): string {
  return Stripe.webhooks.generateTestHeaderString({
    payload,
    secret,
    timestamp: seconds(at),
  });
}

interface Meta {
  userId: string;
  /** The id of the offer in the catalog ("pass-60", "empresa"). */
  offerId: string;
  plan?: string;
  founder?: boolean;
}

interface Who extends Meta {
  customerId: string;
}

/** The metadata our checkout puts on the session and on the subscription it creates. */
export function checkoutMetadata(who: Meta): Record<string, string> {
  return {
    userId: who.userId,
    offer: who.offerId,
    ...(who.plan ? { plan: who.plan } : {}),
    ...(who.founder === undefined ? {} : { founder: who.founder ? "1" : "0" }),
  };
}

export function checkoutSession(
  who: Who & {
    id: string;
    mode: "payment" | "subscription";
    paymentIntent?: string;
    subscriptionId?: string;
    netMinor: number;
    taxMinor: number;
    /** "unpaid": a delayed method (Multibanco, SEPA) whose money has not arrived yet. */
    paymentStatus?: "paid" | "unpaid";
  },
): Record<string, unknown> {
  return {
    id: who.id,
    object: "checkout.session",
    mode: who.mode,
    payment_status: who.paymentStatus ?? "paid",
    client_reference_id: who.userId,
    customer: who.customerId,
    payment_intent: who.paymentIntent ?? null,
    subscription: who.subscriptionId ?? null,
    amount_total: who.netMinor + who.taxMinor,
    currency: "eur",
    total_details: { amount_tax: who.taxMinor },
    metadata: checkoutMetadata(who),
  };
}

export function subscriptionObject(
  who: Who & {
    id: string;
    periodEnd: Date;
    cancelAtPeriodEnd?: boolean;
    cancellation?: { reason?: string; feedback?: string };
    status?: string;
  },
): Record<string, unknown> {
  return {
    id: who.id,
    object: "subscription",
    customer: who.customerId,
    status: who.status ?? "active",
    cancel_at_period_end: who.cancelAtPeriodEnd ?? false,
    cancellation_details: who.cancellation
      ? {
          reason: who.cancellation.reason ?? null,
          feedback: who.cancellation.feedback ?? null,
        }
      : null,
    items: { data: [{ current_period_end: seconds(who.periodEnd) }] },
    metadata: checkoutMetadata(who),
  };
}

export function invoiceObject(
  who: Who & {
    id: string;
    subscriptionId: string;
    netMinor: number;
    taxMinor: number;
    periodEnd: Date;
    billingReason?: "subscription_create" | "subscription_cycle";
    paid?: boolean;
  },
): Record<string, unknown> {
  const total = who.netMinor + who.taxMinor;
  return {
    id: who.id,
    object: "invoice",
    customer: who.customerId,
    billing_reason: who.billingReason ?? "subscription_cycle",
    total,
    total_excluding_tax: who.netMinor,
    amount_paid: who.paid === false ? 0 : total,
    currency: "eur",
    parent: {
      type: "subscription_details",
      subscription_details: {
        subscription: who.subscriptionId,
        metadata: checkoutMetadata(who),
      },
    },
    lines: { data: [{ period: { end: seconds(who.periodEnd) } }] },
  };
}

export function chargeObject(input: {
  id: string;
  paymentIntent: string;
  amount: number;
  refunded: number;
}): Record<string, unknown> {
  return {
    id: input.id,
    object: "charge",
    amount: input.amount,
    amount_refunded: input.refunded,
    currency: "eur",
    payment_intent: input.paymentIntent,
  };
}

export function disputeObject(input: {
  id: string;
  charge: string;
  paymentIntent: string;
  status: string;
}): Record<string, unknown> {
  return {
    id: input.id,
    object: "dispute",
    status: input.status,
    charge: input.charge,
    payment_intent: input.paymentIntent,
  };
}
