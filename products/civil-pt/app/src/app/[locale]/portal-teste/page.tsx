import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MockPortalForm } from "@/components/billing/MockPortalForm";
import { container } from "@/components/ui";
import { pricing } from "@/config/site";
import { billingCopy } from "@/content/app/billing";
import { getBilling } from "@/lib/billing/context";
import { formatLongDate } from "@/lib/billing/dates";
import { devRoutesEnabled } from "@/lib/dev";
import { getEnv } from "@/lib/env";
import { fill } from "@/lib/format";
import { isLocale } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/** Test mode only (src/lib/dev.ts): the customer portal of the mock Stripe. */
export const dynamic = "force-dynamic";

type PageProps = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ cliente?: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale)
    ? {
        title: billingCopy[locale].mock.portal.metaTitle,
        robots: { index: false, follow: false },
      }
    : {};
}

export default async function MockPortalPage({ params, searchParams }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale) || !devRoutesEnabled(getEnv())) notFound();
  const { mock } = await getBilling();
  if (!mock) notFound();

  const copy = billingCopy[locale].mock;
  const customerId = (await searchParams).cliente ?? "";
  const portal = mock.portal(customerId);

  return (
    <div className={`${container} max-w-xl space-y-6 py-12`}>
      <p
        role="note"
        className="rounded-lg border border-muted-foreground/60 bg-muted p-3 text-sm font-medium"
      >
        {copy.banner}
      </p>
      <h1 className="font-display text-3xl font-bold tracking-tight">
        {copy.portal.title}
      </h1>
      {portal ? (
        <>
          <div className="space-y-1 rounded-xl border border-border bg-card p-5 text-card-foreground">
            <p className="font-display text-xl font-semibold">
              {fill(copy.portal.plan, {
                plan:
                  pricing.plans.find((plan) => plan.id === portal.plan)?.name[locale] ??
                  portal.plan,
              })}
            </p>
            <p>
              {fill(portal.cancelAtPeriodEnd ? copy.portal.endsAt : copy.portal.renews, {
                date: formatLongDate(portal.periodEnd, locale),
              })}
            </p>
          </div>
          <MockPortalForm
            customerId={customerId}
            copy={copy.portal}
            backHref={localizedPath(locale, "/app/conta")}
            alreadyCanceling={portal.cancelAtPeriodEnd}
          />
        </>
      ) : (
        <p role="alert" className="rounded-xl border border-border bg-card p-5">
          {copy.portal.unknownCustomer}
        </p>
      )}
    </div>
  );
}
