import type { InspectOutcome } from "@/lib/documents/inspect";
import type { AnalyzeOptions, EngineErrorCode, SheetAnalysis } from "@/lib/engine";

/**
 * What the request thread and the PDF worker thread say to each other (SEC-03, T-04). Only plain
 * data crosses: bytes in, a result or an error code out. No class instances, no functions, no
 * error objects (their prototype does not survive a structured clone).
 */

export type PdfJob =
  | { op: "inspect"; bytes: Uint8Array; options: { maxPages: number } }
  | { op: "analyze"; bytes: Uint8Array; options: AnalyzeOptions };

export type PdfReply =
  | { ok: true; op: "inspect"; value: InspectOutcome }
  | { ok: true; op: "analyze"; value: SheetAnalysis }
  | {
      ok: false;
      /** An engine error code, or `internal` for anything else. */
      code: EngineErrorCode | "internal";
      /** The error class name and message are for the logs only, never for a customer. */
      message: string;
    };
