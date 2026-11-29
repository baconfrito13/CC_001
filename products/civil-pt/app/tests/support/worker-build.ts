import { execFile } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

/**
 * V-01 (docs/06-security.md): the PDF worker (SEC-03, T-04) is started with
 * `new Worker(new URL("./worker.ts", import.meta.url))`, and what that turns into depends on the
 * bundler. The unit test of the worker reads TypeScript through a loader, so it proves nothing
 * about the production build, where Turbopack has to emit the worker as a chunk of its own, point
 * the bundle at it, and the host has to ship it with each function that can start it.
 *
 * Two things are checked here, on the output of `next build`, with Node's own modules only (this
 * file is also run by `npm run verify:build`, with type stripping, right after the build):
 *
 * 1. `inspectWorkerBuild`: the worker chunk exists, and every function whose bundle can start it
 *    lists it in its `.nft.json` trace. The trace is the list of files a host such as Vercel ships
 *    with that function and nothing else: a chunk missing from it is a worker that cannot start
 *    there, which fails closed (no data exposed) but makes upload and processing unusable.
 * 2. `runWorkerFromTracedFiles`: those files, and only those, are copied to an empty directory
 *    outside the project and the worker is started from there on a real PDF (`inspect`, then
 *    `analyze`), the way the host would run it. Anything the worker needs and the trace does not
 *    list (a bundle chunk, the pdf.js package behind the externals symlink) fails the run.
 *
 * What this does not prove: the Vercel runtime itself (Node version, memory, vCPU), which only a
 * preview deployment can show (docs/06-qa-report.md, L-5).
 */

const run = promisify(execFile);

/** The chunk Turbopack emits for `worker.ts`, as the bundles refer to it. */
const WORKER_REFERENCE = /\[worker thread\]-[\w.-]+\.js/g;

export interface TracedFunction {
  /** The entry as the build names it, e.g. `api/documents/[id]/finalize`. */
  name: string;
  /** Files the host ships with this function, absolute. */
  files: string[];
}

export interface WorkerBuild {
  /** Worker chunks on disk, relative to the app directory. */
  chunks: string[];
  /** Functions whose bundle can start a worker, with the chunks (relative to the app directory) they refer to. */
  functions: { name: string; chunks: string[] }[];
  /** Everything that is wrong, in plain words; empty when the build is as it should be. */
  problems: string[];
}

/** The functions that read uploaded PDFs: if one stops referring to the worker, that is a change to review. */
export const EXPECTED_WORKER_FUNCTIONS = [
  "api/documents/[id]/finalize",
  "api/sheets/[id]/process",
  "api/internal/process-queue",
] as const;

function walk(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, found);
    else found.push(full);
  }
  return found;
}

const isWorkerChunk = (file: string) =>
  /^\[worker thread\]-.*\.js$/.test(path.basename(file));
const portable = (relative: string) => relative.split(path.sep).join("/");

/** Every function trace the build wrote (`<entry>.nft.json`), with its files resolved. */
export function readTracedFunctions(appDir: string): TracedFunction[] {
  const server = path.join(appDir, ".next/server");
  if (!existsSync(server)) {
    throw new Error(
      `no production build in ${appDir} (.next/server is missing): run \`npm run build\``,
    );
  }
  const appRoutes = path.join(server, "app");
  return walk(server)
    .filter((file) => file.endsWith(".nft.json"))
    .map((nft) => {
      const listed: { files?: string[] } = JSON.parse(readFileSync(nft, "utf8"));
      const files = (listed.files ?? []).map((entry) =>
        path.resolve(path.dirname(nft), entry),
      );
      const entryFile = nft.replace(/\.nft\.json$/, "");
      const name = portable(
        path.relative(nft.startsWith(appRoutes) ? appRoutes : server, entryFile),
      )
        .replace(/\/route\.js$/, "")
        .replace(/\/page\.js$/, "");
      return { name, files: [entryFile, ...files] };
    });
}

