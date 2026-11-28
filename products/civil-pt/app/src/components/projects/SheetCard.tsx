"use client";

import { useState } from "react";
import { button } from "@/components/ui";
import type { ProjectsCopy } from "@/content/app/projects";
import type { PublicSheet } from "@/lib/documents/dto";
import { fill } from "@/lib/format";
import { ScaleControl } from "./ScaleControl";

export type ThumbnailState = string | null | undefined;

/**
 * One sheet of a document: its thumbnail, its state, its scale and the "Processar" button, which
 * stays disabled until the sheet has a scale (US-03 criterion 2). Processing itself arrives with
 * slice S-04: the server answers 501 until then and the card says so in plain words.
 */
export function SheetCard({
  sheet,
  fileName,
  thumbnail,
  copy,
  onSheetChange,
}: {
  sheet: PublicSheet;
  fileName: string;
  /** undefined while it is being drawn, null when it could not be, else a PNG data URL. */
  thumbnail: ThumbnailState;
  copy: ProjectsCopy;
  onSheetChange: (sheet: PublicSheet) => void;
}) {
  const [unavailable, setUnavailable] = useState(false);
  const ready = sheet.scaleRatio !== null;
  const hintId = `process-hint-${sheet.id}`;

  async function process() {
    setUnavailable(false);
    const response = await fetch(`/api/sheets/${sheet.id}/process`, {
      method: "POST",
    }).catch(() => null);
    if (!response || response.status === 501) setUnavailable(true);
  }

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
        <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted-foreground">
          {copy.process.status[sheet.status]}
        </span>
      </div>

      <ScaleControl
        sheet={sheet}
        sheetNumber={sheet.pageNo}
        copy={copy.scale}
        onSaved={onSheetChange}
      />

      <div className="space-y-1">
        <button
          type="button"
          disabled={!ready}
          aria-describedby={hintId}
          onClick={process}
          className={button.primary}
        >
          {copy.process.button}
        </button>
        <p id={hintId} className="text-xs text-muted-foreground">
          {unavailable ? copy.process.unavailable : ready ? "" : copy.process.needsScale}
        </p>
      </div>
    </li>
  );
}
