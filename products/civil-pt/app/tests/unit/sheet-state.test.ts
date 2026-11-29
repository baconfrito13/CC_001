import { describe, expect, it } from "vitest";
import { POLL_INTERVAL_MS } from "@/components/projects/ProjectWorkspace";
import {
  applyProgress,
  isActive,
  parseSheet,
  parseSheetList,
} from "@/components/projects/sheet-state";
import type { PublicSheet } from "@/lib/documents/dto";

const sheet: PublicSheet = {
  id: "3f2a1c9e-0000-4000-8000-000000000001",
  pageNo: 2,
  widthPt: 1190.55,
  heightPt: 841.89,
  scaleRatio: 100,
  scaleSource: "detected",
  status: "queued",
  needsRecalc: false,
  elementCount: null,
  groupCount: 0,
  confirmedCount: 0,
  creditReturned: false,
  dominantShare: null,
};

describe("reading the sheets the server sends (US-04 criterion 5)", () => {
  it("accepts exactly what the API returns", () => {
    expect(parseSheet(sheet)).toEqual(sheet);
    expect(
      parseSheet({
        ...sheet,
        status: "ready",
        elementCount: 612,
        groupCount: 5,
        confirmedCount: 2,
        creditReturned: true,
        dominantShare: 0.41,
      }),
    ).toMatchObject({
      status: "ready",
      elementCount: 612,
      groupCount: 5,
      confirmedCount: 2,
      creditReturned: true,
      dominantShare: 0.41,
    });
    expect(parseSheet({ ...sheet, scaleRatio: null, scaleSource: null })).toMatchObject({
      scaleRatio: null,
      scaleSource: null,
    });
  });

  it("ignores anything that is not a sheet instead of drawing it", () => {
    for (const bad of [
      null,
      undefined,
      "queued",
      42,
      [],
      {},
      { ...sheet, status: "exploded" },
      { ...sheet, id: 7 },
      { ...sheet, needsRecalc: "no" },
      { ...sheet, groupCount: "3" },
      { ...sheet, confirmedCount: "1" },
      { ...sheet, creditReturned: "yes" },
      { ...sheet, confirmedCount: undefined },
      { ...sheet, elementCount: "many" },
      { ...sheet, dominantShare: Number.NaN },
      { ...sheet, scaleSource: "guessed" },
      { ...sheet, scaleRatio: undefined },
    ]) {
      expect(parseSheet(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it("trusts a list only when every entry is a sheet", () => {
    expect(parseSheetList({ sheets: [sheet, { ...sheet, id: "b" }] })).toHaveLength(2);
    expect(parseSheetList({ sheets: [] })).toEqual([]);
    expect(parseSheetList({ sheets: [sheet, { nope: true }] })).toBeNull();
    expect(parseSheetList({ sheets: "x" })).toBeNull();
    expect(parseSheetList(null)).toBeNull();
    expect(parseSheetList([sheet])).toBeNull();
  });

  it("only queued and processing sheets keep the page polling", () => {
    expect(isActive("queued")).toBe(true);
    expect(isActive("processing")).toBe(true);
    for (const done of [
      "uploaded",
      "ready",
      "failed",
      "unsupported_raster",
      "low_diversity",
    ] as const) {
      expect(isActive(done)).toBe(false);
    }
  });

  it("a poll changes the processing state and result, never the scale the person just saved", () => {
    const onScreen: PublicSheet = {
      ...sheet,
      scaleRatio: 200,
      scaleSource: "manual",
      needsRecalc: true,
    };
    const fromServer: PublicSheet = {
      ...sheet,
      scaleRatio: 100,
      scaleSource: "detected",
      status: "ready",
      needsRecalc: false,
      elementCount: 3,
      groupCount: 3,
      confirmedCount: 1,
      creditReturned: false,
      dominantShare: 0.33,
    };
    expect(applyProgress(onScreen, fromServer)).toEqual({
      ...onScreen,
      status: "ready",
      needsRecalc: false,
      elementCount: 3,
      groupCount: 3,
      confirmedCount: 1,
      creditReturned: false,
      dominantShare: 0.33,
    });
  });

  it("US-04.5: the page asks again at least every 3 seconds", () => {
    expect(POLL_INTERVAL_MS).toBeLessThanOrEqual(3_000);
  });
});
