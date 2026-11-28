import { describe, expect, it } from "vitest";
import { styleStrategy } from "@/lib/engine/grouping";
import { decodeGeometryPackage, encodeGeometryPackage } from "@/lib/engine/package";
import { styleKey } from "@/lib/engine/style";
import { ElementKind, NO_GROUP } from "@/lib/engine/types";
import {
  bboxOfGroup,
  elementsByGroup,
  elementsOf,
  matchGroups,
} from "@/lib/viewer/groups";
import { line, sheetFrom, square, style } from "../engine/support";

const styles = [
  style("#ff0000", null, 0.35),
  style("#0000ff", null, 0.5),
  { ...style("#00aa00", "#cfe2f3", 0.25), dash: [3, 2], dashPhase: 1 },
];

function packageOf() {
  const sheet = sheetFrom(
    [
      square(0, 0, 10, 0),
      square(20, 0, 10, 0),
      line(0, 50, 100, 0, 1),
      line(0, 60, 100, 0, 1),
      line(0, 70, 100, 0, 1),
      square(50, 50, 5, 2),
    ],
    styles,
  );
  const assignment = styleStrategy.assign(sheet.elements, sheet.styles);
  return decodeGeometryPackage(encodeGeometryPackage(sheet, assignment));
}

describe("matching the database's groups with the package's (US-05.1)", () => {
  it("finds each group by the style key and the kind the executor stored", () => {
    const pkg = packageOf();
    const rows = [
      { id: "r-area-red", styleKey: styleKey(styles[0] as never), kind: "area" as const },
      {
        id: "r-line-blue",
        styleKey: styleKey(styles[1] as never),
        kind: "length" as const,
      },
      {
        id: "r-area-green",
        styleKey: styleKey(styles[2] as never),
        kind: "area" as const,
      },
    ];
    const matched = matchGroups(rows, pkg);
    expect(matched.size).toBe(3);
    for (const row of rows) {
      const group = pkg.assignment.groups[matched.get(row.id) ?? -1];
      expect(group, row.id).toBeDefined();
      expect(group?.kind).toBe(row.kind === "area" ? "polygon" : "polyline");
      expect(styleKey(pkg.sheet.styles[group?.styleId ?? -1] as never)).toBe(
        row.styleKey,
      );
    }
  });

  it("the same pen as an area and as a line are two groups, matched by kind", () => {
    const same = style("#ff0000", null, 0.35);
    const sheet = sheetFrom([square(0, 0, 10, 0), line(0, 50, 100, 0, 0)], [same]);
    const pkg = decodeGeometryPackage(
      encodeGeometryPackage(sheet, styleStrategy.assign(sheet.elements, sheet.styles)),
    );
    const key = styleKey(same);
    const matched = matchGroups(
      [
        { id: "area", styleKey: key, kind: "area" },
        { id: "length", styleKey: key, kind: "length" },
      ],
      pkg,
    );
    expect(matched.get("area")).not.toBe(matched.get("length"));
    expect(matched.size).toBe(2);
  });

  it("a group the package does not have is left out instead of guessed", () => {
    const pkg = packageOf();
    const matched = matchGroups(
      [
        { id: "ghost", styleKey: "#123456|-|1|@0", kind: "area" },
        { id: "wrong-kind", styleKey: styleKey(styles[0] as never), kind: "length" },
      ],
      pkg,
    );
    expect(matched.size).toBe(0);
  });
});

describe("the elements of each group", () => {
  it("lists every element once, under its group, in drawing order", () => {
    const pkg = packageOf();
    const sorted = elementsByGroup(pkg.assignment.groupOf, pkg.assignment.groups.length);
    let total = 0;
    pkg.assignment.groups.forEach((group, index) => {
      const items = Array.from(elementsOf(sorted, index));
      expect(items, `group ${index}`).toHaveLength(group.count);
      expect(items).toEqual([...items].sort((a, b) => a - b));
      for (const element of items) expect(pkg.assignment.groupOf[element]).toBe(index);
      total += items.length;
    });
    expect(total).toBe(pkg.sheet.elements.count);
  });

  it("skips elements no group claimed and groups that are out of range", () => {
    const groupOf = Uint32Array.from([0, NO_GROUP, 1, 7, 0]);
    const sorted = elementsByGroup(groupOf, 2);
    expect(Array.from(elementsOf(sorted, 0))).toEqual([0, 4]);
    expect(Array.from(elementsOf(sorted, 1))).toEqual([2]);
  });

  it("knows the box of a group, in package coordinates", () => {
    const pkg = packageOf();
    const red = pkg.assignment.groups.find((g) => g.styleId === 0);
    expect(bboxOfGroup(pkg, red?.id ?? -1)).toEqual([0, 0, 30, 10]);
    expect(bboxOfGroup(pkg, 99)).toBeNull();
    expect(pkg.sheet.elements.kind[0]).toBe(ElementKind.polygon);
  });
});
