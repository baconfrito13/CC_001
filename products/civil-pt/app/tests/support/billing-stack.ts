import { randomUUID } from "node:crypto";
import { catalog } from "@/lib/billing/catalog";
import { handleStripeWebhook } from "@/lib/billing/handlers";
import { MOCK_WEBHOOK_SECRET, MockStripe } from "@/lib/billing/mock-stripe";
import { type BillingService, createBillingService } from "@/lib/billing/service";
import { createWebhookProcessor } from "@/lib/billing/webhook";
import { createLogger } from "@/lib/core/logger";
import { MemoryDataStore } from "@/lib/data/memory";
import { ConsoleEmailSender } from "@/lib/email/console";
import { createTracker, MemoryEventSink } from "@/lib/events";

export const START = new Date("2026-03-01T10:00:00.000Z");

/**
 * The whole billing in memory: the mock Stripe, the real webhook handler and processor, the
 * service, the memory store, with a clock a test can move. A payment made on the mock's test
 * pages reaches the app only as signed webhooks, so what these tests see is what e2e sees.
 */
export function billingStack(
  options: {
    taxMode?: "exempt" | "stripe_tax";
    founderSlots?: number;
    graceDays?: number;
  } = {},
) {
  const clock = { now: new Date(START) };
  const store = new MemoryDataStore();
  const sink = new MemoryEventSink();
  const email = new ConsoleEmailSender(() => {});
  const logs: { level: string; line: string }[] = [];
  const log = createLogger((level, line) => logs.push({ level, line }));
  const limits = {
    lotValidityDays: 90,
    graceDays: options.graceDays ?? 7,
    founderSlots: options.founderSlots ?? 10,
  };
  const statuses: number[] = [];

  // Assigned after the mock that needs it exists.
  let processor: ReturnType<typeof createWebhookProcessor>;
  const mock = new MockStripe({
    baseUrl: "https://rastoplan.test",
    taxMode: options.taxMode ?? "exempt",
    catalog,
    now: () => clock.now,
    deliver: async (payload, signature) => {
      const response = await handleStripeWebhook(
        new Request("https://rastoplan.test/api/webhooks/stripe", {
          method: "POST",
          headers: { "stripe-signature": signature, "content-type": "application/json" },
          body: payload,
        }),
        { secret: () => MOCK_WEBHOOK_SECRET, processor: async () => processor, log },
      );
      statuses.push(response.status);
      return response.status;
    },
  });
  processor = createWebhookProcessor({
    store,
    events: createTracker([sink], { now: () => clock.now }),
    log,
    provider: mock,
    catalog,
    email,
    now: () => clock.now,
    siteUrl: "https://rastoplan.test",
    limits,
  });
  const service: BillingService = createBillingService({
    store,
    provider: mock,
    events: createTracker([sink], { now: () => clock.now }),
    log,
    catalog,
    now: () => clock.now,
    limits: {
      founderSlots: limits.founderSlots,
      checkoutsPerHour: 20,
      portalsPerHour: 20,
    },
  });

  const newUser = (locale: "pt" | "en" = "pt") => {
    const id = randomUUID();
    const address = `conta-${id.slice(0, 8)}@empresa.pt`;
    store.addUser(id, { email: address, locale });
    return { id, email: address };
  };

  return {
    clock,
    store,
    sink,
    email,
    logs,
    statuses,
    mock,
    service,
    processor,
    newUser,
    /** Move the clock `n` days from where it is. */
    advance(n: number) {
      clock.now = new Date(clock.now.getTime() + n * 86_400_000);
    },
    events: (name: string) => sink.events.filter((event) => event.name === name),

    /** Choose an offer and pay it with the test card, as a person on the test pages does. */
    async buy(
      user: { id: string; email: string },
      offerId: string,
      locale: "pt" | "en" = "pt",
    ) {
      const checkout = await service.startCheckout({ user, offerId, locale });
      if (!checkout.ok) throw new Error(`checkout refused: ${checkout.reason}`);
      const sessionId = new URL(checkout.url).searchParams.get("sessao") ?? "";
      return mock.pay({ sessionId, card: "4242 4242 4242 4242" });
    },
    available: async (userId: string) =>
      (await store.ledger.balance({ userId, now: clock.now })).available,
  };
}

export type BillingStack = ReturnType<typeof billingStack>;
