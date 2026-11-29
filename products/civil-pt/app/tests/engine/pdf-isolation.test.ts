import path from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { createLogger, type LogSink } from "@/lib/core/logger";
import { analyzeSheet, EngineError } from "@/lib/engine";
import { createPdfIsolation, type PdfIsolationOptions } from "@/lib/pdf-isolation";
import {
  crossReferenceBomb,
  cyclicPageTree,
  formBomb,
  nestedForms,
  operatorFlood,
  textBomb,
} from "../../fixtures/abuse";
import { vectorA2 } from "../../fixtures/sheets";

/**
 * SEC-03 / T-04 (docs/06-security.md, defect D-003): a PDF that asks pdf.js for more than a
 * machine can give must cost the server one stopped thread, not the server.
 *
 * Measured before the fix, on the request thread: `formBomb(24)` (4.7 KB) never returned and not
 * one timer fired in 40 s; `textBomb(18)` (3.7 KB) took 29 s and 3.2 GB; `formBomb(20)` ran
 * 3.4 s past its own deadline at 1.7 GB. Here the same files are read through the real worker
 * thread, started the way the production build starts it (only the TypeScript loader differs),
 * and the three properties that matter are asserted: the job ends at its deadline, the thread
 * that asked is never blocked, and the failure is the ordinary one for that kind of file.
 */

const loader = pathToFileURL(
  path.resolve(import.meta.dirname, "../../scripts/register-ts-resolver.mjs"),
).href;

const quiet = [
  "--experimental-transform-types",
  "--disable-warning=ExperimentalWarning",
  "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON",
  "--import",
  loader,
];

function world(overrides: Partial<PdfIsolationOptions> = {}) {
  const lines: string[] = [];
  const sink: LogSink = (_level, line) => lines.push(line);
  const isolation = createPdfIsolation({
    mode: "worker",
    inspectDeadlineMs: 20_000,
    analyzeGraceMs: 0,
    memoryMb: 4096,
    maxWorkers: 4,
    log: createLogger(sink),
    execArgv: quiet,
    ...overrides,
  });
  return { isolation, lines };
}

/**
 * Runs `job` while this thread keeps a 50 ms timer: returns the result and the longest gap between
 * two ticks, which is how long any other request on this server would have waited.
 */
async function watched<T>(job: () => Promise<T>) {
  let last = performance.now();
  let longest = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
  }, 50);
  const started = performance.now();
  try {
    const settled = await job().then(
      (value) => ({ value, error: undefined }),
      (error: unknown) => ({ value: undefined, error }),
    );
    return { ...settled, elapsedMs: performance.now() - started, longestGapMs: longest };
  } finally {
    clearInterval(timer);
  }
}

const bytes = (data: Uint8Array) => data;
const MB = 1024 * 1024;

describe("the hostile fixtures are what they say they are", () => {
  it("are small files (the biggest, 3000 nested forms, is half a megabyte)", () => {
    for (const file of [
      cyclicPageTree(),
      formBomb(24),
      textBomb(18),
      nestedForms(3000),
      crossReferenceBomb(5_000_000),
    ]) {
      expect(file.byteLength).toBeLessThan(1_000_000);
    }
  });

  it("a shallow bomb is an ordinary drawing: it opens and measures on the request thread", async () => {
    const result = await analyzeSheet(formBomb(6), { pageNo: 1, scaleRatio: 100 });
    // 2^5 paint operations of the one line the innermost form draws (the first level is the page's).
    expect(result.sheet.elements.count).toBe(32);
    const flood = await analyzeSheet(operatorFlood(3_000), {
      pageNo: 1,
      scaleRatio: 100,
    });
    expect(flood.sheet.elements.count).toBe(1_000);
  });
});

