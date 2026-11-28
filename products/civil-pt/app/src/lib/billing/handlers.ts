import Stripe from "stripe";
import { z } from "zod";
import { supportedLocales } from "@/config/site";
import type { SessionUser } from "@/lib/auth/types";
import { errorCode, type Logger, logger } from "@/lib/core/logger";
import { problem, zodErrors } from "@/lib/core/problem";
import { authorize } from "@/lib/documents/handlers";
import { json, readJsonBody } from "@/lib/http";
import type { BillingService } from "./service";
import { envelopeSchema } from "./stripe-schemas";
import { RetryableEvent, UnprocessableEvent, type WebhookProcessor } from "./webhook";

/**
 * Routes of billing (docs/04-architecture.md section 6):
 *   POST /api/checkout          a hosted payment page for a Pass or a subscription (signed in)
 *   POST /api/billing/portal    the customer portal: card, invoices, cancel (signed in)
 *   GET  /api/billing/founder   is the launch price still on offer (anyone; a yes or a no)
 *   POST /api/webhooks/stripe   Stripe's signed events: the only way a payment grants sheets
 * Same shape as the other handlers: same origin for writes (403), a signed-in user (401), a
 * validated body (400), a small JSON answer. The webhook has no session: the signature on the
 * raw body is what proves who is calling.
 */

export interface BillingHandlerDeps {
  billing: () => Promise<BillingService>;
  user: (request: Request) => Promise<SessionUser | null>;
  log: Logger;
}

async function defaultDeps(): Promise<BillingHandlerDeps> {
  // Imported here so tests of the handlers never load the server-only modules.
  const [{ getBilling }, { userFromRequest }] = await Promise.all([
    import("./context"),
    import("@/lib/auth"),
  ]);
  return {
    billing: async () => (await getBilling()).service,
    user: userFromRequest,
    log: logger,
  };
}

const BODY_LIMIT = 1_000;

const CheckoutSchema = z.strictObject({
  offer: z.string().min(1).max(40),
  locale: z.enum(supportedLocales),
});
const PortalSchema = z.strictObject({ locale: z.enum(supportedLocales) });

const limited = (seconds: number) =>
  problem(429, "rate_limited", { headers: { "Retry-After": String(seconds) } });

async function bodyOf(request: Request) {
  const body = await readJsonBody(request, BODY_LIMIT);
  if (body.ok) return { ok: true as const, data: body.data };
  const code =
    body.status === 413
      ? "payload_too_large"
      : body.status === 415
        ? "unsupported_media_type"
        : "invalid_request";
  return { ok: false as const, response: problem(body.status, code) };
}

export async function handleCheckout(
  request: Request,
  overrides: Partial<BillingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = CheckoutSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.billing()).startCheckout({
      user: auth.user,
      offerId: parsed.data.offer,
      locale: parsed.data.locale,
    });
    if (result.ok) return json({ url: result.url });
    switch (result.reason) {
      case "unknown_offer":
        return problem(404, "not_found");
      case "already_subscribed":
        return problem(409, "conflict", { extra: { reason: "already_subscribed" } });
      case "rate_limited":
        return limited(result.retryAfterSeconds ?? 60);
      case "unavailable":
        return problem(503, "service_unavailable");
    }
  } catch (error) {
    deps.log.error("checkout_request_failed", {
      route: "/api/checkout",
      error_code: errorCode(error),
    });
    return problem(500, "internal");
  }
}

