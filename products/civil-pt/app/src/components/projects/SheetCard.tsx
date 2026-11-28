"use client";

import Link from "next/link";
import { useState } from "react";
import { button } from "@/components/ui";
import type { ProjectsCopy } from "@/content/app/projects";
import type { PublicSheet } from "@/lib/documents/dto";
import { fill } from "@/lib/format";
import { ScaleControl } from "./ScaleControl";
import { isActive, parseSheet } from "./sheet-state";

export type ThumbnailState = string | null | undefined;

/** What the last request to process the sheet was answered with, when it was refused. */
type Refusal =
  | { kind: "noBalance" }
  | { kind: "trialUsedUp"; sheets: number }
  | { kind: "frozen" | "rateLimited" | "scaleRequired" | "error" };

const readJson = (response: Response): Promise<unknown> =>
  response.json().catch(() => null);

/** The few members of a problem+json answer the page uses. */
function refusalFrom(status: number, body: unknown): Refusal {
  const problem = typeof body === "object" && body !== null ? body : {};
  const code = (problem as { code?: unknown }).code;
  if (status === 402 && code === "no_balance") {
    const { trial_used_up: trialUsedUp, trial_sheets: sheets } = problem as {
      trial_used_up?: unknown;
      trial_sheets?: unknown;
    };
    return trialUsedUp === true && typeof sheets === "number"
      ? { kind: "trialUsedUp", sheets }
      : { kind: "noBalance" };
  }
  if (status === 403 && code === "account_frozen") return { kind: "frozen" };
  if (status === 409 && code === "scale_required") return { kind: "scaleRequired" };
  if (status === 429) return { kind: "rateLimited" };
  return { kind: "error" };
}

/**
 * One sheet of a document: its thumbnail, its state, its scale and the "Processar" button, which
 * stays disabled until the sheet has a scale (US-03 criterion 2) and while the sheet is queued
 * or running. The state the server keeps (queued, processing, ready, failed, refused) is what the
 * card shows, so it reads the same after the tab was closed and opened again (US-04 criterion 5).
 */
