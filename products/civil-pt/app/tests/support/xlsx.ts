import { strFromU8, unzipSync } from "fflate";

/**
 * A small reader of the .xlsx files the app writes, for the tests: it opens the zip and reads
 * the cells the way a spreadsheet would, without a spreadsheet library. Only what the exporter
 * produces is understood (shared strings, inline strings, numbers, booleans, formulas).
 */

export interface XlsxCell {
  ref: string;
  /** `formula` means the cell would be calculated by a spreadsheet: the export never has any. */
  type: "string" | "number" | "boolean" | "formula";
  value: string | number | boolean | null;
  /** The number format code of the cell (`General` when it has none). */
  format: string;
}

export interface XlsxSheet {
  name: string;
  cells: Map<string, XlsxCell>;
  /** Values by row (0 = first row) and column (0 = A); empty cells are null. */
  rows: (string | number | boolean | null)[][];
}

const unescapeXml = (text: string) =>
  text
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");

const attr = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\s${name}="([^"]*)"`).exec(tag);
  return match?.[1] === undefined ? null : unescapeXml(match[1]);
};

const columnIndex = (ref: string): number => {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let index = 0;
  for (const letter of letters) index = index * 26 + (letter.charCodeAt(0) - 64);
  return index - 1;
};

export function readXlsx(bytes: Uint8Array): { sheets: XlsxSheet[]; xml: string } {
  const files = unzipSync(bytes);
  const text = (path: string): string => {
    const file = files[path];
    if (!file) throw new Error(`missing ${path} in the workbook`);
    return strFromU8(file);
  };
  const everything = Object.entries(files)
    .filter(([name]) => name.endsWith(".xml"))
    .map(([, content]) => strFromU8(content))
    .join("\n");

  const shared: string[] = [];
  if (files["xl/sharedStrings.xml"]) {
    for (const item of text("xl/sharedStrings.xml").matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      const parts = [...(item[1] ?? "").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)];
      shared.push(unescapeXml(parts.map((part) => part[1] ?? "").join("")));
    }
  }

  const formats = new Map<number, string>();
  for (const tag of text("xl/styles.xml").matchAll(/<numFmt\s[^>]*\/>/g)) {
    const id = attr(tag[0], "numFmtId");
    const code = attr(tag[0], "formatCode");
    if (id !== null && code !== null) formats.set(Number(id), code);
  }
  const cellXfs =
    /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(text("xl/styles.xml"))?.[1] ?? "";
  const styleFormats = [...cellXfs.matchAll(/<xf\b[^>]*?(?:\/>|>)/g)].map((xf) => {
    const id = Number(attr(xf[0], "numFmtId") ?? 0);
    return formats.get(id) ?? "General";
  });

  const relationships = new Map<string, string>();
  for (const tag of text("xl/_rels/workbook.xml.rels").matchAll(
    /<Relationship\s[^>]*\/>/g,
  )) {
    const id = attr(tag[0], "Id");
    const target = attr(tag[0], "Target");
    if (id !== null && target !== null) relationships.set(id, target);
  }

  const sheets: XlsxSheet[] = [];
  for (const tag of text("xl/workbook.xml").matchAll(/<sheet\s[^>]*\/>/g)) {
    const name = attr(tag[0], "name") ?? "";
    const target = relationships.get(attr(tag[0], "r:id") ?? "") ?? "";
    const xml = text(`xl/${target}`);
    const cells = new Map<string, XlsxCell>();
    const rows: XlsxSheet["rows"] = [];
    for (const row of xml.matchAll(/<row\s[^>]*>([\s\S]*?)<\/row>/g)) {
      const rowNumber = Number(attr(row[0], "r") ?? 0) - 1;
      const values: (string | number | boolean | null)[] = [];
      for (const cell of (row[1] ?? "").matchAll(/<c\s[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g)) {
        const open = /<c\s[^>]*?>/.exec(cell[0])?.[0] ?? cell[0];
        const ref = attr(open, "r") ?? "";
        const kind = attr(open, "t");
        const style = Number(attr(open, "s") ?? 0);
        const inner = cell[0];
        const raw = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        const formula = /<f[\s>]/.test(inner);
        let value: XlsxCell["value"] = null;
        let type: XlsxCell["type"] = "number";
        if (formula) type = "formula";
        if (kind === "s" && raw !== undefined) {
          type = formula ? "formula" : "string";
          value = shared[Number(raw)] ?? "";
        } else if (kind === "inlineStr") {
          type = "string";
          const parts = [...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)];
          value = unescapeXml(parts.map((part) => part[1] ?? "").join(""));
        } else if (kind === "str") {
          type = formula ? "formula" : "string";
          value = unescapeXml(raw ?? "");
        } else if (kind === "b") {
          type = "boolean";
          value = raw === "1";
        } else if (raw !== undefined) {
          value = Number(raw);
        }
        cells.set(ref, { ref, type, value, format: styleFormats[style] ?? "General" });
        values[columnIndex(ref)] = value;
      }
      rows[rowNumber] = Array.from(
        { length: values.length },
        (_, i) => values[i] ?? null,
      );
    }
    // Every row as wide as the widest one, so a row reads the same whatever it leaves empty.
    const width = Math.max(0, ...rows.map((row) => row?.length ?? 0));
    sheets.push({
      name,
      cells,
      rows: Array.from({ length: rows.length }, (_, i) =>
        Array.from({ length: width }, (_, column) => rows[i]?.[column] ?? null),
      ),
    });
  }
  return { sheets, xml: everything };
}
