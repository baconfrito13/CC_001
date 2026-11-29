import { describe, expect, it } from "vitest";
import { openPdf } from "@/lib/engine/pdf";
import {
  apply,
  multiply,
  normalizeRotation,
  type PageFrame,
  packageToPage,
  scaling,
  shownSize,
  transformBBox,
  translation,
} from "@/lib/viewer/transform";
import { Content, MM, PdfBuilder } from "../../fixtures/pdf-builder";

/** A one-page PDF with an offset origin, a /Rotate and optionally a /UserUnit. */
function page(rotate: 0 | 90 | 180 | 270, origin: [number, number], userUnit?: number) {
  const content = new Content().strokeRgb(0, 0, 0).rect(10, 10, 50, 30).stroke();
  return new PdfBuilder()
    .addPage(
      {
        width: 420 * MM,
        height: 297 * MM,
        origin,
        ...(rotate ? { rotate } : {}),
        ...(userUnit ? { userUnit } : {}),
      },
      content,
    )
    .build();
}

describe("package coordinates to the page pdf.js draws (US-05 criterion 1: the highlight is on the line)", () => {
  // The only honest check of these four matrices is pdf.js itself: open a real page and compare
  // its own viewport with ours, for every rotation, an origin that is not (0, 0) and a UserUnit.
  const cases: [string, 0 | 90 | 180 | 270, [number, number], number | undefined][] = [
    ["no rotation", 0, [0, 0], undefined],
    ["90 degrees", 90, [0, 0], undefined],
    ["180 degrees", 180, [0, 0], undefined],
    ["270 degrees", 270, [0, 0], undefined],
    ["an offset origin, 0 degrees", 0, [-500, -300], undefined],
    ["an offset origin, 90 degrees", 90, [-500, -300], undefined],
    ["an offset origin, 180 degrees", 180, [120.5, 33.25], undefined],
    ["an offset origin, 270 degrees", 270, [-500, -300], undefined],
    ["a UserUnit of 2, rotated", 90, [-500, -300], 2],
  ];

  it.each(cases)("%s", async (_name, rotate, origin, userUnit) => {
    const opened = await openPdf(page(rotate, origin, userUnit));
    try {
      const pdfPage = await opened.document.getPage(1);
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = pdfPage.view;
      const frame: PageFrame = {
        widthPt: x1 - x0,
        heightPt: y1 - y0,
        rotate: normalizeRotation(pdfPage.rotate),
        userUnit: pdfPage.userUnit,
      };
      expect(frame.rotate).toBe(rotate);
      const scale = 1.75;
      const viewport = pdfPage.getViewport({ scale });
      const ours = multiply(scaling(scale), packageToPage(frame));

      for (const [cx, cy] of [
        [0, 0],
        [frame.widthPt, 0],
        [0, frame.heightPt],
        [frame.widthPt, frame.heightPt],
        [123.456, 78.9],
      ] as const) {
        const [px, py] = viewport.convertToViewportPoint(cx + x0, cy + y0);
        const [ox, oy] = apply(ours, cx, cy);
        expect(ox, `x of (${cx}, ${cy})`).toBeCloseTo(px, 6);
        expect(oy, `y of (${cx}, ${cy})`).toBeCloseTo(py, 6);
      }
      // And the size on screen is the size of the viewport, whatever the rotation.
      const shown = shownSize(frame);
      expect(shown.width * scale).toBeCloseTo(viewport.width, 6);
      expect(shown.height * scale).toBeCloseTo(viewport.height, 6);
    } finally {
      await opened.destroy();
    }
  });
});

describe("affine helpers", () => {
  it("multiply applies the right-hand matrix first", () => {
    const m = multiply(translation(10, 20), scaling(2));
    expect(apply(m, 1, 1)).toEqual([12, 22]);
    const n = multiply(scaling(2), translation(10, 20));
    expect(apply(n, 1, 1)).toEqual([22, 42]);
  });

  it("normalizes /Rotate to a quarter turn", () => {
    expect(normalizeRotation(0)).toBe(0);
    expect(normalizeRotation(90)).toBe(90);
    expect(normalizeRotation(450)).toBe(90);
    expect(normalizeRotation(-90)).toBe(270);
    expect(normalizeRotation(360)).toBe(0);
    expect(normalizeRotation(269)).toBe(270);
  });

  it("transformBBox holds all four corners after a rotation", () => {
    const frame: PageFrame = { widthPt: 200, heightPt: 100, rotate: 90, userUnit: 1 };
    const box = transformBBox(packageToPage(frame), [10, 20, 60, 50]);
    // 90 degrees: x' = y, y' = x
    expect(box).toEqual([20, 10, 50, 60]);
    const flipped = transformBBox(
      packageToPage({ ...frame, rotate: 0 }),
      [10, 20, 60, 50],
    );
    expect(flipped).toEqual([10, 50, 60, 80]);
  });
});
