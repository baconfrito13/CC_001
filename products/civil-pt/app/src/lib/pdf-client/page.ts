import type { PageRenderer } from "@/lib/viewer/controller";
import { normalizeRotation, type PageFrame } from "@/lib/viewer/transform";
import { loadPdfJs } from "./pdfjs";

/**
 * One page of the customer's PDF, opened in the browser for the review (US-05). The whole file
 * is downloaded once from a signed URL and handed to pdf.js as bytes, so a URL that expires
 * after ten minutes cannot break a review that lasts longer.
 */

export interface OpenedPage {
  frame: PageFrame;
  renderer: PageRenderer;
  destroy(): void;
}

export class PdfLoadError extends Error {
  constructor() {
    super("pdf unavailable");
    this.name = "PdfLoadError";
  }
}

async function downloadUrl(documentId: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(`/api/documents/${documentId}/url`, { signal });
  if (!response.ok) throw new PdfLoadError();
  const body: unknown = await response.json().catch(() => null);
  const url =
    typeof body === "object" && body !== null ? (body as { url?: unknown }).url : null;
  if (typeof url !== "string" || url.length === 0) throw new PdfLoadError();
  return url;
}

export async function openPdfPage(input: {
  documentId: string;
  pageNo: number;
  signal: AbortSignal;
}): Promise<OpenedPage> {
  const { documentId, pageNo, signal } = input;
  try {
    const pdfjs = await loadPdfJs();
    const url = await downloadUrl(documentId, signal);
    const response = await fetch(url, { signal });
    if (!response.ok) throw new PdfLoadError();
    const data = new Uint8Array(await response.arrayBuffer());
    const task = pdfjs.getDocument({ data, enableXfa: false });
    const document = await task.promise;
    const page = await document.getPage(pageNo);
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
    const frame: PageFrame = {
      widthPt: x1 - x0,
      heightPt: y1 - y0,
      rotate: normalizeRotation(page.rotate),
      userUnit: page.userUnit,
    };
    const renderer: PageRenderer = {
      render({ canvas, view, pixelRatio }) {
        // The page's top-left corner lands at (view.x, view.y) of the viewer, at view.scale.
        const viewport = page.getViewport({
          scale: view.scale * pixelRatio,
          offsetX: view.x * pixelRatio,
          offsetY: view.y * pixelRatio,
        });
        const rendering = page.render({ canvas, viewport, background: "#ffffff" });
        return {
          done: rendering.promise.then(() => undefined),
          cancel: () => rendering.cancel(),
        };
      },
    };
    return {
      frame,
      renderer,
      destroy: () => {
        void task.destroy().catch(() => undefined);
      },
    };
  } catch (error) {
    if (signal.aborted) throw error;
    throw new PdfLoadError();
  }
}
