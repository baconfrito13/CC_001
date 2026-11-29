import { describe, expect, it } from "vitest";
import type { MapGroupRecord, MapNodeRecord, ProjectMap } from "@/lib/data/types";
import { MAP_UNITS } from "@/lib/data/types";
import {
  compatibleUnit,
  contributionOf,
  exportBlockers,
  fromCents,
  nextCode,
  summarize,
  toCents,
  UNIT_ORDER,
} from "@/lib/map/quantities";

let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const chapter = (over: Partial<MapNodeRecord> = {}): MapNodeRecord => ({
  id: uid(),
  parentId: null,
  kind: "chapter",
  code: "1",
  title: "Pavimentos",
  unit: null,
  thicknessM: null,
  sortOrder: 1,
  ...over,
});

const article = (
  parent: MapNodeRecord,
  over: Partial<MapNodeRecord> = {},
): MapNodeRecord => ({
  id: uid(),
  parentId: parent.id,
  kind: "article",
  code: "1.1",
  title: "Pavimento em betão betuminoso",
  unit: "m2",
  thicknessM: null,
  sortOrder: 1,
  ...over,
});

const area = (
  over: Partial<MapGroupRecord> & Pick<MapGroupRecord, "areaM2">,
): MapGroupRecord => ({
  id: uid(),
  sheetId: "sheet-1",
  documentId: "doc-1",
  fileName: "planta.pdf",
  pageNo: 1,
  groupNo: 1,
  kind: "area",
  stroke: "#ff0000",
  fill: null,
  elementCount: 1,
  perimeterM: 40,
  lengthM: null,
  reviewState: "confirmed",
  articleId: null,
  needsRecalc: false,
  ...over,
});

const lineGroup = (lengthM: number, over: Partial<MapGroupRecord> = {}) =>
  ({
    ...area({ areaM2: null }),
    kind: "length",
    perimeterM: null,
    lengthM,
    ...over,
  }) as MapGroupRecord;

describe("the units", () => {
  it("the browser's list of units is the data layer's", () => {
    expect([...UNIT_ORDER]).toEqual([...MAP_UNITS]);
  });
});

describe("US-06: money-free arithmetic in hundredths", () => {
  it("rounds half up on the second decimal and is exact for sums of two-decimal values", () => {
    expect(toCents(100)).toBe(10_000);
    expect(toCents(1.005)).toBe(101);
    expect(toCents(0.004)).toBe(0);
    expect(toCents(0.005)).toBe(1);
    expect(fromCents(16_000)).toBe(160);
    expect(fromCents(801)).toBe(8.01);
    // 0.1 + 0.2 style float noise cannot reach a total: the sums are integers.
    expect(fromCents(toCents(0.1) + toCents(0.2))).toBe(0.3);
  });
});

describe("US-06: which measure of a group a unit counts", () => {
  it("an area is counted as m², as its perimeter in m, or times a thickness in m³", () => {
    const group = area({ areaM2: 100, perimeterM: 40 });
    expect(contributionOf(group, "m2", null)).toEqual({ ok: true, cents: 10_000 });
    expect(contributionOf(group, "m", null)).toEqual({ ok: true, cents: 4_000 });
    expect(contributionOf(group, "m3", 0.05)).toEqual({ ok: true, cents: 500 });
  });

  it("a line is counted in m only", () => {
    const group = lineGroup(25.126);
    expect(contributionOf(group, "m", null)).toEqual({ ok: true, cents: 2_513 });
    expect(contributionOf(group, "m2", null)).toEqual({
      ok: false,
      reason: "incompatible",
    });
    expect(contributionOf(group, "m3", 0.1)).toEqual({
      ok: false,
      reason: "incompatible",
    });
    expect(compatibleUnit("length", "m")).toBe(true);
    expect(compatibleUnit("length", "m2")).toBe(false);
    expect(compatibleUnit("length", "m3")).toBe(false);
    expect(compatibleUnit("area", "m2")).toBe(true);
    expect(compatibleUnit("area", "m")).toBe(true);
    expect(compatibleUnit("area", "m3")).toBe(true);
  });

  it("a volume without a thickness cannot be computed, never counted as zero", () => {
    expect(contributionOf(area({ areaM2: 100 }), "m3", null)).toEqual({
      ok: false,
      reason: "no_thickness",
    });
    expect(contributionOf(area({ areaM2: 100 }), "m3", 0)).toEqual({
      ok: false,
      reason: "no_thickness",
    });
  });

  it("a measure the group lacks is reported, not counted as zero", () => {
    expect(contributionOf(area({ areaM2: null }), "m2", null)).toEqual({
      ok: false,
      reason: "no_measure",
    });
    expect(contributionOf(area({ areaM2: 10, perimeterM: null }), "m", null)).toEqual({
      ok: false,
      reason: "no_measure",
    });
  });

  it("rounds each group before it is added, so what is shown always adds up", () => {
    // 0.333 m² x 3 groups: 0.33 each, 0.99 in total (not 1.00 from 0.999).
    const groups = [0.333, 0.333, 0.333].map((areaM2) => area({ areaM2 }));
    const cap = chapter();
    const art = article(cap);
    const summary = summarize({
      nodes: [cap, art],
      groups: groups.map((g) => ({ ...g, articleId: art.id })),
    });
    expect(summary.chapters[0]?.articles[0]?.cents).toBe(99);
  });
});

