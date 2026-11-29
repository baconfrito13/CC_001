import { z } from "zod";
import { CANCELLATION_REASONS, type CancellationReason, PLAN_KEYS } from "./plans";

/**
 * What the webhook reads of a Stripe event: only the fields the billing uses, each one
 * validated (a webhook body is third-party input, even after the signature checks out). Unknown
 * fields are dropped; a missing or malformed one makes the event unprocessable and the endpoint
 * answers 400 without retrying forever. The field names follow the Stripe API reference; where
 * the API changed over time (the subscription of an invoice, the end of the billing period) both
 * places are read.
 */

const metadata = z.record(z.string(), z.string()).nullish();
const id = z.string().min(1);
const minor = z.number().int();
/** Stripe's expandable ids: the id, or the object with an `id` (we never expand, but tolerate it). */
const ref = z
  .union([id, z.object({ id })])
  .transform((value) => (typeof value === "string" ? value : value.id));

export const envelopeSchema = z.object({
  id,
  type: z.string().min(1),
  /** Seconds since the epoch: when Stripe created the event (the order of snapshots). */
  created: z.number().int().positive(),
  data: z.object({ object: z.unknown() }),
});
export type Envelope = z.output<typeof envelopeSchema>;

export const checkoutSessionSchema = z.object({
  id,
  mode: z.enum(["payment", "subscription", "setup"]),
  payment_status: z.enum(["paid", "unpaid", "no_payment_required"]),
  client_reference_id: z.string().nullish(),
  customer: ref.nullish(),
  payment_intent: ref.nullish(),
  subscription: ref.nullish(),
  amount_total: minor.nullish(),
  currency: z.string().length(3).nullish(),
  total_details: z.object({ amount_tax: minor.nullish() }).nullish(),
  metadata,
});
export type CheckoutSession = z.output<typeof checkoutSessionSchema>;

export const subscriptionSchema = z.object({
  id,
  customer: ref,
  status: z.string(),
  cancel_at_period_end: z.boolean().default(false),
  cancellation_details: z
    .object({ reason: z.string().nullish(), feedback: z.string().nullish() })
    .nullish(),
  current_period_end: z.number().int().nullish(),
  items: z
    .object({
      data: z.array(z.object({ current_period_end: z.number().int().nullish() })),
    })
    .nullish(),
  metadata,
});
export type StripeSubscription = z.output<typeof subscriptionSchema>;

export const invoiceSchema = z.object({
  id,
  customer: ref.nullish(),
  billing_reason: z.string().nullish(),
  /** Cents, VAT included. */
  total: minor,
  total_excluding_tax: minor.nullish(),
  amount_paid: minor.default(0),
  currency: z.string().length(3),
  /** Before the 2025 API versions the subscription sat on the invoice itself. */
  subscription: ref.nullish(),
  parent: z
    .object({
      subscription_details: z.object({ subscription: ref.nullish(), metadata }).nullish(),
    })
    .nullish(),
  lines: z
    .object({
      data: z.array(
        z.object({
          period: z.object({ end: z.number().int().nullish() }).nullish(),
        }),
      ),
    })
    .nullish(),
});
export type StripeInvoice = z.output<typeof invoiceSchema>;

export const chargeSchema = z.object({
  id,
  amount: minor,
  amount_refunded: minor,
  currency: z.string().length(3).nullish(),
  payment_intent: ref.nullish(),
});
export type StripeCharge = z.output<typeof chargeSchema>;

export const disputeSchema = z.object({
  id,
  status: z.string(),
  charge: ref.nullish(),
  payment_intent: ref.nullish(),
});
export type StripeDispute = z.output<typeof disputeSchema>;

const planKey = z.enum(PLAN_KEYS);

/** What a checkout of ours writes on the session and on the subscription (metadata of both). */
export const checkoutMetadataSchema = z.object({
  userId: z.string().min(1),
  offer: z.string().min(1),
  plan: planKey.optional(),
  founder: z.enum(["0", "1"]).optional(),
});

/** The reason an event gives for a subscription ending: Stripe's code, or `unspecified`. */
export function cancellationReason(
  details: StripeSubscription["cancellation_details"],
): CancellationReason {
  const known = (value: string | null | undefined): value is CancellationReason =>
    value != null && (CANCELLATION_REASONS as readonly string[]).includes(value);
  // The customer's own pick (feedback) says more than Stripe's code (a requested cancellation).
  if (known(details?.feedback) && details?.feedback !== "other") return details.feedback;
  if (known(details?.reason)) return details.reason;
  if (known(details?.feedback)) return details.feedback;
  return "unspecified";
}

/** The end of the period a subscription snapshot was paid for. */
export function periodEndOf(sub: StripeSubscription): Date | null {
  const seconds =
    sub.current_period_end ?? sub.items?.data[0]?.current_period_end ?? null;
  return seconds === null ? null : new Date(seconds * 1000);
}
