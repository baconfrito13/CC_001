import writeXlsxFile, { type Cell, type Row } from "write-excel-file/node";
import type { WorkbookCopy } from "@/content/app/map";
import type { MapUnit } from "@/lib/data/types";
import { fill } from "@/lib/format";
import {
  type ArticleSummary,
  fromCents,
  type LineStatus,
  type MapSummary,
} from "./quantities";

/**
 * The .xlsx of the quantity map (US-06 criterion 2): the sheet «Mapa de Quantidades» (articles
 * in their chapters, with the total of each chapter) and the sheet «Rasto» (every group behind
 * every quantity: article, sheet, group, quantity, status). The numbers come from
 * `summarize`, the same arithmetic the page uses, so the file and the screen agree to the
 * cent. Quantities are numbers (the unit is in the number format of the Rasto, so the cell
 * stays a number); everything else is text.
 */

/**
 * T-11: text that a spreadsheet could read as a formula (it starts with = + - @, a tab or a
 * return) gets a quote in front. The cells are written as strings, never as formulas, so this is
 * a second lock for anyone who copies the cells into another tool or saves the sheet as CSV.
 */
export function safeCell(text: string): string {
  return /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

const text = (value: string, style: Record<string, unknown> = {}): Cell => ({
  value: safeCell(value),
  type: String,
  ...style,
});

const header = { fontWeight: "bold", backgroundColor: "#E7E6E6" } as const;
const chapterStyle = { fontWeight: "bold", backgroundColor: "#F2F2F2" } as const;
const totalStyle = { fontWeight: "bold", topBorderStyle: "thin" } as const;

const NUMBER = "#,##0.00";
/** `#,##0.00" m²"`: the number stays a number and the sheet still says what it measures. */
const withUnit = (unit: string) => `${NUMBER}" ${unit}"`;

function number(
  cents: number,
  format: string,
  style: Record<string, unknown> = {},
): Cell {
  return { value: fromCents(cents), type: Number, format, ...style };
}

const label = (article: ArticleSummary): string =>
  [article.node.code.trim(), article.node.title.trim()].filter(Boolean).join(" ");

/** The sheet «Mapa de Quantidades». */
function mapRows(summary: MapSummary, copy: WorkbookCopy): Row[] {
  const rows: Row[] = [
    [
      text(copy.map.article, header),
      text(copy.map.title, header),
      text(copy.map.unit, header),
      text(copy.map.quantity, { ...header, align: "right" }),
    ],
  ];
  const articleRow = (article: ArticleSummary): Row => {
    const unit = article.node.unit ?? "m2";
    return [
      text(article.node.code),
      text(article.node.title),
      text(copy.units[unit]),
      number(article.cents, NUMBER),
    ];
  };
  for (const chapter of summary.chapters) {
    rows.push([
      text(chapter.node.code, chapterStyle),
      text(chapter.node.title, chapterStyle),
      text("", chapterStyle),
      text("", chapterStyle),
    ]);
    for (const article of chapter.articles) rows.push(articleRow(article));
    for (const total of chapter.totals) {
      rows.push([
        text("", totalStyle),
        text(fill(copy.map.chapterTotal, { code: chapter.node.code }), totalStyle),
        text(copy.units[total.unit], totalStyle),
        number(total.cents, NUMBER, totalStyle),
      ]);
    }
  }
  for (const article of summary.loose) rows.push(articleRow(article));
  return rows;
}

/** The sheet «Rasto»: one row per group assigned to an article, in the order of the map. */
function traceRows(summary: MapSummary, copy: WorkbookCopy): Row[] {
  const rows: Row[] = [
    [
      text(copy.trace.article, header),
      text(copy.trace.sheet, header),
      text(copy.trace.group, header),
      text(copy.trace.quantity, { ...header, align: "right" }),
      text(copy.trace.state, header),
    ],
  ];
  const articles = [
    ...summary.chapters.flatMap((chapter) => chapter.articles),
    ...summary.loose,
  ];
  for (const article of articles) {
    const unit: MapUnit = article.node.unit ?? "m2";
    for (const line of article.lines) {
      const status: LineStatus = line.status;
      rows.push([
        text(label(article)),
        text(
          fill(copy.sheetLabel, { file: line.group.fileName, page: line.group.pageNo }),
        ),
        text(fill(copy.groupLabel, { n: line.group.groupNo })),
        line.cents === null ? text("") : number(line.cents, withUnit(copy.units[unit])),
        text(copy.states[status]),
      ]);
    }
  }
  return rows;
}

/** The workbook, as the bytes of the .xlsx file. */
export async function buildWorkbook(
  summary: MapSummary,
  copy: WorkbookCopy,
): Promise<Uint8Array> {
  const buffer = await writeXlsxFile([
    {
      sheet: copy.mapSheet,
      data: mapRows(summary, copy),
      columns: [{ width: 14 }, { width: 60 }, { width: 8 }, { width: 16 }],
      stickyRowsCount: 1,
    },
    {
      sheet: copy.traceSheet,
      data: traceRows(summary, copy),
      columns: [
        { width: 48 },
        { width: 36 },
        { width: 12 },
        { width: 18 },
        { width: 34 },
      ],
      stickyRowsCount: 1,
    },
  ]).toBuffer();
  return new Uint8Array(buffer);
}
