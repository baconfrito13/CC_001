import { parentPort } from "node:worker_threads";
import { inspectPdf } from "@/lib/documents/inspect";
import { analyzeSheet, ENGINE_ERROR_CODES, type EngineErrorCode } from "@/lib/engine";
import type { PdfJob, PdfReply } from "./protocol";

/**
 * The inside of the PDF worker thread (SEC-03, T-04). One thread does one job and is then
 * terminated by the request thread: pdf.js, which is where an untrusted file can spend minutes or
 * gigabytes, runs here, under a hard deadline and a heap limit the request thread enforces from
 * outside (`index.ts`). This file is only ever started as a `Worker`; nothing imports it.
 */

const CODES: ReadonlySet<string> = new Set(ENGINE_ERROR_CODES);

function failure(error: unknown): PdfReply {
  const named = error instanceof Error ? error : new Error("unknown failure");
  const code = (named as Error & { code?: unknown }).code;
  return {
    ok: false,
    code:
      named.name === "EngineError" && typeof code === "string" && CODES.has(code)
        ? (code as EngineErrorCode) // reason: checked against the known codes just above
        : "internal",
    message: `${named.name}: ${named.message}`.slice(0, 300),
  };
}

async function run(job: PdfJob): Promise<PdfReply> {
  try {
    return job.op === "inspect"
      ? { ok: true, op: "inspect", value: await inspectPdf(job.bytes, job.options) }
      : { ok: true, op: "analyze", value: await analyzeSheet(job.bytes, job.options) };
  } catch (error) {
    return failure(error);
  }
}

if (!parentPort) throw new Error("the PDF worker must be started as a worker thread");
const port = parentPort;
port.once("message", (job: PdfJob) => {
  void run(job).then((reply) => port.postMessage(reply));
});
