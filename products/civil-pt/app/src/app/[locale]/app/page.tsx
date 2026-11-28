import { notFound, redirect } from "next/navigation";
import { isLocale } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

/** `/pt/app` is the way in after signing in (US-01): it opens the project list. */
export default async function AppHome({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  redirect(localizedPath(locale, "/app/projetos"));
}
