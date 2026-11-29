import {
  decodeGeometryPackage,
  type GeometryPackage,
  gunzipPackage,
} from "@/lib/engine/package";

/**
 * The geometry package of a sheet, in the browser: ask the server for a short-lived signed URL,
 * download the gzip bytes straight from the private bucket (no function size limit applies), and
 * decode and validate them with the same code that wrote them. Anything unexpected is one of
 * two failures: there is no package to show, or there is one this page cannot read.
 */

export class GeometryLoadError extends Error {
  constructor(readonly code: "unavailable" | "invalid") {
    super(`geometry ${code}`);
    this.name = "GeometryLoadError";
  }
}

/** The most the browser will inflate (the engine's own cap is far larger). */
const MAX_UNCOMPRESSED_BYTES = 256 * 1024 * 1024;

async function signedUrl(sheetId: string, signal: AbortSignal): Promise<string> {
  const response = await fetch(`/api/sheets/${sheetId}/geometry-url`, { signal });
  if (!response.ok) throw new GeometryLoadError("unavailable");
  const body: unknown = await response.json().catch(() => null);
  const url =
    typeof body === "object" && body !== null ? (body as { url?: unknown }).url : null;
  if (typeof url !== "string" || url.length === 0)
    throw new GeometryLoadError("unavailable");
  return url;
}

export async function loadGeometry(
  sheetId: string,
  signal: AbortSignal,
): Promise<GeometryPackage> {
  const url = await signedUrl(sheetId, signal);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new GeometryLoadError("unavailable");
  const compressed = new Uint8Array(await response.arrayBuffer());
  try {
    const bytes = await gunzipPackage(compressed, { maxBytes: MAX_UNCOMPRESSED_BYTES });
    return decodeGeometryPackage(bytes);
  } catch {
    // The engine's errors say what is wrong with the file; the person only needs "cannot read".
    throw new GeometryLoadError("invalid");
  }
}
