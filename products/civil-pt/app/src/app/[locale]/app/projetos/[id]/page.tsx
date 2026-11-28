import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DeleteProject } from "@/components/projects/DeleteProject";
import { ProjectWorkspace } from "@/components/projects/ProjectWorkspace";
import { button, container } from "@/components/ui";
import { mapCopy } from "@/content/app/map";
import { projectsCopy } from "@/content/app/projects";
import { userFromCookies } from "@/lib/auth";
import { loadProjectView } from "@/lib/documents/server";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

type PageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  // The project name is the customer's: the tab title stays generic.
  return isLocale(locale) ? { title: projectsCopy[locale].project.sheetsTitle } : {};
}

export default async function ProjectPage({ params }: PageProps) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  // Not found and not yours look the same (US-02 criterion 6).
  const view = await loadProjectView(user.id, id);
  if (!view) notFound();

  const copy = projectsCopy[locale];
  const listHref = localizedPath(locale, "/app/projetos");

  return (
    <div className={`${container} space-y-8 py-10`}>
      <div className="space-y-4">
        <Link
          href={listHref}
          className="inline-flex min-h-9 items-center text-sm underline underline-offset-4"
        >
          ← {copy.project.back}
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <h1 className="min-w-0 break-words font-display text-3xl font-bold tracking-tight">
            {view.project.name}
          </h1>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href={localizedPath(locale, `/app/mapa/${view.project.id}`)}
              className={button.primary}
              data-testid="open-map"
            >
              {mapCopy[locale].link}
            </Link>
            <DeleteProject
              projectId={view.project.id}
              projectName={view.project.name}
              copy={copy.remove}
              listHref={listHref}
            />
          </div>
        </div>
      </div>

      <ProjectWorkspace
        projectId={view.project.id}
        initialDocuments={view.documents}
        startNotice={view.interrupted ? "interrupted" : null}
        copy={copy}
        intl={localeMeta[locale].intl}
        pricingHref={localizedPath(locale, locale === "pt" ? "/precos" : "/pricing")}
        reviewBase={localizedPath(locale, "/app/folhas")}
      />
    </div>
  );
}
