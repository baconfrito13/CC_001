/**
 * Thumbnails of the sheets of a PDF, drawn in the browser with pdf.js (US-02 criterion 1: no
 * native binary in the function, and the same renderer as the review screen of slice S-05).
 *
 * The PDF is read from a short-lived signed URL, never through the application. pdf.js runs its
 * parser in a Web Worker (`worker-src 'self' blob:` in the CSP). The library is loaded on first
 * use so the sign-in and landing pages never download it.
 */

type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | undefined;

function loadPdfJs(): Promise<PdfJs> {
  loading ??= import("pdfjs-dist").then((library) => {
    // The bundler copies the worker next to the page and gives back its address.
    library.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
    return library;
  });
  return loading;
}

export interface ThumbnailRequest {
  /** Signed download URL of the PDF. */
  url: string;
  /** 1-based page numbers, in the order they should be drawn. */
  pages: readonly number[];
  /** Width of each thumbnail in CSS pixels. */
  width: number;
  signal: AbortSignal;
  /** Called once per page: a PNG data URL, or null when that page could not be drawn. */
  onThumbnail: (pageNo: number, dataUrl: string | null) => void;
}

/**
 * Draws the pages one after the other (a big plan can take a second or two) and reports each as
 * soon as it is ready. Never throws: a document that cannot be opened gives `null` for every
 * page, so the page shows a placeholder instead of an error.
 */
export async function renderThumbnails(request: ThumbnailRequest): Promise<void> {
  const { url, pages, width, signal, onThumbnail } = request;
  let task: ReturnType<PdfJs["getDocument"]> | undefined;
  try {
    const pdfjs = await loadPdfJs();
    if (signal.aborted) return;
    task = pdfjs.getDocument({ url, enableXfa: false });
    const document = await task.promise;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);

    for (const pageNo of pages) {
      if (signal.aborted) break;
      try {
        const page = await document.getPage(pageNo);
        const natural = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({
          scale: (width / natural.width) * pixelRatio,
        });
        const canvas = window.document.createElement("canvas");
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        await page.render({ canvas, viewport }).promise;
        page.cleanup();
        onThumbnail(pageNo, canvas.toDataURL("image/png"));
      } catch {
        onThumbnail(pageNo, null);
      }
    }
  } catch {
    for (const pageNo of pages) if (!signal.aborted) onThumbnail(pageNo, null);
  } finally {
    await task?.destroy().catch(() => undefined);
  }
}
