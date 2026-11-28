import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { config, defaultLocale, supportedLocales } from "@/config/site";
import {
  getPublishedLegalDocs,
  LEGAL_CONTENT_DIR,
  readLegalSource,
  renderLegalDoc,
  renderLegalMarkdown,
} from "@/lib/legal";
import {
  applyPlaceholders,
  buildPlaceholderMap,
  PLACEHOLDER_KEYS,
  UnreplacedPlaceholderError,
} from "@/lib/placeholders";

const EXPECTED_KEYS = [
  "site.name",
  "site.url",
  "site.domain",
  "company.legalName",
  "company.taxId",
  "company.vatId",
  "company.registration",
  "company.address",
  "company.country",
  "contact.email",
  "contact.supportEmail",
  "contact.privacyEmail",
  "legal.effectiveDate",
  "legal.lastUpdated",
  "legal.governingLaw",
  "legal.jurisdiction",
  "legal.ralEntityName",
  "legal.ralEntityUrl",
  "legal.complaintsBookUrl",
  "legal.supervisoryAuthority",
  "legal.supervisoryAuthorityUrl",
];

describe("placeholder map", () => {
  it("exposes exactly the documented flattened keys", () => {
    expect([...PLACEHOLDER_KEYS]).toEqual(EXPECTED_KEYS);
    expect(Object.keys(buildPlaceholderMap(config)).sort()).toEqual(
      [...EXPECTED_KEYS].sort(),
    );
  });

  it("flattens config values and never produces an empty value", () => {
    const map = buildPlaceholderMap(config);
    expect(map["site.name"]).toBe(config.site.name);
    expect(map["company.legalName"]).toBe(config.company.legalName);
    expect(map["contact.privacyEmail"]).toBe(config.contact.privacyEmail);
    expect(map["legal.complaintsBookUrl"]).toBe("https://www.livroreclamacoes.pt");
    for (const value of Object.values(map)) expect(value.trim()).not.toBe("");
  });

  it("keeps ISO dates and default-locale text without a locale", () => {
    const map = buildPlaceholderMap(config);
    expect(map["legal.effectiveDate"]).toBe(config.legal.effectiveDate);
    expect(map["legal.governingLaw"]).toBe(config.legal.governingLaw[defaultLocale]);
  });

  it("localizes dates and localized values for a locale", () => {
    const pt = buildPlaceholderMap(
      { ...config, legal: { ...config.legal, effectiveDate: "2026-03-05" } },
      "pt",
    );
    expect(pt["legal.effectiveDate"]).toBe("5 de março de 2026");
    expect(pt["legal.governingLaw"]).toBe(config.legal.governingLaw.pt);
    const en = buildPlaceholderMap(
      { ...config, legal: { ...config.legal, effectiveDate: "2026-03-05" } },
      "en",
    );
    expect(en["legal.effectiveDate"]).toBe("5 March 2026");
  });
});

describe("applyPlaceholders", () => {
  const values = { "site.name": "Acme", "company.legalName": "Acme, Lda." };

  it("replaces every occurrence, tolerating inner whitespace", () => {
    expect(
      applyPlaceholders(
        "{{site.name}} by {{ company.legalName }} - {{site.name}}",
        values,
      ),
    ).toBe("Acme by Acme, Lda. - Acme");
  });

  it("throws, listing the key, when a placeholder is unknown", () => {
    expect(() => applyPlaceholders("Hello {{site.nme}}", values)).toThrow(
      UnreplacedPlaceholderError,
    );
    expect(() => applyPlaceholders("Hello {{site.nme}}", values)).toThrow(/site\.nme/);
  });

  it("throws on malformed or half-open placeholders left in the text", () => {
    expect(() => applyPlaceholders("Hello {{site.name", values)).toThrow(
      UnreplacedPlaceholderError,
    );
    expect(() => applyPlaceholders("Hello site.name}}", values)).toThrow(
      UnreplacedPlaceholderError,
    );
    expect(() => applyPlaceholders("Hello {{ }}", values)).toThrow(
      UnreplacedPlaceholderError,
    );
  });

  it("does not treat Object.prototype keys as values", () => {
    expect(() => applyPlaceholders("{{constructor}}", values)).toThrow(
      UnreplacedPlaceholderError,
    );
  });

  it("fails loudly when a value itself contains a placeholder", () => {
    expect(() => applyPlaceholders("{{site.name}}", { "site.name": "{{oops}}" })).toThrow(
      UnreplacedPlaceholderError,
    );
  });
});

