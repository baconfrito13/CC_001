/**
 * Where a point of the geometry package lands on the sheet as pdf.js draws it.
 *
 * The package stores every vertex in page points minus the origin of the page's visible box
 * (`view`), with the y axis pointing up like the PDF. pdf.js draws the same page, rotated by the
 * page's own `/Rotate`, with y pointing down and the top-left corner of the rotated page at the
 * origin of its canvas. These are the four matrices that join them (checked against pdf.js's own
 * `PageViewport` in tests/unit/viewer-transform.test.ts), so a highlight lands exactly on the
 * line it highlights, at any rotation and whatever the page's origin.
 */

/** `[a, b, c, d, e, f]`: x' = a x + c y + e, y' = b x + d y + f (the canvas `setTransform` order). */
export type Affine = readonly [number, number, number, number, number, number];

export type PageRotation = 0 | 90 | 180 | 270;

/** The visible box of a page, before `/Rotate`, in user-space units. */
export interface PageFrame {
  widthPt: number;
  heightPt: number;
  rotate: PageRotation;
  /**
   * The page's `/UserUnit` (1 for nearly every PDF): pdf.js draws the page that many times
   * larger, so the highlights must be scaled the same way or they would drift off the lines.
   */
  userUnit: number;
}

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];

/** `a` applied after `b`: the point goes through `b` first. */
export function multiply(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[2] * b[1],
    a[1] * b[0] + a[3] * b[1],
    a[0] * b[2] + a[2] * b[3],
    a[1] * b[2] + a[3] * b[3],
    a[0] * b[4] + a[2] * b[5] + a[4],
    a[1] * b[4] + a[3] * b[5] + a[5],
  ];
}

export const scaling = (s: number): Affine => [s, 0, 0, s, 0, 0];
export const translation = (x: number, y: number): Affine => [1, 0, 0, 1, x, y];

export function apply(m: Affine, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** `/Rotate` values arrive as any integer: 450 is 90, -90 is 270. */
export function normalizeRotation(rotate: number): PageRotation {
  const turns = (((Math.round(rotate / 90) % 4) + 4) % 4) * 90;
  return turns as PageRotation; // reason: 0, 90, 180 or 270 by construction
}

/** The rotation alone, in user-space units. */
function rotation(frame: PageFrame): Affine {
  const { widthPt: w, heightPt: h } = frame;
  switch (frame.rotate) {
    case 0:
      return [1, 0, 0, -1, 0, h];
    case 90:
      return [0, 1, 1, 0, 0, 0];
    case 180:
      return [-1, 0, 0, 1, w, 0];
    case 270:
      return [0, -1, -1, 0, h, w];
  }
}

/**
 * Package coordinates to the page as pdf.js draws it at scale 1: rotated, top-left origin, y
 * down, in CSS pixels (a UserUnit above 1 makes the page that much larger).
 */
export function packageToPage(frame: PageFrame): Affine {
  return multiply(scaling(frame.userUnit), rotation(frame));
}

/** The size of the page as it is shown at scale 1 (width and height swap at 90 and 270). */
export function shownSize(frame: PageFrame): { width: number; height: number } {
  const [width, height] =
    frame.rotate === 90 || frame.rotate === 270
      ? [frame.heightPt, frame.widthPt]
      : [frame.widthPt, frame.heightPt];
  return { width: width * frame.userUnit, height: height * frame.userUnit };
}

export type BBox = readonly [number, number, number, number];

/** The box (minX, minY, maxX, maxY) that holds `bbox` after `m`: all four corners count. */
export function transformBBox(m: Affine, bbox: BBox): BBox {
  const corners = [
    apply(m, bbox[0], bbox[1]),
    apply(m, bbox[2], bbox[1]),
    apply(m, bbox[2], bbox[3]),
    apply(m, bbox[0], bbox[3]),
  ];
  const xs = corners.map((corner) => corner[0]);
  const ys = corners.map((corner) => corner[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
