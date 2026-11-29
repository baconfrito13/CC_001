/**
 * `npm run verify:build` (after `npm run build`): proves the production build can start the PDF
 * worker (V-01, SEC-03). It checks that the worker chunk exists and that every function that can
 * start it lists it in its file trace, then starts the worker from only the traced files, copied
 * to an empty directory, on the sample sheet. Exits 1 with the reason when any of that fails.
 * The same checks run in `tests/e2e/qa-v01-worker-build.spec.ts`.
 */
import path from "node:path";
import {
  functionsToRun,
  inspectWorkerBuild,
  readsTheSheet,
  runWorkerFromTracedFiles,
} from "../tests/support/worker-build.ts";

const appDir = path.join(import.meta.dirname, "..");
const pdf = path.join(appDir, "fixtures/vector-a2.pdf");

const build = inspectWorkerBuild(appDir);
for (const chunk of build.chunks) console.log(`worker chunk: ${chunk}`);
console.log(`${build.functions.length} functions can start the worker; all trace it.`);
if (build.problems.length > 0) {
  for (const problem of build.problems) console.error(`FAIL ${problem}`);
  process.exit(1);
}

for (const name of functionsToRun(build)) {
  const result = await runWorkerFromTracedFiles(appDir, name, pdf);
  if (!readsTheSheet(result)) {
    console.error(`FAIL ${name}: the worker answered ${JSON.stringify(result)}`);
    process.exit(1);
  }
  console.log(`ok   ${name}: the worker read the sheet from its traced files only`);
}