describe("legal documents", () => {
  it("renderLegalMarkdown converts markdown to HTML after replacing placeholders", () => {
    const html = renderLegalMarkdown("# {{site.name}}\n\nBy **{{company.legalName}}**", {
      "site.name": "Acme",
      "company.legalName": "Acme, Lda.",
    });
    expect(html).toContain("<h1>Acme</h1>");
    expect(html).toContain("<strong>Acme, Lda.</strong>");
  });

  it("refuses to render a document with an unreplaced placeholder", () => {
    expect(() =>
      renderLegalMarkdown("Contact {{contact.phone}}", buildPlaceholderMap(config)),
    ).toThrow(/contact\.phone/);
  });

  it("ships exactly the published documents in every locale, and nothing else", () => {
    // B2B only: `withdrawal` is not published, so no starter template for it may linger.
    for (const locale of supportedLocales) {
      const files = readdirSync(path.join(LEGAL_CONTENT_DIR, locale)).sort();
      expect(files).toEqual(
        getPublishedLegalDocs()
          .map((doc) => `${doc}.md`)
          .sort(),
      );
    }
  });

  for (const locale of supportedLocales) {
    for (const doc of getPublishedLegalDocs()) {
      it(`renders ${locale}/${doc} completely, as final text and not as a template`, () => {
        const source = readLegalSource(locale, doc);
        expect(source, "starter template banner").not.toMatch(
          /Template — replaced by the factory legal phase|Modelo — substituído pela fase legal da fábrica/,
        );
        expect(source, "starter sample company").not.toMatch(/Acme|acme\.example/);
        expect(source, "unfinished text").not.toMatch(/\bTODO\b|\bFIXME\b|lorem ipsum/i);

        const html = renderLegalDoc(locale, doc);
        expect(html).not.toMatch(/\{\{|\}\}/);
        expect(html.match(/<h1>/g) ?? [], "exactly one <h1>").toHaveLength(1);
        // The factory comment on the first line (a markdown reference definition) never shows.
        expect(html).not.toMatch(/factory agent|agente da fábrica/i);
        // Each document names the product or the company (legal-notice only the company).
        expect(
          html.includes(config.site.name) || html.includes(config.company.legalName),
        ).toBe(true);
      });
    }
  }

  // The legal phase owns `legal/public/`; the app serves a verbatim copy. In this repository
  // the originals sit next to the app, so a changed original that was not copied fails here.
  const finalDir = path.resolve(
    LEGAL_CONTENT_DIR,
    "..",
    "..",
    "..",
    "..",
    "legal",
    "public",
  );
  it.runIf(existsSync(finalDir))(
    "serves exactly the final documents of the legal phase (legal/public)",
    () => {
      for (const locale of supportedLocales) {
        for (const doc of getPublishedLegalDocs()) {
          const original = readFileSync(
            path.join(finalDir, `${doc}.${locale}.md`),
            "utf8",
          );
          expect(readLegalSource(locale, doc), `${locale}/${doc}`).toBe(original);
        }
      }
    },
  );

  it("every {{placeholder}} used by a document is a documented key", () => {
    const keys = new Set<string>(PLACEHOLDER_KEYS);
    for (const locale of supportedLocales) {
      for (const doc of getPublishedLegalDocs()) {
        const used = readLegalSource(locale, doc).matchAll(
          /\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/g,
        );
        for (const match of used)
          expect(keys.has(match[1] ?? ""), `${locale}/${doc}: ${match[0]}`).toBe(true);
      }
    }
  });

  it("cites the complaints book and the supervisory authority, and the RAL entity when selling to consumers", () => {
    for (const locale of supportedLocales) {
      const notice = renderLegalDoc(locale, "legal-notice");
      expect(notice).toContain("https://www.livroreclamacoes.pt");
      expect(notice).toContain(config.legal.supervisoryAuthorityUrl);
      // Alternative dispute resolution (DL 144/2015) is a consumer matter: the B2B notice leaves
      // it out on purpose, and a switch to consumer sales has to bring it back (legal phase).
      if (config.legal.sellsToConsumers)
        expect(notice).toContain(config.legal.ralEntityName);
    }
  });

  it("only publishes the withdrawal policy when selling to consumers", () => {
    const b2c = { ...config, legal: { ...config.legal, sellsToConsumers: true } };
    expect(getPublishedLegalDocs(b2c)).toContain("withdrawal");
    const b2b = { ...config, legal: { ...config.legal, sellsToConsumers: false } };
    expect(getPublishedLegalDocs(b2b)).toEqual([
      "privacy",
      "terms",
      "cookies",
      "legal-notice",
    ]);
  });
});
