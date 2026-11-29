import { randomUUID } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import type { SessionUser } from "@/lib/auth/types";
import {
  type BillingHandlerDeps,
  handleCheckout,
  handleFounder,
  handlePortal,
  handleStripeWebhook,
  type WebhookHandlerDeps,
} from "@/lib/billing/handlers";
import type { BillingService } from "@/lib/billing/service";
import { eventOf, signPayload } from "@/lib/billing/stripe-events";
import {
  RetryableEvent,
  UnprocessableEvent,
  type WebhookProcessor,
} from "@/lib/billing/webhook";
import { createLogger } from "@/lib/core/logger";

const user: SessionUser = { id: randomUUID(), email: "ana@empresa.pt", locale: "pt" };
const log = createLogger(() => {});

function service(overrides: Partial<BillingService> = {}): BillingService {
  return {
    startCheckout: vi.fn(async () => ({ ok: true as const, url: "https://pay.test/s" })),
    openPortal: vi.fn(async () => ({ ok: true as const, url: "https://portal.test/p" })),
    founderAvailable: vi.fn(async () => true),
    account: vi.fn(),
    expireGraces: vi.fn(),
    ...overrides,
  };
}

function deps(
  billing: BillingService,
  who: SessionUser | null = user,
): BillingHandlerDeps {
  return { billing: async () => billing, user: async () => who, log };
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3100${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", host: "localhost:3100", ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

describe("POST /api/checkout", () => {
  it("US-12.1: a signed-in account gets the address of the payment page", async () => {
    const billing = service();
    const response = await handleCheckout(
      post("/api/checkout", { offer: "pass-60", locale: "pt" }),
      deps(billing),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: "https://pay.test/s" });
    expect(billing.startCheckout).toHaveBeenCalledWith({
      user,
      offerId: "pass-60",
      locale: "pt",
    });
  });

  it("US-12.3: a visitor without a session gets 401, which sends the page to the sign-in", async () => {
    const response = await handleCheckout(
      post("/api/checkout", { offer: "pass-60", locale: "pt" }),
      deps(service(), null),
    );
    expect(response.status).toBe(401);
    expect(response.headers.get("content-type")).toContain("application/problem+json");
  });

  it("SR-14: refuses a write from another origin", async () => {
    const response = await handleCheckout(
      post(
        "/api/checkout",
        { offer: "pass-60", locale: "pt" },
        { origin: "https://evil.example" },
      ),
      deps(service()),
    );
    expect(response.status).toBe(403);
  });

  it("validates the body: no unknown fields, a known locale, a short offer id", async () => {
    for (const body of [
      {},
      { offer: "", locale: "pt" },
      { offer: "pass-60", locale: "fr" },
      { offer: "pass-60", locale: "pt", price: 1 },
      { offer: "x".repeat(41), locale: "pt" },
      "not json",
    ]) {
      const response = await handleCheckout(post("/api/checkout", body), deps(service()));
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    const wrongType = await handleCheckout(
      new Request("http://localhost:3100/api/checkout", {
        method: "POST",
        headers: { "content-type": "text/plain", host: "localhost:3100" },
        body: "x",
      }),
      deps(service()),
    );
    expect(wrongType.status).toBe(415);
  });

  it("maps the service's answers to 404, 409, 429 and 503", async () => {
    const run = (result: Awaited<ReturnType<BillingService["startCheckout"]>>) =>
      handleCheckout(
        post("/api/checkout", { offer: "pass-60", locale: "pt" }),
        deps(service({ startCheckout: async () => result })),
      );
    expect((await run({ ok: false, reason: "unknown_offer" })).status).toBe(404);
    const conflict = await run({ ok: false, reason: "already_subscribed" });
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ reason: "already_subscribed" });
    const limited = await run({
      ok: false,
      reason: "rate_limited",
      retryAfterSeconds: 90,
    });
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("90");
    expect((await run({ ok: false, reason: "unavailable" })).status).toBe(503);
  });

  it("answers 500 without details when the service throws", async () => {
    const response = await handleCheckout(
      post("/api/checkout", { offer: "pass-60", locale: "pt" }),
      deps(
        service({
          startCheckout: async () => {
            throw new Error("secret detail");
          },
        }),
      ),
    );
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("secret detail");
  });
});

