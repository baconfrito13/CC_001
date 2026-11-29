import type {
  MapGroupRecord,
  MapNodeRecord,
  MapUnit,
  ProjectMap,
} from "@/lib/data/types";

/**
 * The arithmetic of the quantity map (US-06). Pure and free of server code: the page computes
 * the totals it shows with it and the export computes the numbers it writes with it, so the
 * screen and the Excel file cannot disagree.
 *
 * Quantities are counted in hundredths of a unit (integers). Each group's contribution is
 * rounded to two decimals first and the article, the chapter total and the Excel cell are sums
 * of those: every number shown is the exact sum of the numbers shown beneath it, which is what
 * the person who has to justify a quantity to a fiscal needs. Money is not involved.
 */

/**
 * The units in the order totals and selects list them. The same list as `MAP_UNITS` of the data
 * layer (a test keeps them equal): this module runs in the browser, which must not load the
 * validation library the data layer's value exports pull in.
 */
export const UNIT_ORDER: readonly MapUnit[] = ["m2", "m", "m3"];

/** Round half up on the second decimal (the `EPSILON` keeps 1.005 from landing on 1.00). */
export const toCents = (value: number): number =>
  Math.round((value + Number.EPSILON) * 100);

export const fromCents = (cents: number): number => cents / 100;

/** A line has a length and nothing else; an area has an area, a perimeter and (with a thickness) a volume. */
export const compatibleUnit = (kind: "area" | "length", unit: MapUnit): boolean =>
  kind === "area" || unit === "m";

export type Contribution =
  | { ok: true; cents: number }
  | { ok: false; reason: "incompatible" | "no_thickness" | "no_measure" };

type Measured = Pick<MapGroupRecord, "kind" | "areaM2" | "perimeterM" | "lengthM">;

/** What one group adds to an article of this unit (and thickness), in hundredths. */
export function contributionOf(
  group: Measured,
  unit: MapUnit,
  thicknessM: number | null,
): Contribution {
  if (!compatibleUnit(group.kind, unit)) return { ok: false, reason: "incompatible" };
  const value = (measure: number | null): Contribution =>
    measure === null || !Number.isFinite(measure)
      ? { ok: false, reason: "no_measure" }
      : { ok: true, cents: toCents(measure) };
  if (unit === "m")
    return value(group.kind === "area" ? group.perimeterM : group.lengthM);
  if (unit === "m2") return value(group.areaM2);
  if (thicknessM === null || !(thicknessM > 0)) {
    return { ok: false, reason: "no_thickness" };
  }
  return group.areaM2 === null || !Number.isFinite(group.areaM2)
    ? { ok: false, reason: "no_measure" }
    : { ok: true, cents: toCents(group.areaM2 * thicknessM) };
}

/** Why a group assigned to an article does or does not count. */
export type LineStatus =
  | "counts"
  | "pending"
  | "rejected"
  | "incompatible"
  | "no_thickness"
  | "no_measure";

export interface ArticleLine {
  group: MapGroupRecord;
  /** What it adds in the article's unit (null when it cannot be computed). */
  cents: number | null;
  status: LineStatus;
}

export interface ArticleSummary {
  node: MapNodeRecord;
  /** The groups assigned to it, in the order of the trace (document, page, group). */
  lines: ArticleLine[];
  /** The article's quantity: the sum of the lines that count. */
  cents: number;
  counted: number;
  uncounted: number;
}

export interface ChapterSummary {
  node: MapNodeRecord;
  articles: ArticleSummary[];
  /** One total per unit present (units are never added together), in the order m², m, m³. */
  totals: { unit: MapUnit; cents: number }[];
}

export interface MapSummary {
  chapters: ChapterSummary[];
  /** Articles whose chapter is missing: kept visible rather than lost (cannot happen through the app). */
  loose: ArticleSummary[];
  /** Lines that count, over the whole map. */
  counted: number;
}

const bySortOrder = (a: MapNodeRecord, b: MapNodeRecord) => a.sortOrder - b.sortOrder;

function lineStatus(
  group: MapGroupRecord,
  contribution: Contribution,
): { status: LineStatus; counts: boolean } {
  if (!contribution.ok) return { status: contribution.reason, counts: false };
  if (group.reviewState === "pending") return { status: "pending", counts: false };
  if (group.reviewState === "rejected") return { status: "rejected", counts: false };
  return { status: "counts", counts: true };
}