export function SheetCard({
  sheet,
  fileName,
  thumbnail,
  copy,
  intl,
  pricingHref,
  reviewHref,
  onSheetChange,
}: {
  sheet: PublicSheet;
  fileName: string;
  /** undefined while it is being drawn, null when it could not be, else a PNG data URL. */
  thumbnail: ThumbnailState;
  copy: ProjectsCopy;
  /** BCP 47 tag for formatting numbers. */
  intl: string;
  /** Where "see the Passes and plans" goes (US-08 criteria 5 and 6). */
  pricingHref: string;
  /** The review page of this sheet (US-05). */
  reviewHref: string;
  onSheetChange: (sheet: PublicSheet) => void;
}) {
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const hasScale = sheet.scaleRatio !== null;
  const active = isActive(sheet.status);
  const hintId = `process-hint-${sheet.id}`;
  const outcomeId = `process-outcome-${sheet.id}`;
  const processed = sheet.status === "ready";
  const number = new Intl.NumberFormat(intl);

  async function process() {
    setRefusal(null);
    setSending(true);
    const response = await fetch(`/api/sheets/${sheet.id}/process`, {
      method: "POST",
    }).catch(() => null);
    if (!response) {
      setSending(false);
      setRefusal({ kind: "error" });
      return;
    }
    const body = await readJson(response);
    setSending(false);
    if (response.ok) {
      const answered = parseSheet((body as { sheet?: unknown } | null)?.sheet);
      if (answered?.id === sheet.id) {
        // The answer carries the processing state; the scale on screen stays as it is.
        onSheetChange({
          ...sheet,
          status: answered.status,
          needsRecalc: answered.needsRecalc,
          elementCount: answered.elementCount,
          groupCount: answered.groupCount,
          confirmedCount: answered.confirmedCount,
          creditReturned: answered.creditReturned,
          dominantShare: answered.dominantShare,
        });
      } else {
        setRefusal({ kind: "error" });
      }
      return;
    }
    setRefusal(refusalFrom(response.status, body));
  }

  const refusalText = refusal
    ? refusal.kind === "trialUsedUp"
      ? fill(copy.process.refused.trialUsedUp, { n: refusal.sheets })
      : copy.process.refused[refusal.kind]
    : null;

  // What the sheet's own state says about the last run: shown again whenever the page is opened.
  const outcome =
    sheet.status === "unsupported_raster"
      ? { text: copy.process.outcome.raster, tone: "plain" as const }
      : sheet.status === "low_diversity"
        ? {
            text: fill(copy.process.outcome.lowDiversity, {
              percent: Math.round((sheet.dominantShare ?? 0) * 100),
            }),
            tone: "plain" as const,
          }
        : sheet.status === "failed"
          ? { text: copy.process.outcome.failed, tone: "error" as const }
          : null;

  const groups =
    sheet.groupCount === 1
      ? copy.process.groupsOne
      : fill(copy.process.groups, { n: number.format(sheet.groupCount) });
  const elements =
    sheet.elementCount === 1
      ? copy.process.elementsOne
      : fill(copy.process.elements, { n: number.format(sheet.elementCount ?? 0) });

  const hint = !hasScale
    ? copy.process.needsScale
    : processed && sheet.needsRecalc
      ? copy.process.recalcHint
      : processed && sheet.creditReturned
        ? copy.process.againReturnedHint
        : processed
          ? copy.process.againHint
          : "";

  return (
    <li
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 text-card-foreground"
      data-testid="sheet-card"
      data-page={sheet.pageNo}
    >
      <div
        className="flex items-center justify-center overflow-hidden rounded-lg border border-border bg-muted"
        style={{ aspectRatio: `${sheet.widthPt} / ${sheet.heightPt}` }}
      >
        {thumbnail ? (
          // reason: a canvas-drawn data URL; next/image cannot optimise it and needs a loader.
          // biome-ignore lint/performance/noImgElement: see above
          <img
            src={thumbnail}
            alt={fill(copy.project.thumbnailAlt, { n: sheet.pageNo, file: fileName })}
            className="h-full w-full object-contain"
            data-testid="sheet-thumbnail"
          />
        ) : (
          <span className="px-2 text-center text-sm text-muted-foreground">
            {thumbnail === null
              ? copy.project.thumbnailUnavailable
              : copy.project.thumbnailLoading}
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-display text-base font-semibold">
          {fill(copy.project.sheet, { n: sheet.pageNo })}
        </h4>
        <span
          role="status"
          aria-live="polite"
          data-testid="sheet-status"
          data-status={sheet.status}
          className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground"
        >
          {copy.process.status[sheet.status]}
        </span>
      </div>

      <ScaleControl
        sheet={sheet}
        sheetNumber={sheet.pageNo}
        copy={copy.scale}
        onSaved={onSheetChange}
      />

      <div className="space-y-2">
        <button
          type="button"
          disabled={!hasScale || sending || active}
          aria-describedby={hint ? hintId : undefined}
          onClick={process}
          className={button.primary}
        >
          {sending
            ? copy.process.sending
            : processed
              ? copy.process.again
              : copy.process.button}
        </button>
        <p
          id={hintId}
          className="text-xs text-muted-foreground"
          data-testid="process-hint"
        >
          {hint}
        </p>
      </div>

      {processed ? (
        <div className="space-y-2">
          <p className="text-sm font-medium" data-testid="sheet-result">
            {groups} · {elements}
          </p>
          {sheet.creditReturned ? (
            <p className="text-sm font-medium" data-testid="sheet-returned">
              {copy.process.creditReturned}
            </p>
          ) : sheet.groupCount > 0 ? (
            <p
              className="text-sm text-muted-foreground"
              data-testid="sheet-review-progress"
            >
              {fill(copy.process.reviewProgress, {
                confirmed: sheet.confirmedCount,
                total: sheet.groupCount,
              })}
            </p>
          ) : null}
          <Link
            href={reviewHref}
            data-testid="sheet-review-link"
            className={`${button.secondary} w-full`}
          >
            {copy.process.review}
          </Link>
        </div>
      ) : null}

      {outcome ? (
        <p
          id={outcomeId}
          data-testid="sheet-outcome"
          className={`text-sm ${
            outcome.tone === "error"
              ? "font-medium text-red-800 dark:text-red-300"
              : "text-card-foreground"
          }`}
        >
          {outcome.text}
        </p>
      ) : null}

      {refusalText ? (
        <div
          role="alert"
          data-testid="process-notice"
          className="space-y-1 rounded-lg border border-red-700 p-3 text-sm font-medium text-red-800 dark:text-red-300"
        >
          <p>{refusalText}</p>
          {refusal?.kind === "noBalance" || refusal?.kind === "trialUsedUp" ? (
            <p>
              <Link
                href={pricingHref}
                className="font-semibold underline underline-offset-4"
              >
                {copy.process.refused.pricing}
              </Link>
            </p>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
