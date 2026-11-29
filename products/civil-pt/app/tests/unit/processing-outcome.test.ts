import { describe, expect, it } from "vitest";
import { analyzeSheet, EngineError, styleKey } from "@/lib/engine";
import { shareBucketOf } from "@/lib/events";
import {
  failureReasonOf,
  groupsOf,
  roundShare,
  styleCountOf,
} from "@/lib/processing/outcome";
import { vectorA2 } from "../../fixtures/sheets";

describe("what the executor stores for a measured sheet", () => {
  it("US-04.1: polygons become area groups with a perimeter, open lines become length groups", async () => {
    const analysis = await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    const groups = groupsOf(analysis);
    expect(groups).toHaveLength(3);
    const area = groups.filter((g) => g.kind === "area");
    const length = groups.filter((g) => g.kind === "length");
    expect(area).toHaveLength(2);
    expect(length).toHaveLength(1);

    const red = area.find((g) => g.stroke === "#ff0000");
    expect(red).toMatchObject({ elementCount: 1, fill: null, lengthM: null });
    expect(red?.areaM2).toBeCloseTo(12.4 * 8.25, 2);
    expect(red?.perimeterM).toBeCloseTo(2 * (12.4 + 8.25), 2);

    const blue = length[0];
    expect(blue).toMatchObject({
      stroke: "#0000ff",
      areaM2: null,
      perimeterM: null,
      elementCount: 1,
    });
    expect(blue?.lengthM).toBeCloseTo(40, 2);
  });

  it("gives every group the stable key of its style, so a group is recognisable across runs", async () => {
    const analysis = await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    const groups = groupsOf(analysis);
    expect(new Set(groups.map((g) => `${g.styleKey}/${g.kind}`)).size).toBe(
      groups.length,
    );
    for (const group of analysis.assignment.groups) {
      const style = analysis.sheet.styles[group.styleId ?? -1];
      expect(style && groups.some((g) => g.styleKey === styleKey(style))).toBe(true);
    }
    // The same sheet again gives the same keys.
    const again = groupsOf(
      await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 }),
    );
    expect(again.map((g) => g.styleKey)).toEqual(groups.map((g) => g.styleKey));
  });

  it("a style is stored with its pen: width, dash and colours", async () => {
    const analysis = await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    const [first] = groupsOf(analysis);
    expect(first?.lineWidthPt).toBeGreaterThan(0);
    expect(first?.dash).toBeNull();
  });

  it("counts the styles the elements really use", async () => {
    const analysis = await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    expect(styleCountOf(analysis)).toBe(3);
  });

  it("refuses a group that is not made of one style (another strategy ran)", async () => {
    const analysis = await analyzeSheet(vectorA2(), { pageNo: 1, scaleRatio: 100 });
    const [group] = analysis.assignment.groups;
    if (!group) throw new Error("a group was expected");
    const mixed = {
      ...analysis,
      assignment: {
        ...analysis.assignment,
        groups: [{ ...group, kind: "mixed" as const }],
      },
    };
    expect(() => groupsOf(mixed)).toThrow(RangeError);
  });
});

describe("why a run failed (US-04 criterion 4)", () => {
  it("keeps the code of an engine error", () => {
    expect(failureReasonOf(new EngineError("too_many_elements", "x"))).toBe(
      "too_many_elements",
    );
    expect(failureReasonOf(new EngineError("invalid_pdf", "x"))).toBe("invalid_pdf");
  });

  it("recognises an engine error from another bundle by its name and code, not its class", () => {
    class EngineError extends Error {
      code = "timeout";
      constructor() {
        super("deadline");
        this.name = "EngineError";
      }
    }
    expect(failureReasonOf(new EngineError())).toBe("timeout");
  });

  it("calls everything else internal, and never repeats what the error says", () => {
    expect(failureReasonOf(new Error("cannot read planta-do-cliente.pdf"))).toBe(
      "internal",
    );
    expect(failureReasonOf("boom")).toBe("internal");
    expect(failureReasonOf(null)).toBe("internal");
    // An unknown code does not become a reason either.
    const odd = Object.assign(new Error("x"), { name: "EngineError", code: "sql;drop" });
    expect(failureReasonOf(odd)).toBe("internal");
  });
});

describe("numbers that go into rows and events", () => {
  it("rounds a share to the four decimals of the column", () => {
    expect(roundShare(0.95)).toBe(0.95);
    expect(roundShare(0.123456)).toBe(0.1235);
    expect(roundShare(1)).toBe(1);
    expect(roundShare(0)).toBe(0);
  });

  it("puts a share in a ten-point bucket and 100 % in the last one", () => {
    expect(shareBucketOf(0)).toBe("0-10");
    expect(shareBucketOf(0.099)).toBe("0-10");
    expect(shareBucketOf(0.1)).toBe("10-20");
    expect(shareBucketOf(1 / 3)).toBe("30-40");
    expect(shareBucketOf(0.95)).toBe("90-100");
    expect(shareBucketOf(1)).toBe("90-100");
    expect(shareBucketOf(-1)).toBe("0-10");
    expect(shareBucketOf(7)).toBe("90-100");
  });
});