export function inspectWorkerBuild(appDir: string): WorkerBuild {
  const problems: string[] = [];
  const chunksDir = path.join(appDir, ".next/server/chunks");
  const chunks = existsSync(chunksDir)
    ? walk(chunksDir)
        .filter(isWorkerChunk)
        .map((file) => portable(path.relative(appDir, file)))
    : [];
  if (chunks.length === 0) {
    problems.push(
      "no `[worker thread]-*.js` chunk in .next/server/chunks: the bundler did not emit the PDF worker",
    );
  }

  const contents = new Map<string, string>();
  const read = (file: string): string => {
    let text = contents.get(file);
    if (text === undefined) {
      text = existsSync(file) ? readFileSync(file, "utf8") : "";
      contents.set(file, text);
    }
    return text;
  };

  const functions: WorkerBuild["functions"] = [];
  for (const fn of readTracedFunctions(appDir)) {
    const listed = new Set(fn.files);
    // A bundle refers to the worker next to itself: `__dirname + "/[worker thread]-….js"`.
    const referenced = new Set<string>();
    for (const file of fn.files) {
      if (!file.endsWith(".js") || !file.startsWith(`${chunksDir}${path.sep}`)) continue;
      for (const match of read(file).matchAll(WORKER_REFERENCE)) {
        referenced.add(path.join(path.dirname(file), match[0]));
      }
    }
    if (referenced.size === 0) continue;
    functions.push({
      name: fn.name,
      chunks: [...referenced].map((chunk) => portable(path.relative(appDir, chunk))),
    });
    for (const chunk of referenced) {
      const shown = portable(path.relative(appDir, chunk));
      if (!existsSync(chunk)) {
        problems.push(`${fn.name}: refers to ${shown}, which is not on disk`);
      } else if (!listed.has(chunk)) {
        problems.push(
          `${fn.name}: the trace does not list ${shown}, so the host will not ship it`,
        );
      }
    }
  }

  const names = functions.map((fn) => fn.name);
  for (const expected of EXPECTED_WORKER_FUNCTIONS) {
    if (!names.includes(expected)) {
      problems.push(`${expected}: its bundle no longer refers to the PDF worker chunk`);
    }
  }
  return { chunks, functions, problems };
}

/**
 * The functions to start the worker in: the ones that read uploaded PDFs, then one more for every
 * other worker chunk (pages are bundled apart from route handlers and get a chunk of their own).
 */
export function functionsToRun(build: WorkerBuild): string[] {
  const chosen = EXPECTED_WORKER_FUNCTIONS.filter((name) =>
    build.functions.some((fn) => fn.name === name),
  ) as string[];
  const covered = new Set(
    build.functions.filter((fn) => chosen.includes(fn.name)).flatMap((fn) => fn.chunks),
  );
  for (const fn of build.functions) {
    if (fn.chunks.every((chunk) => covered.has(chunk))) continue;
    chosen.push(fn.name);
    for (const chunk of fn.chunks) covered.add(chunk);
  }
  return chosen;
}

/** The harness starts the chunk the way Turbopack's own wrapper does (`workerData.__turbopack_globals__`). */
const HARNESS = `
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";

const [chunk, pdfPath] = process.argv.slice(2);
const pdf = readFileSync(pdfPath);

function ask(op, options) {
  return new Promise((resolve, reject) => {
    const bytes = new Uint8Array(pdf);
    const worker = new Worker(chunk, {
      workerData: { __turbopack_globals__: {} },
      resourceLimits: { maxOldGenerationSizeMb: 1024, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 },
    });
    const timer = setTimeout(() => {
      void worker.terminate();
      reject(new Error("the worker did not answer in 40 s"));
    }, 40_000);
    worker.once("message", (reply) => {
      clearTimeout(timer);
      void worker.terminate();
      resolve(reply);
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    worker.once("exit", (code) => {
      clearTimeout(timer);
      reject(new Error("the worker exited with code " + code + " before it answered"));
    });
    worker.postMessage({ op, bytes, options }, [bytes.buffer]);
  });
}

try {
  const inspect = await ask("inspect", { maxPages: 50 });
  const analyze = await ask("analyze", { pageNo: 1, scaleRatio: 100 });
  console.log(
    JSON.stringify({
      inspect: {
        ok: inspect.ok,
        op: inspect.op,
        value: inspect.value && { ok: inspect.value.ok, pageCount: inspect.value.pageCount },
      },
      analyze: {
        ok: analyze.ok,
        op: analyze.op,
        outcome: analyze.value && analyze.value.outcome,
        message: analyze.message,
      },
    }),
  );
} catch (error) {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
}
`;

