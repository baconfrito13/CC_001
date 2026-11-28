import type { GeometryPackage } from "@/lib/engine/package";
import { styleKey } from "@/lib/engine/style";
import { NO_GROUP } from "@/lib/engine/types";
import type { BBox } from "./transform";

/**
 * Joining what the database says about a group (its style key and kind) with what the geometry
 * package knows (which elements belong to it). Both come from the same run of the engine, so
 * the style key is the join: `styleKey(style)` of the package equals what the executor stored.
 */

export interface GroupKey {
  id: string;
  styleKey: string;
  kind: "area" | "length";
}

const kindOf = (kind: "polygon" | "polyline" | "mixed"): "area" | "length" | null =>
  kind === "polygon" ? "area" : kind === "polyline" ? "length" : null;

const keyOf = (style: string, kind: "area" | "length") => `${kind}\u0000${style}`;

/**
 * Database group id to the index of the group in the package. A group the package does not
 * have (a sheet processed again since, a package from another run) is simply absent: the table
 * still lists it, there is just nothing to highlight.
 */
export function matchGroups(
  rows: readonly GroupKey[],
  pkg: GeometryPackage,
): Map<string, number> {
  const byKey = new Map<string, number>();
  for (const group of pkg.assignment.groups) {
    const kind = kindOf(group.kind);
    const style = group.styleId === null ? undefined : pkg.sheet.styles[group.styleId];
    if (kind && style) byKey.set(keyOf(styleKey(style), kind), group.id);
  }
  const matched = new Map<string, number>();
  for (const row of rows) {
    const index = byKey.get(keyOf(row.styleKey, row.kind));
    if (index !== undefined) matched.set(row.id, index);
  }
  return matched;
}

/** The elements of every group, as one array and the offsets of each group in it. */
export interface GroupElements {
  /** `items[start[g] .. start[g + 1]]` are the element indices of group `g`. */
  start: Uint32Array;
  items: Uint32Array;
}

/** Counting sort: O(elements), no per-group arrays. Elements no group claimed are skipped. */
export function elementsByGroup(groupOf: Uint32Array, groupCount: number): GroupElements {
  const start = new Uint32Array(groupCount + 1);
  for (let element = 0; element < groupOf.length; element += 1) {
    const group = groupOf[element] as number;
    if (group !== NO_GROUP && group < groupCount)
      start[group + 1] = (start[group + 1] as number) + 1;
  }
  for (let group = 0; group < groupCount; group += 1) {
    start[group + 1] = (start[group + 1] as number) + (start[group] as number);
  }
  const items = new Uint32Array(start[groupCount] as number);
  const next = start.slice(0, groupCount);
  for (let element = 0; element < groupOf.length; element += 1) {
    const group = groupOf[element] as number;
    if (group === NO_GROUP || group >= groupCount) continue;
    const at = next[group] as number;
    items[at] = element;
    next[group] = at + 1;
  }
  return { start, items };
}

export function elementsOf(elements: GroupElements, group: number): Uint32Array {
  return elements.items.subarray(
    elements.start[group] as number,
    elements.start[group + 1] as number,
  );
}

/** Box of a group in package coordinates (the header's `bbox`, or computed when it has none). */
export function bboxOfGroup(pkg: GeometryPackage, group: number): BBox | null {
  const known = pkg.assignment.groups[group]?.bbox;
  return known ? [known[0], known[1], known[2], known[3]] : null;
}
