import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { OpenSampleButton } from "@/components/account/OpenSampleButton";
import { CreateProjectForm } from "@/components/projects/CreateProjectForm";
import { button, container } from "@/components/ui";
import { accountCopy } from "@/content/app/account";
import { projectsCopy } from "@/content/app/projects";
import { userFromCookies } from "@/lib/auth";
import { loadProjectList } from "@/lib/documents/server";
import { fill } from "@/lib/format";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";

type PageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  return isLocale(locale) ? { title: projectsCopy[locale].list.metaTitle } : {};
}

export default async function ProjectsPage({ params }: PageProps) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  const copy = projectsCopy[locale].list;
  const sample = accountCopy[locale].sample;
  const projects = await loadProjectList(user.id);
  const date = new Intl.DateTimeFormat(localeMeta[locale].intl, {
    dateStyle: "medium",
    timeZone: "Europe/Lisbon",
  });
  const base = localizedPath(locale, "/app/projetos");

  return (
    <div className={`${container} space-y-10 py-10`}>
      <div>
        <h1 className="font-display text-3xl font-bold tracking-tight">{copy.title}</h1>
        <p className="mt-2 text-muted-foreground">{copy.intro}</p>
      </div>

      <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
        <section aria-label={copy.title}>
          {projects.length === 0 ? (
            <p className="rounded-xl border border-border bg-card p-6 text-muted-foreground">
              {copy.empty}
            </p>
          ) : (
            <ul className="space-y-3">
              {projects.map((project) => (
                <li
                  key={project.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
                >
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-lg font-semibold">
                      {project.name}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {project.sheetCount === 0
                        ? copy.summaryNone
                        : project.sheetCount === 1 && project.documentCount === 1
                          ? copy.summaryOneSheet
                          : fill(copy.summary, {
                              sheets: project.sheetCount,
                              documents: project.documentCount,
                            })}
                      {" · "}
                      {fill(copy.created, { date: date.format(project.createdAt) })}
                    </p>
                  </div>
                  <Link
                    href={`${base}/${project.id}`}
                    className={button.secondary}
                    aria-label={`${copy.open}: ${project.name}`}
                  >
                    {copy.open}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <aside className="space-y-6">
          <div className="rounded-xl border border-border bg-card p-5 text-card-foreground">
            <CreateProjectForm copy={copy} projectHref={base} />
          </div>
          <section
            aria-labelledby="sample-title"
            className="rounded-xl border border-border bg-card p-5 text-card-foreground"
          >
            <h2 id="sample-title" className="font-display text-lg font-semibold">
              {sample.heading}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">{sample.text}</p>
            <div className="mt-4">
              <OpenSampleButton locale={locale} copy={sample} />
            </div>
          </section>
        </aside>
      </div>
    </div>
  );
}
