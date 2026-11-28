import { Worker } from "node:worker_threads";
import type { Logger } from "@/lib/core/logger";
import { type InspectOutcome, inspectPdf } from "@/lib/documents/inspect";
import {
  type AnalyzeOptions,
  analyzeSheet,
  ENGINE_ERROR_CODES,
  EngineError,
  type EngineErrorCode,
  type SheetAnalysis,
} from "@/lib/engine";
import type { PdfJob, PdfReply } from "./protocol";

/**
 * Where untrusted PDFs are read (SEC-03, T-04, docs/04-architecture.md section 11).
 *
 * pdf.js runs on whatever thread calls it, and a PDF can ask it for more work than any machine
 * can do: forms that paint each other twice per level are 2^24 drawings from 5 KB (measured:
 * the request thread is blocked for good, its own timers never fire) and the same trick with
 * text takes 3 GB in 30 seconds. A deadline that is only checked between operators cannot
 * interrupt that, and neither can a time limit of the platform without taking every other
 * customer's request down with it.
 *
 * So the file is read in a worker thread that lives for one job: the request thread keeps the
 * deadline (`terminate()` stops even a tight loop), and V8's heap limit of the worker turns an
 * allocation bomb into an error of that one thread instead of a dead server. A job that is
 * stopped is an ordinary failure: a PDF we cannot read (upload) or a sheet that failed and costs
 * nothing (processing).
 */

export interface PdfIsolationOptions {
  /** `worker`: in a thread that can be stopped (production). `inline`: on the caller's thread (unit tests, a debugger). */
  mode: "worker" | "inline";
  /** Hard limit for reading an upload; the finalize request itself is limited to 60 s. */
  inspectDeadlineMs: number;
  /** How long past the engine's own deadline a sheet may still run before its thread is stopped. */
  analyzeGraceMs: number;
  /** V8 old-generation limit of a worker, in MB. */
  heapMb: number;
  /** Workers alive at once in this process; the rest wait their turn. */
  maxWorkers: number;
  log: Logger;
  /** Test seam: Node options for the worker (a loader that reads the app's TypeScript). */
  execArgv?: string[];
}

export interface PdfIsolation {
  inspect(bytes: Uint8Array, options: { maxPages: number }): Promise<InspectOutcome>;
  analyze(bytes: Uint8Array, options: AnalyzeOptions): Promise<SheetAnalysis>;
}

const CODES: ReadonlySet<string> = new Set(ENGINE_ERROR_CODES);

/** What a sheet may run for when the caller names no budget of its own. */
const DEFAULT_ANALYZE_BUDGET_MS = 240_000;

/**
 * An engine error that is the thread being stopped from outside (out of time, out of memory), as
 * opposed to the engine reporting its own limit from inside. Its `name` stays `EngineError`, so
 * the executor's mapping of errors to failure reasons treats both alike.
 */
class WorkerStopped extends EngineError {}

// Route bundles each hold their own copy of this module, but the process is one: the number of
// workers alive is counted once per process (the same device as the executor's sheet slots).
const SLOTS = Symbol.for("rastoplan.pdfWorkers");
interface Slots {
  active: number;
  waiting: (() => void)[];
}
type Holder = { [SLOTS]?: Slots };

function slots(): Slots {
  const holder = globalThis as unknown as Holder; // reason: attaching a private symbol slot
  holder[SLOTS] ??= { active: 0, waiting: [] };
  return holder[SLOTS];
}

async function acquire(max: number): Promise<() => void> {
  const shared = slots();
  if (shared.active >= max) {
    await new Promise<void>((resolve) => shared.waiting.push(resolve));
  } else {
    shared.active += 1;
  }
  // A waiter inherits the slot of the job that just ended, so `active` never dips in between.
  return () => {
    const next = shared.waiting.shift();
    if (next) next();
    else shared.active -= 1;
  };
}

/** What the thread said in the end, as the error the engine would have thrown on this thread. */
function errorOf(reply: Extract<PdfReply, { ok: false }>): Error {
  if (reply.code !== "internal" && CODES.has(reply.code)) {
    return new EngineError(reply.code, reply.message);
  }
  return new Error(`pdf worker failed: ${reply.message}`);
}

function stopped(code: EngineErrorCode, what: string): EngineError {
  return new WorkerStopped(code, `The PDF worker was stopped: ${what}`);
}

/** A thread that ran out of memory or time is ours to report; anything else is a bug. */
function mapWorkerError(error: Error & { code?: string }): Error {
  if (error.code === "ERR_WORKER_OUT_OF_MEMORY") {
    return stopped("too_many_vertices", "it needed more memory than a sheet may use");
  }
  return new Error(`pdf worker crashed: ${error.code ?? error.name}`);
}

export function createPdfIsolation(options: PdfIsolationOptions): PdfIsolation {
  if (options.mode === "inline") {
    return {
      inspect: (bytes, inspectOptions) => inspectPdf(bytes, inspectOptions),
      analyze: (bytes, analyzeOptions) => analyzeSheet(bytes, analyzeOptions),
    };
  }

  function run<T>(job: PdfJob, deadlineMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      // The thread gets its own copy (and owns it): the caller keeps using the bytes it passed.
      const bytes = job.bytes.slice();
      const worker = new Worker(new URL("./worker.ts", import.meta.url), {
        resourceLimits: {
          maxOldGenerationSizeMb: options.heapMb,
          maxYoungGenerationSizeMb: 32,
          stackSizeMb: 4,
        },
        ...(options.execArgv ? { execArgv: options.execArgv } : {}),
      });
      let over = false;
      const finish = (outcome: () => void) => {
        if (over) return;
        over = true;
        clearTimeout(timer);
        void worker.terminate();
        outcome();
      };
      const timer = setTimeout(
        () => finish(() => reject(stopped("timeout", "it ran out of time"))),
        deadlineMs,
      );
      worker.once("message", (reply: PdfReply) =>
        finish(() => (reply.ok ? resolve(reply.value as T) : reject(errorOf(reply)))),
      );
      worker.once("error", (error) => finish(() => reject(mapWorkerError(error))));
      worker.once("exit", (code) =>
        finish(() => reject(new Error(`pdf worker exited with code ${code}`))),
      );
      worker.postMessage({ ...job, bytes }, [bytes.buffer]);
    });
  }

  async function guarded<T>(job: PdfJob, deadlineMs: number): Promise<T> {
    const release = await acquire(options.maxWorkers);
    const started = Date.now();
    try {
      return await run<T>(job, deadlineMs);
    } catch (error) {
      if (error instanceof WorkerStopped) {
        options.log.warn("pdf_worker_stopped", {
          check: job.op,
          error_code: error.code,
          duration_ms: Date.now() - started,
        });
      }
      throw error;
    } finally {
      release();
    }
  }

  return {
    async inspect(bytes, inspectOptions) {
      try {
        return await guarded<InspectOutcome>(
          { op: "inspect", bytes, options: inspectOptions },
          options.inspectDeadlineMs,
        );
      } catch (error) {
        // A file that exhausts the reader is not a PDF this product can measure (US-02 criterion 2).
        if (error instanceof WorkerStopped) return { ok: false, reason: "type" };
        throw error;
      }
    },
    analyze(bytes, analyzeOptions) {
      // `now` is a function and cannot cross to the thread; only the tests of the engine set it.
      const { now: _clock, ...cloneable } = analyzeOptions;
      return guarded<SheetAnalysis>(
        { op: "analyze", bytes, options: cloneable },
        (cloneable.deadlineMs ?? DEFAULT_ANALYZE_BUDGET_MS) + options.analyzeGraceMs,
      );
    },
  };
}
