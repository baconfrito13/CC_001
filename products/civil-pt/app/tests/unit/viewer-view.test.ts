import { describe, expect, it } from "vitest";
import {
  clampView,
  FIT_MARGIN_PX,
  fitScale,
  fitView,
  isInView,
  KEEP_IN_VIEW_PX,
  limitsFor,
  MAX_ZOOM_OVER_FIT,
  pageCentre,
  panBy,
  stretchBetween,
  type View,
  viewOfBBox,
  zoomAt,
} from "@/lib/viewer/view";

const container = { width: 800, height: 600 };
const page = { width: 1190, height: 842 };

describe("fitting the sheet", () => {
  it("shows the whole page, centred, with a margin", () => {
    const view = fitView(container, page);
    expect(view.scale).toBeCloseTo(
      Math.min((800 - 2 * FIT_MARGIN_PX) / 1190, (600 - 2 * FIT_MARGIN_PX) / 842),
      10,
    );
    expect(view.x + (page.width * view.scale) / 2).toBeCloseTo(400, 6);
    expect(view.y + (page.height * view.scale) / 2).toBeCloseTo(300, 6);
    expect(view.x).toBeGreaterThanOrEqual(0);
    expect(view.y).toBeGreaterThanOrEqual(0);
  });

  it("a container smaller than its margins does not break the maths", () => {
    const view = fitView({ width: 10, height: 10 }, page);
    expect(Number.isFinite(view.scale)).toBe(true);
    expect(view.scale).toBeGreaterThan(0);
    expect(fitScale({ width: 0, height: 0 }, page)).toBeGreaterThan(0);
  });
});

describe("zoom and pan (US-05 criterion 6: zoom while highlighting)", () => {
  it("zooming keeps the point under the pointer where it was", () => {
    const start = fitView(container, page);
    const anchor = { x: 300, y: 200 };
    const before = {
      x: (anchor.x - start.x) / start.scale,
      y: (anchor.y - start.y) / start.scale,
    };
    const zoomed = zoomAt(start, 4, anchor, container, page);
    expect(zoomed.scale).toBeCloseTo(start.scale * 4, 8);
    expect((anchor.x - zoomed.x) / zoomed.scale).toBeCloseTo(before.x, 6);
    expect((anchor.y - zoomed.y) / zoomed.scale).toBeCloseTo(before.y, 6);
  });

  it("zoom stays between the whole sheet and the limit", () => {
    const start = fitView(container, page);
    const { min, max } = limitsFor(container, page);
    expect(zoomAt(start, 0.01, { x: 400, y: 300 }, container, page).scale).toBeCloseTo(
      min,
      10,
    );
    expect(zoomAt(start, 1e9, { x: 400, y: 300 }, container, page).scale).toBeCloseTo(
      max,
      8,
    );
    expect(max / min).toBeCloseTo(MAX_ZOOM_OVER_FIT, 8);
  });

  it("zooming past the limit still keeps the point under the pointer where it was", () => {
    const start = fitView(container, page);
    const anchor = { x: 300, y: 200 };
    const before = {
      x: (anchor.x - start.x) / start.scale,
      y: (anchor.y - start.y) / start.scale,
    };
    const zoomed = zoomAt(start, 1e9, anchor, container, page);
    expect(zoomed.scale).toBeCloseTo(limitsFor(container, page).max, 8);
    expect((anchor.x - zoomed.x) / zoomed.scale).toBeCloseTo(before.x, 4);
    expect((anchor.y - zoomed.y) / zoomed.scale).toBeCloseTo(before.y, 4);
  });

  it("nothing a gesture sends can make the view invalid", () => {
    const start = fitView(container, page);
    for (const factor of [Number.NaN, Number.POSITIVE_INFINITY, 0, -3]) {
      const view = zoomAt(start, factor, { x: 10, y: 10 }, container, page);
      expect(Number.isFinite(view.scale), String(factor)).toBe(true);
      expect(Number.isFinite(view.x), String(factor)).toBe(true);
      expect(Number.isFinite(view.y), String(factor)).toBe(true);
    }
    const panned = panBy(start, Number.NaN, Number.POSITIVE_INFINITY, container, page);
    expect(Number.isFinite(panned.x)).toBe(true);
    expect(Number.isFinite(panned.y)).toBe(true);
  });

  it("the sheet cannot be dragged out of sight: a strip of it always stays", () => {
    const zoomed = zoomAt(
      fitView(container, page),
      8,
      { x: 400, y: 300 },
      container,
      page,
    );
    const far = panBy(zoomed, -1e6, -1e6, container, page);
    expect(far.x + page.width * far.scale).toBeGreaterThanOrEqual(KEEP_IN_VIEW_PX - 1e-9);
    expect(far.y + page.height * far.scale).toBeGreaterThanOrEqual(
      KEEP_IN_VIEW_PX - 1e-9,
    );
    const other = panBy(zoomed, 1e6, 1e6, container, page);
    expect(other.x).toBeLessThanOrEqual(container.width - KEEP_IN_VIEW_PX + 1e-9);
    expect(other.y).toBeLessThanOrEqual(container.height - KEEP_IN_VIEW_PX + 1e-9);
  });

  it("clampView leaves a good view alone", () => {
    const view = fitView(container, page);
    expect(clampView(view, container, page)).toEqual(view);
  });
});

describe("showing a group (US-05 criterion 1: the view centres on its elements)", () => {
  it("centres the box and zooms in on it", () => {
    const bbox = [400, 300, 500, 360] as const;
    const view = viewOfBBox(bbox, container, page);
    const centre = pageCentre(view, container);
    expect(centre.x).toBeCloseTo(450, 4);
    expect(centre.y).toBeCloseTo(330, 4);
    expect(view.scale).toBeGreaterThan(fitView(container, page).scale);
    expect(isInView(view, container, bbox)).toBe(true);
  });

  it("a box as big as the sheet shows the whole sheet, not more", () => {
    const view = viewOfBBox([0, 0, page.width, page.height], container, page);
    expect(view.scale).toBeCloseTo(limitsFor(container, page).min, 8);
  });

  it("a single point does not zoom past the limit", () => {
    const view = viewOfBBox([600, 400, 600, 400], container, page);
    expect(view.scale).toBeCloseTo(limitsFor(container, page).max, 6);
  });

  it("a group at the edge of the sheet is still brought into view", () => {
    const bbox = [0, 0, 40, 30] as const;
    const view = viewOfBBox(bbox, container, page);
    expect(isInView(view, container, bbox)).toBe(true);
  });
});

describe("the bridge between a drawn canvas and the current view", () => {
  it("a view that did not move needs no stretch", () => {
    const view: View = { scale: 1.2, x: 30, y: 40 };
    expect(stretchBetween(view, view)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it("puts a page point where the current view says, for the stale picture", () => {
    const drawn: View = { scale: 1, x: 10, y: 20 };
    const current: View = { scale: 3, x: -50, y: 7 };
    const stretch = stretchBetween(drawn, current);
    const points: [number, number][] = [
      [0, 0],
      [100, 50],
      [321, 17],
    ];
    for (const [px, py] of points) {
      const onDrawn = { x: drawn.x + px * drawn.scale, y: drawn.y + py * drawn.scale };
      const shown = {
        x: stretch.scale * onDrawn.x + stretch.x,
        y: stretch.scale * onDrawn.y + stretch.y,
      };
      expect(shown.x).toBeCloseTo(current.x + px * current.scale, 8);
      expect(shown.y).toBeCloseTo(current.y + py * current.scale, 8);
    }
  });
});