describe("US-06.1: an article adds up the confirmed groups assigned to it", () => {
  it("US-06.1: two groups of 100.00 and 60.00 m² give 160.00 m²; thickness 0.05 m and unit m³ give 8.00 m³", () => {
    const cap = chapter();
    const art = article(cap, { code: "1.1" });
    const groups = [
      area({ areaM2: 100, articleId: art.id, groupNo: 1 }),
      area({ areaM2: 60, articleId: art.id, groupNo: 2 }),
    ];
    const asM2 = summarize({ nodes: [cap, art], groups });
    const a = asM2.chapters[0]?.articles[0];
    expect(fromCents(a?.cents ?? -1)).toBe(160);
    expect(a?.counted).toBe(2);

    const volume = { ...art, unit: "m3" as const, thicknessM: 0.05 };
    const asM3 = summarize({ nodes: [cap, volume], groups });
    expect(fromCents(asM3.chapters[0]?.articles[0]?.cents ?? -1)).toBe(8);
  });

  it("a rejected or undecided group stays in the trace and counts for nothing", () => {
    const cap = chapter();
    const art = article(cap);
    const groups = [
      area({ areaM2: 100, articleId: art.id, reviewState: "confirmed" }),
      area({ areaM2: 60, articleId: art.id, reviewState: "rejected", groupNo: 2 }),
      area({ areaM2: 30, articleId: art.id, reviewState: "pending", groupNo: 3 }),
    ];
    const a = summarize({ nodes: [cap, art], groups }).chapters[0]?.articles[0];
    expect(fromCents(a?.cents ?? -1)).toBe(100);
    expect(a?.counted).toBe(1);
    expect(a?.uncounted).toBe(2);
    expect(a?.lines.map((l) => l.status)).toEqual(["counts", "rejected", "pending"]);
  });

  it("a group a unit cannot measure is shown as such and counts for nothing", () => {
    const cap = chapter();
    const art = article(cap, { unit: "m2" });
    const groups = [
      area({ areaM2: 100, articleId: art.id }),
      lineGroup(40, { articleId: art.id, groupNo: 2 }),
    ];
    const a = summarize({ nodes: [cap, art], groups }).chapters[0]?.articles[0];
    expect(fromCents(a?.cents ?? -1)).toBe(100);
    expect(a?.lines.map((l) => l.status)).toEqual(["counts", "incompatible"]);
  });

  it("a volume article without a thickness counts nothing and says why", () => {
    const cap = chapter();
    const art = article(cap, { unit: "m3", thicknessM: null });
    const a = summarize({
      nodes: [cap, art],
      groups: [area({ areaM2: 100, articleId: art.id })],
    }).chapters[0]?.articles[0];
    expect(a?.cents).toBe(0);
    expect(a?.lines[0]?.status).toBe("no_thickness");
  });

  it("the lines of an article follow the sheets: file, page, then group number", () => {
    const cap = chapter();
    const art = article(cap);
    const groups = [
      area({ areaM2: 1, articleId: art.id, pageNo: 2, groupNo: 1 }),
      area({ areaM2: 2, articleId: art.id, pageNo: 1, groupNo: 3 }),
      area({ areaM2: 3, articleId: art.id, pageNo: 1, groupNo: 2 }),
    ];
    const lines = summarize({ nodes: [cap, art], groups }).chapters[0]?.articles[0]
      ?.lines;
    expect(lines?.map((l) => [l.group.pageNo, l.group.groupNo])).toEqual([
      [1, 2],
      [1, 3],
      [2, 1],
    ]);
  });
});

