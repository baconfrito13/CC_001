import type { Locale } from "@/config/site";
import type { Catalog, Offer } from "./catalog";
import type { BillingProvider, CheckoutRequest } from "./provider";
import {
  chargeObject,
  checkoutSession,
  disputeObject,
  eventOf,
  invoiceObject,
  signPayload,
  subscriptionObject,
} from "./stripe-events";

/**
 * A small Stripe in memory: the payment provider of test mode (PAYMENTS_ADAPTER=mock). It keeps
 * the checkout sessions, customers, subscriptions and payments of the accounts that "pay" on its
 * test pages (/pt/pagamento-teste, /pt/portal-teste), and it tells the app what happened the way
 * Stripe does: a SIGNED webhook, delivered to the very same handler, with the same event shapes
 * (stripe-events.ts). So the e2e suite exercises the real webhook code, signature included, and
 * everything the app knows about a payment came through that door.
 *
 * Test mode only: PAYMENTS_ADAPTER=mock is refused in production (src/lib/env.ts), and so is the
 * dev route that drives it (src/lib/dev.ts).
 */

/** Not a secret: the test-mode webhook signs and verifies with this. Production refuses mock. */
export const MOCK_WEBHOOK_SECRET = "whsec_rastoplan_mock_adapter_only";

/** The one card the test checkout accepts, as Stripe's own test card. */
export const MOCK_CARD = "4242424242424242";

/** Portugal's standard VAT rate: what the mock charges when TAX_MODE=stripe_tax. */
const MOCK_VAT_RATE = 0.23;

const DAY_MS = 86_400_000;

interface MockSession {
  id: string;
  userId: string;
  email: string;
  locale: Locale;
  offer: Offer;
  founder: boolean;
}

interface MockPayment {
  paymentIntent: string;
  invoiceId: string | null;
  grossMinor: number;
  refundedMinor: number;
}

interface MockSubscription {
  id: string;
  offerId: string;
  plan: string;
  founder: boolean;
  netMinor: number;
  periodEnd: Date;
  cancelAtPeriodEnd: boolean;
  /** The invoice whose payment failed and is still open, if any. */
  open: { id: string } | null;
}

interface MockAccount {
  customerId: string;
  email: string;
  locale: Locale;
  subscription: MockSubscription | null;
  payments: MockPayment[];
}

export type MockPayResult =
  | { ok: true; redirect: string }
  | { ok: false; error: "card_declined" | "unknown_session" };

export interface MockStripeOptions {
  /** `https://host` of this site. */
  baseUrl: string;
  taxMode: "exempt" | "stripe_tax";
  catalog: Catalog;
  now: () => Date;
  /** Hand a signed payload to the webhook endpoint; resolves to its HTTP status. */
  deliver: (payload: string, signature: string) => Promise<number>;
}

export class MockStripe implements BillingProvider {
  readonly name = "mock" as const;
  private readonly sessions = new Map<string, MockSession>();
  private readonly accounts = new Map<string, MockAccount>();
  private readonly invoiceByPayment = new Map<string, string>();
  private counter = 0;
  private last: { payload: string; signature: string } | null = null;

  constructor(private readonly options: MockStripeOptions) {}

  private id(prefix: string): string {
    this.counter += 1;
    return `${prefix}_mock_${Date.now().toString(36)}${this.counter}`;
  }

  // ---- the BillingProvider the app calls ------------------------------------------------------

  async createCheckout(request: CheckoutRequest): Promise<{ url: string }> {
    const session: MockSession = {
      id: this.id("cs"),
      userId: request.userId,
      email: request.email,
      locale: request.locale,
      offer: request.offer,
      founder: request.founderPrice,
    };
    this.sessions.set(session.id, session);
    return {
      url: `${this.options.baseUrl}/${request.locale}/pagamento-teste?sessao=${session.id}`,
    };
  }

  async createPortal(request: {
    customerId: string;
    locale: Locale;
  }): Promise<{ url: string }> {
    return {
      url: `${this.options.baseUrl}/${request.locale}/portal-teste?cliente=${request.customerId}`,
    };
  }

  async cancelSubscription(subscriptionId: string): Promise<void> {
    for (const [userId, account] of this.accounts) {
      if (account.subscription?.id !== subscriptionId) continue;
      const sub = account.subscription;
      account.subscription = null;
      await this.send(
        "customer.subscription.deleted",
        subscriptionObject({
          ...this.who(userId, account, sub),
          id: sub.id,
          periodEnd: sub.periodEnd,
          status: "canceled",
          cancellation: { reason: "payment_failed" },
        }),
      );
    }
  }

  async invoiceOfPayment(paymentIntent: string): Promise<string | null> {
    return this.invoiceByPayment.get(paymentIntent) ?? null;
  }

  // ---- what the test pages show ---------------------------------------------------------------

