/**
 * The names the billing code and the event dictionary share. No imports, so the dictionary
 * (src/lib/events.ts) can use them without loading the site configuration.
 */

export const PLAN_KEYS = ["independente", "empresa", "gabinete"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

/**
 * Why a subscription ended, as Stripe reports it: the two reasons of
 * `cancellation_details.reason` and the customer's pick of `cancellation_details.feedback` in the
 * portal. `unspecified` when Stripe said nothing. Never free text (SR-09).
 */
export const CANCELLATION_REASONS = [
  "cancellation_requested",
  "payment_failed",
  "payment_disputed",
  "too_expensive",
  "missing_features",
  "switched_service",
  "unused",
  "customer_service",
  "too_complex",
  "low_quality",
  "other",
  "unspecified",
] as const;
export type CancellationReason = (typeof CANCELLATION_REASONS)[number];
