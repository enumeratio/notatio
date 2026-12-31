// A 2-D plot in `<graphics-box>`: the element holds the plot's expression (`Plot(Sin(x), (x, 0,
// 2*Pi))`, options and all, as `Show` does), the kernel samples it, and the samples lower to a
// `GraphicsBox` (`plotBox`, or `vectorPlotBox` for a field) that `svg()` draws. What the page adds is the pointer's hover readout
// and, for a plot in a Manipulate, the wildcards (`_a`) the controls fill. A plot's `Locator`
// reads its geometry through `frame`. A diagram (`GraphPlot(…)`, `TorusSquare(2, 3)`) needs no
// sampling: its box is lowered whole, and a torus square's point follows the page's clock. So does a
// chart (`BarChart([3, 1, 4])`), which holds its data (`chartBox`). A field plot (`ContourPlot`,
// `DensityPlot`) is sampled on a grid and lowers to lines or a `RasterBox`.

import type { MathJsonExpression } from "@cortex-js/compute-engine/epsil";
import { emitComplexGLSL } from "@notatio/ce-patches/glsl-complex";
import { html, nothing } from "lit";
import { unsafeHTML } from "lit/directives/unsafe-html.js";
import { type Box, type BoxNode, optionsOfBox } from "@notatio/boxes";
import {
  chartBoxOfSettings,
  complexContourBoxOf,
  complexContourSourceOf,
  complexFieldUnit,
  complexPartSeries,
  type ComplexRegion,
  complexRegionOf,
  curvesOf,
  debug,
  type Field2d,
  FIELD_PLOT_HEADS,
  cellTestOf,
  fieldAxes,
  fieldBoxOfData,
  fieldCellOut,
  fieldExclusionsOf,
  intervalOf,
  LIST_VECTOR_HEADS,
  fieldBoxOfGrids,
  COLOR_KIND,
  functionOptionsOf,
  type FieldPaints,
  fieldPaintsOf,
  FieldRenderer,
  fieldScaleOf,
  fieldScalePaintsOf,
  type FieldShaderSpec,
  fieldShaderKind,
  maskGrid,
  fitsFieldShader,
  getGpu,
  paintsOnPage,
  diagramBoxOf,
  followsClock,
  gestureHandlingOf,
  type GraphicsLook,
  graphicsBoxOfSettings,
  planeShowPlan,
  pageClock,
  type PlotFrame,
  plotBoxOfSamples,
  plotDataSeries,
  type PlotSeries,
  type PlotWindow,
  type PolarCurves,
  type PolarPoint,
  slideInterval,
  polarBoxOfSettings,
  polarCurvesOf,
  polarListOf,
  primitivesOf,
  regionFunctionVars,
  regionGLSL,
  type Primitive,
  renderChart,
  renderDiagram,
  renderPlot,
  polarSamplesOf,
  samplePolarIn,
  spanOf,
  vectorBoxOfData,
  vectorColorNames,
  vectorOptionsOf,
  vectorPlotBox,
  wheelZooms,
} from "@notatio/frontend/core";
import type { ComplexMargin } from "@notatio/frontend";
import type { PlaneLayer } from "@notatio/frontend/symbols";
import { pageHex, watchPageColors } from "./page-colors.ts";
import {
  canonicalOf,
  compilePlotText,
  type LoadedPlot,
  type PlotCompileSpec,
  plotFunctions,
  readEpsil,
} from "./plot-kernel.ts";

const log = debug("plot");

/** The element a plot lives in: its expression, the wildcards its scope fills, and a way to redraw. */
export interface PlotHost extends HTMLElement {
  value: string;
  bindings: Readonly<Record<string, unknown>> | undefined;
  gestureHandling?: string;
  /** Resolves once the element has rendered (a Lit element's). */
  readonly updateComplete?: Promise<unknown>;
  requestUpdate(): void;
}

/** The narrowest a zoomed view gets, as a fraction of the whole plot. */
const MIN_ZOOM = 1e-6;
/** Wheel travel (px) per e-fold of zoom. */
const WHEEL_RATE = 0.0015;
/** Milliseconds before a resample runs without waiting for a frame. */
const FRAME_FALLBACK_MS = 50;
/** Pixels a wheel line is worth, where the browser reports lines (Firefox). */
const LINE_PIXELS = 16;
/** Fallback plot width (px) before the SVG has a layout. */
const DEFAULT_PIXELS = 340;
/** Pointer travel (px) below which a press is a click, not a drag. */
const SLOP = 4;
/** The most device pixels per side a shader's canvas takes. */
const MAX_CANVAS = 4096;

/** A field plot's shader: its renderer, pointed at the plot's functions, and how they are painted. */
interface FieldShader {
  readonly kind: FieldShaderSpec["kind"];
  readonly renderer: FieldRenderer;
  readonly paints: FieldPaints;
  /** The wildcards the functions take, in argument order. */
  readonly params: readonly string[];
}

/** A field plot's `RegionFunction` as a shader compiles it, its own names first. */
async function maskOf(
  settings: Readonly<Record<string, string>>,
  [vx, vy]: readonly [string, string],
): Promise<PlotCompileSpec["mask"]> {
  const json = await readEpsil(settings["region-function"]!);
  if (json === undefined) return undefined;
  const [first, second] = regionFunctionVars(settings, vx, vy);
  const a = first?.[0] ?? vx;
  const b = second?.[0] ?? vy;
  // `Function(…, y)` takes x under the name y: the other argument then goes unread.
  return { json, vars: [a, b === a ? "_unread" : b] };
}

/** A `ComplexContourPlot`'s `RegionFunction` as its samples and its shader read it. */
interface ContourRegion extends ComplexRegion {
  readonly margin: ComplexMargin;
}

/**
 * The `RegionFunction` of a complex plot's `settings`, over its `variable`: none where it has none, and `unread`
 * for one that does not parse or has a gap the complex evaluator has no lowering for.
 */
async function contourRegionOf(
  settings: Readonly<Record<string, string>>,
  variable: string,
): Promise<ContourRegion | { unread: string } | undefined> {
  const text = settings["region-function"]?.trim();
  if (!text) return undefined;
  const unread = { unread: "its RegionFunction is outside what a complex plot evaluates" };
  try {
    const params = (settings["region-function-vars"] ?? "").split(",").filter(Boolean);
    const region = complexRegionOf(await canonicalOf(text), variable, params);
    const { complexMargin } = await import("@notatio/frontend");
    const margin = complexMargin(region, variable);
    return margin === undefined ? unread : { ...region, margin };
  } catch {
    return unread;
  }
}

/** A curve plot's series: over its whole domain, and over a window when sampled from an expression. */
interface Curves {
  readonly series: PlotSeries[];
  readonly inWindow?: (window: PlotWindow | undefined) => PlotSeries[];
}