  session(id: string):
    | {
        offer: Offer;
        locale: Locale;
        founder: boolean;
        netMinor: number;
        taxMinor: number;
      }
    | undefined {
    const session = this.sessions.get(id);
    if (!session) return undefined;
    const netMinor = this.priceOf(session.offer, session.founder);
    return {
      offer: session.offer,
      locale: session.locale,
      founder: session.founder,
      netMinor,
      taxMinor: this.taxOf(netMinor),
    };
  }

  /** What the portal shows for a Stripe customer, or undefined. */
  portal(
    customerId: string,
  ):
    | { plan: string; periodEnd: Date; cancelAtPeriodEnd: boolean; locale: Locale }
    | undefined {
    for (const account of this.accounts.values()) {
      if (account.customerId !== customerId || !account.subscription) continue;
      return {
        plan: account.subscription.plan,
        periodEnd: account.subscription.periodEnd,
        cancelAtPeriodEnd: account.subscription.cancelAtPeriodEnd,
        locale: account.locale,
      };
    }
    return undefined;
  }

  // ---- what a person does on the test pages ---------------------------------------------------

  /** Pay a checkout session with a card: the webhooks follow, in Stripe's order. */
  async pay(input: { sessionId: string; card: string }): Promise<MockPayResult> {
    const session = this.sessions.get(input.sessionId);
    if (!session) return { ok: false, error: "unknown_session" };
    if (input.card.replace(/\s+/g, "") !== MOCK_CARD)
      return { ok: false, error: "card_declined" };
    this.sessions.delete(session.id);

    const account = this.accountOf(session);
    const netMinor = this.priceOf(session.offer, session.founder);
    const taxMinor = this.taxOf(netMinor);
    const plan = session.offer.kind === "subscription" ? session.offer.plan : undefined;
    const base = {
      userId: session.userId,
      customerId: account.customerId,
      offerId: session.offer.id,
      ...(plan ? { plan, founder: session.founder } : {}),
    };

    if (session.offer.kind === "pass") {
      const paymentIntent = this.id("pi");
      account.payments.push({
        paymentIntent,
        invoiceId: null,
        grossMinor: netMinor + taxMinor,
        refundedMinor: 0,
      });
      await this.send(
        "checkout.session.completed",
        checkoutSession({
          ...base,
          id: session.id,
          mode: "payment",
          paymentIntent,
          netMinor,
          taxMinor,
        }),
      );
    } else {
      const subscription: MockSubscription = {
        id: this.id("sub"),
        offerId: session.offer.id,
        plan: session.offer.plan,
        founder: session.founder,
        netMinor,
        periodEnd: new Date(this.options.now().getTime() + 30 * DAY_MS),
        cancelAtPeriodEnd: false,
        open: null,
      };
      account.subscription = subscription;
      await this.send(
        "checkout.session.completed",
        checkoutSession({
          ...base,
          id: session.id,
          mode: "subscription",
          subscriptionId: subscription.id,
          netMinor,
          taxMinor,
        }),
      );
      await this.send(
        "customer.subscription.created",
        subscriptionObject({
          ...base,
          id: subscription.id,
          periodEnd: subscription.periodEnd,
        }),
      );
      await this.paidInvoice(
        session.userId,
        account,
        subscription,
        "subscription_create",
      );
    }
    return {
      ok: true,
      redirect: `${this.options.baseUrl}/${session.locale}/app/conta?pagamento=ok`,
    };
  }

  /** The next month of a subscription is paid. */
  async renew(userId: string): Promise<boolean> {
    const found = this.subscriptionOf(userId);
    if (!found) return false;
    const { account, subscription } = found;
    subscription.periodEnd = new Date(subscription.periodEnd.getTime() + 30 * DAY_MS);
    await this.paidInvoice(userId, account, subscription, "subscription_cycle");
    return true;
  }

  /** The card of the next month is declined. */
  async failPayment(userId: string): Promise<boolean> {
    const found = this.subscriptionOf(userId);
    if (!found) return false;
    const { account, subscription } = found;
    const open = { id: this.id("in") };
    subscription.open = open;
    await this.send(
      "invoice.payment_failed",
      invoiceObject({
        ...this.who(userId, account, subscription),
        id: open.id,
        subscriptionId: subscription.id,
        netMinor: subscription.netMinor,
        taxMinor: this.taxOf(subscription.netMinor),
        periodEnd: subscription.periodEnd,
        paid: false,
      }),
    );
    return true;
  }

  /** The customer updates the card and the failed invoice is paid (inside the grace). */
  async payOpenInvoice(userId: string): Promise<boolean> {
    const found = this.subscriptionOf(userId);
    const open = found?.subscription.open;
    if (!found || !open) return false;
    const { account, subscription } = found;
    const invoiceId = open.id;
    subscription.open = null;
    await this.paidInvoice(
      userId,
      account,
      subscription,
      "subscription_cycle",
      invoiceId,
    );
    return true;
  }

