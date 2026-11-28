import type { Locale } from "@/config/site";
import { errorCode, type Logger } from "@/lib/core/logger";
import type {
  Balance,
  BillingOverview,
  DataStore,
  PurchaseRecord,
  SubscriptionRecord,
  SubscriptionStatus,
} from "@/lib/data/types";
import type { Tracker } from "@/lib/events";
import type { Catalog, Offer } from "./catalog";
import type { BillingProvider } from "./provider";
import { effectiveStatus } from "./rules";

/**
 * What the pages and routes ask of billing: start a checkout, open the portal, show the account,
 * end the grace of the subscriptions that did not pay. What a payment grants is never decided
 * here: only the verified webhook does that (webhook.ts).
 */

export interface BillingServiceDeps {
  store: DataStore;
  provider: BillingProvider;
  events: Tracker;
  log: Logger;
  catalog: Catalog;
  now: () => Date;
  limits: { founderSlots: number; checkoutsPerHour: number; portalsPerHour: number };
}

export type CheckoutResult =
  | { ok: true; url: string }
  | {
      ok: false;
      reason: "unknown_offer" | "already_subscribed" | "rate_limited" | "unavailable";
      retryAfterSeconds?: number;
    };

export type PortalResult =
  | { ok: true; url: string }
  | {
      ok: false;
      reason: "no_customer" | "rate_limited" | "unavailable";
      retryAfterSeconds?: number;
    };

export interface AccountView {
  balance: Balance;
  subscription: (SubscriptionRecord & { effectiveStatus: SubscriptionStatus }) | null;
  purchases: PurchaseRecord[];
  hasCustomer: boolean;
}

export interface BillingService {
  startCheckout(input: {
    user: { id: string; email: string };
    offerId: string;
    locale: Locale;
  }): Promise<CheckoutResult>;
  openPortal(input: { userId: string; locale: Locale }): Promise<PortalResult>;
  /** Is the launch price of Company still on offer (for this account, if known)? */
  founderAvailable(userId?: string): Promise<boolean>;
  account(input: { userId: string }): Promise<AccountView>;
  /** Cancel the subscriptions whose grace ended (maintenance). Returns how many. */
  expireGraces(input: { limit: number }): Promise<number>;
}

/** The "nobody" account: asking about the launch price without being signed in. */
const NOBODY = "00000000-0000-0000-0000-000000000000";

const eventProps = (offer: Offer) =>
  offer.kind === "pass"
    ? { kind: "pass" as const, pass_size: offer.passSize }
    : { kind: "subscription" as const, plan: offer.plan, interval: offer.interval };

export function createBillingService(deps: BillingServiceDeps): BillingService {
  const { store, provider, events, log, catalog } = deps;

  return {
    async startCheckout({ user, offerId, locale }) {
      const offer = catalog.get(offerId);
      if (!offer) return { ok: false, reason: "unknown_offer" };
      const now = deps.now();

      const limit = await store.security.rateLimitHit({
        key: `checkout:${user.id}`,
        limit: deps.limits.checkoutsPerHour,
        windowSeconds: 3600,
        now,
      });
      if (!limit.allowed) {
        const retry = Math.max(
          1,
          Math.ceil((limit.resetAt.getTime() - now.getTime()) / 1000),
        );
        return { ok: false, reason: "rate_limited", retryAfterSeconds: retry };
      }

      const overview = await store.billing.overview({ userId: user.id });
      // A second subscription would bill twice for the same sheets: manage the first instead.
      if (
        offer.kind === "subscription" &&
        overview.subscription &&
        effectiveStatus(overview.subscription, now) !== "canceled"
      ) {
        return { ok: false, reason: "already_subscribed" };
      }

      const founderPrice =
        catalog.founderPriceMinor(offer.id) !== undefined &&
        (await store.ledger.founderPriceAvailable({
          userId: user.id,
          slots: deps.limits.founderSlots,
        }));
      try {
        const { url } = await provider.createCheckout({
          userId: user.id,
          email: user.email,
          locale,
          offer,
          founderPrice,
          customerId: await store.billing.customerOf({ userId: user.id }),
        });
        events.track("checkout_started", eventProps(offer));
        return { ok: true, url };
      } catch (error) {
        log.error("checkout_failed", {
          adapter: provider.name,
          error_code: errorCode(error),
        });
        return { ok: false, reason: "unavailable" };
      }
    },

    async openPortal({ userId, locale }) {
      const now = deps.now();
      const customerId = await store.billing.customerOf({ userId });
      if (!customerId) return { ok: false, reason: "no_customer" };
      const limit = await store.security.rateLimitHit({
        key: `portal:${userId}`,
        limit: deps.limits.portalsPerHour,
        windowSeconds: 3600,
        now,
      });
      if (!limit.allowed) {
        const retry = Math.max(
          1,
          Math.ceil((limit.resetAt.getTime() - now.getTime()) / 1000),
        );
        return { ok: false, reason: "rate_limited", retryAfterSeconds: retry };
      }
      try {
        return { ok: true, ...(await provider.createPortal({ customerId, locale })) };
      } catch (error) {
        log.error("portal_failed", {
          adapter: provider.name,
          error_code: errorCode(error),
        });
        return { ok: false, reason: "unavailable" };
      }
    },

    founderAvailable(userId) {
      return store.ledger.founderPriceAvailable({
        userId: userId ?? NOBODY,
        slots: deps.limits.founderSlots,
      });
    },

    async account({ userId }) {
      const now = deps.now();
      const [balance, overview]: [Balance, BillingOverview] = await Promise.all([
        store.ledger.balance({ userId, now }),
        store.billing.overview({ userId }),
      ]);
      return {
        balance,
        subscription: overview.subscription
          ? {
              ...overview.subscription,
              effectiveStatus: effectiveStatus(overview.subscription, now),
            }
          : null,
        purchases: overview.purchases,
        hasCustomer: overview.hasCustomer,
      };
    },

    async expireGraces({ limit }) {
      const expired = await store.billing.expireGraces({ now: deps.now(), limit });
      for (const grace of expired) {
        events.track("subscription_canceled", {
          plan: grace.plan,
          reason: "payment_failed",
        });
        try {
          // Stripe then sends customer.subscription.deleted: already cancelled, nothing twice.
          await provider.cancelSubscription(grace.stripeSubscriptionId);
        } catch (error) {
          // Cancelled here is what counts for access; the maintenance run is not repeated for it.
          log.error("subscription_cancel_failed", {
            adapter: provider.name,
            error_code: errorCode(error),
          });
        }
      }
      return expired.length;
    },
  };
}
