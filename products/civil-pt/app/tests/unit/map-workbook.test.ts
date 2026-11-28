import { describe, expect, it } from "vitest";
import { mapCopy } from "@/content/app/map";
import type { MapGroupRecord, MapNodeRecord } from "@/lib/data/types";
import { summarize } from "@/lib/map/quantities";
import { buildWorkbook, safeCell } from "@/lib/map/workbook";
import { readXlsx } from "../support/xlsx";

let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;

const chapter = (code: string, title: string, sortOrder: number): MapNodeRecord => ({
  id: uid(),
  parentId: null,
  kind: "chapter",
  code,
  title,
  unit: null,
  thicknessM: null,
  sortOrder,
});

const article = (
  parent: MapNodeRecord,
  over: Partial<MapNodeRecord>,
  sortOrder = 1,
): MapNodeRecord => ({
  id: uid(),
  parentId: parent.id,
  kind: "article",
  code: "",
  title: "",
  unit: "m2",
  thicknessM: null,
  sortOrder,
  ...over,
});

const group = (over: Partial<MapGroupRecord>): MapGroupRecord => ({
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
  areaM2: 100,
  perimeterM: 40,
  lengthM: null,
  reviewState: "confirmed",
  articleId: null,
  needsRecalc: false,
  ...over,
});

const pt = mapCopy.pt.workbook;

/** The map of US-06.2: two chapters and five articles. */
function fiveArticles() {
  const c1 = chapter("1", "Pavimentos", 1);
  const c2 = chapter("2", "Drenagem", 2);
  const a11 = article(c1, { code: "1.1", title: "Pavimento em betão betuminoso" }, 1);
  const a12 = article(
    c1,
    { code: "1.2", title: "Betonilha", unit: "m3", thicknessM: 0.05 },
    2,
  );
  const a13 = article(c1, { code: "1.3", title: "Lancil", unit: "m" }, 3);
  const a21 = article(c2, { code: "2.1", title: "Vala de drenagem", unit: "m" }, 1);
  const a22 = article(c2, { code: "2.2", title: "Caixa de visita" }, 2);
  const groups = [
    group({ articleId: a11.id, areaM2: 100, groupNo: 1 }),
    group({ articleId: a11.id, areaM2: 60, groupNo: 2 }),
    group({ articleId: a12.id, areaM2: 160.004, groupNo: 3 }),
    group({
      articleId: a13.id,
      kind: "length",
      areaM2: null,
      perimeterM: null,
      lengthM: 33.335,
      groupNo: 4,
      pageNo: 2,
    }),
    group({
      articleId: a21.id,
      kind: "length",
      areaM2: null,
      perimeterM: null,
      lengthM: 18,
      groupNo: 1,
      pageNo: 2,
      reviewState: "rejected",
    }),
  ];
  return {
    nodes: [c1, c2, a11, a12, a13, a21, a22],
    groups,
  };
}

async function exportOf(map: ReturnType<typeof fiveArticles>) {
  const bytes = await buildWorkbook(summarize(map), pt);
  return readXlsx(bytes);
}

