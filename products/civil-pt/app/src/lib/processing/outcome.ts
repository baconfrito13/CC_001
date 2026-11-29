import type { NewSheetGroup } from "@/lib/data/types";
import {
  ENGINE_ERROR_CODES,
  type EngineErrorCode,
  type GroupInfo,
  type SheetAnalysis,
  styleKey,
} from "@/lib/engine";
import type { ProcessingFailure } from "@/lib/events";

/**
 * What the executor does with an engine result: pure functions, so every branch of the mapping
 * (US-04 criteria 2, 4 and 6; docs/05-build.md section 5.5) is tested without a PDF or a store.
 */

/** A sheet row keeps the share with four decimals (`numeric(5,4)`). */
export const roundShare = (share: number): number => Math.round(share * 10_000) / 10_000;

const ENGINE_CODES: ReadonlySet<string> = new Set(ENGINE_ERROR_CODES);

/**
 * The reason to record for a thrown error. By name and `code`, not `instanceof`: every route
 * bundle of the application holds its own copy of the class (docs/05-build.md decision 45).
 */
export function failureReasonOf(error: unknown): ProcessingFailure {
  if (error instanceof Error && error.name === "EngineError") {
    const code = (error as Error & { code?: unknown }).code;
    if (typeof code === "string" && ENGINE_CODES.has(code)) {
      return code as EngineErrorCode; // reason: checked against the known codes just above
    }
  }
  return "internal";
}

/**
 * The groups to store: polygons give an area and a perimeter, open lines a length. The style
 * strategy only ever makes pure groups; a mixed one means a different strategy ran, which this
 * executor never asks for.
 */
export function groupsOf(analysis: SheetAnalysis): NewSheetGroup[] {
  const { styles } = analysis.sheet;
  return analysis.assignment.groups.map((group: GroupInfo) => {
    const style = group.styleId === null ? undefined : styles[group.styleId];
    if (!style || group.kind === "mixed") {
      throw new RangeError("the style strategy produced a group without a single style");
    }
    const polygon = group.kind === "polygon";
    return {
      styleKey: styleKey(style),
      kind: polygon ? "area" : "length",
      stroke: style.stroke,
      fill: style.fill,
      lineWidthPt: style.stroke === null ? null : style.widthPt,
      dash: style.dash.length === 0 ? null : style.dash.join(","),
      elementCount: group.count,
      areaM2: polygon ? group.areaM2 : null,
      perimeterM: polygon ? group.lengthM : null,
      lengthM: polygon ? null : group.lengthM,
    };
  });
}

/** How many distinct styles the sheet's elements use. */
export function styleCountOf(analysis: SheetAnalysis): number {
  const used = new Set<number>();
  const { style, count } = analysis.sheet.elements;
  for (let element = 0; element < count; element += 1) used.add(style[element] as number);
  return used.size;
}
