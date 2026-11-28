import type Stripe from "stripe";
import { describe, expect, it, vi } from "vitest";
import { catalog } from "@/lib/billing/catalog";
import { createStripeProvider, type StripeApi } from "@/lib/billing/stripe-provider";
import { checkoutMetadataSchema } from "@/lib/billing/stripe-schemas";

const env = {
  STRIPE_PRICE_PASS_20: "price_p20",
  STRIPE_PRICE_PASS_60: "price_p60",
  STRIPE_PRICE_PASS_150: "price_p150",
  STRIPE_PRICE_SUB_INDEPENDENTE: "price_ind",
  STRIPE_PRICE_SUB_EMPRESA: "price_emp",
  STRIPE_PRICE_SUB_EMPRESA_FUNDADOR: "price_emp_f",
  STRIPE_PRICE_SUB_GABINETE: "price_gab",
  TAX_MODE: "exempt" as "exempt" | "stripe_tax",
};

function fake() {
  const create = vi.fn(async (_params: Stripe.Checkout.SessionCreateParams) => ({
    url: "https://checkout.stripe.com/c/pay/cs_test_1",
  }));
  const portal = vi.fn(async () => ({ url: "https://billing.stripe.com/p/session/x" }));
  const cancel = vi.fn(async () => ({}));
  const list = vi.fn(async () => ({ data: [{ invoice: "in_77" }] }));
  // reason: a structural fake of the four resources the provider uses; the type above checks the
  // parameters it is called with against the installed SDK.
  const stripe = {
    checkout: { sessions: { create } },
    billingPortal: { sessions: { create: portal } },
    subscriptions: { cancel },
    invoicePayments: { list },
  } as unknown as StripeApi;
  return { stripe, create, portal, cancel, list };
}

const offer = (id: string) => {
  const found = catalog.get(id);
  if (!found) throw new Error(id);
  return found;
};
const request = (id: string, extra: Record<string, unknown> = {}) => ({
  userId: "user-1",
  email: "ana@empresa.pt",
  locale: "pt" as const,
  offer: offer(id),
  founderPrice: false,
  customerId: null as string | null,
  ...extra,
});

describe("the Stripe provider: checkout", () => {
  it("US-12.1: a Pass is a one-time payment with the account, the offer and an invoice", async () => {
    const { stripe, create } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    const result = await provider.createCheckout(request("pass-60"));
    expect(result.url).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
    const params = create.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      mode: "payment",
      line_items: [{ price: "price_p60", quantity: 1 }],
      client_reference_id: "user-1",
      customer_email: "ana@empresa.pt",
      customer_creation: "always",
      locale: "pt",
      success_url: "https://rastoplan.test/pt/app/conta?pagamento=ok",
      cancel_url: "https://rastoplan.test/pt/pricing?pagamento=cancelado",
      tax_id_collection: { enabled: true },
      billing_address_collection: "required",
      automatic_tax: { enabled: false },
      invoice_creation: { enabled: true },
    });
    // what the webhook reads back is exactly what we wrote
    expect(checkoutMetadataSchema.parse(params?.metadata)).toEqual({
      userId: "user-1",
      offer: "pass-60",
    });
    expect(params?.payment_intent_data?.metadata).toEqual(params?.metadata);
  });

  it("US-08.1: Company at the launch price uses the founder Stripe price and says so in the metadata", async () => {
    const { stripe, create } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    await provider.createCheckout(request("empresa", { founderPrice: true }));
    const params = create.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      mode: "subscription",
      line_items: [{ price: "price_emp_f", quantity: 1 }],
    });
    expect(checkoutMetadataSchema.parse(params?.metadata)).toEqual({
      userId: "user-1",
      offer: "empresa",
      plan: "empresa",
      founder: "1",
    });
    // the subscription carries the same metadata: invoices and renewals read it from there
    expect(params?.subscription_data?.metadata).toEqual(params?.metadata);
    expect(params).not.toHaveProperty("customer_creation");
    expect(params).not.toHaveProperty("invoice_creation");
  });

  it("US-08.2: without the launch price it is the list price, flagged 0", async () => {
    const { stripe, create } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    await provider.createCheckout(request("empresa"));
    const params = create.mock.calls[0]?.[0];
    expect(params?.line_items).toEqual([{ price: "price_emp", quantity: 1 }]);
    expect(params?.metadata?.founder).toBe("0");
  });

  it("a returning customer is reused, not created again", async () => {
    const { stripe, create } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    await provider.createCheckout(request("pass-20", { customerId: "cus_1" }));
    const params = create.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      customer: "cus_1",
      customer_update: { name: "auto", address: "auto" },
    });
    expect(params).not.toHaveProperty("customer_email");
    expect(params).not.toHaveProperty("customer_creation");
  });

  it("F2: Stripe Tax computes the VAT only when the founder switched it on", async () => {
    const { stripe, create } = fake();
    const provider = createStripeProvider({
      stripe,
      env: { ...env, TAX_MODE: "stripe_tax" },
      baseUrl: "https://rastoplan.test",
    });
    await provider.createCheckout(request("independente", { locale: "en" }));
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      automatic_tax: { enabled: true },
      locale: "en",
      success_url: "https://rastoplan.test/en/app/conta?pagamento=ok",
    });
  });

  it("fails loudly when an offer has no Stripe price configured", async () => {
    const { stripe } = fake();
    const provider = createStripeProvider({
      stripe,
      env: { ...env, STRIPE_PRICE_PASS_150: undefined } as never,
      baseUrl: "https://rastoplan.test",
    });
    await expect(provider.createCheckout(request("pass-150"))).rejects.toThrow(
      /pass-150/,
    );
  });

  it("fails when Stripe answers without a URL", async () => {
    const { stripe, create } = fake();
    create.mockResolvedValueOnce({ url: null as never });
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    await expect(provider.createCheckout(request("pass-20"))).rejects.toThrow(
      /without a URL/,
    );
  });
});

describe("the Stripe provider: portal, cancellation and invoices", () => {
  it("US-08.13: the portal brings the customer back to the account page", async () => {
    const { stripe, portal } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    expect(await provider.createPortal({ customerId: "cus_1", locale: "pt" })).toEqual({
      url: "https://billing.stripe.com/p/session/x",
    });
    expect(portal).toHaveBeenCalledWith({
      customer: "cus_1",
      locale: "pt",
      return_url: "https://rastoplan.test/pt/app/conta",
    });
  });

  it("US-08.10: ends a subscription by its id", async () => {
    const { stripe, cancel } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    await provider.cancelSubscription("sub_1");
    expect(cancel).toHaveBeenCalledWith("sub_1");
  });

  it("finds the invoice that a payment intent paid, or none", async () => {
    const { stripe, list } = fake();
    const provider = createStripeProvider({
      stripe,
      env,
      baseUrl: "https://rastoplan.test",
    });
    expect(await provider.invoiceOfPayment("pi_1")).toBe("in_77");
    expect(list).toHaveBeenCalledWith({
      payment: { type: "payment_intent", payment_intent: "pi_1" },
      limit: 1,
    });
    list.mockResolvedValueOnce({ data: [] as never });
    expect(await provider.invoiceOfPayment("pi_2")).toBeNull();
    list.mockResolvedValueOnce({ data: [{ invoice: { id: "in_88" } }] as never });
    expect(await provider.invoiceOfPayment("pi_3")).toBe("in_88");
  });
});