describe("US-06.2: the workbook has the two sheets of the PRD", () => {
  it("US-06.2: the sheets are «Mapa de Quantidades» then «Rasto»", async () => {
    const { sheets } = await exportOf(fiveArticles());
    expect(sheets.map((s) => s.name)).toEqual(["Mapa de Quantidades", "Rasto"]);
  });

  it("US-06.2: «Mapa de Quantidades» has the columns Artigo, Designação, Un., Quantidade", async () => {
    const { sheets } = await exportOf(fiveArticles());
    expect(sheets[0]?.rows[0]).toEqual(["Artigo", "Designação", "Un.", "Quantidade"]);
  });

  it("US-06.2: chapters, articles and totals per chapter, quantities to two decimals", async () => {
    const { sheets } = await exportOf(fiveArticles());
    const rows = sheets[0]?.rows.slice(1) ?? [];
    expect(rows).toEqual([
      ["1", "Pavimentos", null, null],
      ["1.1", "Pavimento em betão betuminoso", "m²", 160],
      ["1.2", "Betonilha", "m³", 8],
      ["1.3", "Lancil", "m", 33.34],
      [null, "Total do capítulo 1", "m²", 160],
      [null, "Total do capítulo 1", "m", 33.34],
      [null, "Total do capítulo 1", "m³", 8],
      ["2", "Drenagem", null, null],
      ["2.1", "Vala de drenagem", "m", 0],
      ["2.2", "Caixa de visita", "m²", 0],
      [null, "Total do capítulo 2", "m²", 0],
      [null, "Total do capítulo 2", "m", 0],
    ]);
  });

  it("US-06.2: every quantity is a number with two decimals at most, equal to the screen's", async () => {
    const map = fiveArticles();
    const summary = summarize(map);
    const { sheets } = readXlsx(await buildWorkbook(summary, pt));
    const quantities = (sheets[0]?.rows ?? []).slice(1).map((row) => row[3] ?? null);
    for (const value of quantities) {
      if (value === null) continue;
      expect(typeof value).toBe("number");
      expect(Number((value as number).toFixed(2))).toBe(value);
    }
    // The article cells are the quantities the page shows (the same arithmetic).
    const shown = summary.chapters.flatMap((c) => c.articles.map((a) => a.cents / 100));
    const written = (sheets[0]?.rows ?? [])
      .slice(1)
      .filter((row) => typeof row[0] === "string" && row[0].includes("."))
      .map((row) => row[3]);
    expect(written).toEqual(shown);
  });

  it("US-06.2: «Rasto» has artigo, folha, grupo, quantidade and estado for every assigned group", async () => {
    const { sheets } = await exportOf(fiveArticles());
    const trace = sheets[1];
    expect(trace?.rows[0]).toEqual(["Artigo", "Folha", "Grupo", "Quantidade", "Estado"]);
    expect(trace?.rows.slice(1)).toEqual([
      [
        "1.1 Pavimento em betão betuminoso",
        "planta.pdf · folha 1",
        "Grupo 1",
        100,
        "Confirmado",
      ],
      [
        "1.1 Pavimento em betão betuminoso",
        "planta.pdf · folha 1",
        "Grupo 2",
        60,
        "Confirmado",
      ],
      ["1.2 Betonilha", "planta.pdf · folha 1", "Grupo 3", 8, "Confirmado"],
      ["1.3 Lancil", "planta.pdf · folha 2", "Grupo 4", 33.34, "Confirmado"],
      [
        "2.1 Vala de drenagem",
        "planta.pdf · folha 2",
        "Grupo 1",
        18,
        "Rejeitado (não conta)",
      ],
    ]);
  });

  it("US-06.2: the trace rows of a unit add up to the article quantity of the map sheet", async () => {
    const { sheets } = await exportOf(fiveArticles());
    const trace = (sheets[1]?.rows ?? []).slice(1);
    const sum = (prefix: string) =>
      trace
        .filter((row) => String(row[0]).startsWith(prefix) && row[4] === "Confirmado")
        .reduce((total, row) => total + (row[3] as number), 0);
    expect(Number(sum("1.1 ").toFixed(2))).toBe(160);
  });

  it("the unit is in the number format of the Rasto quantity, so the number stays a number", async () => {
    const { sheets } = await exportOf(fiveArticles());
    const trace = sheets[1];
    expect(trace?.cells.get("D2")?.format).toBe('#,##0.00" m²"');
    expect(trace?.cells.get("D4")?.format).toBe('#,##0.00" m³"');
    expect(trace?.cells.get("D5")?.format).toBe('#,##0.00" m"');
    expect(sheets[0]?.cells.get("D3")?.format).toBe("#,##0.00");
  });

  it("a group that does not count is in the Rasto with its reason, and not in the quantity", async () => {
    const c = chapter("1", "Pavimentos", 1);
    const a = article(c, { code: "1.1", title: "Betão" });
    const map = {
      nodes: [c, a],
      groups: [
        group({ articleId: a.id, areaM2: 100 }),
        group({ articleId: a.id, areaM2: 50, reviewState: "pending", groupNo: 2 }),
        group({
          articleId: a.id,
          kind: "length",
          areaM2: null,
          perimeterM: null,
          lengthM: 9,
          groupNo: 3,
        }),
      ],
    };
    const { sheets } = await exportOf(map);
    expect(sheets[0]?.rows[2]).toEqual(["1.1", "Betão", "m²", 100]);
    const trace = (sheets[1]?.rows ?? []).slice(1);
    expect(trace.map((row) => row[4])).toEqual([
      "Confirmado",
      "Por confirmar (não conta)",
      "Unidade incompatível (não conta)",
    ]);
    // A group a unit cannot measure has no quantity to show.
    expect(trace[2]?.[3] ?? null).toBeNull();
  });

  it("an article with no measurements has no rows in the Rasto", async () => {
    const { sheets } = await exportOf(fiveArticles());
    const labels = (sheets[1]?.rows ?? []).slice(1).map((row) => String(row[0]));
    expect(labels.some((label) => label.startsWith("2.2"))).toBe(false);
  });

  it("the English file has English sheet names and headers", async () => {
    const bytes = await buildWorkbook(summarize(fiveArticles()), mapCopy.en.workbook);
    const { sheets } = readXlsx(bytes);
    expect(sheets.map((s) => s.name)).toEqual(["Quantity Map", "Trace"]);
    expect(sheets[0]?.rows[0]).toEqual(["Item", "Description", "Unit", "Quantity"]);
    expect(sheets[1]?.rows[0]).toEqual(["Item", "Sheet", "Group", "Quantity", "Status"]);
  });
});

