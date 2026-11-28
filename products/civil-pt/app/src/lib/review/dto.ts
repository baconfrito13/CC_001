import type { ReviewState, SheetGroupRecord, TrustAnswer } from "@/lib/data/types";
import type { PublicSheet } from "@/lib/documents/dto";

/**
 * What the browser gets to see of a sheet's groups and of the review page. No storage path and
 * nothing that names another account: the quantities, the pen the group was drawn with (so the
 * person can match it with the legend) and its review state.
 */
export interface PublicGroup {
  id: string;
  /** What the engine grouped by, so the viewer can find the group's elements in the package. */
  styleKey: string;
  kind: "area" | "length";
  stroke: string | null;
  fill: string | null;
  lineWidthPt: number | null;
  dash: string | null;
  elementCount: number;
  areaM2: number | null;
  perimeterM: number | null;
  lengthM: number | null;
  reviewState: ReviewState;
}

export const toPublicGroup = (group: SheetGroupRecord): PublicGroup => ({
  id: group.id,
  styleKey: group.styleKey,
  kind: group.kind,
  stroke: group.stroke,
  fill: group.fill,
  lineWidthPt: group.lineWidthPt,
  dash: group.dash,
  elementCount: group.elementCount,
  areaM2: group.areaM2,
  perimeterM: group.perimeterM,
  lengthM: group.lengthM,
  reviewState: group.reviewState,
});

/** Everything the review page of one sheet starts from (the server renders it). */
export interface ReviewView {
  sheet: PublicSheet;
  groups: PublicGroup[];
  fileName: string;
  documentId: string;
  projectId: string;
  projectName: string;
  /** The answer already given to the trust question of this sheet (one per sheet). */
  trustAnswer: TrustAnswer | null;
}