/** A plot box with its frame and no marks: what is drawn over a shader's canvas. */
const bareOf = (box: BoxNode): BoxNode => [box[0], [], ...box.slice(2)] as unknown as BoxNode;

const POLAR = new Set(["PolarPlot", "ListPolarPlot"]);
const FIELD = new Set(["VectorPlot", "StreamPlot"]);
const on = (v: string | undefined): boolean => v !== undefined && v !== "" && v !== "false";

/**
 * Split a `field` setting into its two components. Handles an optional `\{...\}`, `{...}` or
 * `(...)` wrapper and only splits on a comma at brace / paren depth zero, so `\{\frac{y}{2}, -x\}`
 * survives intact.
 */
export function splitField(raw: string): [string, string] | undefined {
  let s = raw.trim();
  const unwrap: [string, string][] = [
    ["\\{", "\\}"],
    ["\\left(", "\\right)"],
    ["{", "}"],
    ["(", ")"],
    ["[", "]"],
  ];
  for (const [open, close] of unwrap) {
    if (s.startsWith(open) && s.endsWith(close)) {
      s = s.slice(open.length, s.length - close.length).trim();
      break;
    }
  }
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "{" || c === "(" || c === "[") depth++;
    else if (c === "}" || c === ")" || c === "]") depth--;
    else if (c === "," && depth === 0) {
      const u = s.slice(0, i).trim();
      const v = s.slice(i + 1).trim();
      if (u && v) return [u, v];
      return undefined;
    }
  }
  return undefined;
}

export class PlotView {
  #generation = 0;
  #series: PlotSeries[] = [];
  #diagram: BoxNode | undefined;
  #unwatch: (() => void) | undefined;
  #box: BoxNode | undefined;
  /** Whether the box is a vector field, which has no curve for a hover to read. */
  #field = false;
  /** Whether the plot is of the plane (a field plot), whose window has a y-range of its own. */
  #plane = false;
  /** A field plot drawn per pixel, on `#canvas` under the frame. */
  #shader: FieldShader | undefined;
  /** `#shader`'s paints in the page's colors, kept until those change: a ramp is filled once for a scale. */
  #pagePaints: { readonly shader: FieldShader; readonly paints: FieldPaints } | undefined;
  #untheme: (() => void) | undefined;
  #canvas: HTMLCanvasElement | undefined;
  #resized: ResizeObserver | undefined;
  #charted = false;
  #svg = "";
  #hover: number | undefined;
  #xAt: (px: number) => number = () => Number.NaN;
  #frame: PlotFrame | undefined;
  #settings: Readonly<Record<string, string>> = {};
  #marks = new Map<string, Primitive[] | undefined>();
  /** The expression last drawn; another resets the view. */
  #text = "";
  /** What the reader has zoomed to; undefined is the whole plot, as a static environment draws it. */
  #window: PlotWindow | undefined;
  /** The whole plot's window, read from its box. */
  #home: PlotWindow | undefined;
  /** Samples the curves again for a window (undefined: the whole plot) and redraws. */
  #redo: ((window: PlotWindow | undefined) => void) | undefined;
  #frameRequest = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #pending = false;
  /** A press on a zoomed plot: where it began, and the window and geometry it began on. */
  #drag: { x: number; y: number; id: number; moved: boolean; window: PlotWindow; frame: PlotFrame } | undefined;

  constructor(readonly host: PlotHost) {}

  /** The plot area's geometry after the last draw, for an overlay such as a locator. */
  get frame(): PlotFrame | undefined {
    return this.#frame;
  }

  /** Read the host's expression, sample it and draw. */
  async recompute(): Promise<void> {
    const generation = ++this.#generation;
    const text = this.host.value.trim();
    const { plotOfText, planeShowOf, optionIssuesOf, figureIssuesOf } = await import("@notatio/frontend/symbols");
    const plot = plotOfText(text);
    if (generation !== this.#generation) return;
    if (plot === undefined) {
      const unread = text ? figureIssuesOf(text, "plane") : [];
      this.#reportIssues(unread);
      // The first is the cause; the rest usually follow from it.
      return unread.length > 0 ? this.#say({ unread: unread[0]! }) : this.#clear();
    }
    const { json: plain, settings } = plot;
    if (text !== this.#text) {
      this.#window = undefined;
      this.#unzoomable();
    }
    this.#text = text;
    this.#settings = settings;
    // An option the lowering could not read is said, not silently dropped.
    const issues = optionIssuesOf(plain);
    this.#reportIssues(issues);
    this.#reset();
    if (settings["layout"] !== undefined) return this.#diagramize(settings);
    const head = Array.isArray(plain) ? plain[0] : undefined;
    // A first argument its head draws nothing of is said in the plot's place: the head's own issue, the first.
    if (settings["declined"] === head && issues[0]?.startsWith(`${head}: `)) return this.#say({ unread: issues[0] });
    const chart = chartBoxOfSettings(settings);
    if (chart !== undefined) return this.#chart(chart as BoxNode);
    if (head === "Graphics") return this.#graphics(settings);
    const show = planeShowOf(plain);
    try {
      if (show !== undefined) await this.#layers(show, generation);
      else if (settings["parts"] !== undefined) await this.#complexParts(settings, generation, issues);
      else if (typeof head === "string" && POLAR.has(head)) await this.#polarize(head, settings, generation);
      else if (typeof head === "string" && LIST_VECTOR_HEADS.includes(head))
        await this.#listVectors(settings, generation);
      else if (typeof head === "string" && FIELD.has(head)) await this.#vectorize(settings, generation);
      else if (typeof head === "string" && FIELD_PLOT_HEADS.includes(head))
        await this.#rasterize(head, settings, generation);
      else await this.#sample(settings, generation);
    } catch (error) {
      log("could not plot", text, error);
      if (generation === this.#generation) this.#clear();
    }
  }

  /** What could not be read, on the host for a reader or a test to find. */
  #reportIssues(issues: readonly string[]): void {
    if (issues.length > 0) {
      log("not read", issues);
      this.host.setAttribute("data-option-issues", issues.join("; "));
    } else this.host.removeAttribute("data-option-issues");
  }

  /** A chart of data: lowered whole, so nothing is sampled and the pointer reads nothing out. */
  #chart(box: BoxNode): void {
    this.#unzoomable();
    this.#charted = true;
    this.#series = [];
    this.#box = box;
    this.#frame = undefined;
    this.#xAt = () => Number.NaN;
    this.#svg = renderChart(box);
    this.#finish();
  }