describe("T-11: a designation can never become a formula", () => {
  const payloads = [
    "=cmd|' /C calc'!A0",
    '=HYPERLINK("http://evil.example","x")',
    "+SUM(1+1)",
    "-2+3",
    "@SUM(A1)",
    "\t=1+1",
    "\r=1+1",
  ];

  it("safeCell prefixes a text that starts with = + - @, a tab or a return", () => {
    for (const payload of payloads) expect(safeCell(payload)).toBe(`'${payload}`);
    expect(safeCell("Pavimento")).toBe("Pavimento");
    expect(safeCell("1.1 Pavimento - betão")).toBe("1.1 Pavimento - betão");
    expect(safeCell("")).toBe("");
    // Only the start matters: a minus inside is a minus.
    expect(safeCell("a=b")).toBe("a=b");
  });

  it("T-11: payloads in codes, designations, chapter titles and file names are written as text", async () => {
    const c = chapter("=1", "=cmd|' /C calc'!A0", 1);
    const a = article(c, { code: "+1", title: "@SUM(A1)" });
    const b = article(c, { code: "-1", title: '=HYPERLINK("http://evil.example")' }, 2);
    const map = {
      nodes: [c, a, b],
      groups: [
        group({ articleId: a.id, fileName: "=evil.pdf" }),
        group({ articleId: b.id, groupNo: 2, fileName: "-evil.pdf" }),
      ],
    };
    const { sheets, xml } = await exportOf(map);
    // No cell is a formula, and no formula element exists anywhere in the package.
    for (const sheet of sheets) {
      for (const cell of sheet.cells.values()) expect(cell.type).not.toBe("formula");
    }
    expect(xml).not.toMatch(/<f[\s>]/);
    // The dangerous texts are there, as text, behind a quote.
    const texts = sheets
      .flatMap((sheet) => sheet.rows.flat())
      .filter((v) => typeof v === "string");
    expect(texts).toContain("'=1");
    expect(texts).toContain("'=cmd|' /C calc'!A0");
    expect(texts).toContain("'+1");
    expect(texts).toContain("'@SUM(A1)");
    expect(texts).toContain("'-1");
    expect(texts).toContain("'=evil.pdf · folha 1");
    for (const text of texts) expect(/^[=+\-@\t\r]/.test(text as string)).toBe(false);
  });

  it("the chapter total label built from a code stays text too", async () => {
    const c = chapter("=1", "Pavimentos", 1);
    const a = article(c, { code: "1.1", title: "Betão" });
    const { sheets } = await exportOf({
      nodes: [c, a],
      groups: [group({ articleId: a.id })],
    });
    const labels = (sheets[0]?.rows ?? []).map((row) => row[1]);
    expect(labels).toContain("Total do capítulo =1");
  });
});

describe("the workbook is a valid package", () => {
  it("is a zip with the spreadsheet content type, and long texts survive", async () => {
    const c = chapter("1", "Ç".repeat(200), 1);
    const a = article(c, {
      code: "1.1",
      title: 'Pavimento — «betão» & areia <e> "tudo"',
    });
    const bytes = await buildWorkbook(
      summarize({ nodes: [c, a], groups: [group({ articleId: a.id })] }),
      pt,
    );
    // PK header of a zip.
    expect(Array.from(bytes.slice(0, 2))).toEqual([0x50, 0x4b]);
    const { sheets } = readXlsx(bytes);
    expect(sheets[0]?.rows[1]?.[1]).toBe("Ç".repeat(200));
    expect(sheets[0]?.rows[2]?.[1]).toBe('Pavimento — «betão» & areia <e> "tudo"');
  });

  it("an empty map gives the two sheets with their headers only", async () => {
    const { sheets } = readXlsx(
      await buildWorkbook(summarize({ nodes: [], groups: [] }), pt),
    );
    expect(sheets.map((s) => s.rows.length)).toEqual([1, 1]);
  });
});

describe("US-06.2: the export is quick", () => {
  it("US-06.2: a map of 500 nodes and 2 000 groups is summed and written in well under 10 s", async () => {
    const chapters = Array.from({ length: 10 }, (_, i) =>
      chapter(String(i + 1), `Capítulo ${i + 1}`, i + 1),
    );
    const nodes: MapNodeRecord[] = [...chapters];
    const groups: MapGroupRecord[] = [];
    let n = 0;
    for (const c of chapters) {
      for (let j = 1; j <= 49; j += 1) {
        const a = article(
          c,
          {
            code: `${c.code}.${j}`,
            title: `Artigo ${c.code}.${j}`,
            unit: "m3",
            thicknessM: 0.1,
          },
          j,
        );
        nodes.push(a);
        for (let k = 0; k < 4; k += 1) {
          n += 1;
          groups.push(
            group({
              articleId: a.id,
              areaM2: 10 + (n % 90),
              groupNo: k + 1,
              pageNo: (n % 40) + 1,
            }),
          );
        }
      }
    }
    expect(nodes).toHaveLength(500);
    expect(groups.length).toBeGreaterThanOrEqual(1_960);
    const started = performance.now();
    const bytes = await buildWorkbook(summarize({ nodes, groups }), pt);
    const took = performance.now() - started;
    expect(took).toBeLessThan(10_000);
    expect(readXlsx(bytes).sheets[1]?.rows.length).toBe(groups.length + 1);
  });
});
