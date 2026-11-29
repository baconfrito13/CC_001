import { readFileSync } from "node:fs";
import path from "node:path";
import type { ResolvedMetadata } from "next";
import { describe, expect, it } from "vitest";
import { generateMetadata as legalMetadata } from "@/app/[locale]/legal/[doc]/page";
import { generateMetadata as pricingMetadata } from "@/app/[locale]/pricing/page";
import robots, { robotsFor } from "@/app/robots";
import sitemap from "@/app/sitemap";
import { config, defaultLocale, locales, site } from "@/config/site";
import { readBrandColors } from "@/lib/brand";
import { localeMeta } from "@/lib/i18n";
import {
  faqJsonLd,
  organizationJsonLd,
  serializeJsonLd,
  softwareApplicationJsonLd,
  websiteJsonLd,
} from "@/lib/jsonld";
import { getPublishedLegalDocs } from "@/lib/legal";
import { buildAlternates, buildSocialMetadata } from "@/lib/seo";

describe("sitemap", () => {
  const entries = sitemap();

  it("lists every page in every locale", () => {
    const expectedPaths = [
      "",
      "/pricing",
      ...getPublishedLegalDocs().map((doc) => `/legal/${doc}`),
    ];
    expect(entries).toHaveLength(expectedPaths.length * locales.length);
    for (const path of expectedPaths) {
      for (const locale of locales) {
        expect(entries.map((e) => e.url)).toContain(`${site.url}/${locale}${path}`);
      }
    }
  });

  it("adds hreflang alternates (pt-PT) and x-default to every entry", () => {
    for (const entry of entries) {
      const languages = entry.alternates?.languages as Record<string, string>;
      expect(Object.keys(languages).sort()).toEqual(["en", "pt-PT", "x-default"]);
      expect(languages["x-default"]).toBe(languages[localeMeta[defaultLocale].hreflang]);
      expect(languages["pt-PT"]).toContain("/pt");
    }
  });

  it("includes the withdrawal page only when selling to consumers", () => {
    expect(entries.some((e) => e.url.endsWith("/legal/withdrawal"))).toBe(
      config.legal.sellsToConsumers,
    );
  });
});

describe("robots", () => {
  it("production: allows the site, blocks /api and points to the sitemap", () => {
    expect(robotsFor(true)).toEqual({
      rules: { userAgent: "*", allow: "/", disallow: "/api/" },
      sitemap: `${site.url}/sitemap.xml`,
    });
  });

  it("previews and local builds: disallows everything and advertises no sitemap", () => {
    expect(robotsFor(false)).toEqual({ rules: { userAgent: "*", disallow: "/" } });
  });

  it("is not indexable by default (no Vercel production, no explicit opt-in)", () => {
    if (!process.env.VERCEL_ENV && !process.env.NEXT_PUBLIC_INDEXABLE) {
      expect(robots()).toEqual(robotsFor(false));
    }
  });
});

describe("alternates", () => {
  it("builds canonical and hreflang links for a page", () => {
    const alternates = buildAlternates("pt", "/pricing");
    expect(alternates.canonical).toBe(`${site.url}/pt/pricing`);
    expect(alternates.languages).toEqual({
      en: `${site.url}/en/pricing`,
      "pt-PT": `${site.url}/pt/pricing`,
      "x-default": `${site.url}/${defaultLocale}/pricing`,
    });
  });
});

