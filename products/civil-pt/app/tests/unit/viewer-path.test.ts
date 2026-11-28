import { describe, expect, it } from "vitest";
import { styleStrategy } from "@/lib/engine/grouping";
import { ElementKind } from "@/lib/engine/types";
import { elementsByGroup, elementsOf } from "@/lib/viewer/groups";
import { buildGroupPaths, type PathSink } from "@/lib/viewer/path";
import { line, sheetFrom, square, style, type TestElement } from "../engine/support";

/** Records the commands instead of drawing them. */
class Recorder implements PathSink {
  readonly commands: string[] = [];
  moveTo(x: number, y: number) {
    this.commands.push(`M${x},${y}`);
  }
  lineTo(x: number, y: number) {
    this.commands.push(`L${x},${y}`);
  }
  closePath() {
    this.commands.push("Z");
  }
}

const sheetOf = (elements: TestElement[]) =>
  sheetFrom(elements, [style("#ff0000"), style("#0000ff")]);

const all = (count: number) => Uint32Array.from({ length: count }, (_, i) => i);

describe("the paths a highlight is drawn with (US-05.1)", () => {
  it("draws a polygon closed and an open line open, both in the outline", () => {
    const sheet = sheetOf([square(0, 0, 10, 0), line(0, 50, 100, 0, 1)]);
    const paths = buildGroupPaths(sheet.elements, all(2), () => new Recorder());
    expect(paths.outline.commands).toEqual([
      "M0,0",
      "L10,0",
      "L10,10",
      "L0,10",
      "Z",
      "M0,50",
      "L100,50",
    ]);
    expect(paths.elements).toBe(2);
  });

  it("fills a polygon with one ring as 'solid' and keeps the line out of every fill", () => {
    const sheet = sheetOf([square(0, 0, 10, 0), line(0, 50, 100, 0, 1)]);
    const paths = buildGroupPaths(sheet.elements, all(2), () => new Recorder());
    expect(paths.solid.commands).toEqual(["M0,0", "L10,0", "L10,10", "L0,10", "Z"]);
    expect(paths.holey.commands).toEqual([]);
  });

  it("a slab with a hole goes to 'holey' with both rings, so the even-odd fill leaves the hole empty", () => {
    const slab: TestElement = {
      kind: ElementKind.polygon,
      style: 0,
      area: 84,
      length: 56,
      rings: [
        [0, 0, 10, 0, 10, 10, 0, 10],
        [3, 3, 3, 7, 7, 7, 7, 3],
      ],
    };
    const sheet = sheetOf([slab]);
    const paths = buildGroupPaths(sheet.elements, all(1), () => new Recorder());
    expect(paths.holey.commands.filter((c) => c === "Z")).toHaveLength(2);
    expect(paths.holey.commands.filter((c) => c.startsWith("M"))).toEqual([
      "M0,0",
      "M3,3",
    ]);
    expect(paths.solid.commands).toEqual([]);
    expect(paths.outline.commands).toEqual(paths.holey.commands);
  });

  it("draws only the elements it is given, in the order it is given them", () => {
    const sheet = sheetOf([square(0, 0, 1, 0), square(10, 0, 1, 0), square(20, 0, 1, 0)]);
    const paths = buildGroupPaths(sheet.elements, [2, 0], () => new Recorder());
    expect(paths.outline.commands.filter((c) => c.startsWith("M"))).toEqual([
      "M20,0",
      "M0,0",
    ]);
    expect(paths.elements).toBe(2);
  });

  it("an empty group is an empty path, not an error", () => {
    const sheet = sheetOf([square(0, 0, 1, 0)]);
    const paths = buildGroupPaths(sheet.elements, [], () => new Recorder());
    expect(paths.outline.commands).toEqual([]);
    expect(paths.elements).toBe(0);
  });
});

describe("US-05.6: building the highlight of a sheet with 50,000 elements in 12 groups", () => {
  // A counting sink instead of a recorder: no allocation, so this times the loop itself.
  class Counter implements PathSink {
    commands = 0;
    moveTo() {
      this.commands += 1;
    }
    lineTo() {
      this.commands += 1;
    }
    closePath() {
      this.commands += 1;
    }
  }

  const GROUPS = 12;
  const ELEMENTS = 50_000;
  const styles = Array.from({ length: GROUPS }, (_, i) =>
    style(`#${(i * 20).toString(16).padStart(2, "0")}8040`, null, 0.25 + i / 100),
  );
  const elements: TestElement[] = Array.from({ length: ELEMENTS }, (_, i) =>
    i % 3 === 0
      ? line((i % 500) * 2, Math.floor(i / 500) * 2, 5, 1, i % GROUPS)
      : square((i % 500) * 2, Math.floor(i / 500) * 2, 1.5, i % GROUPS),
  );
  const sheet = sheetFrom(elements, styles);
  const assignment = styleStrategy.assign(sheet.elements, sheet.styles);

  it("sorts the elements into their groups and builds every group's paths well inside 300 ms", () => {
    const started = performance.now();
    const sorted = elementsByGroup(assignment.groupOf, assignment.groups.length);
    const sortMs = performance.now() - started;
    expect(assignment.groups.length).toBe(GROUPS);
    expect(sortMs).toBeLessThan(150);

    // 20 repetitions across 5 groups, as the criterion says: the p95 is what is compared.
    const times: number[] = [];
    for (let repetition = 0; repetition < 20; repetition += 1) {
      const group = repetition % 5;
      const t0 = performance.now();
      const built = buildGroupPaths(
        sheet.elements,
        elementsOf(sorted, group),
        () => new Counter(),
      );
      times.push(performance.now() - t0);
      expect(built.elements).toBe(assignment.groups[group]?.count);
      expect(built.outline.commands).toBeGreaterThan(0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1] ?? Number.POSITIVE_INFINITY;
    // The browser does the drawing itself; building must leave most of the 300 ms to it.
    expect(p95).toBeLessThan(100);
  });
});
