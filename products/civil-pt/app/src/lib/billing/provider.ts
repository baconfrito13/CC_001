import type { Locale } from "@/config/site";
import type { Offer } from "./catalog";

/**
 * What the billing needs from a payment provider. `stripe` talks to Stripe (test or live keys);
 * `mock` is a small Stripe in memory for development and the e2e suite (mock-stripe.ts), which
 * sends the same signed webhooks. Everything that happens after a payment goes through the
 * webhook, never through these calls: a checkout that was created proves nothing was paid.
 */

export interface CheckoutRequest {
  userId: string;
  email: string;
  locale: Locale;
  offer: Offer;
  /** Charge the launch price of the offer (Company, first subscribers). */
  founderPrice: boolean;
  /** The Stripe customer of the account when there is one, so a repeat buyer stays one customer. */
  customerId: string | null;
}

export interface BillingProvider {
  readonly name: "mock" | "stripe";
  /** A hosted payment page for the offer. The caller sends the browser to `url`. */
  createCheckout(request: CheckoutRequest): Promise<{ url: string }>;
  /** The customer portal: update the card, see invoices, cancel (US-08 criterion 13). */
  createPortal(request: { customerId: string; locale: Locale }): Promise<{ url: string }>;
  /** End a subscription now (its grace ended). The provider then sends `customer.subscription.deleted`. */
  cancelSubscription(subscriptionId: string): Promise<void>;
  /** The invoice a payment intent paid, or null (a Pass has none): refunds name the charge only. */
  invoiceOfPayment(paymentIntent: string): Promise<string | null>;
}
