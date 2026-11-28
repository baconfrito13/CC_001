import { expect, type Page } from "@playwright/test";
import { pricing } from "../../src/config/site";
import { formatLongDate } from "../../src/lib/billing/dates";
import { devState, newEmail, signInViaApi, T } from "./app-helpers";
import { COPY } from "./helpers";

/** What the tests of billing share: choosing an offer, paying on the test page, driving the mock Stripe. */

export type Locale = "pt" | "en";
export const copyOf = (locale: Locale) => T.billing[locale];

const sameOrigin = (page: Page) =>
  new URL(page.url() === "about:blank" ? "http://localhost:3100" : page.url()).origin;

/** Do something on the test-mode Stripe (renew, fail a payment, refund, dispute, age the account...). */
export async function payments(page: Page, body: Record<string, unknown>) {
  const response = await page.request.post("/api/dev/payments", {
    headers: { "content-type": "application/json", origin: sameOrigin(page) },
    data: body,
  });
  expect(response.status(), `${JSON.stringify(body)}: ${await response.text()}`).toBe(
    200,
  );
  return (await response.json()) as Record<string, unknown>;
}

/** The trial of a new account is 5 sheets for 14 days: make it a thing of the past. */
export async function endTrial(page: Page, email: string) {
  await payments(page, { action: "age", email, days: 15 });
}

/** The button of a plan on the pricing page. */
export function chooseButton(page: Page, offerId: string, locale: Locale = "pt") {
  const plan = pricing.plans.find((candidate) => candidate.id === offerId);
  if (!plan) throw new Error(`no plan ${offerId}`);
  return page.getByRole("button", {
    name: COPY[locale].pricing.ctaCheckout.replace("{plan}", plan.name[locale]),
  });
}

/** Choose an offer on the pricing page of a signed-in account and land on the test payment page. */
export async function chooseOffer(page: Page, offerId: string, locale: Locale = "pt") {
  await page.goto(`/${locale}/precos`);
  await chooseButton(page, offerId, locale).click();
  await expect(page).toHaveURL(new RegExp(`/${locale}/pagamento-teste\\?sessao=`));
}

/** Fill the card form of the test payment page and pay. */
export async function payOnTestPage(
  page: Page,
  options: { locale?: Locale; card?: string; vatId?: string } = {},
) {
  const copy = copyOf(options.locale ?? "pt").mock.checkout;
  await page.getByLabel(copy.card).fill(options.card ?? "4242 4242 4242 4242");
  await page.getByLabel(copy.expiry).fill("12/30");
  await page.getByLabel(copy.cvc).fill("123");
  await page.getByLabel(copy.vatId).fill(options.vatId ?? "PT123456789");
  await page
    .getByRole("button", { name: new RegExp(`^${copy.pay.split("{")[0]?.trim()}`) })
    .click();
}

/** Choose an offer, pay it with the test card, and wait for the account page after the payment. */
export async function buy(page: Page, offerId: string, locale: Locale = "pt") {
  await chooseOffer(page, offerId, locale);
  await payOnTestPage(page, { locale });
  await expect(page).toHaveURL(new RegExp(`/${locale}/app/conta\\?pagamento=ok`));
}

/** A new signed-in account without its free trial, ready to buy: the account page counts only what is bought. */
export async function buyer(page: Page, locale: Locale = "pt") {
  const email = newEmail();
  await signInViaApi(page, email, locale);
  await endTrial(page, email);
  return email;
}

export const lotLines = (page: Page) => page.getByTestId("lot-line");

/** "50 folhas válidas até 26 de fevereiro de 2027": the line of a lot, exactly as the account page writes it. */
export function lotLine(locale: Locale, sheets: number, expires: Date) {
  return copyOf(locale)
    .account.balance.lot.replace("{n}", String(sheets))
    .replace("{date}", formatLongDate(expires, locale));
}

export const inDays = (days: number, from: Date = new Date()) =>
  new Date(from.getTime() + days * 86_400_000);

/** The product events of one kind that match, now (global to the server: compare before and after). */
export async function eventsMatching(
  page: Page,
  name: string,
  props: Record<string, string | number | boolean>,
) {
  const { events } = await devState(page);
  return events.filter(
    (event) =>
      event.name === name &&
      Object.entries(props).every(([key, value]) => event.props[key] === value),
  );
}
