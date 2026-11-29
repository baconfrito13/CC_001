import type { GeometryPackage } from "@/lib/engine/package";
import { elementsByGroup, elementsOf, type GroupElements } from "./groups";
import { buildGroupPaths, type GroupPaths } from "./path";
import {
  type BBox,
  multiply,
  type PageFrame,
  packageToPage,
  scaling,
  shownSize,
  transformBBox,
  translation,
} from "./transform";
import {
  clampView,
  fitView,
  limitsFor,
  panBy,
  type Size,
  stretchBetween,
  type View,
  viewOfBBox,
  zoomAt,
} from "./view";

/**
 * The sheet viewer's drawing and gestures (US-05): the PDF page on one canvas, the highlight of
 * the selected group on a second canvas above it, and pan and zoom between them. It is the
 * browser-only shell around the pure modules of this folder (transform, view, groups, path),
 * which carry the logic and the tests.
 *
 * What makes a highlight fast (US-05 criterion 6, 300 ms):
 * - the highlight is a cached `Path2D` per group, built once in package coordinates; a pan or a
 *   zoom only changes the canvas matrix and strokes it again, it never walks the elements;
 * - the PDF is the slow layer (a real plan takes a while to draw), so it is drawn only when the
 *   view has stopped moving; meanwhile the picture already on screen is stretched with a CSS
 *   transform to follow the gesture.
 */

export interface PageRenderer {
  /** Draw the page so that its top-left corner lands at (view.x, view.y) CSS pixels. */
  render(input: { canvas: HTMLCanvasElement; view: View; pixelRatio: number }): {
    done: Promise<void>;
    cancel(): void;
  };
}

export interface ViewerElements {
  host: HTMLElement;
  base: HTMLCanvasElement;
  overlay: HTMLCanvasElement;
}

/** The colours of the highlight: a vivid pen, a pale fill and a white halo to lift it off CAD lines. */
export const HIGHLIGHT = {
  stroke: "#e0007a",
  fill: "rgba(224, 0, 122, 0.28)",
  halo: "rgba(255, 255, 255, 0.92)",
} as const;

/** Above this many elements the white halo is skipped: it doubles the stroking for no gain. */
const HALO_LIMIT_ELEMENTS = 8_000;
/** Highlights kept built; the most recent are the ones a person goes back to. */
const CACHE_GROUPS = 6;
/** The PDF is drawn again this long after the view stopped moving. */
const RENDER_DELAY_MS = 140;
/** The name the e2e suite reads from the User Timing buffer. */
export const HIGHLIGHT_MEASURE = "rastoplan-highlight";

export class SheetViewerController {
  private frame: PageFrame | null = null;
  private renderer: PageRenderer | null = null;
  private pkg: GeometryPackage | null = null;
  private sorted: GroupElements | null = null;
  private readonly cache = new Map<number, GroupPaths<Path2D>>();
  private group: number | null = null;
  private view: View | null = null;
  /** The view the base canvas shows a drawing of (null: nothing drawn yet). */
  private drawn: View | null = null;
  private size: Size = { width: 0, height: 0 };
  private pixelRatio = 1;
  private frameRequest = 0;
  private renderTimer: ReturnType<typeof setTimeout> | undefined;
  private rendering: { cancel(): void } | null = null;
  private destroyed = false;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private pinchDistance = 0;
  private readonly cleanup: (() => void)[] = [];
  /** When the person asked for the highlight now on screen: measured when it is painted. */
  private pendingMeasure: { start: number; group: string } | null = null;

  constructor(
    private readonly el: ViewerElements,
    private readonly hooks: {
      /** The base canvas finished drawing the PDF at the current view. */
      onRendered?: () => void;
      onRenderError?: () => void;
      onViewChange?: (view: View, fitted: boolean) => void;
    } = {},
  ) {
    const { host } = el;
    host.style.touchAction = "none";
    this.listen(host, "pointerdown", (event) => this.pointerDown(event));
    this.listen(host, "pointermove", (event) => this.pointerMove(event));
    this.listen(host, "pointerup", (event) => this.pointerUp(event));
    this.listen(host, "pointercancel", (event) => this.pointerUp(event));
    this.listen(host, "wheel", (event) => this.wheel(event), { passive: false });
    this.measure();
  }