  /** The customer cancels in the portal: it ends with the period they paid. */
  async cancelAtPeriodEnd(userId: string, feedback: string): Promise<boolean> {
    const found = this.subscriptionOf(userId);
    if (!found) return false;
    const { account, subscription } = found;
    subscription.cancelAtPeriodEnd = true;
    await this.send(
      "customer.subscription.updated",
      subscriptionObject({
        ...this.who(userId, account, subscription),
        id: subscription.id,
        periodEnd: subscription.periodEnd,
        cancelAtPeriodEnd: true,
        cancellation: { reason: "cancellation_requested", feedback },
      }),
    );
    return true;
  }

  /** The founder refunds the account's latest payment (all of it, or `amountMinor`, VAT included). */
  async refund(userId: string, amountMinor?: number): Promise<boolean> {
    const payment = this.accounts.get(userId)?.payments.at(-1);
    if (!payment) return false;
    payment.refundedMinor = Math.min(
      payment.grossMinor,
      payment.refundedMinor + (amountMinor ?? payment.grossMinor - payment.refundedMinor),
    );
    await this.send(
      "charge.refunded",
      chargeObject({
        id: this.id("ch"),
        paymentIntent: payment.paymentIntent,
        amount: payment.grossMinor,
        refunded: payment.refundedMinor,
      }),
    );
    return true;
  }

  /** The bank disputes the account's latest payment, or the dispute is decided. */
  async dispute(userId: string, step: "open" | "won" | "lost"): Promise<boolean> {
    const payment = this.accounts.get(userId)?.payments.at(-1);
    if (!payment) return false;
    await this.send(
      step === "open" ? "charge.dispute.created" : "charge.dispute.closed",
      disputeObject({
        id: this.id("dp"),
        charge: this.id("ch"),
        paymentIntent: payment.paymentIntent,
        status: step === "open" ? "needs_response" : step,
      }),
    );
    return true;
  }

  /** Stripe delivers the last event again, with the same id (it does, on a slow answer). */
  async redeliverLast(): Promise<number | null> {
    if (!this.last) return null;
    return this.options.deliver(this.last.payload, this.last.signature);
  }

  // ---- internals ------------------------------------------------------------------------------

  private priceOf(offer: Offer, founder: boolean): number {
    return founder
      ? (this.options.catalog.founderPriceMinor(offer.id) ?? offer.priceMinor)
      : offer.priceMinor;
  }

  private taxOf(netMinor: number): number {
    return this.options.taxMode === "stripe_tax"
      ? Math.round(netMinor * MOCK_VAT_RATE)
      : 0;
  }

  private accountOf(session: MockSession): MockAccount {
    const existing = this.accounts.get(session.userId);
    if (existing) {
      existing.email = session.email;
      existing.locale = session.locale;
      return existing;
    }
    const created: MockAccount = {
      customerId: this.id("cus"),
      email: session.email,
      locale: session.locale,
      subscription: null,
      payments: [],
    };
    this.accounts.set(session.userId, created);
    return created;
  }

  private subscriptionOf(userId: string) {
    const account = this.accounts.get(userId);
    return account?.subscription
      ? { account, subscription: account.subscription }
      : undefined;
  }

  private who(userId: string, account: MockAccount, subscription: MockSubscription) {
    return {
      userId,
      customerId: account.customerId,
      offerId: subscription.offerId,
      plan: subscription.plan,
      founder: subscription.founder,
    };
  }

  private async paidInvoice(
    userId: string,
    account: MockAccount,
    subscription: MockSubscription,
    reason: "subscription_create" | "subscription_cycle",
    invoiceId: string = this.id("in"),
  ): Promise<void> {
    const taxMinor = this.taxOf(subscription.netMinor);
    const paymentIntent = this.id("pi");
    this.invoiceByPayment.set(paymentIntent, invoiceId);
    account.payments.push({
      paymentIntent,
      invoiceId,
      grossMinor: subscription.netMinor + taxMinor,
      refundedMinor: 0,
    });
    await this.send(
      "invoice.paid",
      invoiceObject({
        ...this.who(userId, account, subscription),
        id: invoiceId,
        subscriptionId: subscription.id,
        netMinor: subscription.netMinor,
        taxMinor,
        periodEnd: subscription.periodEnd,
        billingReason: reason,
      }),
    );
  }

  /** Build, sign and deliver one event; the webhook must accept it (anything but 2xx is a bug). */
  private async send(type: string, object: Record<string, unknown>): Promise<void> {
    const now = this.options.now();
    const payload = JSON.stringify(
      eventOf(type, object, { id: this.id("evt"), created: now }),
    );
    // The signature is stamped with the real time (the webhook rejects stale ones, SR-03); the
    // event itself carries the mock's clock, which a test may have moved.
    const signature = signPayload(payload, MOCK_WEBHOOK_SECRET);
    this.last = { payload, signature };
    const status = await this.options.deliver(payload, signature);
    if (status < 200 || status >= 300) {
      throw new Error(`the webhook answered ${status} to ${type}`);
    }
  }
}
