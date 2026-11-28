import { z } from "zod";

/**
 * The billing half of the data contract (slice S-07: US-08 criteria 1 to 4 and 8 to 13, US-12):
 * what Stripe told us (purchases, subscriptions, which events were handled, which customer is
 * which account), kept next to the ledger of sheets. The `memory` adapter and the SQL functions of
 * supabase/migrations/20261203100000_billing.sql both satisfy it; tests/contract/billing.contract.ts
 * runs the same scenarios against both. Time is passed in (`now`), never read inside.
 */

export type PurchaseKind = "pass" | "subscription";
export type PurchaseStatus = "paid" | "refunded" | "disputed";
export type PlanKey = "independente" | "empresa" | "gabinete";
export type SubscriptionStatus = "active" | "past_due" | "canceled";

export interface PurchaseRecord {
  id: string;
  kind: PurchaseKind;
  passSize: number | null;
  /** Sheets the purchase put in the balance. */
  sheets: number;
  /** Cents, without VAT. */
  amountMinor: number;
  taxMinor: number;
  currency: string;
  status: PurchaseStatus;
  /** Cumulative cents refunded, VAT included (what Stripe reports). */
  refundedMinor: number;
  createdAt: Date;
}

export interface SubscriptionRecord {
  userId: string;
  stripeSubscriptionId: string;
  plan: PlanKey;
  status: SubscriptionStatus;
  founderPrice: boolean;
  currentPeriodEnd: Date | null;
  /** The customer cancelled: it ends at the end of the period they paid (US-08 criterion 13). */
  cancelAtPeriodEnd: boolean;
  /** While `past_due`: the instant the access of the failed payment ends (US-08 criteria 8 and 10). */
  graceUntil: Date | null;
}

export interface BillingOverview {
  subscription: SubscriptionRecord | null;
  /** Newest first, at most 20. */
  purchases: PurchaseRecord[];
  /** Whether the customer portal has anything to show (a Stripe customer is linked). */
  hasCustomer: boolean;
}

export interface BillingContact {
  email: string;
  locale: "en" | "pt";
}

export type RecordPurchaseResult = { purchaseId: string; created: boolean };

export type UpsertSubscriptionResult = {
  /** False: the snapshot is older than what the row already knows, nothing changed. */
  applied: boolean;
  previous: SubscriptionRecord | null;
  current: SubscriptionRecord;
};

export type PaymentFailedResult =
  | { ok: true; changed: boolean; plan: PlanKey; graceUntil: Date | null }
  | { ok: false; reason: "not_found" };

export type SubscriptionChangeResult =
  | { ok: true; changed: boolean; plan: PlanKey }
  | { ok: false; reason: "not_found" };

export interface ExpiredGrace {
  userId: string;
  stripeSubscriptionId: string;
  plan: PlanKey;
}

export type RefundResult =
  | {
      found: true;
      userId: string | null;
      kind: PurchaseKind;
      status: PurchaseStatus;
      /** Sheets this event took out of the balance. */
      revoked: number;
      /** Sheets of the purchase that were already used and stay used. */
      keptUsed: number;
    }
  | { found: false };

export type DisputeResult =
  | { found: true; userId: string | null; status: PurchaseStatus }
  | { found: false };

/** Which purchase a charge belongs to: its Stripe references (payment intent, invoice). */
export type PurchaseRefs = readonly string[];

