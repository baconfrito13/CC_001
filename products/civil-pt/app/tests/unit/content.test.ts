import { describe, expect, it } from "vitest";
import { config, supportedLocales } from "@/config/site";
import { dictionaries } from "@/content";
import { en } from "@/content/en";
import { pt } from "@/content/pt";
import { fill, formatPrice } from "@/lib/format";
import { getPublishedLegalDocs, readLegalSource } from "@/lib/legal";

/** Flatten a dictionary to `path -> string` so locales can be compared key by key. */
function flatten(
  value: unknown,
  prefix = "",
  out: Record<string, string> = {},
): Record<string, string> {
  if (typeof value === "string") {
    out[prefix] = value;
  } else if (Array.isArray(value)) {
    value.forEach((item, index) => {
      flatten(item, `${prefix}[${index}]`, out);
    });
  } else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value))
      flatten(item, prefix ? `${prefix}.${key}` : key, out);
  } else {
    throw new Error(`Unexpected value at ${prefix}`);
  }
  return out;
}

describe("dictionaries", () => {
  it("exist for every supported locale", () => {
    expect(Object.keys(dictionaries).sort()).toEqual([...supportedLocales].sort());
  });

  it("have exactly the same keys in English and Portuguese", () => {
    expect(Object.keys(flatten(pt)).sort()).toEqual(Object.keys(flatten(en)).sort());
  });

  it("never contain empty strings", () => {
    for (const dictionary of [en, pt]) {
      for (const [key, value] of Object.entries(flatten(dictionary))) {
        expect(value.trim(), key).not.toBe("");
      }
    }
  });

  it("use the same {placeholders} in both locales", () => {
    const tokens = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    const flatEn = flatten(en);
    const flatPt = flatten(pt);
    for (const key of Object.keys(flatEn)) {
      expect(tokens(flatPt[key] ?? ""), key).toEqual(tokens(flatEn[key] ?? ""));
    }
  });

  it("only use known placeholders", () => {
    const known = new Set([
      "name",
      "company",
      "year",
      "date",
      "plan",
      "price",
      "language",
      "email",
      "timestamp",
      "reference",
      "message",
      "policyUrl",
      "supportEmail",
    ]);
    for (const dictionary of [en, pt]) {
      for (const [key, value] of Object.entries(flatten(dictionary))) {
        for (const match of value.matchAll(/\{(\w+)\}/g))
          expect(known.has(match[1] ?? ""), `${key}: {${match[1]}}`).toBe(true);
      }
    }
  });

  it("keeps Portuguese copy European (no Brazilian forms)", () => {
    const text = Object.values(flatten(pt)).join("\n").toLowerCase();
    for (const brazilian of [
      "usuário",
      "você",
      "arquivo",
      "baixar",
      "equipe",
      "tela ",
      "salvar",
    ]) {
      expect(text, brazilian).not.toContain(brazilian);
    }
  });

  it("keeps the Portuguese name of the complaints book in every locale, with an English hint", () => {
    expect(pt.footer.complaintsBook).toBe("Livro de Reclamações");
    expect(en.footer.complaintsBook).toBe("Livro de Reclamações");
    expect(en.footer.complaintsBookHint).toMatch(/complaints book/i);
  });

  it("never links to the discontinued EU ODR platform (closed 20 July 2025)", () => {
    const odr = /ec\.europa\.eu\/consumers\/odr|webgate\.ec\.europa\.eu|\/odr\b/i;
    for (const dictionary of [en, pt]) {
      for (const [key, value] of Object.entries(flatten(dictionary)))
        expect(value, key).not.toMatch(odr);
    }
    for (const locale of supportedLocales) {
      for (const doc of getPublishedLegalDocs()) {
        expect(readLegalSource(locale, doc), `${locale}/${doc}`).not.toMatch(odr);
      }
    }
    expect(JSON.stringify(config)).not.toMatch(odr);
  });

  it("keeps the search titles within 60 characters and the descriptions within 160 (final copy, brand filled in)", () => {
    for (const locale of supportedLocales) {
      const { meta } = dictionaries[locale];
      const name = config.site.name;
      for (const title of [meta.homeTitle, meta.pricingTitle]) {
        expect(fill(title, { name }).length, `${locale}: ${title}`).toBeLessThanOrEqual(
          60,
        );
      }
      for (const text of [meta.description, meta.pricingDescription]) {
        expect(fill(text, { name }).length, `${locale}: ${text}`).toBeLessThanOrEqual(
          160,
        );
      }
    }
  });

  it("writes the whole <title> in the copy: one brand mention, never a template double", () => {
    for (const locale of supportedLocales) {
      const { meta } = dictionaries[locale];
      for (const title of [meta.homeTitle, meta.pricingTitle]) {
        expect(title.match(/\{name\}/g) ?? [], `${locale}: ${title}`).toHaveLength(1);
      }
    }
  });

  it("makes none of the claims the claims register forbids (marketing/copy/messaging.md section 6)", () => {
    const forbidden = [
      /\d+\s?%/, // accuracy percentages
      /certificad|certified/i,
      /\bCCP\b|erros e omissões|errors and omissions/i,
      /dados só na UE|data only in the EU/i,
    ];
    const ai = /\bIA\b|\bAI\b|inteligência artificial|artificial intelligence/i;
    const negation = /\b(não|nenhum|sem)\b|\b(not|no|without)\b/i;
    for (const locale of supportedLocales) {
      for (const [key, value] of Object.entries(flatten(dictionaries[locale]))) {
        if (key.startsWith("withdrawal.") || key.startsWith("legal.")) continue;
        if (key.endsWith(".question")) continue; // a question may name AI; its answer must deny it
        for (const pattern of forbidden)
          expect(value, `${locale} ${key}`).not.toMatch(pattern);
        // This version has no AI: the copy may only say so, never claim it.
        if (ai.test(value)) expect(value, `${locale} ${key}`).toMatch(negation);
      }
    }
  });

  it("covers every locale for every plan", () => {
    for (const plan of config.pricing.plans) {
      for (const locale of supportedLocales) {
        expect(plan.name[locale]).toBeTruthy();
        expect(plan.features[locale].length).toBeGreaterThan(0);
      }
    }
  });
});

describe("format helpers", () => {
  it("fills known placeholders and leaves unknown ones", () => {
    expect(fill("Hello {name}, {unknown}", { name: "Ana" })).toBe("Hello Ana, {unknown}");
    expect(fill("© {year}", { year: 2026 })).toBe("© 2026");
  });

  it("formats prices per locale", () => {
    expect(formatPrice(12, "EUR", "en-GB")).toBe("€12");
    expect(formatPrice(9.9, "EUR", "en-GB")).toBe("€9.90");
    expect(formatPrice(12, "EUR", "pt-PT").replace(/\s/g, " ")).toBe("12 €");
  });
});
