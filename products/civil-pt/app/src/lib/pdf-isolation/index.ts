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
 * deadline (`terminate()` stops even a tight loop) and watches the memory of the process, and
 * stops the job that has been running longest when it passes the ceiling. A job that is stopped
 * is an ordinary failure: a PDF we cannot read (upload) or a sheet that failed and costs nothing
 * (processing).
 */

export interface PdfIsolationOptions {
  /** `worker`: in a thread that can be stopped (production). `inline`: on the caller's thread (unit tests, a debugger). */
  mode: "worker" | "inline";
  /** Hard limit for reading an upload; the finalize request itself is limited to 60 s. */
  inspectDeadlineMs: number;
  /** How long past the engine's own deadline a sheet may still run before its thread is stopped. */
  analyzeGraceMs: number;
  /**
   * Memory ceiling in MB. It is the V8 heap limit of a worker and, watched from outside every
   * quarter of a second, the limit of the whole process while PDFs are being read: the heap limit
   * alone does not stop a file that makes pdf.js allocate buffers outside the heap (measured:
   * 120 MB per second of resident memory with the heap at 8 MB).
   */
  memoryMb: number;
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
class WorkerStopped extends EngineError {
  /** Which limit ended the thread: all three reach the user as the same failure. */
  readonly why: StopWhy;

  constructor(code: EngineErrorCode, message: string, why: StopWhy) {
    super(code, message);
    this.why = why;
  }
}

type StopWhy = "deadline" | "memory_ceiling" | "heap_limit";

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

function stopped(code: EngineErrorCode, what: string, why: StopWhy): WorkerStopped {
  return new WorkerStopped(code, `The PDF worker was stopped: ${what}`, why);
}

/** A thread that ran out of memory or time is ours to report; anything else is a bug. */
function mapWorkerError(error: Error & { code?: string }): Error {
  if (error.code === "ERR_WORKER_OUT_OF_MEMORY") {
    return stopped(
      "too_many_vertices",
      "the thread went over its own heap limit",
      "heap_limit",
    );
  }
  return new Error(`pdf worker crashed: ${error.code ?? error.name}`);
}

const MB = 1024 * 1024;
const WATCH_EVERY_MS = 250;
/**
 * A job is only stopped for memory if the process has also grown this much since it started: a
 * server whose own memory (the data it holds, the other requests) is already over the ceiling must
 * not fail every PDF it is asked to read.
 */
const MIN_GROWTH_MB = 256;
/** After a job is stopped for memory, the memory takes a moment to come back: do not stop a second one at once. */
const CALM_AFTER_STOP_MS = 1_500;

export function createPdfIsolation(options: PdfIsolationOptions): PdfIsolation {
  if (options.mode === "inline") {
    return {
      inspect: (bytes, inspectOptions) => inspectPdf(bytes, inspectOptions),
      analyze: (bytes, analyzeOptions) => analyzeSheet(bytes, analyzeOptions),
    };
  }

  /** The jobs of this instance that are running, oldest first: the first is the one to stop for memory. */
  interface Running {
    stop: () => void;
    /** Resident memory of the process when the job started. */
    rssAtStart: number;
  }
  const running = new Set<Running>();
  let watchdog: ReturnType<typeof setInterval> | undefined;
  let calmUntil = 0;

  function watchMemory() {
    watchdog ??= setInterval(() => {
      if (running.size === 0) {
        clearInterval(watchdog);
        watchdog = undefined;
        return;
      }
      if (Date.now() < calmUntil) return;
      const rss = process.memoryUsage.rss();
      if (rss <= options.memoryMb * MB) return;
      // Sets keep insertion order: the first is the job that started first, the likeliest culprit.
      const oldest = running.values().next().value;
      if (!oldest || rss - oldest.rssAtStart < MIN_GROWTH_MB * MB) return;
      calmUntil = Date.now() + CALM_AFTER_STOP_MS;
      oldest.stop();
    }, WATCH_EVERY_MS);
    watchdog.unref();
  }

  function run<T>(job: PdfJob, deadlineMs: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      // The thread gets its own copy (and owns it): the caller keeps using the bytes it passed.
      const bytes = job.bytes.slice();
      // Turbopack turns this URL into a chunk of its own next to the route's bundles. That the chunk
      // is emitted, shipped with every function that can start it and starts from only those files
      // is checked on every build (V-01: `npm run verify:build`, tests/e2e/qa-v01-worker-build.spec.ts).
      const worker = new Worker(new URL("./worker.ts", import.meta.url), {
        resourceLimits: {
          maxOldGenerationSizeMb: options.memoryMb,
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
        running.delete(entry);
        void worker.terminate();
        outcome();
      };
      const stopForMemory = () =>
        finish(() =>
          reject(
            stopped(
              "too_many_vertices",
              "the process went over its memory ceiling",
              "memory_ceiling",
            ),
          ),
        );
      const entry: Running = {
        stop: stopForMemory,
        rssAtStart: process.memoryUsage.rss(),
      };
      running.add(entry);
      watchMemory();
      const timer = setTimeout(
        () => finish(() => reject(stopped("timeout", "it ran out of time", "deadline"))),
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
          // Out of time, over the process ceiling or over the thread's heap all end as the same
          // failure for the user; which one it was is what an operator needs to tune the limits.
          // One of three fixed words, so it is safe in a log line.
          status: error.why,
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
