import { SAMPLE_GEOMETRY_GZ_BASE64, SAMPLE_PDF_BASE64 } from "./sample-data.generated";

/**
 * The two files of the sample project, decoded once per server process: the synthetic PDF and
 * the geometry package the real engine produced for it (`npm run sample`).
 */
let cached: { pdf: Uint8Array; geometry: Uint8Array } | undefined;

export function loadSampleFiles(): { pdf: Uint8Array; geometry: Uint8Array } {
  cached ??= {
    pdf: new Uint8Array(Buffer.from(SAMPLE_PDF_BASE64, "base64")),
    geometry: new Uint8Array(Buffer.from(SAMPLE_GEOMETRY_GZ_BASE64, "base64")),
  };
  // A copy each time: the storage adapters keep what they are given.
  return { pdf: cached.pdf.slice(), geometry: cached.geometry.slice() };
}
