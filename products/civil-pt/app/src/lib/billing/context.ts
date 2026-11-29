import "server-only";
import { site } from "@/config/site";
import { logger } from "@/lib/core/logger";
import { getDataStore } from "@/lib/data";
import { getEmailSender } from "@/lib/email";
import { type Env, getEnv } from "@/lib/env";
import { getEvents } from "@/lib/events";
import { createStripe } from "@/lib/stripe";
import { catalog } from "./catalog";
import { handleStripeWebhook } from "./handlers";
import { MockStripe } from "./mock-stripe";
import type { BillingProvider } from "./provider";
import { type BillingService, createBillingService } from "./service";
import { createStripeProvider } from "./stripe-provider";
import { createWebhookProcessor, type WebhookProcessor } from "./webhook";

/**
 * Billing wired to the process-wide adapters: Stripe (test or live keys) or the mock Stripe of
 * test mode, the data store, the event tracker and the email sender. One of each per server
 * process, shared by every route bundle through globalThis (the mock Stripe keeps its checkout
 * sessions in memory: two copies would not know each other's sessions).
 */

export interface Billing {
  service: BillingService;
  processor: WebhookProcessor;
  provider: BillingProvider;
  /** The mock Stripe of test mode (what the test pages and /api/dev/payments drive), else null. */
  mock: MockStripe | null;
}

const SLOT = Symbol.for("rastoplan.billing");
type Slot = { [SLOT]?: Promise<Billing> };

function createProvider(
  env: Env,
  processor: () => WebhookProcessor,
): {
  provider: BillingProvider;
  mock: MockStripe | null;
} {
  if (env.PAYMENTS_ADAPTER === "stripe") {
    const stripe = createStripe(env);
    if (!stripe) throw new Error("PAYMENTS_ADAPTER=stripe needs STRIPE_SECRET_KEY");
    return {
      provider: createStripeProvider({ stripe, env, baseUrl: site.url }),
      mock: null,
    };
  }
  const mock = new MockStripe({
    baseUrl: site.url,
    taxMode: env.TAX_MODE,
    catalog,
    now: () => new Date(),
    // The mock tells the app what happened exactly the way Stripe does: a signed POST to the
    // webhook handler, here called in-process.
    deliver: async (payload, signature) => {
      const response = await handleStripeWebhook(
        new Request(`${site.url}/api/webhooks/stripe`, {
          method: "POST",
          headers: { "content-type": "application/json", "stripe-signature": signature },
          body: payload,
        }),
        { processor: async () => processor() },
      );
      return response.status;
    },
  });
  return { provider: mock, mock };
}

async function create(): Promise<Billing> {
  const env = getEnv();
  const store = await getDataStore();
  const events = getEvents().tracker;
  let processor: WebhookProcessor | undefined;
  const { provider, mock } = createProvider(env, () => {
    if (!processor) throw new Error("billing is not ready");
    return processor;
  });

  processor = createWebhookProcessor({
    store,
    events,
    log: logger,
    provider,
    catalog,
    email: getEmailSender(),
    now: () => new Date(),
    siteUrl: site.url,
    limits: {
      lotValidityDays: env.LOT_VALIDITY_DAYS,
      graceDays: env.GRACE_DAYS,
      founderSlots: env.FOUNDER_PRICE_SLOTS,
    },
  });
  const service = createBillingService({
    store,
    provider,
    events,
    log: logger,
    catalog,
    now: () => new Date(),
    limits: {
      founderSlots: env.FOUNDER_PRICE_SLOTS,
      checkoutsPerHour: 20,
      portalsPerHour: 20,
    },
  });
  return { service, processor, provider, mock };
}

/** The process-wide billing (created on first use, from the validated environment). */
export function getBilling(): Promise<Billing> {
  const holder = globalThis as unknown as Slot; // reason: attaching a private symbol slot
  holder[SLOT] ??= create();
  return holder[SLOT];
}
