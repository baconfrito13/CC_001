import { describe, expect, it } from "vitest";
import { type PricingPlan, pricing } from "@/config/site";
import { buildCatalog, catalog, priceIdFor } from "@/lib/billing/catalog";

describe("the catalog is the price table of docs/02-business.md section 5", () => {
  it("US-12: three Passes of 20, 60 and 150 sheets, one-time, EUR without VAT", () => {
    const passes = catalog.offers.filter((offer) => offer.kind === "pass");
    expect(passes.map((p) => [p.id, p.sheets, p.priceMinor, p.currency])).toEqual([
      ["pass-20", 20, 5_900, "EUR"],
      ["pass-60", 60, 12_900, "EUR"],
      ["pass-150", 150, 24_900, "EUR"],
    ]);
    const pass60 = catalog.get("pass-60");
    expect(pass60).toMatchObject({ kind: "pass", passSize: 60 });
  });

  it("US-08: three monthly plans with their monthly sheets", () => {
    const plans = catalog.offers.filter((offer) => offer.kind === "subscription");
    expect(plans.map((p) => [p.id, p.sheets, p.priceMinor])).toEqual([
      ["independente", 15, 4_900],
      ["empresa", 50, 9_900],
      ["gabinete", 120, 19_900],
    ]);
    expect(catalog.get("empresa")).toMatchObject({
      kind: "subscription",
      plan: "empresa",
    });
  });

  it("US-08.1: only the Company plan has a founder price, 79 EUR", () => {
    expect(catalog.founderPriceMinor("empresa")).toBe(7_900);
    expect(catalog.founderPriceMinor("independente")).toBeUndefined();
    expect(catalog.founderPriceMinor("pass-60")).toBeUndefined();
  });

  it("an unknown offer is not in the catalog", () => {
    expect(catalog.get("pass-61")).toBeUndefined();
    expect(catalog.get("__proto__")).toBeUndefined();
  });

  it("refuses a table that sells a monthly plan this code does not know, or a founder price above the list price", () => {
    const plans = structuredClone(pricing.plans);
    const odd = { ...plans[3], id: "gabinete-plus" } as PricingPlan;
    expect(() => buildCatalog([...plans, odd], pricing.founder)).toThrow(/gabinete-plus/);
    expect(() => buildCatalog(plans, { planId: "empresa", price: 120 })).toThrow(
      /founder/,
    );
    expect(() => buildCatalog(plans, { planId: "pass-60", price: 79 })).toThrow(
      /founder/,
    );
  });
});

describe("Stripe price ids come from the environment, one per offer", () => {
  const env = {
    STRIPE_PRICE_PASS_20: "price_p20",
    STRIPE_PRICE_PASS_60: "price_p60",
    STRIPE_PRICE_PASS_150: "price_p150",
    STRIPE_PRICE_SUB_INDEPENDENTE: "price_ind",
    STRIPE_PRICE_SUB_EMPRESA: "price_emp",
    STRIPE_PRICE_SUB_EMPRESA_FUNDADOR: "price_emp_f",
    STRIPE_PRICE_SUB_GABINETE: "price_gab",
  } as const;
  const get = (id: string) => {
    const offer = catalog.get(id);
    if (!offer) throw new Error(`no offer ${id}`);
    return offer;
  };

  it("maps every offer, and the founder variant of Company", () => {
    expect(priceIdFor(env, get("pass-20"), false)).toBe("price_p20");
    expect(priceIdFor(env, get("pass-60"), false)).toBe("price_p60");
    expect(priceIdFor(env, get("pass-150"), false)).toBe("price_p150");
    expect(priceIdFor(env, get("independente"), false)).toBe("price_ind");
    expect(priceIdFor(env, get("empresa"), false)).toBe("price_emp");
    expect(priceIdFor(env, get("empresa"), true)).toBe("price_emp_f");
    expect(priceIdFor(env, get("gabinete"), false)).toBe("price_gab");
  });

  it("the founder price exists only for Company: other offers ignore the flag", () => {
    expect(priceIdFor(env, get("gabinete"), true)).toBe("price_gab");
    expect(priceIdFor(env, get("pass-60"), true)).toBe("price_p60");
  });

  it("is undefined when the variable is not set", () => {
    expect(priceIdFor({}, get("pass-60"), false)).toBeUndefined();
  });
});