export interface WorkerRun {
  inspect: { ok: boolean; op?: string; value?: { ok: boolean; pageCount?: number } };
  analyze: { ok: boolean; op?: string; outcome?: string; message?: string };
}

/** Copies one traced file or link into the replica, keeping its place under the app directory. */
function copyTraced(appDir: string, replica: string, file: string): void {
  const relative = path.relative(appDir, file);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`the trace lists a file outside the app directory: ${file}`);
  }
  const target = path.join(replica, relative);
  mkdirSync(path.dirname(target), { recursive: true });
  const stat = lstatSync(file);
  if (stat.isSymbolicLink()) {
    const link = readlinkSync(file);
    if (path.isAbsolute(link))
      throw new Error(`absolute link in the trace: ${file} -> ${link}`);
    if (!existsSync(target)) symlinkSync(link, target);
  } else if (stat.isDirectory()) {
    cpSync(file, target, { recursive: true, verbatimSymlinks: true });
  } else {
    copyFileSync(file, target);
  }
}

/**
 * Starts the worker of the function `fn` from only the files its trace lists, in an empty
 * directory under the system temp dir, and has it read `pdfPath`. `omit` leaves out the traced
 * files whose path (relative to the app directory) matches, to show that the run can fail.
 */
export async function runWorkerFromTracedFiles(
  appDir: string,
  fn: string,
  pdfPath: string,
  omit: RegExp[] = [],
): Promise<WorkerRun> {
  const traced = readTracedFunctions(appDir).find((candidate) => candidate.name === fn);
  if (!traced) throw new Error(`no function trace named ${fn}`);
  const worker = inspectWorkerBuild(appDir).functions.find((entry) => entry.name === fn)
    ?.chunks[0];
  if (!worker) throw new Error(`${fn} does not refer to a worker chunk`);

  const scratch = mkdtempSync(path.join(os.tmpdir(), "rastoplan-v01-"));
  try {
    const replica = path.join(scratch, "function");
    mkdirSync(replica, { recursive: true });
    for (const file of traced.files) {
      const relative = portable(path.relative(appDir, file));
      if (omit.some((pattern) => pattern.test(relative))) continue;
      if (lstatSync(file, { throwIfNoEntry: false })) copyTraced(appDir, replica, file);
    }
    const harness = path.join(scratch, "harness.mjs");
    writeFileSync(harness, HARNESS);
    try {
      const { stdout } = await run(
        process.execPath,
        [harness, path.join(replica, worker), pdfPath],
        {
          cwd: replica,
          env: { PATH: process.env.PATH ?? "", NODE_ENV: "production" },
          timeout: 60_000,
        },
      );
      return JSON.parse(stdout.trim().split("\n").at(-1) ?? "") as WorkerRun;
    } catch (error) {
      const failure = error as { stderr?: string; message: string };
      const why = (failure.stderr || failure.message).split("\n").slice(0, 6).join(" | ");
      throw new Error(`the worker failed to run from the traced files of ${fn}: ${why}`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** True when `result` is what a healthy worker answers for a one-page vector sheet. */
export function readsTheSheet(result: WorkerRun): boolean {
  return (
    result.inspect.ok &&
    result.inspect.value?.ok === true &&
    result.inspect.value.pageCount === 1 &&
    result.analyze.ok &&
    result.analyze.outcome === "ready"
  );
}
