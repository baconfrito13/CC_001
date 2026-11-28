import { randomInt } from "node:crypto";
import { defaultLocale, site } from "../../src/config/site";
import { en } from "../../src/content/en";
import { pt } from "../../src/content/pt";

/**
 * A client address nobody else used in the last minutes, so tests never share a rate-limit bucket.
 * The server (and its in-memory limiter) outlives test workers, worker restarts after a failure
 * and repeated runs (`--repeat-each`): a counter or a worker index would hand the same address out
 * again and a bucket that an earlier test filled would answer 429 to a later one (D-005). 24
 * random bits make a collision practically impossible.
 */
export function uniqueIp(): string {
  const octet = () => randomInt(0, 256);
  return `10.${octet()}.${octet()}.${octet()}`;
}

/**
 * UI copy comes from the dictionaries, so the final landing copy (gtm phase) never forces a
 * test edit. What the tests pin is structure: which text appears in which locale.
 */
export const COPY = { en, pt } as const;

export { defaultLocale, site };

export const LOCALES = [
  { code: "en", htmlLang: "en", h1: en.hero.title },
  { code: "pt", htmlLang: "pt-PT", h1: pt.hero.title },
] as const;

/** Rastoplan is B2B only (`legal.sellsToConsumers: false`), so there is no `withdrawal` document. */
export const LEGAL_DOCS = ["privacy", "terms", "cookies", "legal-notice"] as const;
