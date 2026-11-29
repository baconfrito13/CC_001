"use client";

import {
  type RefObject,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { button } from "@/components/ui";
import type { ReviewCopy } from "@/content/app/review";
import type { GeometryPackage } from "@/lib/engine/package";
import { openPdfPage } from "@/lib/pdf-client/page";
import type { PublicGroup } from "@/lib/review/dto";
import { SheetViewerController } from "@/lib/viewer/controller";
import { loadGeometry } from "@/lib/viewer/geometry-client";
import { matchGroups } from "@/lib/viewer/groups";
import { normalizeRotation, type PageFrame } from "@/lib/viewer/transform";

/** What the review page may ask of the sheet from the keyboard. */
export interface SheetViewerHandle {
  zoomIn(): void;
  zoomOut(): void;
  fit(): void;
  pan(dx: number, dy: number): void;
  focus(): void;
}

/** The group to highlight now. A new `seq` re-centres on it even when the id did not change. */
export interface Selection {
  id: string | null;
  seq: number;
  /** `performance.now()` of the click or key press that chose it (the 300 ms is measured from it). */
  startedAt: number;
}

type Status = "loading" | "ready" | "pdf-error" | "geometry-error" | "both-error";

const ZOOM_STEP = 1.5;

/**
 * The sheet and the highlight of the chosen group (US-05 criteria 1 and 6): the PDF page drawn
 * by pdf.js, a canvas above it with the group's elements, pan and zoom. The drawing is not
 * readable by a screen reader (it is a picture); the table next to it is the accessible view of
 * the same groups, and the buttons and keys here only move the picture.
 */
export default function SheetViewer({
  handle,
  sheetId,
  documentId,
  pageNo,
  fallback,
  groups,
  selection,
  label,
  copy,
}: {
  /** Where the page gets the keyboard commands for the sheet (zoom, fit, pan). */
  handle: RefObject<SheetViewerHandle | null>;
  sheetId: string;
  documentId: string;
  pageNo: number;
  /** The page size the database knows: used when neither the PDF nor the package can say. */
  fallback: PageFrame;
  groups: PublicGroup[];
  selection: Selection;
  label: string;
  copy: ReviewCopy["viewer"];
}) {
  const host = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  const controller = useRef<SheetViewerController | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [renderFailed, setRenderFailed] = useState(false);
  const [pkg, setPkg] = useState<GeometryPackage | null>(null);
  const howToId = useId();

  useImperativeHandle(
    handle,
    () => ({
      zoomIn: () => controller.current?.zoomBy(ZOOM_STEP),
      zoomOut: () => controller.current?.zoomBy(1 / ZOOM_STEP),
      fit: () => controller.current?.fit(),
      pan: (dx, dy) => controller.current?.panBy(dx, dy),
      focus: () => host.current?.focus(),
    }),
    [],
  );

  // Open the sheet: the PDF page and the geometry package, in parallel; either may be missing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the sheet is fixed for this page; `fallback` is a new object on every render
  useEffect(() => {
    const hostElement = host.current;
    const baseCanvas = base.current;
    const overlayCanvas = overlay.current;
    if (!hostElement || !baseCanvas || !overlayCanvas) return;
    const abort = new AbortController();
    const viewer = new SheetViewerController(
      { host: hostElement, base: baseCanvas, overlay: overlayCanvas },
      {
        onRenderError: () => setRenderFailed(true),
        onRendered: () => setRenderFailed(false),
      },
    );
    controller.current = viewer;
    const observer = new ResizeObserver(() => viewer.resize());
    observer.observe(hostElement);
    let page: Awaited<ReturnType<typeof openPdfPage>> | null = null;

    (async () => {
      const [pdf, geometry] = await Promise.allSettled([
        openPdfPage({ documentId, pageNo, signal: abort.signal }),
        loadGeometry(sheetId, abort.signal),
      ]);
      if (abort.signal.aborted) {
        if (pdf.status === "fulfilled") pdf.value.destroy();
        return;
      }
      if (pdf.status === "fulfilled") page = pdf.value;
      const loaded = geometry.status === "fulfilled" ? geometry.value : null;
      const frame: PageFrame = page
        ? page.frame
        : loaded
          ? {
              widthPt: loaded.sheet.page.widthPt,
              heightPt: loaded.sheet.page.heightPt,
              rotate: normalizeRotation(loaded.sheet.page.rotate),
              userUnit: loaded.sheet.page.userUnit,
            }
          : fallback;
      viewer.setPage(frame, page ? page.renderer : null);
      viewer.setGeometry(loaded);
      setPkg(loaded);
      setStatus(
        page && loaded
          ? "ready"
          : page
            ? "geometry-error"
            : loaded
              ? "pdf-error"
              : "both-error",
      );
    })();

    return () => {
      abort.abort();
      observer.disconnect();
      viewer.destroy();
      controller.current = null;
      page?.destroy();
    };
  }, [sheetId, documentId, pageNo]);

  const matched = useMemo(() => (pkg ? matchGroups(groups, pkg) : null), [groups, pkg]);

  // Highlight whatever is chosen, once the package is here. The selection carries when it was
  // asked for, so the time the person waited includes this render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `matched` changes with `groups`, whose review state does not move the highlight
  useEffect(() => {
    const viewer = controller.current;
    if (!viewer || !matched) return;
    const index = selection.id === null ? undefined : matched.get(selection.id);
    viewer.showGroup(index ?? null, {
      recenter: true,
      startedAt: selection.startedAt,
      label: selection.id ?? "",
    });
  }, [selection.id, selection.seq, selection.startedAt, pkg]);

  const message =
    status === "pdf-error"
      ? copy.pdfError
      : status === "geometry-error"
        ? copy.geometryError
        : status === "both-error"
          ? copy.pdfError
          : renderFailed
            ? copy.renderError
            : null;

  return (
    <section aria-label={label} className="space-y-3">
      <div
        role="toolbar"
        aria-label={copy.toolbar}
        className="flex flex-wrap items-center gap-2"
      >
        <button
          type="button"
          onClick={() => controller.current?.zoomBy(1 / ZOOM_STEP)}
          aria-label={copy.zoomOut}
          className={`${button.secondary} min-w-11 px-3`}
        >
          <span aria-hidden="true">−</span>
        </button>
        <button
          type="button"
          onClick={() => controller.current?.zoomBy(ZOOM_STEP)}
          aria-label={copy.zoomIn}
          className={`${button.secondary} min-w-11 px-3`}
        >
          <span aria-hidden="true">+</span>
        </button>
        <button
          type="button"
          onClick={() => controller.current?.fit()}
          className={button.secondary}
        >
          {copy.fit}
        </button>
        {status === "loading" ? (
          <span role="status" className="text-sm text-muted-foreground">
            {copy.loading}
          </span>
        ) : null}
      </div>
      {/* biome-ignore lint/a11y/useSemanticElements: a keyboard-operable region of the page, not a form field group (which is what <fieldset> means) */}
      <div
        ref={host}
        role="group"
        aria-label={label}
        aria-describedby={howToId}
        // The sheet is a picture: it takes the keyboard (arrows pan, + and − zoom) when focused.
        // biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard-operable region, see above
        tabIndex={0}
        data-testid="sheet-viewer"
        data-status={status}
        className="relative h-[55vh] min-h-[20rem] overflow-hidden rounded-xl border border-border bg-muted"
      >
        <div aria-hidden="true" className="absolute inset-0">
          <canvas
            ref={base}
            data-testid="sheet-canvas"
            className="absolute left-0 top-0"
          />
          <canvas
            ref={overlay}
            data-testid="highlight-canvas"
            className="pointer-events-none absolute left-0 top-0"
          />
        </div>
      </div>
      <p id={howToId} className="text-xs text-muted-foreground">
        {copy.howTo}
      </p>
      {message ? (
        <p
          role="alert"
          data-testid="viewer-message"
          className="rounded-lg border border-border p-3 text-sm"
        >
          {message}
        </p>
      ) : null}
    </section>
  );
}
