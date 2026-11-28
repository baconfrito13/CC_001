import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DeleteAccount } from "@/components/account/DeleteAccount";
import { ExportDataButton } from "@/components/account/ExportDataButton";
import { PaymentWatch } from "@/components/billing/PaymentWatch";
import { PortalButton } from "@/components/billing/PortalButton";
import { button, container } from "@/components/ui";
import { contact, type Locale, pricing } from "@/config/site";
import { accountCopy } from "@/content/app/account";
import { billingCopy } from "@/content/app/billing";
import { userFromCookies } from "@/lib/auth";
import { formatLongDate, formatShortDate } from "@/lib/billing/dates";
import { loadAccountView } from "@/lib/billing/server";
import { fill, formatPrice } from "@/lib/format";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/** The account: the sheets that can be used and until when, the subscription, the purchases. */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ pagamento?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: billingCopy[locale].account.metaTitle } : {};
}

const planName = (plan: string, locale: Locale) =>
  pricing.plans.find((candidate) => candidate.id === plan)?.name[locale] ?? plan;

/** A purchase made in the last five minutes: the page after a payment waits for it otherwise. */
const RECENT_MS = 5 * 60_000;

export default async function AccountPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  const copy = billingCopy[locale].account;
  const data = accountCopy[locale].data;
  const view = await loadAccountView(user.id);
  const { balance, subscription, purchases } = view;
  const returned = (await searchParams).pagamento === "ok";
  const recent = purchases.some((p) => Date.now() - p.createdAt.getTime() < RECENT_MS);
  const intl = localeMeta[locale].intl;
  const dateOf = (date: Date) => formatLongDate(date, locale);
  const pricesHref = localizedPath(locale, "/pricing");
  const status = subscription?.effectiveStatus;

  return (
    <div className={`${container} space-y-10 py-10`}>
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">{copy.title}</h1>
        <p className="mt-2 text-muted-foreground">{copy.intro}</p>
      </div>

      {returned ? (
        recent ? (
          <p
            role="status"
            data-testid="payment-confirmed"
            className="rounded-lg border border-muted-foreground/50 bg-card p-4 font-medium text-card-foreground"
          >
            {copy.payment.confirmed}
          </p>
        ) : (
          <PaymentWatch message={copy.payment.confirming} />
        )
      ) : null}

      <section aria-labelledby="balance-title" className="space-y-4">
        <h2 id="balance-title" className="font-display text-xl font-semibold">
          {copy.balance.title}
        </h2>
        {balance.frozen ? (
          <div
            role="alert"
            data-testid="account-frozen"
            className="rounded-lg border-2 border-red-700 bg-card p-4 text-card-foreground"
          >
            <p className="font-medium">{copy.balance.frozen}</p>
            <p className="mt-2">
              <a
                href={`mailto:${contact.supportEmail}`}
                className="font-medium underline underline-offset-4"
              >
                {copy.balance.support}
              </a>
            </p>
          </div>
        ) : null}
        {balance.lots.length === 0 ? (
          <div className="rounded-xl border border-border bg-card p-5 text-card-foreground">
            <p data-testid="balance-none">{copy.balance.none}</p>
            <p className="mt-4">
              <Link href={pricesHref} className={button.primary}>
                {copy.balance.buy}
              </Link>
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-card p-5 text-card-foreground">
            <p
              className="font-display text-2xl font-bold"
              data-testid="balance-available"
            >
              {fill(copy.balance.available, { n: balance.available })}
            </p>
            <ul className="mt-4 divide-y divide-border">
              {balance.lots.map((lot) => (
                <li
                  key={lot.lotId}
                  data-testid="lot"
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
                >
                  <span data-testid="lot-line">
                    {fill(copy.balance.lot, {
                      n: lot.remaining,
                      date: dateOf(lot.expiresAt),
                    })}
                  </span>
                  <span className="text-sm text-muted-foreground">
                    {copy.balance.origins[lot.origin]}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4">
              <Link href={pricesHref} className={button.secondary}>
                {copy.balance.buy}
              </Link>
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="subscription-title" className="space-y-4">
        <h2 id="subscription-title" className="font-display text-xl font-semibold">
          {copy.subscription.title}
        </h2>
        {subscription && status ? (
          <div
            data-testid="subscription"
            data-status={status}
            className="space-y-3 rounded-xl border border-border bg-card p-5 text-card-foreground"
          >
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className="font-display text-lg font-semibold">
                {fill(copy.subscription.plan, {
                  plan: planName(subscription.plan, locale),
                })}
              </span>
              <span
                data-testid="subscription-status"
                className="rounded-full border border-muted-foreground/60 px-3 py-0.5 text-sm font-medium"
              >
                {copy.subscription.status[status]}
              </span>
            </p>
            {status === "past_due" && subscription.graceUntil ? (
              <p role="status" data-testid="past-due" className="font-medium">
                {fill(copy.subscription.pastDue, {
                  date: dateOf(subscription.graceUntil),
                })}
              </p>
            ) : null}
            {status === "canceled" ? (
              <p data-testid="canceled">{copy.subscription.canceled}</p>
            ) : null}
            {status === "active" && subscription.currentPeriodEnd ? (
              <p data-testid="period">
                {fill(
                  subscription.cancelAtPeriodEnd
                    ? copy.subscription.ends
                    : copy.subscription.renews,
                  { date: dateOf(subscription.currentPeriodEnd) },
                )}
              </p>
            ) : null}
            {subscription.founderPrice && status !== "canceled" ? (
              <p className="text-sm text-muted-foreground">{copy.subscription.founder}</p>
            ) : null}
            {view.hasCustomer ? (
              <PortalButton
                locale={locale}
                label={copy.subscription.manage}
                busyLabel={copy.subscription.managing}
                errorMessage={copy.subscription.portalError}
              />
            ) : null}
            {status === "canceled" ? (
              <p>
                <Link href={pricesHref} className={button.secondary}>
                  {copy.subscription.choose}
                </Link>
              </p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-xl border border-border bg-card p-5 text-card-foreground">
            {copy.subscription.none}
          </p>
        )}
      </section>

      <section aria-labelledby="purchases-title" className="space-y-4">
        <h2 id="purchases-title" className="font-display text-xl font-semibold">
          {copy.purchases.title}
        </h2>
        {purchases.length === 0 ? (
          <p className="rounded-xl border border-border bg-card p-5 text-muted-foreground">
            {copy.purchases.empty}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border bg-card text-card-foreground">
            <table className="w-full text-left text-sm" data-testid="purchases">
              <caption className="sr-only">{copy.purchases.caption}</caption>
              <thead className="border-b border-border text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {copy.purchases.headers.date}
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {copy.purchases.headers.item}
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {copy.purchases.headers.amount}
                  </th>
                  <th scope="col" className="px-3 py-3 font-medium">
                    {copy.purchases.headers.status}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {purchases.map((purchase) => (
                  <tr key={purchase.id} data-testid="purchase">
                    <td className="px-3 py-3">
                      {formatShortDate(purchase.createdAt, locale)}
                    </td>
                    <td className="px-3 py-3">
                      {purchase.kind === "pass"
                        ? fill(copy.purchases.pass, { size: purchase.passSize ?? 0 })
                        : fill(copy.purchases.subscription, {
                            plan: subscription ? planName(subscription.plan, locale) : "",
                          })}
                    </td>
                    <td className="px-3 py-3">
                      {formatPrice(purchase.amountMinor / 100, purchase.currency, intl)}{" "}
                      <span className="block text-muted-foreground">
                        {copy.purchases.excludingVat}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {copy.purchases.statuses[purchase.status]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="data-title" className="space-y-6">
        <div>
          <h2 id="data-title" className="font-display text-xl font-semibold">
            {data.title}
          </h2>
          <p className="mt-1 text-muted-foreground">{data.intro}</p>
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-5 text-card-foreground">
          <h3 className="font-display text-lg font-semibold">{data.export.title}</h3>
          <p>{data.export.text}</p>
          <ExportDataButton locale={locale} copy={data.export} />
        </div>
        <div className="space-y-3 rounded-xl border border-red-800/60 bg-card p-5 text-card-foreground dark:border-red-300/60">
          <h3 className="font-display text-lg font-semibold">{data.erase.title}</h3>
          <DeleteAccount locale={locale} email={user.email} copy={data.erase} />
        </div>
      </section>
    </div>
  );
}
