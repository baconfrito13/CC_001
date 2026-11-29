/**
 * `npm run sample`: regenerate src/lib/sample/sample-data.generated.ts, the measured sheet of the
 * sample project (US-11). `--check` exits 1 when the committed file does not match what the
 * engine produces now.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { buildSample, renderSampleModule } from "./lib/sample.mts";

const target = path.join(
  import.meta.dirname,
  "../src/lib/sample/sample-data.generated.ts",
);
const build = await buildSample();
const text = renderSampleModule(build);

if (process.argv.includes("--check")) {
  const current = existsSync(target) ? readFileSync(target, "utf8") : "";
  // gzip output may differ between zlib builds: compare the groups, not the compressed bytes.
  const strip = (value: string) =>
    value.replace(/SAMPLE_GEOMETRY_GZ_BASE64 = "[^"]*"/, "");
  if (strip(current) !== strip(text)) {
    console.error(
      "src/lib/sample/sample-data.generated.ts is out of date: run `npm run sample`.",
    );
    process.exit(1);
  }
  console.log("src/lib/sample/sample-data.generated.ts is up to date.");
} else {
  writeFileSync(target, text);
  console.log(
    `Wrote the sample sheet: ${build.groups.length} groups, ${build.elementCount} elements, ` +
      `${build.pdf.length} byte PDF, ${build.geometryGz.length} byte geometry package.`,
  );
}
