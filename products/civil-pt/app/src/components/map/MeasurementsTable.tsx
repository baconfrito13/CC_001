"use client";

import Link from "next/link";
import { useState } from "react";
import { input } from "@/components/ui";
import type { MapCopy } from "@/content/app/map";
import type { MapGroupRecord, MapNodeRecord, ReviewState } from "@/lib/data/types";
import { fill } from "@/lib/format";
import { type Pen, penOf } from "../review/pen";
import { assignGroup } from "./map-api";
import { failureText } from "./StructureEditor";

type Copy = Omit<MapCopy, "workbook">;

/** A small swatch of the pen a group was drawn with, to tell groups apart at a glance. */
function Swatch({ group }: { group: MapGroupRecord }) {
  const stroke: Pen = penOf(group.stroke);
  const paint: Pen = penOf(group.fill);
  const style: React.CSSProperties = {
    borderColor: stroke.kind === "colour" ? stroke.value : "var(--border)",
    borderStyle: stroke.kind === "pattern" ? "dashed" : "solid",
    background:
      paint.kind === "colour"
        ? paint.value
        : paint.kind === "pattern"
          ? "repeating-linear-gradient(45deg, var(--border) 0 2px, transparent 2px 5px)"
          : "transparent",
  };
  return (
    <span
      aria-hidden="true"
      className="mt-1.5 inline-block size-4 shrink-0 rounded-sm border-[3px]"
      style={style}
    />
  );
}

const stateTone: Record<ReviewState, string> = {
  pending: "border-border text-muted-foreground",
  confirmed: "border-green-800 text-green-900 dark:border-green-400 dark:text-green-300",
  rejected: "border-red-800 text-red-900 dark:border-red-400 dark:text-red-300",
};

/** "1.1 Pavimento em betão betuminoso": what an article is called in a list. */
function articleLabel(node: MapNodeRecord, empty: string): string {
  return [node.code.trim(), node.title.trim() || `(${empty})`].filter(Boolean).join(" ");
}

/**
 * The groups of the project's processed sheets and the article each one is in (US-06 criteria 1
 * and 4). Choosing another article moves the group: it is in one article at a time. Only a group
 * the person confirmed can be put in an article; a line only in an article in metres.
 */
