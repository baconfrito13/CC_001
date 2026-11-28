import "server-only";
import { logger } from "@/lib/core/logger";
import { getEnv } from "@/lib/env";
import { createPdfIsolation, type PdfIsolation } from "./index";

/** The engine's own deadline ends first; this much later its thread is stopped from outside. */
const ANALYZE_GRACE_MS = 10_000;
/** Two sheets per instance (the executor) plus uploads being read: more would only compete for memory. */
const MAX_WORKERS = 4;

let cached: PdfIsolation | undefined;

/** Where this server reads untrusted PDFs, as configured (`PDF_ISOLATION` and its limits). */
export function getPdfIsolation(): PdfIsolation {
  const env = getEnv();
  cached ??= createPdfIsolation({
    mode: env.PDF_ISOLATION,
    inspectDeadlineMs: env.PDF_INSPECT_SECONDS * 1000,
    analyzeGraceMs: ANALYZE_GRACE_MS,
    heapMb: env.PDF_WORKER_HEAP_MB,
    maxWorkers: MAX_WORKERS,
    log: logger,
  });
  return cached;
}