describe("POST /api/billing/portal and GET /api/billing/founder", () => {
  it("US-08.13: the portal address, 401 without a session, 409 without a customer", async () => {
    const ok = await handlePortal(
      post("/api/billing/portal", { locale: "pt" }),
      deps(service()),
    );
    expect(await ok.json()).toEqual({ url: "https://portal.test/p" });
    const anonymous = await handlePortal(
      post("/api/billing/portal", { locale: "pt" }),
      deps(service(), null),
    );
    expect(anonymous.status).toBe(401);
    const none = await handlePortal(
      post("/api/billing/portal", { locale: "pt" }),
      deps(service({ openPortal: async () => ({ ok: false, reason: "no_customer" }) })),
    );
    expect(none.status).toBe(409);
    const bad = await handlePortal(
      post("/api/billing/portal", { locale: "xx" }),
      deps(service()),
    );
    expect(bad.status).toBe(400);
  });

  it("tells anyone, a yes or a no, whether the launch price is on offer", async () => {
    const yes = await handleFounder(
      new Request("http://localhost:3100/api/billing/founder"),
      deps(service(), null),
    );
    expect(await yes.json()).toEqual({ available: true });
    const asked = vi.fn(async () => false);
    const no = await handleFounder(
      new Request("http://localhost:3100/api/billing/founder"),
      deps(service({ founderAvailable: asked })),
    );
    expect(await no.json()).toEqual({ available: false });
    expect(asked).toHaveBeenCalledWith(user.id);
  });
});

describe("POST /api/webhooks/stripe", () => {
  const SECRET = "whsec_test_secret";
  const event = (id = "evt_1") =>
    eventOf(
      "charge.refunded",
      { id: "ch_1", amount: 100, amount_refunded: 100 },
      {
        id,
        created: new Date(),
      },
    );

  function hooks(
    handle: WebhookProcessor["handle"],
    secret: string | null = SECRET,
  ): WebhookHandlerDeps {
    return {
      secret: () => secret ?? undefined,
      processor: async () => ({ handle }),
      log,
    };
  }
  const signed = (payload: string, at = new Date(), secret = SECRET) =>
    new Request("http://localhost:3100/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": signPayload(payload, secret, at) },
      body: payload,
    });

  it("T-02: a correctly signed event is handed to the processor and acknowledged", async () => {
    const handle = vi.fn(async () => "handled" as const);
    const response = await handleStripeWebhook(
      signed(JSON.stringify(event())),
      hooks(handle),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, outcome: "handled" });
    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ id: "evt_1" }));
  });

  it("answers 501 when payments are not configured (no signing secret)", async () => {
    const handle = vi.fn();
    const response = await handleStripeWebhook(
      signed(JSON.stringify(event())),
      hooks(handle, null),
    );
    expect(response.status).toBe(501);
    expect(handle).not.toHaveBeenCalled();
  });

  it("SR-03: a missing, wrong, forged or stale signature is refused and nothing is processed", async () => {
    const handle = vi.fn();
    const payload = JSON.stringify(event());
    const missing = await handleStripeWebhook(
      new Request("http://localhost:3100/api/webhooks/stripe", {
        method: "POST",
        body: payload,
      }),
      hooks(handle),
    );
    expect(missing.status).toBe(400);
    const wrongSecret = await handleStripeWebhook(
      signed(payload, new Date(), "whsec_someone_else"),
      hooks(handle),
    );
    expect(wrongSecret.status).toBe(400);
    const tampered = await handleStripeWebhook(
      new Request("http://localhost:3100/api/webhooks/stripe", {
        method: "POST",
        headers: { "stripe-signature": signPayload(payload, SECRET) },
        body: payload.replace("100", "999"),
      }),
      hooks(handle),
    );
    expect(tampered.status).toBe(400);
    // a perfectly signed event of ten minutes ago is outside the 300 s tolerance (replay)
    const stale = await handleStripeWebhook(
      signed(payload, new Date(Date.now() - 10 * 60_000)),
      hooks(handle),
    );
    expect(stale.status).toBe(400);
    expect(handle).not.toHaveBeenCalled();
  });

  it("refuses a signed body that is not an event", async () => {
    const handle = vi.fn();
    const response = await handleStripeWebhook(
      signed(JSON.stringify({ id: "x", type: "invoice.paid" })),
      hooks(handle),
    );
    expect(response.status).toBe(400);
    expect(handle).not.toHaveBeenCalled();
  });

  it("answers 400 for an event it cannot read (Stripe is not told to retry it) and 500 for one it cannot apply yet", async () => {
    const unreadable = await handleStripeWebhook(
      signed(JSON.stringify(event())),
      hooks(async () => {
        throw new UnprocessableEvent("charge");
      }),
    );
    expect(unreadable.status).toBe(400);
    const early = await handleStripeWebhook(
      signed(JSON.stringify(event())),
      hooks(async () => {
        throw new RetryableEvent("unknown_account");
      }),
    );
    expect(early.status).toBe(500);
    const crashed = await handleStripeWebhook(
      signed(JSON.stringify(event())),
      hooks(async () => {
        throw new Error("db down");
      }),
    );
    expect(crashed.status).toBe(500);
    expect(await crashed.text()).not.toContain("db down");
  });

  it("acknowledges duplicates and ignored types with 200", async () => {
    for (const outcome of ["duplicate", "ignored"] as const) {
      const response = await handleStripeWebhook(
        signed(JSON.stringify(event())),
        hooks(async () => outcome),
      );
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ received: true, outcome });
    }
  });
});
