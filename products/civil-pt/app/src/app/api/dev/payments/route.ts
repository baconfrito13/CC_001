import { randomUUID } from "node:crypto";
import { z } from "zod";
import { getBilling } from "@/lib/billing/context";
import { problem, zodErrors } from "@/lib/core/problem";
import { getDataStore } from "@/lib/data";
import { isMemoryDataStore } from "@/lib/data/memory";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

const DAY_MS = 86_400_000;

/**
 * Test mode only (see src/lib/dev.ts): drive the test-mode Stripe (src/lib/billing/mock-stripe.ts).
 * The two test pages use `pay` and `portal_cancel`; the e2e suite uses the rest to make the things
 * happen that a person cannot do from the app: Stripe renewing a month, a card failing, the founder
 * refunding, a bank disputing, an event delivered twice, time passing. Every action is about one
 * account, found by its email, because the tests run in parallel and must not touch each other.
 * Everything reaches the app through the signed webhook, like the real thing.
 */
const BodySchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("pay"),
    session: z.string().min(1).max(100),
    card: z.string().max(40),
  }),
  z.strictObject({
    action: z.literal("portal_cancel"),
    customer: z.string().min(1).max(100),
    feedback: z.enum(["too_expensive", "unused", "missing_features", "other"]),
  }),
  z.strictObject({
    action: z.enum([
      "renew",
      "fail_payment",
      "pay_invoice",
      "dispute_open",
      "dispute_won",
      "dispute_lost",
      "redeliver",
      "expire_graces",
    ]),
    email: z.string().min(3).max(200),
  }),
  z.strictObject({
    action: z.literal("refund"),
    email: z.string().min(3).max(200),
    /** Cents refunded, VAT included; all of the last payment when absent. */
    amountMinor: z.number().int().positive().optional(),
  }),
  z.strictObject({ action: z.literal("fill_founder_slots") }),
  z.strictObject({ action: z.literal("reset_founder_slots") }),
  z.strictObject({
    action: z.literal("age"),
    email: z.string().min(3).max(200),
    /** Make the account's lots and grace this many days older (the clock of a shared server stays). */
    days: z.number().int().min(1).max(365),
  }),
]);

export async function POST(request: Request) {
  if (!devRoutesEnabled(getEnv())) return problem(404, "not_found");
  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return problem(400, "invalid_request", { errors: zodErrors(parsed.error) });
  }
  const body = parsed.data;
  const store = await getDataStore();
  const { mock, service } = await getBilling();
  if (!mock || !isMemoryDataStore(store)) return problem(404, "not_found");
  const noStore = { headers: { "Cache-Control": "no-store" } };

  if (body.action === "pay") {
    const result = await mock.pay({ sessionId: body.session, card: body.card });
    return Response.json(result, noStore);
  }
  if (body.action === "portal_cancel") {
    const userId = await store.billing.userOfCustomer({ customerId: body.customer });
    const done = userId ? await mock.cancelAtPeriodEnd(userId, body.feedback) : false;
    return done ? Response.json({ ok: true }, noStore) : problem(404, "not_found");
  }

  if (body.action === "fill_founder_slots") {
    // The launch price is global: this takes every place that is left, with accounts that exist
    // nowhere else, so the next customer pays the list price (US-08 criterion 2).
    const slots = getEnv().FOUNDER_PRICE_SLOTS;
    let taken = 0;
    while (
      (await store.ledger.tryFounderPrice({ userId: randomUUID(), slots })).granted
    ) {
      taken += 1;
    }
    return Response.json({ ok: true, taken }, noStore);
  }

  if (body.action === "reset_founder_slots") {
    // The opposite of the above: every place is free again, so a test that needs the launch price
    // does not depend on what an earlier test or an earlier run of the suite left taken (D-005).
    store.ledger.clearFounders();
    return Response.json({ ok: true }, noStore);
  }

  const user = store.directory.findByEmail(body.email);
  if (!user) return problem(404, "not_found");
  let done: boolean;
  switch (body.action) {
    case "renew":
      done = await mock.renew(user.id);
      break;
    case "fail_payment":
      done = await mock.failPayment(user.id);
      break;
    case "pay_invoice":
      done = await mock.payOpenInvoice(user.id);
      break;
    case "refund":
      done = await mock.refund(user.id, body.amountMinor);
      break;
    case "dispute_open":
      done = await mock.dispute(user.id, "open");
      break;
    case "dispute_won":
      done = await mock.dispute(user.id, "won");
      break;
    case "dispute_lost":
      done = await mock.dispute(user.id, "lost");
      break;
    case "redeliver":
      done = (await mock.redeliverLast()) === 200;
      break;
    case "expire_graces":
      await service.expireGraces({ limit: 100 });
      done = true;
      break;
    case "age":
      store.ledger.ageLots(user.id, body.days * DAY_MS);
      store.billing.ageGrace(user.id, body.days * DAY_MS);
      done = true;
      break;
  }
  return done ? Response.json({ ok: true }, noStore) : problem(409, "conflict");
}
