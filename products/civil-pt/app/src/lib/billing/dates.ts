import type { Locale } from "@/config/site";
import { localeMeta } from "@/lib/i18n";

/**
 * "26 de fevereiro de 2027": the day a lot ends or a grace ends, in the language of the page and
 * the clock of Portugal (the customers and the founder live there), whatever the server's zone.
 */
export function formatLongDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/Lisbon",
  }).format(date);
}

/** "28/11/2026": the day of a purchase in the table, short enough for a phone. */
export function formatShortDate(date: Date, locale: Locale): string {
  return new Intl.DateTimeFormat(localeMeta[locale].intl, {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    timeZone: "Europe/Lisbon",
  }).format(date);
}
