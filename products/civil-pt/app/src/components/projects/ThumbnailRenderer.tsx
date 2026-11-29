"use client";

import { useEffect } from "react";
import { renderThumbnails } from "@/lib/pdf-client/thumbnails";

const THUMBNAIL_WIDTH = 280;

/**
 * Draws the thumbnails of one document and reports each one; renders nothing itself. It lives in
 * its own module, loaded in the browser only (`next/dynamic` with `ssr: false` in
 * ProjectWorkspace), so the server never bundles the pdf.js worker URL it refers to.
 */
export default function ThumbnailRenderer({
  documentId,
  pages,
  onThumbnail,
}: {
  documentId: string;
  /** Comma-separated page numbers, e.g. "1,2,3" (a string, so the effect compares by value). */
  pages: string;
  onThumbnail: (pageNo: number, dataUrl: string | null) => void;
}) {
  useEffect(() => {
    const controller = new AbortController();
    const wanted = pages.split(",").map(Number);
    const report = (pageNo: number, dataUrl: string | null) => {
      if (!controller.signal.aborted) onThumbnail(pageNo, dataUrl);
    };
    (async () => {
      // The PDF is read from a signed URL (10 minutes at most), not through the application.
      const response = await fetch(`/api/documents/${documentId}/url`).catch(() => null);
      const body = response?.ok
        ? ((await response.json().catch(() => null)) as { url?: string } | null)
        : null;
      if (controller.signal.aborted) return;
      if (!body?.url) {
        for (const pageNo of wanted) report(pageNo, null);
        return;
      }
      await renderThumbnails({
        url: body.url,
        pages: wanted,
        width: THUMBNAIL_WIDTH,
        signal: controller.signal,
        onThumbnail: report,
      });
    })();
    return () => controller.abort();
  }, [documentId, pages, onThumbnail]);

  return null;
}
