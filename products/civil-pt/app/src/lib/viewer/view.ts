import type { BBox } from "./transform";

/**
 * Zoom and pan of the sheet, as pure functions. A `View` says where the top-left corner of the
 * (rotated) page sits in the viewer, in CSS pixels, and how many pixels one page point takes.
 * Every function returns a new view and keeps it inside the limits, so the person can neither
 * lose the sheet off the screen nor zoom into nothing.
 */

export interface View {
  /** CSS pixels per page point. */
  scale: number;
  /** Position of the page's top-left corner in the viewer, CSS pixels. */
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Limits {
  min: number;
  max: number;
}

/** The margin kept around the sheet when it is fitted, and around a group when it is shown. */
export const FIT_MARGIN_PX = 12;
/** The most the sheet can be enlarged beyond "fit": enough to read a pen's width. */
export const MAX_ZOOM_OVER_FIT = 64;
/** Pixels of the sheet that must stay in view whatever the pan. */
export const KEEP_IN_VIEW_PX = 48;

const finite = (value: number, fallback: number) =>
  Number.isFinite(value) ? value : fallback;

/** Scale at which the whole page fits the viewer with a margin. */
export function fitScale(container: Size, page: Size, margin = FIT_MARGIN_PX): number {
  const width = Math.max(container.width - 2 * margin, 1);
  const height = Math.max(container.height - 2 * margin, 1);
  return Math.min(width / page.width, height / page.height);
}

export function limitsFor(container: Size, page: Size): Limits {
  const min = fitScale(container, page);
  return { min, max: min * MAX_ZOOM_OVER_FIT };
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), high);

/** The whole page, centred. */
export function fitView(container: Size, page: Size): View {
  const scale = fitScale(container, page);
  return {
    scale,
    x: (container.width - page.width * scale) / 2,
    y: (container.height - page.height * scale) / 2,
  };
}

/** Keep at least `KEEP_IN_VIEW_PX` of the page inside the viewer on every side. */
export function clampView(view: View, container: Size, page: Size): View {
  const { min, max } = limitsFor(container, page);
  const scale = clamp(finite(view.scale, min), min, max);
  const width = page.width * scale;
  const height = page.height * scale;
  const keepX = Math.min(KEEP_IN_VIEW_PX, width, container.width);
  const keepY = Math.min(KEEP_IN_VIEW_PX, height, container.height);
  return {
    scale,
    x: clamp(finite(view.x, 0), keepX - width, container.width - keepX),
    y: clamp(finite(view.y, 0), keepY - height, container.height - keepY),
  };
}

/** Zoom by `factor` keeping the page point under `anchor` (viewer pixels) where it is. */
export function zoomAt(
  view: View,
  factor: number,
  anchor: { x: number; y: number },
  container: Size,
  page: Size,
): View {
  const { min, max } = limitsFor(container, page);
  const scale = clamp(view.scale * finite(factor, 1), min, max);
  const ratio = scale / view.scale;
  return clampView(
    {
      scale,
      x: anchor.x - (anchor.x - view.x) * ratio,
      y: anchor.y - (anchor.y - view.y) * ratio,
    },
    container,
    page,
  );
}

export function panBy(
  view: View,
  dx: number,
  dy: number,
  container: Size,
  page: Size,
): View {
  return clampView({ ...view, x: view.x + dx, y: view.y + dy }, container, page);
}

/**
 * Show a box of the page (in page points, top-left origin): as large as fits with a margin,
 * centred, never smaller than the whole sheet and never beyond the zoom limit. A single tiny
 * element therefore gets the zoom limit instead of filling the screen with one dot.
 */
export function viewOfBBox(
  bbox: BBox,
  container: Size,
  page: Size,
  margin = FIT_MARGIN_PX * 2,
): View {
  const { min, max } = limitsFor(container, page);
  const width = Math.max(bbox[2] - bbox[0], 1e-6);
  const height = Math.max(bbox[3] - bbox[1], 1e-6);
  const wanted = Math.min(
    Math.max(container.width - 2 * margin, 1) / width,
    Math.max(container.height - 2 * margin, 1) / height,
  );
  const scale = clamp(wanted, min, max);
  const centreX = (bbox[0] + bbox[2]) / 2;
  const centreY = (bbox[1] + bbox[3]) / 2;
  return clampView(
    {
      scale,
      x: container.width / 2 - centreX * scale,
      y: container.height / 2 - centreY * scale,
    },
    container,
    page,
  );
}

/** Where the viewer's centre falls on the page, in points. */
export function pageCentre(view: View, container: Size): { x: number; y: number } {
  return {
    x: (container.width / 2 - view.x) / view.scale,
    y: (container.height / 2 - view.y) / view.scale,
  };
}

/** True when `bbox` (page points) is entirely inside the viewer. */
export function isInView(view: View, container: Size, bbox: BBox): boolean {
  return (
    view.x + bbox[0] * view.scale >= 0 &&
    view.y + bbox[1] * view.scale >= 0 &&
    view.x + bbox[2] * view.scale <= container.width &&
    view.y + bbox[3] * view.scale <= container.height
  );
}

/** How far a drawn base canvas is from the view now: the CSS transform that bridges the gap. */
export function stretchBetween(
  drawn: View,
  current: View,
): { scale: number; x: number; y: number } {
  const scale = current.scale / drawn.scale;
  return {
    scale,
    x: current.x - scale * drawn.x,
    y: current.y - scale * drawn.y,
  };
}