export interface Billing {
  /** True the first time an event id is seen (and records it), false for a repeat (US-08.3). */
  claimEvent(input: { eventId: string; type: string; now: Date }): Promise<boolean>;
  /** Which of these Stripe events were handled already (read only: nothing is claimed). */
  handledEvents(input: { eventIds: readonly string[] }): Promise<string[]>;
  /** Forget an event whose handling failed, so Stripe's retry is processed. */
  releaseEvent(input: { eventId: string }): Promise<void>;
  /** The Stripe customer of an account; the first one stays, a customer is never two accounts. */
  linkCustomer(input: { userId: string; customerId: string }): Promise<void>;
  userOfCustomer(input: { customerId: string }): Promise<string | null>;
  /** The account that owned this customer was erased (US-15): its events are acknowledged. */
  customerDeleted(input: { customerId: string }): Promise<boolean>;
  customerOf(input: { userId: string }): Promise<string | null>;
  /** The email and language an account is written to in (payment notices). */
  contact(input: { userId: string }): Promise<BillingContact | null>;
  /** Idempotent per `stripeRef`: the same payment never becomes two purchases. */
  recordPurchase(input: {
    userId: string;
    kind: PurchaseKind;
    passSize: number | null;
    sheets: number;
    amountMinor: number;
    taxMinor: number;
    currency: string;
    stripeRef: string;
    paymentRef: string | null;
    now: Date;
  }): Promise<RecordPurchaseResult>;
  /**
   * Create or update the subscription of an account from a Stripe snapshot taken at `eventAt`:
   * an older snapshot than the one applied last changes nothing. The status is not copied from
   * Stripe: it moves with `paymentFailed`, `paymentSucceeded` and `cancelSubscription`.
   */
  upsertSubscription(input: {
    userId: string;
    subscriptionId: string;
    plan: PlanKey;
    founderPrice: boolean;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    eventAt: Date;
    now: Date;
  }): Promise<UpsertSubscriptionResult>;
  /** `active` becomes `past_due` with a grace of `graceDays`; later failures do not extend it. */
  paymentFailed(input: {
    userId: string;
    subscriptionId: string;
    graceDays: number;
    now: Date;
  }): Promise<PaymentFailedResult>;
  /** `past_due` becomes `active` and the grace ends; `canceled` stays canceled. */
  paymentSucceeded(input: {
    userId: string;
    subscriptionId: string;
    now: Date;
  }): Promise<SubscriptionChangeResult>;
  cancelSubscription(input: {
    userId: string;
    subscriptionId: string;
    now: Date;
  }): Promise<SubscriptionChangeResult>;
  /** Cancel every subscription whose grace has ended (US-08 criterion 10). */
  expireGraces(input: { now: Date; limit: number }): Promise<ExpiredGrace[]>;
  /** A refund (cumulative amounts, VAT included): takes back the sheets unused in proportion. */
  applyRefund(input: {
    refs: PurchaseRefs;
    chargedMinor: number;
    refundedMinor: number;
    now: Date;
  }): Promise<RefundResult>;
  /** A dispute opens: the purchase is `disputed` and the account is frozen (US-08 criterion 12). */
  disputeOpened(input: { refs: PurchaseRefs; now: Date }): Promise<DisputeResult>;
  /** Won: the purchase is paid again. Lost: it is refunded in full. The account thaws unless another dispute is open. */
  disputeClosed(input: {
    refs: PurchaseRefs;
    won: boolean;
    now: Date;
  }): Promise<DisputeResult>;
  /** The account's subscription and its newest `limit` purchases (20 by default). */
  overview(input: { userId: string; limit?: number }): Promise<BillingOverview>;
}

// ---------------------------------------------------------------------------------------
// Validation of what the database returns
// ---------------------------------------------------------------------------------------

const timestamp = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), "invalid timestamp")
  .transform((value) => new Date(value));
const id = z.string().min(1);
const planKey = z.enum(["independente", "empresa", "gabinete"]);
const purchaseKind = z.enum(["pass", "subscription"]);
const purchaseStatus = z.enum(["paid", "refunded", "disputed"]);
const count = z.number().int().nonnegative();

const subscriptionJson = z.object({
  user_id: id,
  stripe_subscription_id: id,
  plan: planKey,
  status: z.enum(["active", "past_due", "canceled"]),
  founder_price: z.boolean(),
  current_period_end: timestamp.nullable(),
  cancel_at_period_end: z.boolean(),
  grace_until: timestamp.nullable(),
});

const toSubscription = (r: z.output<typeof subscriptionJson>): SubscriptionRecord => ({
  userId: r.user_id,
  stripeSubscriptionId: r.stripe_subscription_id,
  plan: r.plan,
  status: r.status,
  founderPrice: r.founder_price,
  currentPeriodEnd: r.current_period_end,
  cancelAtPeriodEnd: r.cancel_at_period_end,
  graceUntil: r.grace_until,
});

const purchaseJson = z.object({
  id,
  kind: purchaseKind,
  pass_size: z.number().int().positive().nullable(),
  sheets: count,
  amount_minor: count,
  tax_minor: count,
  currency: z.string().length(3),
  status: purchaseStatus,
  refunded_minor: count,
  created_at: timestamp,
});