describe("JSON-LD", () => {
  it("describes the organization and website", () => {
    const org = organizationJsonLd(config);
    expect(org).toMatchObject({
      "@type": "Organization",
      legalName: config.company.legalName,
      url: site.url,
    });
    expect(websiteJsonLd(config, "pt", "descrição")).toMatchObject({
      "@type": "WebSite",
      inLanguage: "pt-PT",
    });
  });

  it("derives SoftwareApplication offers from the pricing plans", () => {
    const app = softwareApplicationJsonLd(config, "en", "desc") as {
      offers: Record<string, any>[];
    };
    expect(app).toMatchObject({
      "@type": "SoftwareApplication",
      applicationCategory: "BusinessApplication",
    });
    expect(app.offers).toHaveLength(config.pricing.plans.length);
    const monthly = config.pricing.plans.find((plan) => plan.interval === "month");
    const monthlyOffer = app.offers.find((offer) => offer.name === monthly?.name.en);
    expect(monthlyOffer).toMatchObject({
      price: monthly?.price.toFixed(2),
      priceCurrency: monthly?.currency,
    });
    expect(monthlyOffer?.priceSpecification.referenceQuantity.unitCode).toBe("MON");
    const oneTime = config.pricing.plans.find((plan) => plan.interval === "one_time");
    const oneTimeOffer = app.offers.find((offer) => offer.name === oneTime?.name.en);
    expect(oneTimeOffer?.price).toBe(oneTime?.price.toFixed(2));
    expect(oneTimeOffer).not.toHaveProperty("priceSpecification");
  });

  it("omits offers when pricing is disabled", () => {
    const app = softwareApplicationJsonLd(
      { ...config, features: { ...config.features, pricing: false } },
      "en",
      "d",
    );
    expect(app).not.toHaveProperty("offers");
  });

  it("builds FAQPage markup", () => {
    expect(faqJsonLd([{ question: "Q?", answer: "A." }])).toEqual({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Q?",
          acceptedAnswer: { "@type": "Answer", text: "A." },
        },
      ],
    });
  });

  it("escapes < so structured data can never close the script tag", () => {
    const out = serializeJsonLd({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("<");
    expect(JSON.parse(out)).toEqual({ name: "</script><script>alert(1)</script>" });
  });
});

describe("brand colors", () => {
  it("reads light colors and the dark background from tokens.css", () => {
    const tokens = JSON.parse(
      readFileSync(
        path.resolve(import.meta.dirname, "../../../brand/tokens.json"),
        "utf8",
      ),
    );
    expect(readBrandColors()).toMatchObject({
      brand: tokens.color.light.brand,
      brandForeground: tokens.color.light["brand-foreground"],
      darkBackground: tokens.color.dark.background,
    });
  });

  it("fails loudly when a token is missing", () => {
    expect(() => readBrandColors(":root { --brand: #fff; }")).toThrow(
      /--brand-foreground/,
    );
  });
});

/**
 * D-006 (SE-30): a page below `[locale]` that sets `openGraph` or `twitter` replaces the whole
 * object of its parent, so pricing and the legal pages were shared without a picture. The image the
 * layout resolved (from `[locale]/opengraph-image.tsx`) has to be carried over by each page.
 */
describe("social metadata keeps the image of the layout", () => {
  const image = {
    url: `${site.url}/pt/opengraph-image?0123456789abcdef`,
    type: "image/png",
    width: 1200,
    height: 630,
    alt: "alt",
  };
  const parent = {
    openGraph: { images: [image] },
    twitter: { images: [image] },
  } as unknown as ResolvedMetadata;

  it("carries the parent's images into openGraph and twitter", () => {
    const social = buildSocialMetadata("pt", "/pricing", "T", "D", parent);
    expect(social.openGraph).toMatchObject({
      url: `${site.url}/pt/pricing`,
      images: [image],
    });
    expect(social.twitter).toMatchObject({
      card: "summary_large_image",
      images: [image],
    });
  });

  it("adds no images key when the parent has none (the home page, where the file lives)", () => {
    const social = buildSocialMetadata("pt", "", "T", "D");
    expect(social.openGraph).not.toHaveProperty("images");
    expect(social.twitter).not.toHaveProperty("images");
  });

  it("is used by the pricing page and by every published legal page, in both locales", async () => {
    for (const locale of locales) {
      const params = Promise.resolve({ locale });
      const pricing = await pricingMetadata({ params }, Promise.resolve(parent));
      expect(pricing.openGraph).toMatchObject({ images: [image] });
      expect(pricing.twitter).toMatchObject({ images: [image] });
      for (const doc of getPublishedLegalDocs()) {
        const meta = await legalMetadata(
          { params: Promise.resolve({ locale, doc }) },
          Promise.resolve(parent),
        );
        expect(meta.openGraph, `${locale}/legal/${doc}`).toMatchObject({
          images: [image],
        });
        expect(meta.twitter, `${locale}/legal/${doc}`).toMatchObject({ images: [image] });
      }
    }
  });
});