  /**
   * A complex-valued function drawn by its parts (`ReImPlot`, `AbsArgPlot`, `ComplexContourPlot`):
   * its canonical form from the kernel, sampled by the engine-free complex evaluator. `issues` are what the
   * lowering could not read, to which the samples add what a function of complex values leaves unread.
   */
  async #complexParts(
    settings: Readonly<Record<string, string>>,
    generation: number,
    issues: readonly string[],
  ): Promise<void> {
    const raw = settings["value"]?.trim();
    const kind = settings["parts"];
    if (!raw) return this.#clear();
    // The evaluator comes with the analytic kernels, so it is loaded only for these plots.
    const [json, { complexFunction }] = await Promise.all([canonicalOf(raw), import("@notatio/frontend")]);
    if (generation !== this.#generation) return;
    const variable = settings["var"] || (kind === "contours" ? "z" : "x");
    this.#unzoomable();
    const decline = (why: string): void => {
      this.#clear();
      this.#svg = `<span class="graphics-box-unbound" role="status">Nothing to plot: ${why}.</span>`;
      this.host.requestUpdate();
    };
    // The evaluator reads a fixed set of heads; anything else has no figure here.
    const outside = "this function is outside what a complex plot evaluates";
    if (kind === "contours") {
      // A predicate with no margin has no region to draw.
      if (settings["declined"] !== undefined) return this.#clear();
      const source = complexContourSourceOf(json, (body) => complexFunction(body, variable));
      if (source === undefined) return decline(outside);
      const region = await contourRegionOf(settings, variable);
      if (generation !== this.#generation) return;
      if (region !== undefined && "unread" in region) return decline(region.unread);
      // A list's functions and an equation's sides have a value each, none of them the plot's.
      if (region?.usesValue && source.kind !== "value")
        return decline("a RegionFunction of the value is read over one function, not a list or an equation");
      const plain = complexContourBoxOf(source, settings, undefined, undefined, region?.margin);
      if (plain === undefined) return decline("a list or an equation is drawn of functions whose values are real");
      // A `ColorFunction` of the value, compiled as `ContourPlot`'s is; it has no name for the value. One real
      // function alone is colored by it, which its samples tell (`colored`): a list's functions, an equation's curves
      // and a complex function's two families keep their own colors, so a name it leaves unbound declines none.
      const read = plain.colored === undefined ? { colorFunction: undefined } : await this.#colorFunction(settings, []);
      if (generation !== this.#generation) return;
      if ("unbound" in read) return this.#say(read);
      const { colorFunction } = read;
      const whole = colorFunction === undefined ? plain : { ...plain, box: plain.colored!(colorFunction) };
      if (whole.unread?.length) this.#reportIssues([...issues, ...whole.unread]);
      // A real function's bands and lines are a `ContourPlot`'s, drawn per pixel where its shader is.
      const shader =
        whole.shown === undefined
          ? undefined
          : await this.#complexFieldShader(json, variable, settings, whole.shown, colorFunction, region);
      if (generation !== this.#generation) return;
      // Under a shader the box is only the frame, unless its color bar reads the window's samples (`#rasterize`).
      const frameOnly = shader !== undefined && (settings["legend"] ?? "false") === "false";
      // A zoomed view keeps the whole plot's levels.
      const drawIn = (window: PlotWindow | undefined): void => {
        this.#box = (
          window === undefined
            ? whole.box
            : complexContourBoxOf(
                source,
                {
                  ...settings,
                  xrange: window.x.join(","),
                  ...(window.y && { yrange: window.y.join(",") }),
                  ...(this.#shader && frameOnly && { "plot-points": "2" }),
                },
                whole.levels,
                colorFunction,
                region?.margin,
              )!.box
        ) as BoxNode;
        this.#draw();
      };
      this.#shader = shader;
      this.#series = [];
      this.#field = true;
      this.#plane = true;
      this.#home = this.#windowOf(whole.box as BoxNode);
      this.#redo = drawIn;
      return drawIn(this.#window);
    }
    const f = complexFunction(json, variable);
    if (f === undefined) return decline(outside);
    const seriesIn = (window: PlotWindow | undefined): PlotSeries[] =>
      complexPartSeries(kind === "absarg" ? "absarg" : "reim", f, settings, window, this.#pixels());
    this.#series = seriesIn(undefined);
    this.#redo = (window) => {
      this.#series = seriesIn(window);
      this.#rebuild();
    };
    this.#marked = await this.#readMarks(settings);
    this.#styles = undefined;
    this.#field = false;
    this.#rebuild(true);
    if (this.#window !== undefined) this.#redo(this.#window);
  }

  /** A `Graphics`: its primitives in a frame of their own, which the reader can zoom and pan. */
  #graphics(settings: Readonly<Record<string, string>>): void {
    this.#unzoomable();
    this.#series = [];
    const whole = graphicsBoxOfSettings(settings) as BoxNode | undefined;
    if (whole === undefined) return this.#clear();
    const drawIn = (window: PlotWindow | undefined): void => {
      this.#box = window === undefined ? whole : (graphicsBoxOfSettings(settings, window) as BoxNode);
      this.#draw();
    };
    this.#field = true;
    this.#plane = true;
    this.#home = this.#windowOf(whole);
    this.#redo = drawIn;
    drawIn(this.#window);
  }

  #clear(): void {
    this.#reset();
    this.#unzoomable();
    this.#series = [];
    this.#box = undefined;
    this.#svg = "";
    this.host.requestUpdate();
  }

  /** Forget the last plot's mode, so a plot of another kind starts clean. */
  #reset(): void {
    this.#stop();
    this.#charted = false;
    this.#field = false;
    this.#plane = false;
    this.#shader = undefined;
    this.#pagePaints = undefined;
    this.#resized?.disconnect();
    this.#resized = undefined;
    this.#untheme?.();
    this.#untheme = undefined;
    this.host.removeAttribute("data-drawn");
  }

  /** Forget how to resample: the plot is no longer one the reader can zoom. */
  #unzoomable(): void {
    this.#redo = undefined;
    this.#home = undefined;
  }

  /** Stop following the clock, and forget a diagram. */
  #stop(): void {
    this.#unwatch?.();
    this.#unwatch = undefined;
    this.#diagram = undefined;
    this.host.removeAttribute("data-diagram");
  }

  /** Release what the view holds on the page: its clock. */
  dispose(): void {
    cancelAnimationFrame(this.#frameRequest);
    clearTimeout(this.#timer);
    this.#pending = false;
    this.#unwatch?.();
    this.#unwatch = undefined;
    this.#resized?.disconnect();
    this.#resized = undefined;
    this.#untheme?.();
    this.#untheme = undefined;
  }

  /** Draw a diagram, and with it a torus square's point as the page's clock moves it. */
  #diagramize(settings: Readonly<Record<string, string>>): void {
    this.#unzoomable();
    this.#series = [];
    this.#box = undefined;
    this.#frame = undefined;
    this.host.setAttribute("data-diagram", settings["layout"]!);
    const draw = (phase?: number, first = false): void => {
      const box = diagramBoxOf(settings, phase) as BoxNode;
      this.#diagram = box;
      this.#svg = renderDiagram(box);
      if (first) this.#finish();
      else this.host.requestUpdate();
    };
    draw(undefined, true);
    if (followsClock(settings)) this.#unwatch = pageClock().watch((tick) => draw(tick.phase));
  }

  /**
   * Say why nothing is drawn: the text does not parse or is no plot, a symbol that is neither the plot variable nor
   * bound would sample to nothing, or an item neither compiled nor interpreted has no samples.
   */
  #say(why: { readonly unbound: string[] } | { readonly failed: string } | { readonly unread: string }): void {
    this.#clear();
    const escape = (text: string): string =>
      text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!);
    this.#svg =
      "unread" in why
        ? `<span class="graphics-box-unbound" role="status">Nothing to plot: ${escape(why.unread)}</span>`
        : "unbound" in why
          ? `<span class="graphics-box-unbound" role="status">Nothing to plot: ${why.unbound.map((u) => `<code>${u.replace(/[^\w$]/g, "")}</code>`).join(", ")} ${why.unbound.length > 1 ? "have" : "has"} no value.</span>`
          : `<span class="graphics-box-unbound" role="status">Could not draw this plot: ${escape(why.failed)}</span>`;
    this.host.requestUpdate();
  }

  /**
   * A curve plot's series over its whole domain, and over a window when they are sampled from an
   * expression. Undefined when there is nothing to draw, or a newer plot has taken over; the view
   * then says why, or is left to the newer one.
   */
  async #curves(settings: Readonly<Record<string, string>>, generation: number): Promise<Curves | undefined> {
    const data = plotDataSeries(settings);
    if (data !== undefined) return { series: data };
    const raw = settings["value"]?.trim();
    if (!raw) {
      this.#clear();
      return undefined;
    }
    const loaded = await plotFunctions(raw, { each: true });
    if (generation !== this.#generation) return undefined;
    const curves = curvesOf(settings, loaded, this.host.bindings);
    if ("unbound" in curves || "failed" in curves) {
      this.#say(curves);
      return undefined;
    }
    const { inWindow } = curves;
    // A zoomed view asks the same compiled code again, over the window and at the pixels' density.
    return { series: curves.series, ...(inWindow && { inWindow: (window) => inWindow(window, this.#pixels()) }) };
  }

  async #sample(settings: Readonly<Record<string, string>>, generation: number): Promise<void> {
    const marks = await this.#readMarks(settings);
    const curves = await this.#curves(settings, generation);
    if (curves === undefined) return;
    this.#series = curves.series;
    const { inWindow } = curves;
    if (inWindow)
      this.#redo = (window) => {
        this.#series = inWindow(window);
        this.#rebuild();
      };
    else this.#unzoomable();
    this.#marked = marks;
    this.#styles = undefined;
    this.#field = false;
    this.#rebuild(true);
    if (this.#window !== undefined) this.#redo?.(this.#window);
  }

  /**
   * A `Show` of plots and graphics: every layer in one frame, the first plot's window and frame
   * options unless the `Show` gives its own. A `Graphics` before the first plot is drawn under the
   * curves, and one after it over them; each sampled layer is sampled again when the reader zooms.
   */
  async #layers(
    show: { readonly layers: readonly PlaneLayer[]; readonly frame: Readonly<Record<string, string>> },
    generation: number,
  ): Promise<void> {
    // Sample every plot first: the plan below is the same one a build draws from.
    const sampled = new Map<number, Curves>();
    const own: { epilog: Primitive[]; prolog: Primitive[] } = { epilog: [], prolog: [] };
    for (const [index, { head, settings }] of show.layers.entries()) {
      if (head === "Graphics") continue;
      const marks = await this.#readMarks(settings);
      const curves = await this.#curves(settings, generation);
      if (curves === undefined) return;
      sampled.set(index, curves);
      own.prolog.push(...(marks.prolog ?? []));
      own.epilog.push(...(marks.epilog ?? []));
    }
    if (generation !== this.#generation) return;
    const plan = planeShowPlan(show, (_, index) => sampled.get(index)?.series);
    if (plan === undefined) return this.#clear();
    if ("graphics" in plan) return this.#graphics(plan.graphics);
    this.#settings = plan.settings;
    this.#styles = plan.styles;
    this.#marked = {
      prolog: [...plan.marks.prolog, ...own.prolog],
      epilog: [...plan.marks.epilog, ...own.epilog],
    };
    const layers = [...sampled.values()];
    const seriesIn = (window: PlotWindow | undefined): PlotSeries[] =>
      layers.flatMap((layer) => (window === undefined || !layer.inWindow ? layer.series : layer.inWindow(window)));
    this.#series = plan.series;
    if (layers.some((layer) => layer.inWindow))
      this.#redo = (window) => {
        this.#series = seriesIn(window);
        this.#rebuild();
      };
    else this.#unzoomable();
    this.#field = false;
    this.#rebuild(true);
    if (this.#window !== undefined) this.#redo?.(this.#window);
  }

  /** Each series' look, when the series come from the layers of a `Show`. */
  #styles: GraphicsLook[] | undefined;

  #marked: { epilog?: Primitive[]; prolog?: Primitive[] } = {};

  /** The graphics primitives an `Epilog`/`Prolog` option carries, read once each. */
  async #readMarks(
    settings: Readonly<Record<string, string>>,
  ): Promise<{ epilog?: Primitive[]; prolog?: Primitive[] }> {
    const out: { epilog?: Primitive[]; prolog?: Primitive[] } = {};
    for (const name of ["epilog", "prolog"] as const) {
      const source = settings[name];
      if (!source?.trim()) continue;
      if (!this.#marks.has(source)) {
        const json = await readEpsil(source);
        this.#marks.set(source, json === undefined ? undefined : primitivesOf(json as MathJsonExpression));
      }
      const read = this.#marks.get(source);
      if (read) out[name] = read;
    }
    return out;
  }

  async #polarize(head: string, settings: Readonly<Record<string, string>>, generation: number): Promise<void> {
    let whole: PolarPoint[][];
    let notes: readonly string[] = [];
    let radii: PolarCurves["radii"] | undefined;
    let range: readonly [number, number] = spanOf(settings["trange"]) ?? [0, 2 * Math.PI];
    if (head === "ListPolarPlot") {
      this.#unzoomable();
      const listed = polarListOf(settings);
      whole = listed.curves;
      notes = listed.notes;
    } else {
      const raw = settings["expr"]?.trim();
      if (!raw) return this.#clear();
      const loaded = await plotFunctions(raw, { each: true });
      if (generation !== this.#generation) return;
      const curves = polarCurvesOf(settings, loaded, this.host.bindings);
      if ("unbound" in curves || "failed" in curves) return this.#say(curves);
      radii = curves.radii;
      range = curves.range;
      whole = polarSamplesOf(curves);
    }
    const listed = head === "ListPolarPlot" ? { listed: true } : {};
    this.#field = true;
    this.#plane = true;
    this.#frame = undefined;
    const drawPolar = (window: PlotWindow | undefined): void => {
      // A zoomed view samples the square that holds its window.
      const zoomed = window && {
        center: [(window.x[0] + window.x[1]) / 2, (window.y![0] + window.y![1]) / 2] as const,
        half: Math.max(window.x[1] - window.x[0], window.y![1] - window.y![0]) / 2,
      };
      const shown =
        zoomed && radii
          ? radii.map((radius) => samplePolarIn(radius, range[0], range[1], zoomed, this.#pixels()))
          : whole;
      this.#box = polarBoxOfSettings(settings, shown, {
        ...listed,
        notes,
        ...(window && { window }),
      }) as BoxNode;
      this.#draw();
    };
    drawPolar(undefined);
    this.#home = this.#windowOf(this.#box);
    if (radii) {
      this.#redo = drawPolar;
      if (this.#window !== undefined) drawPolar(this.#window);
    }
  }

  /** The plane a plot box shows. */
  #windowOf(box: BoxNode | undefined): PlotWindow | undefined {
    const range = box === undefined ? undefined : optionsOfBox(box).PlotRange;
    if (!Array.isArray(range) || !Array.isArray(range[0]) || !Array.isArray(range[1])) return undefined;
    const [x, y] = range as [[number, number], [number, number]];
    return { x: [x[0], x[1]], y: [y[0], y[1]] };
  }

  /**
   * A vector field: its components compiled and sampled on a grid, arrows or streamlines for the
   * box. The wildcards come from a surrounding `Manipulate`'s bindings.
   */
  async #vectorize(settings: Readonly<Record<string, string>>, generation: number): Promise<void> {
    const pair =
      settings["u"]?.trim() && settings["v"]?.trim()
        ? ([settings["u"], settings["v"]] as const)
        : settings["field"]?.trim()
          ? splitField(settings["field"])
          : undefined;
    if (!pair) return this.#clear();
    const vx = settings["xvar"] || "x";
    const vy = settings["yvar"] || "y";
    const vars = { vars: [vx, vy] };
    const [lu, lv] = await Promise.all([plotFunctions(pair[0], vars), plotFunctions(pair[1], vars)]);
    if (generation !== this.#generation) return;
    const scopeU = lu.scope();
    const scopeV = lv.scope();
    Object.assign(scopeU, this.host.bindings);
    Object.assign(scopeV, this.host.bindings);
    const su = lu.samplers[0];
    const sv = lv.samplers[0];
    this.#unzoomable();
    if (!su || !sv) return this.#clear();
    const field: Field2d = (x, y) => {
      scopeU[vx] = x;
      scopeU[vy] = y;
      scopeV[vx] = x;
      scopeV[vy] = y;
      return [su(scopeU), sv(scopeV)];
    };
    const read = await this.#colorFunction(settings, vectorColorNames(settings));
    if (generation !== this.#generation) return;
    if ("unbound" in read) return this.#say(read);
    const { x, y, options } = vectorOptionsOf(settings);
    this.#box = vectorPlotBox(field, x[0], x[1], y[0], y[1], {
      ...options,
      colorFunction: read.colorFunction,
    }) as BoxNode;
    this.#field = true;
    this.#draw();
  }

  /** A plot's function-valued color option, compiled beside what it draws and read over `names`. */
  async #colorFunction(settings: Readonly<Record<string, string>>, names: ReturnType<typeof vectorColorNames>) {
    const colors = functionOptionsOf(settings, COLOR_KIND);
    const loaded = await Promise.all(colors.sources.map((text) => plotFunctions(text.trim(), { each: true })));
    return colors.read(loaded, names, this.host.bindings);
  }

  /** A `ListVectorPlot` or `ListStreamPlot`: its data lowered whole, once any color function is compiled. */
  async #listVectors(settings: Readonly<Record<string, string>>, generation: number): Promise<void> {
    const read = await this.#colorFunction(settings, vectorColorNames(settings));
    if (generation !== this.#generation) return;
    if ("unbound" in read) return this.#say(read);
    this.#listed(vectorBoxOfData(settings, read.colorFunction));
  }

  /** A field plot of data, lowered whole: nothing is sampled, and there is no curve to zoom or read out. */
  #listed(box: unknown): void {
    this.#unzoomable();
    this.#series = [];
    this.#frame = undefined;
    this.#box = box as BoxNode;
    this.#field = true;
    this.#draw();
  }

  /**
   * A contour or density plot: a grid of values, sampled from the compiled expression over its ranges
   * (or the `data` it was given), as lines or cells. The wildcards come from a surrounding
   * `Manipulate`'s bindings.
   */
  async #rasterize(head: string, settings: Readonly<Record<string, string>>, generation: number): Promise<void> {
    this.#unzoomable();
    this.#series = [];
    this.#frame = undefined;
    const listed = fieldBoxOfData(head, settings);
    if (listed !== undefined) {
      this.#box = listed as BoxNode;
      this.#field = true;
      return this.#draw();
    }
    // A predicate with no margin has no region to draw.
    if (settings["declined"] !== undefined) log("no margin for", settings["declined"], this.host.value);
    const raw = settings["expr"]?.trim();
    if (!raw || settings["declined"] !== undefined) return this.#clear();
    // A list of sources (a margin per region, a function per implicit curve) is sampled item by item.
    const colors = functionOptionsOf(settings, COLOR_KIND);
    // `Exclusions`: the curves' functions, and with `Automatic` the interval code of the plotted items.
    const excluded = fieldExclusionsOf(settings);
    const [loaded, region, colorLoaded, curveLoaded] = await Promise.all([
      plotFunctions(raw, {
        ...(settings["field"] === undefined ? {} : { each: true }),
        ...(excluded.automatic && { each: true, interval: true }),
      }),
      settings["region-function"] ? plotFunctions(settings["region-function"]) : undefined,
      Promise.all(colors.sources.map((text) => plotFunctions(text.trim(), { each: true }))),
      excluded.equations ? plotFunctions(excluded.equations, { each: true }) : undefined,
    ]);
    // The interval runtime comes on demand: a page loads no engine up front.
    const intervalRuntime = excluded.automatic
      ? await import("@cortex-js/compute-engine/interval").then((m) => m.createIntervalRuntime())
      : undefined;
    if (generation !== this.#generation) return;
    if (loaded.samplers.length === 0) return this.#clear();
    // A `ColorFunction` of the value, compiled beside the plot's expression.
    const read = colors.read(colorLoaded, [["z", 0]], this.host.bindings);
    if ("unbound" in read) return this.#say(read);
    const { colorFunction } = read;
    const free = loaded.plot.unknowns.filter((u) => !u.startsWith("_"));
    const vx = settings["xvar"] || free[0] || "x";
    const vy = settings["yvar"] || free.find((u) => u !== vx) || "y";
    const params = regionFunctionVars(settings, vx, vy);
    // Each sample is code the kernel compiled, read from the scope.
    const sampled = (
      plot: typeof loaded,
      sampler: (typeof loaded.samplers)[number],
      xs: readonly number[],
      ys: readonly number[],
    ): number[][] => {
      const scope = plot.scope();
      Object.assign(scope, this.host.bindings);
      return ys.map((y) =>
        xs.map((x) => {
          scope[vx] = x;
          scope[vy] = y;
          for (const [name, of] of params) scope[name] = of === vx ? x : y;
          return sampler(scope);
        }),
      );
    };
    // The plot over `over`'s ranges: the same compiled code, sampled again at the same density.
    const boxOver = (over: Readonly<Record<string, string>>): { box: BoxNode; shown: number[][] } => {
      const { xs, ys } = fieldAxes(head, over);
      const grids = loaded.samplers.map((sampler) => sampled(loaded, sampler, xs, ys));
      const inside = region?.samplers[0] && sampled(region, region.samplers[0], xs, ys);
      const curves = curveLoaded?.samplers.map((sampler) => sampled(curveLoaded, sampler, xs, ys)) ?? [];
      const test = excluded.automatic
        ? cellTestOf(intervalRuntime, loaded.plot.items.map(intervalOf), [vx, vy], this.host.bindings)
        : undefined;
      const cellOut = fieldCellOut(xs, ys, curves, test);
      return {
        box: fieldBoxOfGrids(head, over, grids, xs, ys, inside, colorFunction, cellOut) as BoxNode,
        // A value plot's samples as the box scales them: none outside the `RegionFunction`.
        shown: inside === undefined ? (grids[0] ?? []) : maskGrid(grids[0] ?? [], inside),
      };
    };
    const whole = boxOver(settings);
    // A zoomed view keeps the whole plot's levels and colors.
    const scaled = fieldScaleOf(head, settings, whole.shown);
    // `Exclusions` are the box's alone: a shader paints every cell.
    const unexcluded = !excluded.automatic && excluded.equations === undefined;
    const shader = unexcluded
      ? await this.#fieldShader(head, raw, settings, [vx, vy], loaded, region, whole.shown, colorFunction)
      : undefined;
    if (generation !== this.#generation) return;
    // Under a shader the box is only the frame, its marks the canvas's: two samples a side, unless a contour
    // plot's color bar reads the window's samples for its range.
    const contoured = shader?.kind === "bands" || shader?.kind === "contours";
    const frameOnly = shader !== undefined && !(contoured && (settings["legend"] ?? "false") !== "false");
    const drawIn = (window: PlotWindow | undefined): void => {
      this.#box =
        window === undefined
          ? whole.box
          : boxOver({
              ...scaled,
              xrange: window.x.join(","),
              ...(window.y && { yrange: window.y.join(",") }),
              ...(this.#shader && frameOnly && { "plot-points": "2" }),
            }).box;
      this.#draw();
    };
    this.#shader = shader;
    this.#field = true;
    this.#plane = true;
    this.#home = this.#windowOf(whole.box);
    this.#redo = drawIn;
    drawIn(this.#window);
  }

  /**
   * The shader for a region plot, implicit curves, a density plot or a contour plot, or undefined where the
   * box draws them: `Gpu -> False`, no WebGL2, a function or `RegionFunction` with no GLSL, more functions or wildcards
   * than the shader's slots, a wildcard that is not a number, or paints only the box has (`fieldPaintsOf`,
   * `fieldScalePaintsOf`). `shown` is a value plot's samples over the whole plot, which set its colors' scale.
   */
  async #fieldShader(
    head: string,
    raw: string,
    settings: Readonly<Record<string, string>>,
    vars: readonly [string, string],
    loaded: LoadedPlot,
    region: LoadedPlot | undefined,
    shown: readonly (readonly number[])[],
    colorFunction: Parameters<typeof fieldScalePaintsOf>[3],
  ): Promise<FieldShader | undefined> {
    const kind = fieldShaderKind(head, settings);
    if (kind === undefined || typeof document === "undefined") return undefined;
    const valued = kind !== "regions" && kind !== "curves";
    // A value plot draws its one function.
    const count = valued ? 1 : loaded.samplers.length;
    const unknowns = [...loaded.plot.unknowns, ...(region?.plot.unknowns ?? [])];
    const params = [...new Set(unknowns.filter((u) => u.startsWith("_")))];
    const paints = valued
      ? fieldScalePaintsOf(head, settings, shown, colorFunction)
      : fieldPaintsOf(head, settings, count);
    const masked = region !== undefined;
    if (paints === undefined || !fitsFieldShader(count, params.length, masked)) return undefined;
    if (params.some((name) => typeof this.host.bindings?.[name] !== "number")) return undefined;
    try {
      const mask = masked ? await maskOf(settings, vars) : undefined;
      if (masked && mask === undefined) return undefined;
      const [gpu, compiled] = await Promise.all([
        getGpu(),
        compilePlotText(raw, { target: "glsl", vars, each: !valued, fields: true, params, ...(mask && { mask }) }),
      ]);
      if (!gpu || compiled.unit === undefined) return undefined;
      const renderer = new FieldRenderer(gpu);
      // Lines over bands are drawn where the paints carry them.
      const lines = kind === "bands" && paints.scale?.lines !== undefined;
      return renderer.setFields(compiled.unit, { kind, count, params: params.length, mask: masked, lines })
        ? { kind, renderer, paints, params }
        : undefined;
    } catch (error) {
      log("no shader for", raw, error);
      return undefined;
    }
  }

  /**
   * The shader for a `ComplexContourPlot` of a real function: `ContourPlot`'s bands or lines over the real part of
   * the function's complex GLSL, painted from `shown` (its samples over the whole plot). Undefined where the box
   * draws it: `Gpu -> False`, no WebGL2, a head with no complex GLSL, or paints only the box has (`fieldScalePaintsOf`).
   * `region` is the plot's `RegionFunction`, the shader's mask.
   */
  async #complexFieldShader(
    json: unknown,
    variable: string,
    settings: Readonly<Record<string, string>>,
    shown: readonly (readonly number[])[],
    colorFunction: Parameters<typeof fieldScalePaintsOf>[3],
    region?: ComplexRegion,
  ): Promise<FieldShader | undefined> {
    const kind = fieldShaderKind("ContourPlot", settings);
    if (kind === undefined || typeof document === "undefined") return undefined;
    const paints = fieldScalePaintsOf("ContourPlot", settings, shown, colorFunction);
    const emitted = paints && emitComplexGLSL(json as never, variable);
    const mask = region && emitted && regionGLSL(region, variable, emitted.literals.length);
    if (!paints || !emitted || (region && !mask)) return undefined;
    try {
      const gpu = await getGpu();
      if (!gpu) return undefined;
      const renderer = new FieldRenderer(gpu);
      const lines = kind === "bands" && paints.scale?.lines !== undefined;
      const spec = { kind, count: 1, params: 0, mask: mask !== undefined, lines };
      const literals = mask ? [...emitted.literals, ...mask.literals] : emitted.literals;
      return renderer.setFields(complexFieldUnit(emitted, variable, gpu.df64, mask), spec, literals)
        ? { kind, renderer, paints, params: [] }
        : undefined;
    } catch (error) {
      log("no shader for", json, error);
      return undefined;
    }
  }

  /** Draw the shader's frame on its canvas, laid over the plot area as the SVG now shows it. */
  #paint(): void {
    const shader = this.#shader;
    const frame = this.#frame;
    const canvas = this.#canvas;
    const svg = this.#liveSvg();
    if (!shader || !frame || !canvas || !svg) return;
    // The host is the one element every draw keeps; the SVG is made again each time.
    this.#resized ??= new ResizeObserver(() => this.#paint());
    this.#resized.observe(this.host);
    // A level's line is mixed toward the page's foreground, so a change of theme draws it again.
    if (shader.paints.scale?.lines !== undefined)
      this.#untheme ??= watchPageColors(() => {
        this.#pagePaints = undefined;
        this.#paint();
      });
    if (this.#pagePaints?.shader !== shader)
      this.#pagePaints = { shader, paints: paintsOnPage(shader.paints, (colors) => pageHex(colors, this.host)) };
    const paints = this.#pagePaints.paints;
    const rect = svg.getBoundingClientRect();
    const [, , vw, vh] = (svg.getAttribute("viewBox") ?? "0 0 340 200").split(" ").map(Number);
    if (!(rect.width > 0) || !vw || !vh) return;
    const [left, top, right, bottom] = frame.box;
    const percent = (part: number, of: number): string => `${(part / of) * 100}%`;
    Object.assign(canvas.style, {
      left: percent(left, vw),
      top: percent(top, vh),
      width: percent(right - left, vw),
      height: percent(bottom - top, vh),
    });
    // Device pixels per viewBox unit: what the shader's widths, given in the plot's px, are scaled by.
    const scale = Math.min(
      (rect.width / vw) * (globalThis.devicePixelRatio || 1),
      MAX_CANVAS / Math.max(right - left, bottom - top),
    );
    const width = Math.max(1, Math.round((right - left) * scale));
    const height = Math.max(1, Math.round((bottom - top) * scale));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const [x0, y0] = frame.toData(left, bottom);
    const [x1, y1] = frame.toData(right, top);
    const target = canvas.getContext("2d");
    const drawn =
      target !== null &&
      shader.renderer.render(
        target,
        { x: [x0, x1], y: [y0, y1] },
        shader.params.map((name) => Number(this.host.bindings?.[name])),
        { ...paints, width: paints.width * scale },
      );
    if (drawn) this.host.toggleAttribute("data-drawn", true);
    // A lost context: the box draws the plot from here on, and sets `data-drawn` as it does.
    if (!drawn && this.#shader === shader) {
      this.#shader = undefined;
      this.#redo?.(this.#window);
    }
  }

  /** The box for the current samples and settings, over the zoomed window if the reader has one. */
  #rebuild(whole = false): void {
    const w = whole ? undefined : this.#window;
    this.#box = plotBoxOfSamples(this.#settings, this.#series, {
      ...this.#marked,
      ...(this.#styles && { styles: this.#styles }),
      ...(w && { xRange: w.x, ...(w.y && { plotRange: w.y }) }),
    }) as BoxNode;
    if (w === undefined) this.#home = this.#windowOf(this.#box);
    this.#draw();
  }

  /** The box drawn, with the hover readout when the pointer is over it. */
  #draw(): void {
    if (this.#box === undefined) return;
    const rendered = renderPlot(this.#shader ? bareOf(this.#box) : this.#box, this.#hover);
    this.#svg = rendered.svg;
    this.#xAt = rendered.xAt;
    this.#frame = rendered.frame;
    // A shader's plot has drawn only once `#paint` has copied its canvas.
    this.#finish(this.#shader === undefined);
    if (this.#shader === undefined) return;
    this.#canvas ??= Object.assign(document.createElement("canvas"), { className: "graphics-box-field" });
    // Once the element has rendered the frame the canvas is laid over.
    void Promise.resolve(this.host.updateComplete).then(() => this.#paint());
  }

  #finish(drawn = true): void {
    // What the build drew for this plot gives way (`data-rendered`); `data-drawn` follows once its pixels are
    // there, which a WebGL plot's canvas copy makes later than the SVG.
    this.host.toggleAttribute("data-rendered", true);
    if (drawn) this.host.toggleAttribute("data-drawn", true);
    this.host.requestUpdate();
    // Overlays reposition on the new geometry.
    this.host.dispatchEvent(new CustomEvent("graphics-box-render"));
  }

  /** The plot as a box, for an environment that draws boxes. */
  get box(): Box | undefined {
    return this.#diagram ?? this.#box;
  }

  /** Whether the reader can zoom this plot: one sampled from an expression. */
  get #zoomable(): boolean {
    return this.#redo !== undefined && this.#home !== undefined;
  }

  /** The SVG on screen: a prerendered one may sit beside it with no size. */
  #liveSvg(): SVGSVGElement | null {
    const all = [...this.host.querySelectorAll("svg")];
    return all.find((svg) => svg.getBoundingClientRect().width > 0) ?? all[0] ?? null;
  }

  /** The plot's width in CSS px, which the samples' density matches. */
  #pixels(): number {
    const width = this.#liveSvg()?.getBoundingClientRect().width;
    return Math.max(2, Math.round(width || DEFAULT_PIXELS));
  }

  /** The plot area's geometry as drawn, polar or Cartesian. */
  get #geometry(): PlotFrame | undefined {
    return this.#frame;
  }

  /** A pointer's place in the SVG's viewBox units. */
  #inView(e: { clientX: number; clientY: number }): [number, number] | undefined {
    const svg = this.#liveSvg();
    if (!svg) return undefined;
    const rect = svg.getBoundingClientRect();
    const [, , vw, vh] = (svg.getAttribute("viewBox") ?? "0 0 340 200").split(" ").map(Number);
    return [((e.clientX - rect.left) / (rect.width || 1)) * vw!, ((e.clientY - rect.top) / (rect.height || 1)) * vh!];
  }

  /** The window after zooming by `k` (above 1 zooms out) about `anchor`, kept within the whole plot. */
  #zoomed(anchor: readonly [number, number], k: number): PlotWindow | undefined {
    const home = this.#home;
    const now = this.#window ?? home;
    if (!home || !now) return undefined;
    const fit = (iv: readonly [number, number], whole: readonly [number, number], at: number): [number, number] => {
      const full = whole[1] - whole[0];
      const width = Math.min(full, Math.max(full * MIN_ZOOM, (iv[1] - iv[0]) * k));
      const lo = Math.min(whole[1] - width, Math.max(whole[0], at + ((iv[0] - at) * width) / (iv[1] - iv[0])));
      return [lo, lo + width];
    };
    const x = fit(now.x, home.x, anchor[0]);
    // A curve of x fits its y to the samples; the rest zoom both ways.
    const y = now.y && home.y && this.#fitsY ? fit(now.y, home.y, anchor[1]) : undefined;
    return this.#whole({ x, ...(y && { y }) }, home);
  }

  /** Whether the view has a y-window of its own (a parametric or polar plot's), not the samples'. */
  get #fitsY(): boolean {
    return this.#plane || on(this.#settings["parametric"]);
  }

  /** `window`, or undefined once it shows the whole plot. */
  #whole(window: PlotWindow, home: PlotWindow): PlotWindow | undefined {
    const same = (a: readonly [number, number], b: readonly [number, number]): boolean =>
      a[1] - a[0] >= (b[1] - b[0]) * (1 - 1e-9);
    return same(window.x, home.x) && (window.y === undefined || same(window.y, home.y!)) ? undefined : window;
  }

  /** Redraw at the window, once per frame however many wheel ticks or pointer moves came. */
  #show(window: PlotWindow | undefined): void {
    this.#window = window;
    if (this.#pending) return;
    // A frame, or the timer where the page is hidden and frames are paused.
    const run = (): void => {
      if (!this.#pending) return;
      this.#pending = false;
      cancelAnimationFrame(this.#frameRequest);
      clearTimeout(this.#timer);
      this.#redo?.(this.#window);
    };
    this.#pending = true;
    this.#frameRequest = requestAnimationFrame(run);
    this.#timer = setTimeout(run, FRAME_FALLBACK_MS);
  }

  /** A wheel's travel in px: lines and pages (`deltaMode`) are scaled to pixels. */
  #wheelPixels(e: WheelEvent): number {
    if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) return e.deltaY * LINE_PIXELS;
    if (e.deltaMode === WheelEvent.DOM_DELTA_PAGE) return e.deltaY * (this.host.clientHeight || DEFAULT_PIXELS);
    return e.deltaY;
  }

  #onWheel = (e: WheelEvent): void => {
    if (!this.#zoomable || !wheelZooms(e, e.currentTarget as Element, gestureHandlingOf(this.host.gestureHandling)))
      return;
    const at = this.#inView(e);
    const frame = this.#geometry;
    if (!at || !frame) return;
    e.preventDefault();
    const [ax, ay] = frame.toData(at[0], at[1]);
    this.#show(this.#zoomed([ax, ay], Math.exp(this.#wheelPixels(e) * WHEEL_RATE)));
  };

  #onPointerDown = (e: PointerEvent): void => {
    if (!this.#zoomable || this.#window === undefined || e.button !== 0 || e.pointerType === "touch") return;
    const at = this.#inView(e);
    if (!at) return;
    const frame = this.#geometry;
    if (!frame) return;
    this.#drag = { x: at[0], y: at[1], id: e.pointerId, moved: false, window: this.#window, frame };
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
  };

  #onPointerUp = (e: PointerEvent): void => {
    if (this.#drag?.id === e.pointerId) this.#drag = undefined;
  };

  /** Pan: the data under the pointer stays under it. */
  #dragTo(e: PointerEvent): boolean {
    const drag = this.#drag;
    const home = this.#home;
    const at = this.#inView(e);
    if (!drag || !home || !at) return false;
    drag.moved ||= Math.hypot(at[0] - drag.x, at[1] - drag.y) > SLOP;
    if (!drag.moved) return true;
    // The whole drag so far, on the window and geometry it began on: the plot redraws between
    // moves, so the live frame is not the one the pointer is moving across.
    const [x0, y0] = drag.frame.toData(drag.x, drag.y);
    const [x1, y1] = drag.frame.toData(at[0], at[1]);
    const start = drag.window;
    this.#show({
      x: slideInterval(start.x, home.x, x0 - x1),
      ...(start.y && home.y && this.#fitsY && { y: slideInterval(start.y, home.y, y0 - y1) }),
    });
    return true;
  }

  #onDoubleClick = (): void => {
    if (this.#window !== undefined) this.#show(undefined);
  };

  /** `0` returns a zoomed plot to its whole range, as a double-click does. */
  #onKeyDown = (e: KeyboardEvent): void => {
    if (e.key !== "0" || this.#window === undefined) return;
    e.preventDefault();
    this.#show(undefined);
  };

  #onPointerMove = (e: PointerEvent): void => {
    if (this.#dragTo(e)) return;
    if (this.#field || this.#diagram || this.#charted) return;
    const svg = this.#liveSvg();
    if (!svg) return;
    // Map the pointer into viewBox units; the SVG scales to fit its box.
    const rect = svg.getBoundingClientRect();
    const [, , vw] = (svg.getAttribute("viewBox") ?? "0 0 340 200").split(" ").map(Number);
    this.#hover = this.#xAt(((e.clientX - rect.left) / (rect.width || 1)) * vw!);
    this.#draw();
  };

  #onPointerLeave = (): void => {
    if (this.#hover === undefined) return;
    this.#hover = undefined;
    this.#draw();
  };

  render(): unknown {
    return html`<span
      class="graphics-box-plot"
      tabindex=${this.#zoomable ? "0" : nothing}
      style=${this.#window === undefined ? nothing : "cursor:grab"}
      @keydown=${this.#onKeyDown}
      @pointermove=${this.#onPointerMove}
      @pointerleave=${this.#onPointerLeave}
      @pointerdown=${this.#onPointerDown}
      @pointerup=${this.#onPointerUp}
      @pointercancel=${this.#onPointerUp}
      @lostpointercapture=${this.#onPointerUp}
      @wheel=${this.#onWheel}
      @dblclick=${this.#onDoubleClick}
      >${this.#shader ? this.#canvas : nothing}${unsafeHTML(this.#svg)}</span
    >`;
  }
}
