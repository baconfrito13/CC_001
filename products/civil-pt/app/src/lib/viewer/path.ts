import type { ElementTable } from "@/lib/engine/types";
import { ElementKind } from "@/lib/engine/types";

/**
 * Turning the elements of one group into drawing commands. The target is any object with the
 * three path methods (a `Path2D` in the browser, a recorder in tests), so the loop that matters
 * for the 300 ms of US-05 criterion 6 runs under test, not only in the browser.
 *
 * A group is drawn with three paths, in package coordinates (the canvas matrix does the rest):
 * - `outline`: every ring of every element, stroked;
 * - `solid`: polygons with one ring, filled "nonzero" (overlapping elements do not cancel);
 * - `holey`: polygons with holes, filled "evenodd" (the holes stay empty).
 */

export interface PathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  closePath(): void;
}

export interface GroupPaths<P extends PathSink> {
  outline: P;
  solid: P;
  holey: P;
  /** Elements drawn (a polygon counts once, however many rings it has). */
  elements: number;
}

function addElement(
  table: ElementTable,
  element: number,
  sinks: PathSink[],
  close: boolean,
): void {
  const { ringStart, vertexStart, coords } = table;
  for (
    let ring = ringStart[element] as number;
    ring < (ringStart[element + 1] as number);
    ring += 1
  ) {
    const first = vertexStart[ring] as number;
    const last = vertexStart[ring + 1] as number;
    if (last - first < 2) continue;
    for (const sink of sinks)
      sink.moveTo(coords[2 * first] as number, coords[2 * first + 1] as number);
    for (let vertex = first + 1; vertex < last; vertex += 1) {
      const x = coords[2 * vertex] as number;
      const y = coords[2 * vertex + 1] as number;
      for (const sink of sinks) sink.lineTo(x, y);
    }
    if (close) for (const sink of sinks) sink.closePath();
  }
}

export function buildGroupPaths<P extends PathSink>(
  table: ElementTable,
  elements: ArrayLike<number>,
  create: () => P,
): GroupPaths<P> {
  const paths: GroupPaths<P> = {
    outline: create(),
    solid: create(),
    holey: create(),
    elements: 0,
  };
  for (let i = 0; i < elements.length; i += 1) {
    const element = elements[i] as number;
    const polygon = table.kind[element] === ElementKind.polygon;
    const rings =
      (table.ringStart[element + 1] as number) - (table.ringStart[element] as number);
    if (!polygon) {
      addElement(table, element, [paths.outline], false);
    } else {
      addElement(
        table,
        element,
        [paths.outline, rings > 1 ? paths.holey : paths.solid],
        true,
      );
    }
    paths.elements += 1;
  }
  return paths;
}