describe("a PDF read in a worker thread (SEC-03)", () => {
  it("gives the same answer as reading it on the request thread", async () => {
    const { isolation } = world();
    const file = vectorA2();
    const inline = await analyzeSheet(file, { pageNo: 1, scaleRatio: 100 });
    const threaded = await isolation.analyze(file, { pageNo: 1, scaleRatio: 100 });
    expect(threaded.outcome).toBe(inline.outcome);
    expect(threaded.sheet.elements.count).toBe(inline.sheet.elements.count);
    expect(Array.from(threaded.sheet.elements.area)).toEqual(
      Array.from(inline.sheet.elements.area),
    );
    expect(threaded.assignment.groups).toEqual(inline.assignment.groups);
    expect(Array.from(threaded.assignment.groupOf)).toEqual(
      Array.from(inline.assignment.groupOf),
    );

    const inspected = await isolation.inspect(file, { maxPages: 40 });
    expect(inspected).toMatchObject({ ok: true, pageCount: 1 });
  });

  it("leaves the caller's bytes alone (the thread gets a copy)", async () => {
    const { isolation } = world();
    const file = vectorA2();
    const before = file.byteLength;
    await isolation.inspect(file, { maxPages: 40 });
    expect(file.byteLength).toBe(before);
    expect(file.buffer.byteLength).toBeGreaterThanOrEqual(before);
    await isolation.analyze(file, { pageNo: 1, scaleRatio: 100 });
    expect(file.byteLength).toBe(before);
  });

  it.each([
    [
      "a page that does not exist",
      () => vectorA2(),
      { pageNo: 99, scaleRatio: 100 },
      "page_out_of_range",
    ],
    [
      "bytes that are not a PDF",
      () => new TextEncoder().encode("not a pdf"),
      { pageNo: 1, scaleRatio: 100 },
      "invalid_pdf",
    ],
    [
      "a scale outside 1:1 to 1:10000",
      () => vectorA2(),
      { pageNo: 1, scaleRatio: 0 },
      "invalid_scale",
    ],
  ] as const)(
    "an engine error crosses with its code: %s",
    async (_name, file, options, code) => {
      const { isolation, lines } = world();
      const failure = await isolation
        .analyze(file(), options)
        .catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(EngineError);
      expect((failure as EngineError).code).toBe(code);
      // The engine ending a job itself is not "a thread was stopped": nothing is logged.
      expect(lines).toEqual([]);
    },
  );

  it("the engine's own deadline, reached inside the thread, is still a plain timeout and not a stop", async () => {
    const { isolation, lines } = world({ analyzeGraceMs: 20_000 });
    const failure = await isolation
      .analyze(operatorFlood(300_000), { pageNo: 1, scaleRatio: 100, deadlineMs: 5 })
      .catch((error: unknown) => error);
    expect((failure as EngineError).code).toBe("timeout");
    expect(lines).toEqual([]);
  });

  it("at most `maxWorkers` threads are alive at once; the others wait their turn", async () => {
    const { isolation } = world({ maxWorkers: 1 });
    const file = vectorA2();
    const slotKey = Symbol.for("rastoplan.pdfWorkers");
    const peek = () =>
      (globalThis as unknown as Record<symbol, { active: number } | undefined>)[slotKey]
        ?.active ?? 0;
    let peak = 0;
    const timer = setInterval(() => {
      peak = Math.max(peak, peek());
    }, 5);
    try {
      const results = await Promise.all([
        isolation.inspect(file, { maxPages: 40 }),
        isolation.inspect(file, { maxPages: 40 }),
        isolation.inspect(file, { maxPages: 40 }),
      ]);
      expect(results.map((result) => result.ok)).toEqual([true, true, true]);
    } finally {
      clearInterval(timer);
    }
    expect(peak).toBe(1);
    expect(peek()).toBe(0);
  });
});

