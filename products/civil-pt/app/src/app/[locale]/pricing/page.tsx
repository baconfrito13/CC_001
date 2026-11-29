import type { Metadata, ResolvingMetadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CheckoutCancelled } from "@/components/billing/CheckoutCancelled";
import { CheckoutResume } from "@/components/billing/CheckoutResume";
import { CTA } from "@/components/CTA";
import { FAQ } from "@/components/FAQ";
import { Pricing } from "@/components/Pricing";
import { container } from "@/components/ui";
import { features, pricing, site } from "@/config/site";
import { getDictionary } from "@/content";
import { billingCopy } from "@/content/app/billing";
import { fill } from "@/lib/format";
import { isLocale } from "@/lib/i18n";
import { buildAlternates, buildSocialMetadata } from "@/lib/seo";

type PageParams = { params: Promise<{ locale: string }> };

export async function generateMetadata(
  { params }: PageParams,
  parent: ResolvingMetadata,
): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale) || !features.pricing) return {};
  const dict = getDictionary(locale);
  // The final copy writes the whole <title>, brand included ("... | {name}"), like the home page.
  const title = fill(dict.meta.pricingTitle, { name: site.name });
  const description = fill(dict.meta.pricingDescription, { name: site.name });
  return {
    title: { absolute: title },
    description,
    alternates: buildAlternates(locale, "/pricing"),
    ...buildSocialMetadata(locale, "/pricing", title, description, await parent),
  };
}

export default async function PricingPage({ params }: PageParams) {
  const { locale } = await params;
  if (!isLocale(locale) || !features.pricing) notFound();
  const dict = getDictionary(locale);

  return (
    <>
      <div className={`${container} pt-12`}>
        {/* useSearchParams needs a Suspense boundary so the page can stay statically rendered. */}
        <Suspense fallback={null}>
          <CheckoutResume
            locale={locale}
            offerIds={pricing.plans.map((plan) => plan.id)}
            resuming={billingCopy[locale].pricing.resuming}
            failed={billingCopy[locale].pricing.resumeFailed}
          />
          <CheckoutCancelled message={billingCopy[locale].pricing.cancelled} />
        </Suspense>
      </div>
      <Pricing locale={locale} dict={dict} variant="full" />
      <FAQ dict={dict} />
      {features.waitlist ? <CTA locale={locale} dict={dict} source="pricing" /> : null}
    </>
  );
}
