import type { PublicSheet } from "@/lib/documents/dto";

/**
 * Reading what the server says about a sheet, in the browser. The answers of
 * `POST /api/sheets/:id/process` and `GET /api/projects/:id/sheets` are checked by hand (no
 * schema library in the browser bundle): anything that does not have the expected shape is
 * ignored instead of being drawn on screen.
 */

const STATUSES: ReadonlySet<string> = new Set<PublicSheet["status"]>([
  "uploaded",
  "queued",
  "processing",
  "ready",
  "failed",
  "unsupported_raster",
  "low_diversity",
]);

/** Sheets the server is still working on: the page polls while there is one. */
export const isActive = (status: PublicSheet["status"]): boolean =>
  status === "queued" || status === "processing";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const numberOrNull = (value: unknown): number | null | undefined =>
  value === null
    ? null
    : typeof value === "number" && Number.isFinite(value)
      ? value
      : undefined;

/** One sheet of a response, or null when it is not one. */
export function parseSheet(value: unknown): PublicSheet | null {
  if (!isRecord(value)) return null;
  const {
    id,
    pageNo,
    widthPt,
    heightPt,
    status,
    needsRecalc,
    groupCount,
    confirmedCount,
    creditReturned,
  } = value;
  const scaleRatio = numberOrNull(value.scaleRatio);
  const elementCount = numberOrNull(value.elementCount);
  const dominantShare = numberOrNull(value.dominantShare);
  const source = value.scaleSource;
  if (
    typeof id !== "string" ||
    typeof pageNo !== "number" ||
    typeof widthPt !== "number" ||
    typeof heightPt !== "number" ||
    typeof status !== "string" ||
    !STATUSES.has(status) ||
    typeof needsRecalc !== "boolean" ||
    typeof groupCount !== "number" ||
    typeof confirmedCount !== "number" ||
    typeof creditReturned !== "boolean" ||
    scaleRatio === undefined ||
    elementCount === undefined ||
    dominantShare === undefined ||
    (source !== null && source !== "detected" && source !== "manual")
  ) {
    return null;
  }
  return {
    id,
    pageNo,
    widthPt,
    heightPt,
    scaleRatio,
    scaleSource: source,
    status: status as PublicSheet["status"], // reason: checked against STATUSES just above
    needsRecalc,
    elementCount,
    groupCount,
    confirmedCount,
    creditReturned,
    dominantShare,
  };
}

/** The sheets of a `{ sheets: [...] }` response; a list with a bad entry is not trusted at all. */
export function parseSheetList(value: unknown): PublicSheet[] | null {
  if (!isRecord(value) || !Array.isArray(value.sheets)) return null;
  const sheets: PublicSheet[] = [];
  for (const entry of value.sheets) {
    const sheet = parseSheet(entry);
    if (!sheet) return null;
    sheets.push(sheet);
  }
  return sheets;
}

/**
 * What a poll may change on a sheet already on screen: the processing state and its result. The
 * scale stays as the person last saved it here, so a poll that was already in flight cannot put
 * an older scale back.
 */
export function applyProgress(current: PublicSheet, fresh: PublicSheet): PublicSheet {
  return {
    ...current,
    status: fresh.status,
    needsRecalc: fresh.needsRecalc,
    elementCount: fresh.elementCount,
    groupCount: fresh.groupCount,
    confirmedCount: fresh.confirmedCount,
    creditReturned: fresh.creditReturned,
    dominantShare: fresh.dominantShare,
  };
}