describe("hostile PDFs end at the deadline and never block the thread that asked (SEC-03)", () => {
  it("D-003: a form bomb (2^24 drawings from 4.7 KB) fails its sheet at the hard deadline, while other requests are served", async () => {
    const { isolation, lines } = world();
    const result = await watched(() =>
      isolation.analyze(bytes(formBomb(24)), {
        pageNo: 1,
        scaleRatio: 100,
        deadlineMs: 1_500,
      }),
    );
    expect(result.error).toBeInstanceOf(EngineError);
    expect((result.error as EngineError).code).toBe("timeout");
    // Stopped at the deadline (a little late for the thread to start), not after the bomb finished.
    expect(result.elapsedMs).toBeGreaterThanOrEqual(1_400);
    expect(result.elapsedMs).toBeLessThan(8_000);
    // Any other request on the server would have waited well under a second.
    expect(result.longestGapMs).toBeLessThan(750);
    expect(lines.join("\n")).toContain("pdf_worker_stopped");
    expect(lines.join("\n")).toContain('"check":"analyze"');
    expect(lines.join("\n")).toContain('"error_code":"timeout"');
  }, 30_000);

  it("D-003: a text bomb at upload (reading its text takes 3 GB and 30 s) is refused as a file we cannot read, at the deadline", async () => {
    const { isolation, lines } = world({ inspectDeadlineMs: 1_500 });
    const result = await watched(() =>
      isolation.inspect(bytes(textBomb(22)), { maxPages: 40 }),
    );
    expect(result.error).toBeUndefined();
    expect(result.value).toEqual({ ok: false, reason: "type" });
    expect(result.elapsedMs).toBeLessThan(8_000);
    expect(result.longestGapMs).toBeLessThan(750);
    expect(lines.join("\n")).toContain('"check":"inspect"');
    // The log says which limit ended the thread (here the deadline, not the memory).
    expect(lines.join("\n")).toContain('"status":"deadline"');
  }, 30_000);

  it("D-003: an allocation bomb is stopped when the process passes its memory ceiling, long before its deadline", async () => {
    // The text bomb makes pdf.js take ~120 MB of resident memory a second with the V8 heap at
    // 8 MB, so only a watch from outside can stop it: the ceiling is 350 MB above where this
    // process is now.
    const ceiling = Math.round(process.memoryUsage.rss() / MB) + 350;
    const { isolation, lines } = world({ inspectDeadlineMs: 40_000, memoryMb: ceiling });
    const result = await watched(() =>
      isolation.inspect(bytes(textBomb(22)), { maxPages: 40 }),
    );
    expect(result.value).toEqual({ ok: false, reason: "type" });
    // Before its own 40 s deadline; that it was the memory and not the clock is the `status` below.
    // (10 s on CI, 20 s on a machine with every core busy: 15 s was too close to the first.)
    expect(result.elapsedMs).toBeLessThan(30_000);
    expect(result.longestGapMs).toBeLessThan(750);
    expect(lines.join("\n")).toContain('"error_code":"too_many_vertices"');
    expect(lines.join("\n")).toContain('"status":"memory_ceiling"');
    // The server did not follow the bomb to its gigabytes: it stays near the ceiling it was given.
    await new Promise((resolve) => setTimeout(resolve, 1_500));
    expect(process.memoryUsage.rss() / MB).toBeLessThan(ceiling + 450);
  }, 60_000);

  it("a sheet that runs out of memory fails with the memory-budget code, as a sheet with too many vertices does", async () => {
    const { isolation } = world({
      analyzeGraceMs: 30_000,
      memoryMb: Math.round(process.memoryUsage.rss() / MB) + 350,
    });
    const failure = await isolation
      .analyze(bytes(formBomb(22)), { pageNo: 1, scaleRatio: 100, deadlineMs: 40_000 })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(EngineError);
    expect((failure as EngineError).code).toBe("too_many_vertices");
  }, 60_000);

  it("a server whose own memory is already over the ceiling still reads normal files (only a job that makes the process grow is stopped)", async () => {
    // The ceiling is half of what this process holds right now, so it is over it by a wide margin
    // however much memory the machine gives it. It is also the heap each thread is given, hence the
    // floor: a ceiling so small that the thread itself cannot load pdf.js would test the heap limit,
    // which is what the previous test above is for (it failed on CI with a ceiling of 16 MB).
    const ceiling = Math.max(64, Math.floor(process.memoryUsage.rss() / MB / 2));
    const { isolation, lines } = world({ memoryMb: ceiling });
    const normal = await isolation.inspect(vectorA2(), { maxPages: 40 });
    expect(normal, `ceiling ${ceiling} MB; ${lines.join("\n")}`).toMatchObject({
      ok: true,
    });
    const sheet = await isolation.analyze(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    expect(sheet.outcome, lines.join("\n")).toBe("ready");
  });

  it("a stopped job does not take a healthy one with it: only the job running longest is stopped", async () => {
    const { isolation } = world({
      inspectDeadlineMs: 40_000,
      memoryMb: Math.round(process.memoryUsage.rss() / MB) + 350,
    });
    const [bomb, normal] = await Promise.all([
      isolation.inspect(bytes(textBomb(22)), { maxPages: 40 }),
      // Starts a moment later, finishes at once, long before memory is a question.
      new Promise((resolve) => setTimeout(resolve, 300)).then(() =>
        isolation.inspect(vectorA2(), { maxPages: 40 }),
      ),
    ]);
    expect(bomb).toEqual({ ok: false, reason: "type" });
    expect(normal).toMatchObject({ ok: true });
  }, 60_000);

  it.each([
    ["a page tree that contains itself", cyclicPageTree],
    [
      "a cross-reference table of five million lines that is not there",
      () => crossReferenceBomb(5_000_000),
    ],
    ["3000 forms inside each other", () => nestedForms(3_000)],
  ] as const)(
    "%s is refused at upload without a thread being stopped",
    async (_name, make) => {
      const { isolation, lines } = world();
      const result = await watched(() => isolation.inspect(make(), { maxPages: 40 }));
      expect(result.error).toBeUndefined();
      expect(result.longestGapMs).toBeLessThan(750);
      expect(lines).toEqual([]);
    },
  );

  it("after the stopped jobs the same server still reads a normal file at once", async () => {
    // The deadline is the bomb's: it must be short for the test to be quick, but the normal file
    // after it also starts a cold thread, which on a busy machine takes more than a second.
    const { isolation, lines } = world({ inspectDeadlineMs: 3_000 });
    await isolation.inspect(bytes(textBomb(22)), { maxPages: 40 });
    const started = performance.now();
    const normal = await isolation.inspect(vectorA2(), { maxPages: 40 });
    expect(normal, lines.join("\n")).toMatchObject({ ok: true });
    expect(performance.now() - started).toBeLessThan(5_000);
  }, 30_000);
});

describe("the inline mode is the engine itself", () => {
  it("reads on the caller's thread, with no worker involved", async () => {
    const isolation = createPdfIsolation({
      mode: "inline",
      inspectDeadlineMs: 1,
      analyzeGraceMs: 0,
      memoryMb: 1,
      maxWorkers: 1,
      log: createLogger(() => {}),
    });
    expect(await isolation.inspect(vectorA2(), { maxPages: 40 })).toMatchObject({
      ok: true,
    });
    expect(
      (await isolation.analyze(vectorA2(), { pageNo: 1, scaleRatio: 100 })).outcome,
    ).toBe("ready");
  });
});