describe("US-06.4: a group is in one article only", () => {
  it("a group belongs to the article its article_id names and is counted there once", () => {
    const cap = chapter();
    const a1 = article(cap, { code: "1.1", sortOrder: 1 });
    const a2 = article(cap, { code: "1.2", sortOrder: 2 });
    const group = area({ areaM2: 50, articleId: a2.id });
    const summary = summarize({ nodes: [cap, a1, a2], groups: [group] });
    const [first, second] = summary.chapters[0]?.articles ?? [];
    expect(first?.cents).toBe(0);
    expect(second?.cents).toBe(5_000);
    expect(summary.chapters[0]?.totals).toEqual([{ unit: "m2", cents: 5_000 }]);
  });
});

describe("US-06.2: chapter totals, one per unit (units are never mixed)", () => {
  it("adds the articles of a chapter per unit, in the order m², m, m³", () => {
    const cap = chapter();
    const pav1 = article(cap, { unit: "m2", sortOrder: 1 });
    const pav2 = article(cap, { unit: "m2", sortOrder: 2 });
    const kerb = article(cap, { unit: "m", sortOrder: 3 });
    const bed = article(cap, { unit: "m3", thicknessM: 0.1, sortOrder: 4 });
    const groups = [
      area({ areaM2: 10, articleId: pav1.id }),
      area({ areaM2: 5.5, articleId: pav2.id }),
      lineGroup(12.34, { articleId: kerb.id }),
      area({ areaM2: 20, articleId: bed.id }),
    ];
    const totals = summarize({ nodes: [cap, pav1, pav2, kerb, bed], groups }).chapters[0]
      ?.totals;
    expect(totals).toEqual([
      { unit: "m2", cents: 1_550 },
      { unit: "m", cents: 1_234 },
      { unit: "m3", cents: 200 },
    ]);
  });

  it("a chapter without articles has no totals; chapters and articles keep their order", () => {
    const c1 = chapter({ sortOrder: 2, code: "2" });
    const c2 = chapter({ sortOrder: 1, code: "1" });
    const a = article(c1, { sortOrder: 2, code: "2.2" });
    const b = article(c1, { sortOrder: 1, code: "2.1" });
    const summary = summarize({ nodes: [c1, a, b, c2], groups: [] });
    expect(summary.chapters.map((c) => c.node.code)).toEqual(["1", "2"]);
    expect(summary.chapters[0]?.totals).toEqual([]);
    expect(summary.chapters[1]?.articles.map((x) => x.node.code)).toEqual(["2.1", "2.2"]);
  });
});