  private listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    target.addEventListener(type, handler, options);
    this.cleanup.push(() => target.removeEventListener(type, handler, options));
  }

  // ---- what the viewer shows --------------------------------------------------------------

  /** The page to draw. `renderer` null draws a blank sheet (the PDF could not be opened). */
  setPage(frame: PageFrame, renderer: PageRenderer | null): void {
    this.frame = frame;
    this.renderer = renderer;
    this.drawn = null;
    this.measure();
    this.view = fitView(this.size, shownSize(frame));
    this.changed();
    this.queueRender(0);
  }

  setGeometry(pkg: GeometryPackage | null): void {
    this.pkg = pkg;
    this.sorted = pkg
      ? elementsByGroup(pkg.assignment.groupOf, pkg.assignment.groups.length)
      : null;
    this.cache.clear();
    this.requestFrame();
  }

  /**
   * Highlight a group of the package (null: none). With `recenter` the view moves to show it.
   * `startedAt` is the `performance.now()` of the click or key press that asked for it.
   */
  showGroup(
    group: number | null,
    options: { recenter: boolean; startedAt?: number; label?: string } = {
      recenter: false,
    },
  ): void {
    this.group = group;
    if (group !== null && options.recenter && this.pkg && this.frame && this.view) {
      const known = this.pkg.assignment.groups[group]?.bbox;
      if (known) {
        const page = transformBBox(packageToPage(this.frame), known as BBox);
        this.view = viewOfBBox(page, this.size, shownSize(this.frame));
        this.changed();
        this.queueRender(RENDER_DELAY_MS);
      }
    }
    this.pendingMeasure =
      group !== null && options.startedAt !== undefined
        ? { start: options.startedAt, group: options.label ?? String(group) }
        : null;
    this.requestFrame();
  }

  // ---- gestures and commands ----------------------------------------------------------------

  fit(): void {
    if (!this.frame) return;
    this.view = fitView(this.size, shownSize(this.frame));
    this.changed();
    this.queueRender(RENDER_DELAY_MS);
  }

  zoomBy(factor: number, anchor?: { x: number; y: number }): void {
    if (!this.frame || !this.view) return;
    this.view = zoomAt(
      this.view,
      factor,
      anchor ?? { x: this.size.width / 2, y: this.size.height / 2 },
      this.size,
      shownSize(this.frame),
    );
    this.changed();
    this.queueRender(RENDER_DELAY_MS);
  }

  panBy(dx: number, dy: number): void {
    if (!this.frame || !this.view) return;
    this.view = panBy(this.view, dx, dy, this.size, shownSize(this.frame));
    this.changed();
    this.queueRender(RENDER_DELAY_MS);
  }

  /** The host changed size (a window resize, the layout going from one column to two). */
  resize(): void {
    const before = this.size;
    this.measure();
    if (
      !this.frame ||
      !this.view ||
      (before.width === this.size.width && before.height === this.size.height)
    ) {
      return;
    }
    // Keep the page point at the centre of the viewer where it was.
    const centre = {
      x: (before.width / 2 - this.view.x) / this.view.scale,
      y: (before.height / 2 - this.view.y) / this.view.scale,
    };
    const page = shownSize(this.frame);
    const limits = limitsFor(this.size, page);
    const scale = Math.min(Math.max(this.view.scale, limits.min), limits.max);
    this.view = clampView(
      {
        scale,
        x: this.size.width / 2 - centre.x * scale,
        y: this.size.height / 2 - centre.y * scale,
      },
      this.size,
      page,
    );
    this.drawn = null;
    this.changed();
    this.queueRender(0);
  }

  destroy(): void {
    this.destroyed = true;
    for (const stop of this.cleanup) stop();
    cancelAnimationFrame(this.frameRequest);
    clearTimeout(this.renderTimer);
    this.rendering?.cancel();
  }

  // ---- pointer input ------------------------------------------------------------------------

  private pointerDown(event: PointerEvent) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    this.el.host.setPointerCapture(event.pointerId);
    this.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    this.pinchDistance = this.pointers.size === 2 ? this.pinchSpan() : 0;
    this.el.host.style.cursor = "grabbing";
  }

  private pointerMove(event: PointerEvent) {
    const last = this.pointers.get(event.pointerId);
    if (!last) return;
    const now = { x: event.clientX, y: event.clientY };
    this.pointers.set(event.pointerId, now);
    if (this.pointers.size === 2) {
      const distance = this.pinchSpan();
      if (this.pinchDistance > 0 && distance > 0) {
        const rect = this.el.host.getBoundingClientRect();
        const [a, b] = [...this.pointers.values()];
        if (a && b) {
          this.zoomBy(distance / this.pinchDistance, {
            x: (a.x + b.x) / 2 - rect.left,
            y: (a.y + b.y) / 2 - rect.top,
          });
        }
      }
      this.pinchDistance = distance;
      return;
    }
    this.panBy(now.x - last.x, now.y - last.y);
  }

  private pointerUp(event: PointerEvent) {
    this.pointers.delete(event.pointerId);
    this.pinchDistance = this.pointers.size === 2 ? this.pinchSpan() : 0;
    if (this.pointers.size === 0) this.el.host.style.cursor = "";
  }

  private pinchSpan(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** Ctrl or Cmd with the wheel (and a trackpad pinch) zooms; the plain wheel scrolls the page. */
  private wheel(event: WheelEvent) {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const rect = this.el.host.getBoundingClientRect();
    this.zoomBy(Math.exp(-event.deltaY * 0.01), {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    });
  }

  // ---- drawing ------------------------------------------------------------------------------

  private measure() {
    const { host, base, overlay } = this.el;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.max(Math.round(host.clientWidth), 1);
    const height = Math.max(Math.round(host.clientHeight), 1);
    if (width === this.size.width && height === this.size.height && base.width > 1)
      return;
    this.size = { width, height };
    this.rendering?.cancel();
    this.rendering = null;
    for (const canvas of [base, overlay]) {
      canvas.width = Math.round(width * this.pixelRatio);
      canvas.height = Math.round(height * this.pixelRatio);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
    this.drawn = null;
  }

  private changed() {
    if (!this.view || !this.frame) return;
    const fit = fitView(this.size, shownSize(this.frame));
    this.hooks.onViewChange?.(this.view, Math.abs(this.view.scale - fit.scale) < 1e-9);
    this.requestFrame();
  }

  private requestFrame() {
    if (this.destroyed || this.frameRequest) return;
    this.frameRequest = requestAnimationFrame(() => {
      this.frameRequest = 0;
      this.paint();
    });
  }

  /** One frame: stretch the PDF picture to the view and draw the highlight on top. */
  private paint() {
    if (this.destroyed || !this.view || !this.frame) return;
    this.paintBase();
    this.paintOverlay();
    const { host } = this.el;
    host.dataset.scale = this.view.scale.toFixed(6);
    host.dataset.drawnGroup = this.group === null ? "" : String(this.group);
    if (this.pendingMeasure) {
      const { start, group } = this.pendingMeasure;
      this.pendingMeasure = null;
      // The highlight is on the canvas now; the browser paints it with this frame.
      performance.measure(HIGHLIGHT_MEASURE, {
        start,
        end: performance.now(),
        detail: { group },
      });
    }
  }

  private paintBase() {
    const { base } = this.el;
    if (!this.view || !this.frame) return;
    if (!this.renderer) {
      // No PDF to draw: a blank sheet, so the highlight still has a page to sit on.
      const ctx = base.getContext("2d");
      if (!ctx) return;
      const ratio = this.pixelRatio;
      const page = shownSize(this.frame);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, base.width, base.height);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(
        this.view.x * ratio,
        this.view.y * ratio,
        page.width * this.view.scale * ratio,
        page.height * this.view.scale * ratio,
      );
      base.style.transform = "";
      return;
    }
    if (!this.drawn) {
      base.style.transform = "";
      return;
    }
    const stretch = stretchBetween(this.drawn, this.view);
    base.style.transformOrigin = "0 0";
    base.style.transform =
      stretch.scale === 1 && stretch.x === 0 && stretch.y === 0
        ? ""
        : `translate(${stretch.x}px, ${stretch.y}px) scale(${stretch.scale})`;
  }

  private pathsOf(group: number): GroupPaths<Path2D> | null {
    if (!this.pkg || !this.sorted) return null;
    const cached = this.cache.get(group);
    if (cached) {
      // Most recent last, so the oldest is the one that goes.
      this.cache.delete(group);
      this.cache.set(group, cached);
      return cached;
    }
    const built = buildGroupPaths(
      this.pkg.sheet.elements,
      elementsOf(this.sorted, group),
      () => new Path2D(),
    );
    this.cache.set(group, built);
    if (this.cache.size > CACHE_GROUPS) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    return built;
  }

  private paintOverlay() {
    const { overlay } = this.el;
    const ctx = overlay.getContext("2d");
    if (!ctx || !this.view || !this.frame) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    if (this.group === null) return;
    const paths = this.pathsOf(this.group);
    if (!paths) return;

    const matrix = multiply(
      scaling(this.pixelRatio),
      multiply(
        translation(this.view.x, this.view.y),
        multiply(scaling(this.view.scale), packageToPage(this.frame)),
      ),
    );
    ctx.setTransform(...matrix);
    // Line widths are in package units: this many of them make one CSS pixel on screen.
    const px = 1 / (this.view.scale * this.frame.userUnit);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    if (paths.elements <= HALO_LIMIT_ELEMENTS) {
      ctx.strokeStyle = HIGHLIGHT.halo;
      ctx.lineWidth = 6 * px;
      ctx.stroke(paths.outline);
    }
    ctx.fillStyle = HIGHLIGHT.fill;
    ctx.fill(paths.solid);
    ctx.fill(paths.holey, "evenodd");
    ctx.strokeStyle = HIGHLIGHT.stroke;
    ctx.lineWidth = 3 * px;
    ctx.stroke(paths.outline);
  }

  // ---- the PDF layer ------------------------------------------------------------------------

  private queueRender(delayMs: number) {
    clearTimeout(this.renderTimer);
    if (!this.renderer) return;
    this.renderTimer = setTimeout(() => this.renderBase(), delayMs);
  }

  private renderBase() {
    const { renderer, view } = this;
    if (this.destroyed || !renderer || !view) return;
    this.rendering?.cancel();
    const target = { ...view };
    const job = renderer.render({
      canvas: this.el.base,
      view: target,
      pixelRatio: this.pixelRatio,
    });
    this.rendering = job;
    job.done.then(
      () => {
        if (this.rendering !== job || this.destroyed) return;
        this.rendering = null;
        this.drawn = target;
        this.requestFrame();
        this.hooks.onRendered?.();
      },
      (error: unknown) => {
        if (this.rendering !== job) return;
        this.rendering = null;
        // A render that was cancelled by a newer one is not a failure.
        const name = error instanceof Error ? error.name : "";
        if (name !== "RenderingCancelledException") this.hooks.onRenderError?.();
      },
    );
  }
}
