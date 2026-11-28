import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { AppHeader } from "@/components/app-shell/AppHeader";
import { getDictionary } from "@/content";
import { userFromCookies } from "@/lib/auth";
import { isLocale } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/**
 * The signed-in area. The proxy already sent anonymous visitors to the sign-in page; this asks
 * the session again (a page must never rely on the proxy alone) and renders the area's header.
 * Nothing here is cached or indexed: it is personal data.
 */
export const dynamic = "force-dynamic";

export const metadata = { robots: { index: false, follow: false } };

export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  return (
    <>
      <AppHeader locale={locale} dict={getDictionary(locale)} email={user.email} />
      {children}
    </>
  );
}