describe("US-06.3 and US-06.5: when the export is blocked", () => {
  const base = (): { cap: MapNodeRecord; art: MapNodeRecord } => {
    const cap = chapter();
    return { cap, art: article(cap) };
  };
  const blockers = (map: ProjectMap) => exportBlockers(summarize(map));

  it("US-06.3: nothing assigned blocks the export", () => {
    const { cap, art } = base();
    expect(blockers({ nodes: [cap, art], groups: [] }).nothingAssigned).toBe(true);
    expect(blockers({ nodes: [], groups: [] }).nothingAssigned).toBe(true);
  });

  it("US-06.3: a confirmed group in an article lifts the block", () => {
    const { cap, art } = base();
    const result = blockers({
      nodes: [cap, art],
      groups: [area({ areaM2: 100, articleId: art.id })],
    });
    expect(result).toEqual({ nothingAssigned: false, missingTitles: [], staleSheets: 0 });
  });

  it("US-06.3: groups that were assigned and then rejected do not count as assigned", () => {
    const { cap, art } = base();
    const result = blockers({
      nodes: [cap, art],
      groups: [area({ areaM2: 100, articleId: art.id, reviewState: "rejected" })],
    });
    expect(result.nothingAssigned).toBe(true);
  });

  it("US-06.5: names the articles without a designation (blank or only spaces)", () => {
    const cap = chapter();
    const ok = article(cap, { title: "Lancil" });
    const blank = article(cap, { title: "", sortOrder: 2 });
    const spaces = article(cap, { title: "   ", sortOrder: 3 });
    const result = blockers({
      nodes: [cap, ok, blank, spaces],
      groups: [area({ areaM2: 1, articleId: ok.id })],
    });
    expect(result.missingTitles).toEqual([blank.id, spaces.id]);
  });

  it("a chapter without a title does not stop the export (chapters are named when created)", () => {
    const { cap, art } = base();
    const result = blockers({
      nodes: [{ ...cap, title: "" }, art],
      groups: [area({ areaM2: 1, articleId: art.id })],
    });
    expect(result.missingTitles).toEqual([]);
  });

  it("US-03.3: a counted group whose sheet is being recalculated blocks the export", () => {
    const { cap, art } = base();
    const result = blockers({
      nodes: [cap, art],
      groups: [
        area({ areaM2: 100, articleId: art.id, needsRecalc: true, sheetId: "s1" }),
        area({
          areaM2: 5,
          articleId: art.id,
          needsRecalc: true,
          sheetId: "s1",
          groupNo: 2,
        }),
        area({
          areaM2: 7,
          articleId: art.id,
          needsRecalc: true,
          sheetId: "s2",
          groupNo: 1,
        }),
      ],
    });
    expect(result.staleSheets).toBe(2);
  });

  it("a stale group that does not count (rejected) does not block", () => {
    const { cap, art } = base();
    const result = blockers({
      nodes: [cap, art],
      groups: [
        area({ areaM2: 100, articleId: art.id }),
        area({
          areaM2: 5,
          articleId: art.id,
          needsRecalc: true,
          reviewState: "rejected",
          groupNo: 2,
        }),
      ],
    });
    expect(result.staleSheets).toBe(0);
  });
});

describe("the code of a new node", () => {
  it("numbers chapters and the articles under a chapter", () => {
    const c1 = chapter({ code: "1" });
    const c2 = chapter({ code: "2", sortOrder: 2 });
    const a = article(c1, { code: "1.1" });
    const nodes = [c1, c2, a];
    expect(nextCode(nodes, null)).toBe("3");
    expect(nextCode(nodes, c1.id)).toBe("1.2");
    expect(nextCode(nodes, c2.id)).toBe("2.1");
  });

  it("goes after the highest number in use, so a deleted node's code is not reused by accident", () => {
    const c1 = chapter({ code: "1" });
    const late = [
      article(c1, { code: "1.2" }),
      article(c1, { code: "1.5", sortOrder: 2 }),
    ];
    expect(nextCode([c1, ...late], c1.id)).toBe("1.6");
  });

  it("copes with free-form codes: it counts the nodes when no code ends in a number", () => {
    const c1 = chapter({ code: "A" });
    const a = article(c1, { code: "Estrada" });
    expect(nextCode([c1, a], c1.id)).toBe("A.2");
    expect(nextCode([chapter({ code: "" })], null)).toBe("2");
    const bare = chapter({ code: "" });
    expect(nextCode([bare], bare.id)).toBe("1");
  });

  it("zero-padded codes keep their width (05.01 is followed by 05.02)", () => {
    const c = chapter({ code: "05" });
    const a = article(c, { code: "05.01" });
    expect(nextCode([c, a], c.id)).toBe("05.02");
    expect(nextCode([c, a], null)).toBe("06");
  });
});

describe("a map that is not well formed does not break the page", () => {
  it("an article whose parent is missing is kept apart, not lost", () => {
    const orphan = article(chapter(), { title: "Solto" });
    const summary = summarize({ nodes: [orphan], groups: [] });
    expect(summary.chapters).toEqual([]);
    expect(summary.loose.map((x) => x.node.title)).toEqual(["Solto"]);
  });

  it("a group pointing at an unknown article is simply not in the map", () => {
    const cap = chapter();
    const art = article(cap);
    const summary = summarize({
      nodes: [cap, art],
      groups: [area({ areaM2: 9, articleId: "00000000-0000-4000-8000-00000000dead" })],
    });
    expect(summary.chapters[0]?.articles[0]?.cents).toBe(0);
  });
});
