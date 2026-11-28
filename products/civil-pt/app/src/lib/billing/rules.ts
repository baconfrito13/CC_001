/**
 * The arithmetic of payments, with no input or output (US-08, US-12). The SQL functions of
 * supabase/migrations/20261203100000_billing.sql do the same sums; the contract suite runs the
 * same scenarios against both, so these functions are the readable statement of the rules.
 */

import type { SubscriptionStatus } from "@/lib/data/billing-types";

const DAY_MS = 86_400_000;

/** When the sheets paid at `from` stop being usable: `days` days later (US-12.6: day 90 ends it). */
export function lotExpiry(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** When the access of a subscription whose payment failed at `from` ends (US-08.8 and .10). */
export function graceEnd(from: Date, days: number): Date {
  return new Date(from.getTime() + days * DAY_MS);
}

/** Euros for an event property: whole cents, no floating point noise (129, 107.5, 0.29). */
export function eurOf(minor: number): number {
  return Math.round(minor) / 100;
}

/**
 * How many sheets one refund event takes back from a lot (US-12.4, US-08.11).
 *
 * The share refunded (of the amount charged, VAT included on both sides, so VAT does not change
 * the ratio) is the share of the sheets taken back, rounded down; a refund of everything takes
 * every sheet that is still unused. `refundedMinor` is the CUMULATIVE amount refunded on the
 * charge, as Stripe reports it, and `alreadyRevoked` what earlier events took, so a replayed or
 * out-of-order event takes nothing twice. Used sheets stay used and the answer never exceeds the
 * unused sheets: the balance can never go negative.
 */
export function refundedSheets(input: {
  granted: number;
  unused: number;
  alreadyRevoked: number;
  chargedMinor: number;
  refundedMinor: number;
}): number {
  const { granted, unused, alreadyRevoked, chargedMinor, refundedMinor } = input;
  if (!(chargedMinor > 0) || refundedMinor < 0) throw new RangeError("invalid_amounts");
  const target =
    refundedMinor >= chargedMinor
      ? granted
      : Math.floor((granted * refundedMinor) / chargedMinor);
  return Math.max(0, Math.min(target - alreadyRevoked, unused));
}

/**
 * The status to show: a subscription whose grace has ended is cancelled even before the
 * maintenance run writes it down (US-08 criterion 10), so a page never says "access continues"
 * after the day it does not.
 */
export function effectiveStatus(
  subscription: { status: SubscriptionStatus; graceUntil: Date | null },
  now: Date,
): SubscriptionStatus {
  if (
    subscription.status === "past_due" &&
    subscription.graceUntil !== null &&
    subscription.graceUntil <= now
  ) {
    return "canceled";
  }
  return subscription.status;
}
