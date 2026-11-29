"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ProjectsCopy } from "@/content/app/projects";
import type { PublicDocument, PublicSheet } from "@/lib/documents/dto";
import { fill } from "@/lib/format";
import { SheetCard, type ThumbnailState } from "./SheetCard";
import { applyProgress, isActive, parseSheetList } from "./sheet-state";
import { browserTransport, runUpload, type UploadOutcome } from "./upload";

type UploadState =
  | { kind: "idle" }
  | { kind: "uploading"; name: string; percent: number }
  | { kind: "checking"; name: string };

type Notice = "rejected" | "interrupted" | "rate_limited" | "error";

// Browser only: pdf.js and its worker are never part of the server bundle.
const ThumbnailRenderer = dynamic(() => import("./ThumbnailRenderer"), { ssr: false });

function DocumentSection({
  document,
  copy,
  intl,
  pricingHref,
  reviewBase,
  onSheetChange,
}: {
  document: PublicDocument;
  copy: ProjectsCopy;
  intl: string;
  pricingHref: string;
  reviewBase: string;
  onSheetChange: (sheet: PublicSheet) => void;
}) {
  const [thumbnails, setThumbnails] = useState<Record<number, ThumbnailState>>({});
  const pageList = document.sheets.map((sheet) => sheet.pageNo).join(",");
  const onThumbnail = useCallback((pageNo: number, dataUrl: string | null) => {
    setThumbnails((current) => ({ ...current, [pageNo]: dataUrl }));
  }, []);
  const headingId = `document-${document.id}`;
  const megabytes = document.sizeBytes / (1024 * 1024);
  const size =
    megabytes < 1
      ? `${Math.max(1, Math.round(document.sizeBytes / 1024))} KB`
      : `${new Intl.NumberFormat(intl, { maximumFractionDigits: 1 }).format(megabytes)} MB`;
  const pages = document.pageCount ?? document.sheets.length;

  return (
    <section aria-labelledby={headingId} className="space-y-4" data-testid="document">
      <ThumbnailRenderer
        documentId={document.id}
        pages={pageList}
        onThumbnail={onThumbnail}
      />
      <div>
        <h3 id={headingId} className="font-display text-lg font-semibold">
          {document.fileName}
        </h3>
        <p className="text-sm text-muted-foreground">
          {fill(pages === 1 ? copy.project.fileSummaryOne : copy.project.fileSummary, {
            pages,
            size,
          })}
        </p>
      </div>
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {document.sheets.map((sheet) => (
          <SheetCard
            key={sheet.id}
            sheet={sheet}
            fileName={document.fileName}
            thumbnail={thumbnails[sheet.pageNo]}
            copy={copy}
            intl={intl}
            pricingHref={pricingHref}
            reviewHref={`${reviewBase}/${sheet.id}`}
            onSheetChange={onSheetChange}
          />
        ))}
      </ul>
    </section>
  );
}

/** How often the page asks for the state of sheets that are queued or running (US-04.5: ≤ 3 s). */
export const POLL_INTERVAL_MS = 3_000;

/**
 * The body of a project page (US-02, US-03, US-04): the upload control and the documents with
 * their sheets. The PDF goes straight to private storage; this component only ever sends the
 * application small JSON requests. While a sheet is queued or being processed it asks the server
 * for the state of the project's sheets every 3 seconds, so "Em fila", "A processar" and "Pronta"
 * appear without reloading; the work itself runs on the server and does not depend on this page.
 */
