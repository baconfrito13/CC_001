import { describe, expect, it } from "vitest";
import { inspectPdf } from "@/lib/documents/inspect";
import {
  decodeGeometryPackage,
  gunzipPackage,
  styleKey as styleKeyOf,
} from "@/lib/engine";
import { loadSampleFiles } from "@/lib/sample/files";
import { SAMPLE_GROUPS, SAMPLE_SHEET } from "@/lib/sample/sample-data.generated";
import { SAMPLE_DRAWING, SAMPLE_RATIO, sampleSheet } from "../../fixtures/sample-project";
import { buildSample } from "../../scripts/lib/sample.mts";

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const rectArea = (rects: ReadonlyArray<{ w: number; h: number }>) =>
  sum(rects.map((r) => r.w * r.h));
const rectPerimeter = (rects: ReadonlyArray<{ w: number; h: number }>) =>
  sum(rects.map((r) => 2 * (r.w + r.h)));
const lineLength = (lines: ReadonlyArray<ReadonlyArray<readonly [number, number]>>) =>
  sum(
    lines.flatMap((line) =>
      line.slice(1).map((point, i) => {
        const from = line[i] as readonly [number, number];
        return Math.hypot(point[0] - from[0], point[1] - from[1]);
      }),
    ),
  );

describe("the stored sample sheet (US-11)", () => {
  it("US-11.1: is exactly what the real engine produces today from the synthetic PDF", async () => {
    const built = await buildSample();
    const files = loadSampleFiles();
    expect(Buffer.from(files.pdf).equals(Buffer.from(sampleSheet()))).toBe(true);
    // gzip output differs between zlib builds and the header carries a timing: compare what the
    // package holds (geometry, styles, groups), not its bytes.
    const untimed = (bytes: Uint8Array) => {
      const decoded = decodeGeometryPackage(bytes);
      return {
        ...decoded,
        sheet: { ...decoded.sheet, stats: { ...decoded.sheet.stats, durationMs: 0 } },
      };
    };
    expect(untimed(await gunzipPackage(files.geometry))).toEqual(untimed(built.geometry));
    expect(SAMPLE_GROUPS).toEqual(built.groups);
    expect(SAMPLE_SHEET).toEqual({
      widthPt: Math.round(built.widthPt * 100) / 100,
      heightPt: Math.round(built.heightPt * 100) / 100,
      scaleRatio: SAMPLE_RATIO,
      elementCount: built.elementCount,
      styleCount: built.styleCount,
      dominantShare: built.dominantShare,
    });
  });

  it("US-11.1: has 8 groups, 5 areas and 3 lines, each a different style, and passes the style gate", () => {
    expect(SAMPLE_GROUPS).toHaveLength(8);
    expect(SAMPLE_GROUPS.filter((g) => g.kind === "area")).toHaveLength(5);
    expect(SAMPLE_GROUPS.filter((g) => g.kind === "length")).toHaveLength(3);
    expect(new Set(SAMPLE_GROUPS.map((g) => g.styleKey)).size).toBe(8);
    expect(SAMPLE_SHEET.styleCount).toBe(8);
    expect(SAMPLE_SHEET.dominantShare).toBeLessThan(0.9);
    expect(sum(SAMPLE_GROUPS.map((g) => g.elementCount))).toBe(SAMPLE_SHEET.elementCount);
  });

  it("US-04.1: every quantity is the one drawn at 1:100, to the millimetre", () => {
    const area = (groupElements: number) =>
      SAMPLE_GROUPS.find((g) => g.kind === "area" && g.elementCount === groupElements);
    const d = SAMPLE_DRAWING;
    const expectedAreas = [
      rectArea(d.carriageway),
      rectArea(d.footways),
      rectArea(d.parking),
      rectArea(d.green),
      rectArea(d.demolition),
    ].sort((a, b) => a - b);
    const gotAreas = SAMPLE_GROUPS.filter((g) => g.kind === "area")
      .map((g) => g.areaM2 ?? 0)
      .sort((a, b) => a - b);
    expect(gotAreas.length).toBe(expectedAreas.length);
    gotAreas.forEach((value, i) => {
      expect(value).toBeCloseTo(expectedAreas[i] as number, 3);
    });
    const expectedPerimeters = [
      rectPerimeter(d.carriageway),
      rectPerimeter(d.footways),
      rectPerimeter(d.parking),
      rectPerimeter(d.green),
      rectPerimeter(d.demolition),
    ].sort((a, b) => a - b);
    const gotPerimeters = SAMPLE_GROUPS.filter((g) => g.kind === "area")
      .map((g) => g.perimeterM ?? 0)
      .sort((a, b) => a - b);
    gotPerimeters.forEach((value, i) => {
      expect(value).toBeCloseTo(expectedPerimeters[i] as number, 3);
    });
    const expectedLines = [d.kerbs, d.pipes, d.fences]
      .map((lines) => lineLength(lines as never))
      .sort((a, b) => a - b);
    const gotLines = SAMPLE_GROUPS.filter((g) => g.kind === "length")
      .map((g) => g.lengthM ?? 0)
      .sort((a, b) => a - b);
    gotLines.forEach((value, i) => {
      expect(value).toBeCloseTo(expectedLines[i] as number, 3);
    });
    expect(area(1)?.areaM2).toBeCloseTo(rectArea(d.demolition), 3);
  });

  it("US-11.1: the PDF is a real one-page sheet whose scale note reads 1:100", async () => {
    const result = await inspectPdf(sampleSheet(), { maxPages: 40 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.pageCount).toBe(1);
    expect(result.sheets[0]).toMatchObject({ scaleRatio: 100, scaleSource: "detected" });
  });

  it("the geometry package decodes and its groups carry the stored style keys", async () => {
    const files = loadSampleFiles();
    const decoded = decodeGeometryPackage(await gunzipPackage(files.geometry));
    expect(decoded.assignment.groups).toHaveLength(8);
    const keys = decoded.assignment.groups.map((group) => {
      const style = decoded.sheet.styles[group.styleId ?? -1];
      if (!style) throw new Error("group without a style");
      return styleKeyOf(style);
    });
    expect(new Set(keys)).toEqual(new Set(SAMPLE_GROUPS.map((g) => g.styleKey)));
  });

  it("loadSampleFiles hands out a copy each time, so a storage adapter cannot change it", () => {
    const first = loadSampleFiles();
    first.pdf[0] = 0;
    expect(loadSampleFiles().pdf[0]).toBe(0x25);
  });
});