export function MeasurementsTable({
  groups,
  articles,
  copy,
  number,
  projectHref,
  reviewBase,
  onPlaced,
}: {
  groups: MapGroupRecord[];
  articles: MapNodeRecord[];
  copy: Copy;
  number: Intl.NumberFormat;
  projectHref: string;
  reviewBase: string;
  onPlaced: (group: MapGroupRecord, article: MapNodeRecord | null) => void;
}) {
  const t = copy.measurements;
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function choose(group: MapGroupRecord, value: string) {
    const article = articles.find((candidate) => candidate.id === value) ?? null;
    setErrors((current) => {
      const { [group.id]: _dropped, ...rest } = current;
      return rest;
    });
    setBusy(group.id);
    const result = await assignGroup(
      group.sheetId,
      group.id,
      article ? article.id : null,
    );
    setBusy(null);
    if (!result.ok) {
      setErrors((current) => ({
        ...current,
        [group.id]: failureText(copy.errors, result),
      }));
      return;
    }
    onPlaced(group, article);
  }

  return (
    <section aria-labelledby="measurements-title" className="space-y-4">
      <h2 id="measurements-title" className="font-display text-xl font-semibold">
        {t.title}
      </h2>
      <p className="max-w-3xl text-sm text-muted-foreground">{t.intro}</p>

      {groups.length === 0 ? (
        <div className="space-y-2" data-testid="measurements-empty">
          <p className="text-muted-foreground">{t.empty}</p>
          <p>
            <Link
              href={projectHref}
              className="font-semibold underline underline-offset-4"
            >
              {t.emptyLink}
            </Link>
          </p>
        </div>
      ) : (
        <section
          // A table wider than its column scrolls inside it, and a scrollable region must be reachable.
          // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region, see above
          tabIndex={0}
          aria-label={t.tableLabel}
          className="overflow-x-auto rounded-lg border border-border"
        >
          <table
            className="w-full border-collapse text-left text-sm sm:min-w-[40rem]"
            data-testid="measurements-table"
          >
            <caption className="sr-only">{t.caption}</caption>
            <thead className="bg-muted text-xs uppercase tracking-wide text-muted-foreground max-sm:sr-only">
              <tr>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t.columns.measurement}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t.columns.quantity}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t.columns.state}
                </th>
                <th scope="col" className="px-3 py-2 font-semibold">
                  {t.columns.article}
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const sheet = fill(t.sheetLabel, {
                  file: group.fileName,
                  page: group.pageNo,
                });
                const name = fill(t.groupLabel, { n: group.groupNo });
                const confirmed = group.reviewState === "confirmed";
                const quantity =
                  group.kind === "area"
                    ? fill(t.area, { value: number.format(group.areaM2 ?? 0) })
                    : fill(t.length, { value: number.format(group.lengthM ?? 0) });
                const perimeter =
                  group.kind === "area" && group.perimeterM !== null
                    ? fill(t.perimeter, { value: number.format(group.perimeterM) })
                    : null;
                const current = articles.find(
                  (article) => article.id === group.articleId,
                );
                const hint = `hint-${group.id}`;
                return (
                  <tr
                    key={group.id}
                    data-testid="measurement-row"
                    data-group-id={group.id}
                    data-state={group.reviewState}
                    data-article-id={group.articleId ?? ""}
                    className="border-t border-border align-top max-sm:block max-sm:py-2"
                  >
                    <th
                      scope="row"
                      className="px-3 py-2 font-normal max-sm:block max-sm:py-1"
                    >
                      <div className="flex items-start gap-2">
                        <Swatch group={group} />
                        <div className="min-w-0">
                          <p className="break-words font-semibold">{name}</p>
                          <p className="break-words text-xs text-muted-foreground">
                            {sheet}
                          </p>
                          <Link
                            href={`${reviewBase}/${group.sheetId}`}
                            aria-label={`${t.viewSheet}: ${name} · ${sheet}`}
                            className="inline-flex min-h-9 items-center text-xs underline underline-offset-4"
                          >
                            <span aria-hidden="true">{t.viewSheet}</span>
                          </Link>
                        </div>
                      </div>
                    </th>
                    <td
                      className="px-3 py-2 max-sm:block max-sm:py-1"
                      data-testid="measurement-quantity"
                    >
                      <span className="font-medium">{quantity}</span>
                      {perimeter ? (
                        <span className="block text-xs text-muted-foreground">
                          {perimeter}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 max-sm:block max-sm:py-1">
                      <span
                        data-testid="measurement-state"
                        className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${stateTone[group.reviewState]}`}
                      >
                        {t.states[group.reviewState]}
                      </span>
                      {group.needsRecalc ? (
                        <span
                          data-testid="measurement-recalc"
                          className="mt-1 block text-xs font-medium text-amber-900 dark:text-amber-300"
                        >
                          {t.recalc}
                        </span>
                      ) : null}
                    </td>
                    <td className="px-3 py-2 max-sm:block max-sm:py-1">
                      <select
                        aria-label={fill(t.selectLabel, { name: `${name} · ${sheet}` })}
                        aria-describedby={!confirmed && !current ? hint : undefined}
                        aria-busy={busy === group.id}
                        disabled={busy === group.id || (!confirmed && !current)}
                        value={current ? current.id : ""}
                        onChange={(event) => void choose(group, event.target.value)}
                        className={`${input} sm:min-w-48`}
                        data-testid="measurement-select"
                      >
                        <option value="">{t.selectNone}</option>
                        {articles.map((article) => {
                          const incompatible =
                            group.kind === "length" && article.unit !== "m";
                          const label = articleLabel(article, t.selectNoTitle);
                          return (
                            <option
                              key={article.id}
                              value={article.id}
                              disabled={!confirmed || incompatible}
                            >
                              {incompatible ? `${label} (${t.onlyAreas})` : label}
                            </option>
                          );
                        })}
                      </select>
                      {!confirmed && !current ? (
                        <p id={hint} className="mt-1 text-xs text-muted-foreground">
                          {t.needsConfirmation}
                        </p>
                      ) : null}
                      {errors[group.id] ? (
                        <p
                          role="alert"
                          data-testid="measurement-error"
                          className="mt-1 text-xs font-medium text-red-800 dark:text-red-300"
                        >
                          {errors[group.id]}
                        </p>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </section>
  );
}
