import { z } from "zod";
import { type PricingPlan, pricing } from "@/config/site";
import type { Env } from "@/lib/env";

/**
 * What is for sale: the price table of `src/config/site.ts` (docs/02-business.md section 5) as
 * offers the billing code understands. Prices are EUR cents without VAT. Nothing here knows
 * Stripe: the Stripe price ids are environment variables (`priceIdFor`).
 */

export const PLAN_KEYS = ["independente", "empresa", "gabinete"] as const;
export type PlanKey = (typeof PLAN_KEYS)[number];

interface OfferBase {
  /** The id of the plan in the site config: "pass-60", "empresa". It is what the browser sends. */
  id: string;
  /** Sheets the purchase puts in the balance (a subscription: each month). */
  sheets: number;
  /** Cents, without VAT. */
  priceMinor: number;
  currency: string;
}
export interface PassOffer extends OfferBase {
  kind: "pass";
  passSize: number;
}
export interface SubscriptionOffer extends OfferBase {
  kind: "subscription";
  plan: PlanKey;
  interval: "month";
}
export type Offer = PassOffer | SubscriptionOffer;

export interface Catalog {
  offers: readonly Offer[];
  get(id: string): Offer | undefined;
  /** The launch price of an offer in cents, when it has one. */
  founderPriceMinor(id: string): number | undefined;
}

const planKey = z.enum(PLAN_KEYS);
const toMinor = (price: number) => Math.round(price * 100);

function offerOf(plan: PricingPlan): Offer {
  const base = {
    id: plan.id,
    sheets: plan.sheets,
    priceMinor: toMinor(plan.price),
    currency: plan.currency,
  };
  if (plan.interval === "one_time") {
    return { ...base, kind: "pass", passSize: plan.sheets };
  }
  if (plan.interval !== "month") {
    throw new Error(`plan ${plan.id}: only one-time and monthly offers are sold`);
  }
  const parsed = planKey.safeParse(plan.id);
  if (!parsed.success) {
    throw new Error(
      `plan ${plan.id}: not a known subscription plan (${PLAN_KEYS.join(", ")})`,
    );
  }
  return { ...base, kind: "subscription", plan: parsed.data, interval: "month" };
}

export function buildCatalog(
  plans: readonly PricingPlan[],
  founder: { planId: string; price: number },
): Catalog {
  const offers = plans.map(offerOf);
  const byId = new Map(offers.map((offer) => [offer.id, offer]));
  const target = byId.get(founder.planId);
  if (
    !target ||
    target.kind !== "subscription" ||
    toMinor(founder.price) >= target.priceMinor
  ) {
    throw new Error(
      `founder price: ${founder.planId} must be a subscription whose list price is higher than ${founder.price}`,
    );
  }
  return {
    offers,
    get: (id) => byId.get(id),
    founderPriceMinor: (id) =>
      id === founder.planId ? toMinor(founder.price) : undefined,
  };
}

export const catalog: Catalog = buildCatalog(pricing.plans, pricing.founder);

type PriceEnv = Partial<
  Pick<
    Env,
    | "STRIPE_PRICE_PASS_20"
    | "STRIPE_PRICE_PASS_60"
    | "STRIPE_PRICE_PASS_150"
    | "STRIPE_PRICE_SUB_INDEPENDENTE"
    | "STRIPE_PRICE_SUB_EMPRESA"
    | "STRIPE_PRICE_SUB_EMPRESA_FUNDADOR"
    | "STRIPE_PRICE_SUB_GABINETE"
  >
>;

/**
 * The Stripe Price id of an offer. `founder` selects the launch price of Company; for every
 * other offer it is ignored. Undefined when the variable is not set (the stripe adapter refuses
 * to boot without them, so this only happens in tests).
 */
export function priceIdFor(
  env: PriceEnv,
  offer: Offer,
  founder: boolean,
): string | undefined {
  if (offer.kind === "pass") {
    if (offer.passSize === 20) return env.STRIPE_PRICE_PASS_20;
    if (offer.passSize === 60) return env.STRIPE_PRICE_PASS_60;
    if (offer.passSize === 150) return env.STRIPE_PRICE_PASS_150;
    return undefined;
  }
  switch (offer.plan) {
    case "independente":
      return env.STRIPE_PRICE_SUB_INDEPENDENTE;
    case "empresa":
      return founder
        ? env.STRIPE_PRICE_SUB_EMPRESA_FUNDADOR
        : env.STRIPE_PRICE_SUB_EMPRESA;
    case "gabinete":
      return env.STRIPE_PRICE_SUB_GABINETE;
  }
}
