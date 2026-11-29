/**
 * The synthetic sheet behind the sample project (US-11): a street layout at 1:100 with eight
 * kinds of drawing (five areas and three lines), so a new account can see every part of the
 * product, from the review to the Excel, without uploading anything of its own.
 *
 * Nothing in it is a real project. The sheet is built from plain drawing operators like the
 * other fixtures and is then measured by the real engine (`npm run sample` runs it and stores
 * the result: the app never measures it at request time). Every number the tests assert is
 * derived from the real-world sizes written here.
 */
import { Content, MM, PdfBuilder } from "./pdf-builder.ts";

/** The scale the sheet is drawn at. */
export const SAMPLE_RATIO = 100;

/** A2 portrait in points. */
const A2 = { width: 420 * MM, height: 594 * MM };

/** Real-world metres to PDF points at 1:100. */
const s = (metres: number): number => ((metres * 1000) / SAMPLE_RATIO) * MM;

/** Where the drawing starts on the sheet (millimetres from the bottom left corner). */
const ORIGIN = { x: 25 * MM, y: 60 * MM };

/** A point in metres, relative to the drawing origin, as PDF points. */
const at = (x: number, y: number): [number, number] => [ORIGIN.x + s(x), ORIGIN.y + s(y)];

/** What the sample draws, in real-world metres: the expectations of the tests come from here. */
export const SAMPLE_DRAWING = {
  carriageway: [
    { x: 0, y: 12, w: 36, h: 7 },
    { x: 14, y: 19, w: 7, h: 20 },
  ],
  footways: [
    { x: 0, y: 19, w: 14, h: 2.5 },
    { x: 21, y: 19, w: 15, h: 2.5 },
    { x: 0, y: 9.5, w: 36, h: 2.5 },
  ],
  parking: [
    { x: 0, y: 4, w: 5, h: 5.5 },
    { x: 5, y: 4, w: 5, h: 5.5 },
    { x: 10, y: 4, w: 5, h: 5.5 },
  ],
  green: [
    { x: 23, y: 21.5, w: 13, h: 9 },
    { x: 23, y: 32, w: 13, h: 7 },
  ],
  demolition: [{ x: 38, y: 12, w: 12, h: 8 }],
  kerbs: [
    [
      [0, 12],
      [36, 12],
    ],
    [
      [0, 19],
      [14, 19],
    ],
    [
      [21, 19],
      [36, 19],
    ],
    [
      [14, 19],
      [14, 39],
    ],
    [
      [21, 19],
      [21, 39],
    ],
    [
      [0, 9.5],
      [36, 9.5],
    ],
  ],
  pipes: [
    [
      [2, 15.5],
      [18, 15.5],
      [18, 36],
    ],
    [
      [18, 15.5],
      [34, 15.5],
    ],
    [
      [18, 36],
      [18, 42],
    ],
    [
      [34, 15.5],
      [34, 8],
    ],
  ],
  fences: [
    [
      [36, 21.5],
      [36, 39],
    ],
    [
      [23, 39],
      [36, 39],
    ],
  ],
} as const;

/** The PDF of the sample sheet (plain ASCII: the same bytes every time). */
export function sampleSheet(): Uint8Array {
  const builder = new PdfBuilder();
  const font = builder.addFont("Helvetica");
  const c = new Content();
  const rects = (list: ReadonlyArray<{ x: number; y: number; w: number; h: number }>) => {
    for (const r of list) {
      const [x, y] = at(r.x, r.y);
      c.rect(x, y, s(r.w), s(r.h)).fillStroke();
    }
  };

  // Area 1 - carriageway: grey asphalt
  c.strokeRgb(0.2, 0.2, 0.22).lineWidth(0.25).fillRgb(0.6, 0.6, 0.65);
  rects(SAMPLE_DRAWING.carriageway);
  // Area 2 - footways
  c.strokeRgb(0.5, 0.4, 0.2).lineWidth(0.18).fillRgb(0.92, 0.87, 0.72);
  rects(SAMPLE_DRAWING.footways);
  // Area 3 - car parking
  c.strokeRgb(0.6, 0.2, 0.1).lineWidth(0.25).fillRgb(0.92, 0.68, 0.48);
  rects(SAMPLE_DRAWING.parking);
  // Area 4 - green areas
  c.strokeRgb(0, 0.4, 0).lineWidth(0.18).fillRgb(0.62, 0.86, 0.56);
  rects(SAMPLE_DRAWING.green);
  // Area 5 - the existing building to demolish
  c.strokeRgb(0.8, 0, 0).lineWidth(0.5).fillRgb(1, 0.82, 0.82);
  rects(SAMPLE_DRAWING.demolition);

  // Line 6 - kerbs
  c.strokeRgb(0, 0, 0.8).lineWidth(0.5).dash([]);
  for (const kerb of SAMPLE_DRAWING.kerbs) {
    c.polyline(kerb.map(([x, y]) => at(x as number, y as number))).stroke();
  }
  // Line 7 - storm water pipe (dashed)
  c.strokeRgb(0.7, 0, 0.7).lineWidth(0.35).dash([3, 2]);
  for (const pipe of SAMPLE_DRAWING.pipes) {
    c.polyline(pipe.map(([x, y]) => at(x as number, y as number))).stroke();
  }
  // Line 8 - fence (dash and dot)
  c.strokeRgb(0, 0.5, 0).lineWidth(0.25).dash([6, 2, 1, 2]);
  for (const fence of SAMPLE_DRAWING.fences) {
    c.polyline(fence.map(([x, y]) => at(x as number, y as number))).stroke();
  }

  // The title block, with the scale note a CAD export carries.
  c.dash([]).fillGray(0);
  c.text(25 * MM, 560 * MM, 14, "PLANTA GERAL - ARRUAMENTO (EXEMPLO)");
  c.text(25 * MM, 548 * MM, 9, "ESC. 1/100");
  return builder.addPage(A2, c, { fonts: { F1: font } }).build();
}