export async function handlePortal(
  request: Request,
  overrides: Partial<BillingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  const auth = await authorize(request, deps, { write: true });
  if (!auth.ok) return auth.response;
  const body = await bodyOf(request);
  if (!body.ok) return body.response;
  const parsed = PortalSchema.safeParse(body.data);
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  try {
    const result = await (await deps.billing()).openPortal({
      userId: auth.user.id,
      locale: parsed.data.locale,
    });
    if (result.ok) return json({ url: result.url });
    switch (result.reason) {
      case "no_customer":
        return problem(409, "conflict", { extra: { reason: "no_customer" } });
      case "rate_limited":
        return limited(result.retryAfterSeconds ?? 60);
      case "unavailable":
        return problem(503, "service_unavailable");
    }
  } catch (error) {
    deps.log.error("portal_request_failed", {
      route: "/api/billing/portal",
      error_code: errorCode(error),
    });
    return problem(500, "internal");
  }
}

/** Public: whether the launch price is still on offer. A yes or a no, never a count. */
export async function handleFounder(
  request: Request,
  overrides: Partial<BillingHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultDeps()), ...overrides };
  try {
    const user = await deps.user(request);
    const available = await (await deps.billing()).founderAvailable(user?.id);
    return json({ available });
  } catch (error) {
    deps.log.error("founder_request_failed", {
      route: "/api/billing/founder",
      error_code: errorCode(error),
    });
    return problem(500, "internal");
  }
}

// ---------------------------------------------------------------------------------------
// The webhook
// ---------------------------------------------------------------------------------------

/** How far a signed event's timestamp may be from our clock (SR-03). */
const WEBHOOK_TOLERANCE_SECONDS = 300;

export interface WebhookHandlerDeps {
  /** The signing secret, or undefined when payments are not configured. */
  secret: () => string | undefined;
  processor: () => Promise<WebhookProcessor>;
  log: Logger;
}

async function defaultWebhookDeps(): Promise<WebhookHandlerDeps> {
  const { getBilling } = await import("./context");
  const { getEnv } = await import("@/lib/env");
  const { MOCK_WEBHOOK_SECRET } = await import("./mock-stripe");
  const env = getEnv();
  return {
    secret: () =>
      env.PAYMENTS_ADAPTER === "mock" ? MOCK_WEBHOOK_SECRET : env.STRIPE_WEBHOOK_SECRET,
    processor: async () => (await getBilling()).processor,
    log: logger,
  };
}

/**
 * POST /api/webhooks/stripe. The signature is checked against the RAW body, with a clock
 * tolerance of 300 s, before anything is read from it. 501 without a secret, 400 for a missing or
 * wrong signature or an event that cannot be read, 500 when the event could not be applied yet
 * (Stripe retries), 200 once it is handled, a repeat, or of a type nobody here needs.
 */
export async function handleStripeWebhook(
  request: Request,
  overrides: Partial<WebhookHandlerDeps> = {},
): Promise<Response> {
  const deps = { ...(await defaultWebhookDeps()), ...overrides };
  const secret = deps.secret();
  if (!secret) return problem(501, "not_implemented");

  const signature = request.headers.get("stripe-signature");
  if (!signature) return problem(400, "invalid_request", { detail: "missing_signature" });

  const raw = await request.text();
  let verified: unknown;
  try {
    verified = await Stripe.webhooks.constructEventAsync(
      raw,
      signature,
      secret,
      WEBHOOK_TOLERANCE_SECONDS,
    );
  } catch {
    return problem(400, "invalid_request", { detail: "invalid_signature" });
  }
  const envelope = envelopeSchema.safeParse(verified);
  if (!envelope.success)
    return problem(400, "invalid_request", { detail: "invalid_event" });

  try {
    const outcome = await (await deps.processor()).handle(envelope.data);
    return json({ received: true, outcome });
  } catch (error) {
    if (error instanceof UnprocessableEvent) {
      deps.log.error("webhook_unprocessable", {
        route: "/api/webhooks/stripe",
        error_code: error.reason,
      });
      return problem(400, "invalid_request", { detail: "unprocessable_event" });
    }
    deps.log.error("webhook_failed", {
      route: "/api/webhooks/stripe",
      error_code: error instanceof RetryableEvent ? error.reason : errorCode(error),
    });
    return problem(500, "internal");
  }
}
