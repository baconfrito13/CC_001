import type Stripe from "stripe";
import type { Locale } from "@/config/site";
import type { Env } from "@/lib/env";
import { localeMeta } from "@/lib/i18n";
import { priceIdFor } from "./catalog";
import type { BillingProvider, CheckoutRequest } from "./provider";
import { checkoutMetadata } from "./stripe-events";

/**
 * The real Stripe (test or live keys, whichever STRIPE_SECRET_KEY is): Checkout for Passes and
 * subscriptions, the Customer Portal, and the two calls the webhook sometimes needs. Nothing
 * here decides what a payment grants: that is the webhook's job, after Stripe has the money.
 *
 * The parameters are typed against the installed SDK (`Stripe.Checkout.SessionCreateParams`),
 * so a field Stripe renamed fails `npm run typecheck`, not a customer's checkout.
 */

export type StripeApi = Pick<
  Stripe,
  "checkout" | "billingPortal" | "subscriptions" | "invoicePayments"
>;

type PriceEnv = Pick<
  Env,
  | "STRIPE_PRICE_PASS_20"
  | "STRIPE_PRICE_PASS_60"
  | "STRIPE_PRICE_PASS_150"
  | "STRIPE_PRICE_SUB_INDEPENDENTE"
  | "STRIPE_PRICE_SUB_EMPRESA"
  | "STRIPE_PRICE_SUB_EMPRESA_FUNDADOR"
  | "STRIPE_PRICE_SUB_GABINETE"
  | "TAX_MODE"
>;

export function createStripeProvider(deps: {
  stripe: StripeApi;
  env: PriceEnv;
  /** `https://host` of this site: where Stripe sends the customer back. */
  baseUrl: string;
}): BillingProvider {
  const { stripe, env, baseUrl } = deps;

  return {
    name: "stripe",

    async createCheckout(request: CheckoutRequest) {
      const { offer, locale, userId } = request;
      const price = priceIdFor(env, offer, request.founderPrice);
      if (!price) throw new Error(`no Stripe price configured for ${offer.id}`);
      // What the webhook reads back (stripe-schemas.ts `checkoutMetadataSchema`): the account,
      // the offer, and for a subscription its plan and whether the launch price was charged.
      const tagged = checkoutMetadata({
        userId,
        offerId: offer.id,
        ...(offer.kind === "subscription"
          ? { plan: offer.plan, founder: request.founderPrice }
          : {}),
      });

      const params: Stripe.Checkout.SessionCreateParams = {
        mode: offer.kind === "pass" ? "payment" : "subscription",
        line_items: [{ price, quantity: 1 }],
        client_reference_id: userId,
        locale: localeMeta[locale].stripe as Stripe.Checkout.SessionCreateParams.Locale,
        success_url: `${baseUrl}/${locale}/app/conta?pagamento=ok`,
        cancel_url: `${baseUrl}/${locale}/pricing?pagamento=cancelado`,
        // Companies buy: their VAT number goes on the invoice (F1 and F2 alike).
        billing_address_collection: "required",
        tax_id_collection: { enabled: true },
        automatic_tax: { enabled: env.TAX_MODE === "stripe_tax" },
        metadata: tagged,
        ...(request.customerId
          ? {
              customer: request.customerId,
              customer_update: { name: "auto", address: "auto" },
            }
          : { customer_email: request.email }),
        ...(offer.kind === "pass"
          ? {
              ...(request.customerId ? {} : { customer_creation: "always" as const }),
              invoice_creation: { enabled: true, invoice_data: { metadata: tagged } },
              payment_intent_data: { metadata: tagged },
            }
          : { subscription_data: { metadata: tagged } }),
      };
      const session = await stripe.checkout.sessions.create(params);
      if (!session.url)
        throw new Error("Stripe returned a checkout session without a URL");
      return { url: session.url };
    },

    async createPortal({ customerId, locale }: { customerId: string; locale: Locale }) {
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        locale: localeMeta[locale]
          .stripe as Stripe.BillingPortal.SessionCreateParams.Locale,
        return_url: `${baseUrl}/${locale}/app/conta`,
      });
      return { url: session.url };
    },

    async cancelSubscription(subscriptionId: string) {
      await stripe.subscriptions.cancel(subscriptionId);
    },

    async invoiceOfPayment(paymentIntent: string) {
      const payments = await stripe.invoicePayments.list({
        payment: { type: "payment_intent", payment_intent: paymentIntent },
        limit: 1,
      });
      const invoice = payments.data[0]?.invoice;
      if (!invoice) return null;
      return typeof invoice === "string" ? invoice : invoice.id;
    },
  };
}
