import { expect, test } from "@playwright/test";
import { pricing } from "../../src/config/site";
import { fill } from "../../src/lib/format";
import { COPY, LEGAL_DOCS, LOCALES, site } from "./helpers";

test.describe("SEO and metadata routes", () => {
  test("sitemap.xml lists every locale URL with hreflang alternates", async ({
    request,
  }) => {
    const response = await request.get("/sitemap.xml");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("xml");
    const xml = await response.text();
    for (const path of ["", "/pricing", ...LEGAL_DOCS.map((doc) => `/legal/${doc}`)]) {
      expect(xml).toContain(`<loc>http://localhost:3100/en${path}</loc>`);
      expect(xml).toContain(`<loc>http://localhost:3100/pt${path}</loc>`);
    }
    expect(xml).toContain('hreflang="pt-PT"');
    expect(xml).toContain('hreflang="x-default"');
    expect(xml).toContain('xmlns:xhtml="http://www.w3.org/1999/xhtml"');
  });

  test("home and pricing carry the final copy's <title> once, with the brand and no template leftovers", async ({
    page,
  }) => {
    for (const locale of LOCALES) {
      const dict = COPY[locale.code];
      await page.goto(`/${locale.code}`);
      await expect(page).toHaveTitle(fill(dict.meta.homeTitle, { name: site.name }));
      await page.goto(`/${locale.code}/pricing`);
      await expect(page).toHaveTitle(fill(dict.meta.pricingTitle, { name: site.name }));
      expect(await page.title()).not.toContain("{");
    }
  });

  test("robots.txt blocks /api and links the sitemap", async ({ request }) => {
    const response = await request.get("/robots.txt");
    expect(response.status()).toBe(200);
    const text = await response.text();
    expect(text).toContain("User-Agent: *");
    expect(text).toContain("Allow: /");
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain("Sitemap: http://localhost:3100/sitemap.xml");
  });

  test("an indexable deployment has no noindex signals", async ({ request, page }) => {
    const response = await request.get("/en");
    expect(response.headers()["x-robots-tag"]).toBeUndefined();
    await page.goto("/en");
    await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  });

  test("GET /api/health answers 200 {status, version, db}", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.status()).toBe(200);
    // S-01 added the database ping: the body is still free of configuration and secrets.
    expect(await response.json()).toEqual({
      status: "ok",
      version: expect.stringMatching(/^\d+\.\d+\.\d+/),
      db: "ok",
    });
    expect((await request.head("/api/health")).status()).toBe(200);
    expect((await request.post("/api/health")).status()).toBe(405);
  });

  test("serves an Open Graph image per locale and a favicon", async ({
    request,
    page,
  }) => {
    await page.goto("/pt");
    const og = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(og).toContain("/pt/opengraph-image");
    const image = await request.get(new URL(og ?? "", "http://localhost:3100").pathname);
    expect(image.status()).toBe(200);
    expect(image.headers()["content-type"]).toBe("image/png");
    expect((await image.body()).byteLength).toBeGreaterThan(5_000);
    await expect(page.locator('meta[property="og:locale"]')).toHaveAttribute(
      "content",
      "pt_PT",
    );

    const icon = await request.get("/icon.svg");
    expect(icon.status()).toBe(200);
    expect(icon.headers()["content-type"]).toContain("svg");
  });

  /**
   * D-006 (SE-30): `openGraph` set by pricing and the legal pages used to replace the layout's whole
   * object, so those pages were shared without a picture. Every page the sitemap offers to search
   * engines must carry exactly one Open Graph and one Twitter image, absolute, in its own locale,
   * and the image must render.
   */
  test("every page in the sitemap has an Open Graph and a Twitter image that render", async ({
    page,
    request,
  }) => {
    const xml = await (await request.get("/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1] ?? "");
    expect(urls.length).toBeGreaterThanOrEqual(2 * (2 + LEGAL_DOCS.length));
    const images = new Set<string>();
    for (const url of urls) {
      const locale = new URL(url).pathname.split("/")[1];
      await page.goto(url);
      const og = page.locator('meta[property="og:image"]');
      const twitter = page.locator('meta[name="twitter:image"]');
      await expect(og, `og:image on ${url}`).toHaveCount(1);
      await expect(twitter, `twitter:image on ${url}`).toHaveCount(1);
      const content = (await og.getAttribute("content")) ?? "";
      expect(content, `og:image on ${url}`).toMatch(
        new RegExp(`^http://localhost:3100/${locale}/opengraph-image\\?[0-9a-f]+$`),
      );
      expect(await twitter.getAttribute("content")).toBe(content);
      await expect(page.locator('meta[property="og:image:width"]')).toHaveAttribute(
        "content",
        "1200",
      );
      await expect(page.locator('meta[property="og:image:height"]')).toHaveAttribute(
        "content",
        "630",
      );
      await expect(page.locator('meta[property="og:image:alt"]')).toHaveCount(1);
      images.add(content);
    }
    for (const content of images) {
      const image = await request.get(content);
      expect(image.status(), content).toBe(200);
      expect(image.headers()["content-type"], content).toBe("image/png");
      expect((await image.body()).byteLength, content).toBeGreaterThan(5_000);
    }
  });

  test("home includes structured data (Organization, WebSite, SoftwareApplication, FAQPage)", async ({
    page,
  }) => {
    await page.goto("/en");
    const blocks = await page
      .locator('script[type="application/ld+json"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => JSON.parse(node.textContent ?? "null")),
      );
    const types = blocks.map((block) => block["@type"]).sort();
    expect(types).toEqual(["FAQPage", "Organization", "SoftwareApplication", "WebSite"]);
    const app = blocks.find((block) => block["@type"] === "SoftwareApplication");
    expect(app.offers.map((offer: { name: string }) => offer.name)).toEqual(
      pricing.plans.map((plan) => plan.name.en),
    );
    const faq = blocks.find((block) => block["@type"] === "FAQPage");
    expect(faq.mainEntity.length).toBeGreaterThanOrEqual(3);
  });

  test("security headers are sent", async ({ request }) => {
    const headers = (await request.get("/en")).headers();
    expect(headers["strict-transport-security"]).toContain("max-age=");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["permissions-policy"]).toContain("camera=()");
    const csp = headers["content-security-policy"] ?? "";
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("https://plausible.io");
    expect(headers["x-powered-by"]).toBeUndefined();
  });

  test("hydrates and navigates without console errors or CSP violations", async ({
    page,
  }) => {
    const problems: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error" || message.type() === "warning")
        problems.push(message.text());
    });
    page.on("pageerror", (error) => problems.push(error.message));
    await page.goto("/en");
    await page.getByRole("button", { name: "Reject analytics" }).click();
    await page
      .getByRole("navigation", { name: "Main navigation" })
      .getByRole("link", { name: "Pricing" })
      .click();
    await expect(page).toHaveURL(/\/en\/pricing$/);
    await page
      .getByRole("contentinfo")
      .getByRole("link", { name: "Privacy Policy" })
      .click();
    await expect(page).toHaveURL(/\/en\/legal\/privacy$/);
    await page.waitForTimeout(500);
    expect(problems).toEqual([]);
  });
});
