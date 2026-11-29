import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MockCheckoutForm } from "@/components/billing/MockCheckoutForm";
import { button, container } from "@/components/ui";
import { pricing } from "@/config/site";
import { billingCopy } from "@/content/app/billing";
import { getBilling } from "@/lib/billing/context";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { fill, formatPrice } from "@/lib/format";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/**
 * Test mode only (src/lib/dev.ts): the payment page of the mock Stripe. In production this
 * address does not exist (404): the mock payments adapter cannot boot there.
 */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ sessao?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale)
    ? {
        title: billingCopy[locale].mock.checkout.metaTitle,
        robots: { index: false, follow: false },
      }
    : {};
}

export default async function MockCheckoutPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale) || !devRoutesEnabled(getEnv())) notFound();
  const { mock } = await getBilling();
  if (!mock) notFound();

  const copy = billingCopy[locale].mock;
  const sessionId = (await searchParams).sessao ?? "";
  const session = mock.session(sessionId);
  const intl = localeMeta[locale].intl;

  return (
    <div className={`${container} max-w-xl space-y-6 py-12`}>
      <p
        role="note"
        className="rounded-lg border border-muted-foreground/60 bg-muted p-3 text-sm font-medium"
      >
        {copy.banner}
      </p>
      <h1 className="font-display text-3xl font-bold tracking-tight">
        {copy.checkout.title}
      </h1>
      {session ? (
        <>
          <div className="space-y-1 rounded-xl border border-border bg-card p-5 text-card-foreground">
            <p className="font-display text-xl font-semibold" data-testid="mock-offer">
              {pricing.plans.find((plan) => plan.id === session.offer.id)?.name[locale] ??
                session.offer.id}
            </p>
            <p data-testid="mock-amount">
              {fill(copy.checkout.amount, {
                amount: formatPrice(session.netMinor / 100, session.offer.currency, intl),
              })}
            </p>
            {session.taxMinor > 0 ? (
              <p>
                {fill(copy.checkout.vat, {
                  amount: formatPrice(
                    session.taxMinor / 100,
                    session.offer.currency,
                    intl,
                  ),
                })}
              </p>
            ) : null}
          </div>
          <MockCheckoutForm
            sessionId={sessionId}
            copy={copy.checkout}
            payLabel={fill(copy.checkout.pay, {
              amount: formatPrice(
                (session.netMinor + session.taxMinor) / 100,
                session.offer.currency,
                intl,
              ),
            })}
          />
        </>
      ) : (
        <p role="alert" className="rounded-xl border border-border bg-card p-5">
          {copy.checkout.unknownSession}
        </p>
      )}
      <p>
        <Link href={localizedPath(locale, "/pricing")} className={button.secondary}>
          {copy.checkout.back}
        </Link>
      </p>
    </div>
  );
}
