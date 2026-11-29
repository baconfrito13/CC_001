import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { SESSION_COOKIE } from "../../src/lib/auth/types";
import { MOCK_WEBHOOK_SECRET } from "../../src/lib/billing/mock-stripe";
import {
  checkoutSession,
  eventOf,
  signPayload,
} from "../../src/lib/billing/stripe-events";
import { balanceOf, expect, test } from "./app-helpers";
import { buyer } from "./billing-helpers";

/**
 * QA, round 2: D-001 (SEC-01) checked from the outside, through the HTTP door of the production
 * build, with events signed the way Stripe signs them. The builder's regression tests drive the
 * webhook processor; this one proves the route, the signature check and the ledger agree.
 *
 * A customer who pays with a delayed method (Multibanco, SEPA debit) first produces a
 * `checkout.session.completed` with `payment_status: "unpaid"`; the money is confirmed later by
 * `checkout.session.async_payment_succeeded`. Expected: nothing granted at first, 60 sheets once
 * the money arrives, never twice (replay, or a second event for the same payment), and a failed
 * delayed payment grants nothing and is acknowledged.
 */

async function userIdOf(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === SESSION_COOKIE);
  const id = session?.value.split(".")[0] ?? "";
  expect(id, "the session cookie starts with the user id").toMatch(/^[0-9a-f-]{36}$/);
  return id;
}

async function deliver(
  page: Page,
  type: string,
  object: Record<string, unknown>,
  id?: string,
) {
  const payload = JSON.stringify(
    eventOf(type, object, { id: id ?? `evt_qa_${randomUUID()}`, created: new Date() }),
  );
  const response = await page.request.post("/api/webhooks/stripe", {
    headers: {
      "content-type": "application/json",
      "stripe-signature": signPayload(payload, MOCK_WEBHOOK_SECRET),
    },
    data: payload,
  });
  return response.status();
}

function session(userId: string, paymentStatus: "paid" | "unpaid", sessionId: string) {
  return checkoutSession({
    id: sessionId,
    userId,
    offerId: "pass-60",
    customerId: `cus_qa_${sessionId.slice(-8)}`,
    mode: "payment",
    paymentIntent: `pi_qa_${sessionId.slice(-8)}`,
    netMinor: 10_488,
    taxMinor: 2_412,
    paymentStatus,
  });
}

test.describe("D-001: a Pass paid with a delayed method, over HTTP", () => {
  test("unpaid grants nothing; the confirmation grants 60 sheets exactly once", async ({
    page,
  }) => {
    const email = await buyer(page);
    const userId = await userIdOf(page);
    const sessionId = `cs_qa_${randomUUID().replaceAll("-", "")}`;
    expect(await balanceOf(page, email)).toBe(0);

    // Checkout finished, money still on its way: acknowledged, nothing granted.
    expect(
      await deliver(
        page,
        "checkout.session.completed",
        session(userId, "unpaid", sessionId),
      ),
    ).toBe(200);
    expect(await balanceOf(page, email)).toBe(0);

    // The money arrives: 60 sheets.
    const confirmedId = `evt_qa_${randomUUID()}`;
    const paid = session(userId, "paid", sessionId);
    expect(
      await deliver(page, "checkout.session.async_payment_succeeded", paid, confirmedId),
    ).toBe(200);
    expect(await balanceOf(page, email)).toBe(60);

    // Stripe redelivers the same event, and sends a second event for the same payment: still 60.
    expect(
      await deliver(page, "checkout.session.async_payment_succeeded", paid, confirmedId),
    ).toBe(200);
    expect(await deliver(page, "checkout.session.async_payment_succeeded", paid)).toBe(
      200,
    );
    expect(await deliver(page, "checkout.session.completed", paid)).toBe(200);
    expect(await balanceOf(page, email)).toBe(60);
  });

  test("a delayed payment that fails grants nothing and is acknowledged", async ({
    page,
  }) => {
    const email = await buyer(page);
    const userId = await userIdOf(page);
    const sessionId = `cs_qa_${randomUUID().replaceAll("-", "")}`;
    expect(
      await deliver(
        page,
        "checkout.session.completed",
        session(userId, "unpaid", sessionId),
      ),
    ).toBe(200);
    expect(
      await deliver(
        page,
        "checkout.session.async_payment_failed",
        session(userId, "unpaid", sessionId),
      ),
    ).toBe(200);
    expect(await balanceOf(page, email)).toBe(0);
  });

  test("a confirmation signed with the wrong secret grants nothing", async ({ page }) => {
    const email = await buyer(page);
    const userId = await userIdOf(page);
    const payload = JSON.stringify(
      eventOf(
        "checkout.session.async_payment_succeeded",
        session(userId, "paid", `cs_qa_${randomUUID().replaceAll("-", "")}`),
        { id: `evt_qa_${randomUUID()}`, created: new Date() },
      ),
    );
    const response = await page.request.post("/api/webhooks/stripe", {
      headers: {
        "content-type": "application/json",
        "stripe-signature": signPayload(payload, "whsec_not_the_secret_at_all"),
      },
      data: payload,
    });
    expect(response.status()).toBe(400);
    expect(await balanceOf(page, email)).toBe(0);
  });
});
