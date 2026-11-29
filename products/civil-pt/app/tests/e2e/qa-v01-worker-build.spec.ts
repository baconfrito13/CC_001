import path from "node:path";
import {
  EXPECTED_WORKER_FUNCTIONS,
  functionsToRun,
  inspectWorkerBuild,
  readsTheSheet,
  runWorkerFromTracedFiles,
} from "../support/worker-build";
import {
  chooseFile,
  createProject,
  expect,
  fileOf,
  newEmail,
  plan,
  sheetStates,
  signInViaApi,
  T,
  test,
} from "./app-helpers";

/**
 * V-01 (docs/06-security.md, QA round 2): the PDF worker of SEC-03 has to start in the production
 * build and in the files a host ships with each function. The unit test of the worker reads
 * TypeScript through a loader and proves neither. Everything here runs on the output of the
 * `next build` that this suite serves (`playwright.config.ts`), which is the production build:
 * `PDF_ISOLATION` is not set, so the server uses `worker`, the only value production accepts.
 *
 * What stays outside any local test is the Vercel runtime (docs/06-qa-report.md, L-5): a preview
 * deployment where the sample PDF is uploaded and processed once.
 */

const appDir = path.resolve(process.cwd());
const sheetPdf = path.join(appDir, "fixtures/vector-a2.pdf");
const copy = T.projects.pt;

test.describe("V-01: the PDF worker in the production build", () => {
  test("the build emits the worker chunk and every function that can start it traces it", () => {
    const build = inspectWorkerBuild(appDir);
    expect(build.problems, build.problems.join("\n")).toEqual([]);
    // The route handlers and the pages are bundled apart, each with a worker chunk of its own.
    expect(build.chunks.length).toBeGreaterThanOrEqual(1);
    const names = build.functions.map((fn) => fn.name);
    for (const expected of EXPECTED_WORKER_FUNCTIONS) expect(names).toContain(expected);
  });

  test("the worker starts from only the files the build traces for a function (what the host ships) and reads a sheet", async () => {
    test.setTimeout(120_000);
    const build = inspectWorkerBuild(appDir);
    const names = functionsToRun(build);
    expect(names).toEqual(expect.arrayContaining([...EXPECTED_WORKER_FUNCTIONS]));
    for (const name of names) {
      const result = await runWorkerFromTracedFiles(appDir, name, sheetPdf);
      expect(readsTheSheet(result), `${name}: ${JSON.stringify(result)}`).toBe(true);
    }
  });

  test("the check can fail: without the worker chunk, a bundle chunk or the pdf.js package the worker does not start", async () => {
    test.setTimeout(120_000);
    const fn = "api/documents/[id]/finalize";
    for (const [what, omit, message] of [
      ["the worker chunk", /\[worker thread\]-/, /Cannot find module/],
      [
        "a chunk the worker loads",
        /chunks\/src_lib_/,
        /ChunkLoadError|Cannot find module/,
      ],
      ["the pdf.js package", /node_modules\/pdfjs-dist\//, /pdfjs-dist/],
    ] as const) {
      await expect(
        runWorkerFromTracedFiles(appDir, fn, sheetPdf, [omit]),
        `without ${what}`,
      ).rejects.toThrow(message);
    }
  });

  test("a normal upload and processing on the production server (PDF_ISOLATION unset) ends with a measured sheet", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const state = await page.request.get("/api/dev/state?isolation");
    expect(state.status()).toBe(200);
    expect(await state.json()).toEqual({ pdfIsolation: "worker" });

    await signInViaApi(page, newEmail());
    const project = await createProject(page, "Moradia T3");
    await page.goto(project.url);
    const uploaded = await chooseFile(page, fileOf("planta.pdf", plan(1)));
    expect(uploaded.status).toBe(201);
    // The upload was read by the worker: the sheet exists with its size and scale.
    await expect(page.getByTestId("sheet-card")).toHaveCount(1, { timeout: 30_000 });
    expect(await sheetStates(page, project.id)).toHaveLength(1);

    await page
      .getByTestId("sheet-card")
      .getByRole("button", { name: copy.process.button, exact: true })
      .click();
    // The sheet was measured by the worker: "Pronta" with what it found.
    await expect(page.getByTestId("sheet-status")).toHaveAttribute(
      "data-status",
      "ready",
      {
        timeout: 60_000,
      },
    );
    await expect(page.getByTestId("sheet-result")).toHaveText("3 grupos · 3 elementos");
  });
});
