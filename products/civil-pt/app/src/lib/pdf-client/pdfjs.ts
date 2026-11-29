/**
 * pdf.js in the browser, loaded on first use so the sign-in and landing pages never download it.
 * The thumbnails of the project page and the sheet of the review page share it, and with it the
 * one worker URL the bundler has to know about (`worker-src 'self' blob:` in the CSP).
 */

export type PdfJs = typeof import("pdfjs-dist");

let loading: Promise<PdfJs> | undefined;

export function loadPdfJs(): Promise<PdfJs> {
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