export const claimEventSchema = z
  .object({ claimed: z.boolean() })
  .transform((r) => r.claimed);

export const okSchema = z.object({ ok: z.literal(true) });

export const customerLookupSchema = z
  .object({ user_id: id.nullable(), customer_id: id.nullable() })
  .transform((r) => ({ userId: r.user_id, customerId: r.customer_id }));

export const handledEventsSchema = z
  .object({ ids: z.array(z.string()) })
  .transform((r) => r.ids);

export const customerDeletedSchema = z
  .object({ deleted: z.boolean() })
  .transform((r) => r.deleted);

export const contactSchema = z
  .object({ email: z.string().min(3), locale: z.enum(["en", "pt"]) })
  .nullable();

export const recordPurchaseSchema = z
  .object({ purchase_id: id, created: z.boolean() })
  .transform(
    (r): RecordPurchaseResult => ({ purchaseId: r.purchase_id, created: r.created }),
  );

export const upsertSubscriptionSchema = z
  .object({
    applied: z.boolean(),
    previous: subscriptionJson.nullable(),
    current: subscriptionJson,
  })
  .transform(
    (r): UpsertSubscriptionResult => ({
      applied: r.applied,
      previous: r.previous ? toSubscription(r.previous) : null,
      current: toSubscription(r.current),
    }),
  );

export const paymentFailedSchema = z.union([
  z
    .object({
      ok: z.literal(true),
      changed: z.boolean(),
      plan: planKey,
      grace_until: timestamp.nullable(),
    })
    .transform(
      (r): PaymentFailedResult => ({
        ok: true,
        changed: r.changed,
        plan: r.plan,
        graceUntil: r.grace_until,
      }),
    ),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): PaymentFailedResult => r),
]);

export const subscriptionChangeSchema = z.union([
  z
    .object({ ok: z.literal(true), changed: z.boolean(), plan: planKey })
    .transform((r): SubscriptionChangeResult => r),
  z
    .object({ ok: z.literal(false), reason: z.literal("not_found") })
    .transform((r): SubscriptionChangeResult => r),
]);

export const expiredGracesSchema = z
  .array(z.object({ user_id: id, stripe_subscription_id: id, plan: planKey }))
  .transform((rows): ExpiredGrace[] =>
    rows.map((r) => ({
      userId: r.user_id,
      stripeSubscriptionId: r.stripe_subscription_id,
      plan: r.plan,
    })),
  );

export const refundSchema = z.union([
  z
    .object({
      found: z.literal(true),
      user_id: id.nullable(),
      kind: purchaseKind,
      status: purchaseStatus,
      revoked: count,
      kept_used: count,
    })
    .transform(
      (r): RefundResult => ({
        found: true,
        userId: r.user_id,
        kind: r.kind,
        status: r.status,
        revoked: r.revoked,
        keptUsed: r.kept_used,
      }),
    ),
  z.object({ found: z.literal(false) }).transform((): RefundResult => ({ found: false })),
]);

export const disputeSchema = z.union([
  z
    .object({ found: z.literal(true), user_id: id.nullable(), status: purchaseStatus })
    .transform(
      (r): DisputeResult => ({ found: true, userId: r.user_id, status: r.status }),
    ),
  z
    .object({ found: z.literal(false) })
    .transform((): DisputeResult => ({ found: false })),
]);

export const overviewSchema = z
  .object({
    subscription: subscriptionJson.nullable(),
    purchases: z.array(purchaseJson),
    has_customer: z.boolean(),
  })
  .transform(
    (r): BillingOverview => ({
      subscription: r.subscription ? toSubscription(r.subscription) : null,
      purchases: r.purchases.map(
        (p): PurchaseRecord => ({
          id: p.id,
          kind: p.kind,
          passSize: p.pass_size,
          sheets: p.sheets,
          amountMinor: p.amount_minor,
          taxMinor: p.tax_minor,
          currency: p.currency,
          status: p.status,
          refundedMinor: p.refunded_minor,
          createdAt: p.created_at,
        }),
      ),
      hasCustomer: r.has_customer,
    }),
  );