/** The tree with every quantity computed (and the trace behind each one). */
export function summarize(map: ProjectMap): MapSummary {
  const rank = new Map<string, number>();
  for (const group of map.groups) {
    if (!rank.has(group.documentId)) rank.set(group.documentId, rank.size);
  }
  const ordered = [...map.groups].sort(
    (a, b) =>
      (rank.get(a.documentId) ?? 0) - (rank.get(b.documentId) ?? 0) ||
      a.pageNo - b.pageNo ||
      a.groupNo - b.groupNo,
  );

  const summarizeArticle = (node: MapNodeRecord): ArticleSummary => {
    const unit = node.unit ?? "m2";
    const lines: ArticleLine[] = [];
    let cents = 0;
    let counted = 0;
    for (const group of ordered) {
      if (group.articleId !== node.id) continue;
      const contribution = contributionOf(group, unit, node.thicknessM);
      const { status, counts } = lineStatus(group, contribution);
      lines.push({ group, cents: contribution.ok ? contribution.cents : null, status });
      if (counts && contribution.ok) {
        cents += contribution.cents;
        counted += 1;
      }
    }
    return { node, lines, cents, counted, uncounted: lines.length - counted };
  };

  const chapters = map.nodes
    .filter((node) => node.kind === "chapter")
    .sort(bySortOrder)
    .map((node): ChapterSummary => {
      const articles = map.nodes
        .filter((child) => child.kind === "article" && child.parentId === node.id)
        .sort(bySortOrder)
        .map(summarizeArticle);
      const totals = UNIT_ORDER.flatMap((unit) => {
        const mine = articles.filter((article) => (article.node.unit ?? "m2") === unit);
        return mine.length === 0
          ? []
          : [{ unit, cents: mine.reduce((sum, article) => sum + article.cents, 0) }];
      });
      return { node, articles, totals };
    });

  const chapterIds = new Set(chapters.map((chapter) => chapter.node.id));
  const loose = map.nodes
    .filter(
      (node) =>
        node.kind === "article" &&
        (node.parentId === null || !chapterIds.has(node.parentId)),
    )
    .sort(bySortOrder)
    .map(summarizeArticle);

  const counted = [...chapters.flatMap((chapter) => chapter.articles), ...loose].reduce(
    (sum, article) => sum + article.counted,
    0,
  );
  return { chapters, loose, counted };
}

/** What stops the export, so the button says why (US-06 criteria 3 and 5). */
export interface ExportBlockers {
  /** No confirmed group is in any article. */
  nothingAssigned: boolean;
  /** The articles without a designation, in the order of the map. */
  missingTitles: string[];
  /** Sheets with a counted group whose scale changed after it was measured. */
  staleSheets: number;
}

export function exportBlockers(summary: MapSummary): ExportBlockers {
  const articles = [
    ...summary.chapters.flatMap((chapter) => chapter.articles),
    ...summary.loose,
  ];
  const stale = new Set<string>();
  for (const article of articles) {
    for (const line of article.lines) {
      if (line.status === "counts" && line.group.needsRecalc)
        stale.add(line.group.sheetId);
    }
  }
  return {
    nothingAssigned: summary.counted === 0,
    missingTitles: articles
      .filter((article) => article.node.title.trim() === "")
      .map((article) => article.node.id),
    staleSheets: stale.size,
  };
}

export const isBlocked = (blockers: ExportBlockers): boolean =>
  blockers.nothingAssigned ||
  blockers.missingTitles.length > 0 ||
  blockers.staleSheets > 0;

/**
 * The code a new chapter (parent null) or article gets: one past the highest number the
 * siblings end with ("1.5" -> "1.6"), under the parent's own code, keeping the width of
 * zero-padded numbers ("05.01" -> "05.02"). Codes are free text, so with no number to go on it
 * counts the siblings.
 */
export function nextCode(
  nodes: readonly MapNodeRecord[],
  parentId: string | null,
): string {
  const parent =
    parentId === null ? undefined : nodes.find((node) => node.id === parentId);
  const siblings = nodes.filter((node) =>
    parentId === null
      ? node.kind === "chapter" && node.parentId === null
      : node.parentId === parentId,
  );
  let highest = 0;
  let width = 0;
  let found = false;
  for (const sibling of siblings) {
    const tail = /(\d+)$/.exec(sibling.code.trim())?.[1];
    if (tail === undefined) continue;
    found = true;
    highest = Math.max(highest, Number(tail));
    if (tail.length > 1 && tail.startsWith("0")) width = Math.max(width, tail.length);
  }
  const next = found ? highest + 1 : siblings.length + 1;
  const number = String(next).padStart(width, "0");
  const prefix = parent && parent.code.trim() !== "" ? `${parent.code.trim()}.` : "";
  return `${prefix}${number}`;
}
