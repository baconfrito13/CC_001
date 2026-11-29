import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ReviewWorkspace } from "@/components/review/ReviewWorkspace";
import { container } from "@/components/ui";
import { mapCopy } from "@/content/app/map";
import { reviewCopy } from "@/content/app/review";
import { userFromCookies } from "@/lib/auth";
import { fill } from "@/lib/format";
import { isLocale, localeMeta } from "@/lib/i18n";
import { localizedPath } from "@/lib/locale-path";
import { loadReviewView } from "@/lib/review/server";

type PageProps = { params: Promise<{ locale: string; id: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  // The file and project names are the customer's: the tab title stays generic.
  return isLocale(locale) ? { title: reviewCopy[locale].metaTitle } : {};
}

/**
 * Review a processed sheet (US-05): the sheet with the chosen group highlighted, the table of
 * groups, the totals, the trust question and "Esta folha não funcionou".
 */
export default async function ReviewPage({ params }: PageProps) {
  const { locale, id } = await params;
  if (!isLocale(locale)) notFound();
  const user = await userFromCookies();
  if (!user) redirect(localizedPath(locale, "/entrar"));

  // Not found and not yours look the same.
  const view = await loadReviewView(user.id, id);
  if (!view) notFound();

  const copy = reviewCopy[locale];
  const backHref = localizedPath(locale, `/app/projetos/${view.projectId}`);
  const reviewable = view.sheet.status === "ready";

  return (
    <div className={`${container} space-y-6 py-8`}>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href={backHref}
            className="inline-flex min-h-9 items-center text-sm underline underline-offset-4"
          >
            ← {copy.back}
          </Link>
          <Link
            href={localizedPath(locale, `/app/mapa/${view.projectId}`)}
            className="inline-flex min-h-9 items-center text-sm font-semibold underline underline-offset-4"
            data-testid="open-map"
          >
            {mapCopy[locale].link}
          </Link>
        </div>
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">
            {fill(copy.title, { n: view.sheet.pageNo })}
          </h1>
          <p className="break-words text-sm text-muted-foreground">
            {fill(copy.fileLine, { file: view.fileName })}
          </p>
        </div>
      </div>

      {reviewable ? (
        <ReviewWorkspace
          sheet={view.sheet}
          groups={view.groups}
          fileName={view.fileName}
          documentId={view.documentId}
          trustAnswer={view.trustAnswer}
          copy={copy}
          intl={localeMeta[locale].intl}
        />
      ) : (
        <section
          aria-labelledby="not-ready-title"
          className="max-w-2xl space-y-2 rounded-xl border border-border bg-card p-6"
          data-testid="review-not-ready"
        >
          <h2 id="not-ready-title" className="font-display text-xl font-semibold">
            {copy.notReady.title}
          </h2>
          <p className="text-muted-foreground">{copy.notReady.body}</p>
          <p>
            <Link href={backHref} className="font-semibold underline underline-offset-4">
              {copy.back}
            </Link>
          </p>
        </section>
      )}
    </div>
  );
}