export function ProjectWorkspace({
  projectId,
  initialDocuments,
  startNotice,
  copy,
  intl,
  pricingHref,
  reviewBase,
}: {
  projectId: string;
  initialDocuments: PublicDocument[];
  /** The server found an upload that never finished (US-02 criterion 4). */
  startNotice: Notice | null;
  copy: ProjectsCopy;
  intl: string;
  /** Where the quota messages send the person (US-08 criteria 5 and 6). */
  pricingHref: string;
  /** The review pages of the sheets: `<base>/<sheet id>` (US-05). */
  reviewBase: string;
}) {
  const [documents, setDocuments] = useState(initialDocuments);
  const [upload, setUpload] = useState<UploadState>({ kind: "idle" });
  const [notice, setNotice] = useState<Notice | null>(startNotice);
  const noticeRef = useRef<HTMLDivElement>(null);
  const busy = upload.kind !== "idle";

  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  const waiting = documents.some((document) =>
    document.sheets.some((sheet) => isActive(sheet.status)),
  );
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    async function refresh() {
      if (document.hidden) return;
      const response = await fetch(`/api/projects/${projectId}/sheets`, {
        cache: "no-store",
      }).catch(() => null);
      if (stopped || !response?.ok) return;
      const fresh = parseSheetList(await response.json().catch(() => null));
      if (stopped || !fresh) return;
      const byId = new Map(fresh.map((sheet) => [sheet.id, sheet]));
      setDocuments((current) =>
        current.map((entry) => ({
          ...entry,
          sheets: entry.sheets.map((sheet) => {
            const update = byId.get(sheet.id);
            return update ? applyProgress(sheet, update) : sheet;
          }),
        })),
      );
    }
    const timer = setInterval(() => void refresh(), POLL_INTERVAL_MS);
    // Coming back to a tab that was in the background: do not wait for the next tick.
    const onVisible = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [waiting, projectId]);

  function changeSheet(updated: PublicSheet) {
    setDocuments((current) =>
      current.map((document) => ({
        ...document,
        sheets: document.sheets.map((sheet) =>
          sheet.id === updated.id ? updated : sheet,
        ),
      })),
    );
  }

  async function onFile(file: File | undefined) {
    if (!file) return;
    setNotice(null);
    setUpload({ kind: "uploading", name: file.name, percent: 0 });
    const outcome: UploadOutcome = await runUpload({
      projectId,
      file,
      transport: browserTransport,
      onProgress: (fraction) =>
        setUpload({
          kind: "uploading",
          name: file.name,
          percent: Math.round(fraction * 100),
        }),
      onChecking: () => setUpload({ kind: "checking", name: file.name }),
    });
    setUpload({ kind: "idle" });
    if (outcome.status === "ready") {
      setDocuments((current) => [...current, outcome.document]);
    } else {
      setNotice(outcome.status);
    }
  }

  const noticeText: Record<Notice, string> = {
    rejected: copy.project.rejected,
    interrupted: copy.project.interrupted,
    rate_limited: copy.project.tooManyUploads,
    error: copy.project.uploadError,
  };

  return (
    <div className="space-y-10">
      <section
        aria-labelledby="upload-title"
        className="space-y-3 rounded-xl border border-border bg-card p-5"
      >
        <h2 id="upload-title" className="font-display text-xl font-semibold">
          {copy.project.uploadTitle}
        </h2>
        <p id="upload-hint" className="text-sm text-muted-foreground">
          {copy.project.uploadHint}
        </p>
        <div>
          <label htmlFor="upload-file" className="mb-1 block text-sm font-medium">
            {copy.project.chooseFile}
          </label>
          <input
            id="upload-file"
            type="file"
            accept=".pdf,application/pdf"
            disabled={busy}
            aria-describedby="upload-hint"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              void onFile(file);
            }}
            className="block w-full max-w-md text-sm file:mr-4 file:min-h-11 file:cursor-pointer file:rounded-lg file:border-0 file:bg-brand file:px-5 file:py-2.5 file:text-sm file:font-semibold file:text-brand-foreground disabled:opacity-70"
          />
        </div>

        <div role="status" aria-live="polite" className="min-h-6 text-sm">
          {upload.kind === "uploading" ? (
            <div className="space-y-1">
              <p>
                {fill(copy.project.uploading, {
                  name: upload.name,
                  percent: upload.percent,
                })}
              </p>
              <progress
                className="h-2 w-full max-w-md"
                max={100}
                value={upload.percent}
                aria-label={fill(copy.project.uploading, {
                  name: upload.name,
                  percent: upload.percent,
                })}
              />
            </div>
          ) : upload.kind === "checking" ? (
            <p>{fill(copy.project.checking, { name: upload.name })}</p>
          ) : null}
        </div>

        {notice ? (
          <div
            ref={noticeRef}
            tabIndex={-1}
            role="alert"
            data-testid="upload-notice"
            className="flex items-start justify-between gap-3 rounded-lg border border-red-700 bg-card p-3 text-sm font-medium text-red-800 outline-none dark:text-red-300"
          >
            <p>{noticeText[notice]}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              className="min-h-9 shrink-0 rounded-md px-2 underline underline-offset-4"
            >
              {copy.project.dismiss}
            </button>
          </div>
        ) : null}
      </section>

      <section aria-labelledby="sheets-title" className="space-y-6">
        <h2 id="sheets-title" className="font-display text-xl font-semibold">
          {copy.project.sheetsTitle}
        </h2>
        {documents.length === 0 ? (
          <p className="text-muted-foreground">{copy.project.noSheets}</p>
        ) : (
          documents.map((document) => (
            <DocumentSection
              key={document.id}
              document={document}
              copy={copy}
              intl={intl}
              pricingHref={pricingHref}
              reviewBase={reviewBase}
              onSheetChange={changeSheet}
            />
          ))
        )}
      </section>
    </div>
  );
}
