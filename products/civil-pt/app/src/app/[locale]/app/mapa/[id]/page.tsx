import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { MapWorkspace } from "@/components/map/MapWorkspace";
import { container } from "@/components/ui";
import { mapPageCopy } from "@/content/app/map";
import { userFromCookies } from "@/lib/auth";
import { fill } from "@/lib/format";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";
import { loadMapView } from "@/lib/map/server";

type PageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  // The project name is the customer's: the tab title stays generic.
  return isLocale(locale) ? { title: mapPageCopy(locale).metaTitle } : {};
}

/**
 * The quantity map of a project (US-06): chapters and articles, the confirmed groups put in
 * them, the quantities that follow, and the Excel export with its «Rasto» sheet.
 */
export default async function MapPage({ params }: PageProps) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  // Not found and not yours look the same (US-02 criterion 6).
  const view = await loadMapView(user.id, id);
  if (!view) notFound();

  const copy = mapPageCopy(locale);
  const projectHref = localizedPath(locale, `/app/projetos/${view.project.id}`);

  return (
    <div className={`${container} space-y-8 py-10`}>
      <div className="space-y-4">
        <Link
          href={projectHref}
          className="inline-flex min-h-9 items-center text-sm underline underline-offset-4"
        >
          ← {copy.back}
        </Link>
        <div className="space-y-2">
          <h1 className="font-display text-3xl font-bold tracking-tight">{copy.title}</h1>
          <p className="break-words text-sm text-muted-foreground">
            {fill(copy.projectLine, { name: view.project.name })}
          </p>
          <p className="max-w-3xl text-muted-foreground">{copy.intro}</p>
        </div>
      </div>

      <MapWorkspace
        projectId={view.project.id}
        initialNodes={view.nodes}
        initialGroups={view.groups}
        copy={copy}
        intl={localeMeta[locale].intl}
        locale={locale}
        projectHref={projectHref}
        reviewBase={localizedPath(locale, "/app/folhas")}
      />
    </div>
  );
}
