// The 2-D plots as `makeBoxes` rules (the wiki's Archive-Box-Primitives-Design, §6 slice 4): a plot
// returns `Graphics`, so `Plot`, `ListPlot` and the rest lower to a `GraphicsBox`.
//
// A plot of data is a finite list and lowers whole. A plot of an expression is a producer, like a
// lattice: sampling needs a compiled kernel (the page's, or a session's), so the box holds the
// expression it came from (an `InterpretationBox`) and `Producer -> head`, and an environment that
// can sample asks for the marks (`plotBoxOfSamples`). Sampling stays with that environment.

import { type Box, type BoxNode, graphics, graphicsOf, interpretation, optionsOfBox } from "@notatio/boxes";
import { chartBox, type ChartBoxOptions, isChartKind, isNumber } from "./chart.ts";
import {
  autoLevels,
  type ContourOptions,
  contourPlotBox,
  contourScale,
  curveStrokes,
  pageColor,
  implicitPlotBox,
  type LineStroke,
} from "./contour.ts";
import { type DensityOptions, densityPlotBox, densityScale } from "./densityplot.ts";
import { DIAGRAM_HEADS } from "./diagram-lowering.ts";
import { type FieldPaints, type FieldScale, type FieldShaderSpec, MAX_LEVELS } from "./field-shader.ts";
import { looksOf } from "./graphics-3d-lowering.ts";
import { GRADIENT_COLORS } from "./palettes.ts";
import { colorMixingOf, colorOf, paintOf } from "./graphics-rules.ts";
import { type GraphicsLook, lookOf } from "./directives.ts";
import type { Json } from "./frame-json.ts";
import {
  type FillTarget,
  graphicsMarksBox,
  type GraphicsOptions,
  type GridSpec,
  type TickSpec,
  plotArea,
  type PlotOptions,
  type PlotPoint,
  type PlotSeries,
  plotBox,
} from "./plot-box.ts";
import { noRealValueNote, sampledNoPoint } from "./plot.ts";
import { type Primitive, primitivesOf } from "./primitives.ts";
import { type PolarGridSpec, type PolarPlotOptions, type PolarPoint, polarPlotBox } from "./polarplot.ts";
import {
  BOUNDARY_WIDTH,
  maskGrid,
  REGION_OPACITY,
  type RegionFill,
  type RegionOptions,
  regionPaints,
  regionPlotBox,
} from "./regionplot.ts";
import { fieldOfData, vectorPlotBox, type VectorPlotOptions } from "./vectorplot.ts";
import { minMax } from "./extent.ts";
import { type CellOut, leaveOutNodes } from "./field-exclusions.ts";
import type { ColorAt } from "./point-function.ts";

/**
 * The heads of the field plots: a grid of values drawn as lines (`ContourPlot`), cells
 * (`DensityPlot`) or a filled region (`RegionPlot`), a `GraphicsBox` holding a `RasterBox` or
 * `LineBox`es in data coordinates.
 */
export const FIELD_PLOT_HEADS: readonly string[] = [
  "ContourPlot",
  "ListContourPlot",
  "DensityPlot",
  "ListDensityPlot",
  "RegionPlot",
];

/** The heads whose plots and diagrams are `GraphicsBox`es, drawn by `<graphics-box>`. */
export const PLOT_HEADS: readonly string[] = [
  "Graphics",
  "Plot",
  "ReImPlot",
  "AbsArgPlot",
  "ComplexContourPlot",
  "ParametricPlot",
  "PolarPlot",
  "ListPolarPlot",
  "ListPlot",
  "ListLinePlot",
  "LogPlot",
  "LogLinearPlot",
  "LogLogPlot",
  "ListLogPlot",
  "ListLogLogPlot",
  "VectorPlot",
  "StreamPlot",
  "ListVectorPlot",
  "ListStreamPlot",
  ...FIELD_PLOT_HEADS,
  ...DIAGRAM_HEADS,
];

/**
 * The heads whose charts are `GraphicsBox`es, drawn by `<graphics-box>`. `Chart` is the family's
 * head: its member is chosen from the data unless it is named.
 */
export const CHART_HEADS: readonly string[] = [
  "BarChart",
  "Histogram",
  "PieChart",
  "BoxWhiskerChart",
  "ArrayPlot",
  "DiscretePlot",
  "Chart",
];

// A head is written as Epsil spells it: a library name with its first letter lowercase (`histogram(…)`)
// or as declared (`Histogram(…)`).
const spellings = (heads: readonly string[]): string =>
  heads.flatMap((h) => [h, h.charAt(0).toLowerCase() + h.slice(1)]).join("|");

// An `ArrayPlot` of a table (`MultiplicationTable(…)`) is a `Show`'s tiled layer, not a chart of a
// matrix, so it counts only when its data is a list written out.
const valueOf = (heads: readonly string[]): RegExp =>
  new RegExp(
    `^\\s*(?:(?:${spellings([...heads, ...CHART_HEADS.filter((h) => h !== "ArrayPlot")])})\\s*\\(|(?:${spellings(["ArrayPlot"])})\\s*\\(\\s*\\[)`,
  );
const PLOT_VALUE = valueOf(PLOT_HEADS);
// The build samples a curve; a field plot (a grid, cell by cell) is drawn live.
const SAMPLED_VALUE = valueOf(
  PLOT_HEADS.filter((head) => !DIAGRAM_HEADS.includes(head) && !FIELD_PLOT_HEADS.includes(head)),
);

/** The heads a `Show` draws together in one plane: the curve plots, and `Graphics`. */
export const PLANE_LAYER_HEADS: readonly string[] = [
  "Graphics",
  "Plot",
  "ParametricPlot",
  "ListPlot",
  "ListLinePlot",
  "DiscretePlot",
  "LogPlot",
  "LogLinearPlot",
  "LogLogPlot",
  "ListLogPlot",
  "ListLogLogPlot",
];
// A `Show` is of the plane when its first layer is; its other layers are a figure's (tiles, diagrams).
const PLANE_SHOW = new RegExp(`^\\s*Show\\s*\\(\\s*(?:\\[\\s*)*(?:${PLANE_LAYER_HEADS.join("|")})\\s*\\(`);

/** Whether `value` is a `Show` of plots and graphics, drawn in one plot frame. */
export const holdsPlaneShow = (value: string | undefined): boolean => PLANE_SHOW.test(value ?? "");

/** Whether `value` is a plot or a chart the build can draw, a `Show` of plots included: a diagram, or a `Show` of tiles, is drawn live. */
export const holdsPrerenderedPlot = (value: string | undefined): boolean =>
  SAMPLED_VALUE.test(value ?? "") || holdsPlaneShow(value);

/**
 * Whether `value` is a plot, a chart or a diagram (`Plot(…)`, `BarChart([…])`), or a `Show` of plots
 * and graphics, which `<graphics-box>` draws as one.
 */
export const holdsPlot = (value: string | undefined): boolean => PLOT_VALUE.test(value ?? "") || holdsPlaneShow(value);

/** Plot settings, the attributes an expression's options lower to (`plotSettingsOf`). */
export type PlotSettings = Readonly<Record<string, string>>;

const jsonOf = (text: string | undefined): unknown => {
  try {
    return text?.trim() ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
};

/** The chart a chart head's settings describe; undefined for a plot, or a list that is no matrix of an `ArrayPlot`. */
export function chartBoxOfSettings(settings: PlotSettings): Box | undefined {
  const kind = settings["type"];
  if (!isChartKind(kind)) return undefined;
  const data = jsonOf(settings["data"]);
  if (kind === "array" && !(Array.isArray(data) && data.every(Array.isArray))) return undefined;
  const labels = jsonOf(settings["labels"]);
  const options: ChartBoxOptions = {
    labels: Array.isArray(labels) ? labels.map(String) : undefined,
    title: settings["label"] || undefined,
    bins: settings["bins"] ? Number(settings["bins"]) : undefined,
    gradient: settings["gradient"],
    discrete: settings["discrete"],
    reverse: on(settings["reverse"]),
    outliers: on(settings["outliers"]),
    ...(settings["grid"] === "false" && { grid: false }),
  };
  return chartBox(kind, data, options);
}

/** `data` (a number list: index against value; pairs; or `{x, y}`) as points. */
export function pointsOfData(data: unknown): PlotPoint[] {
  if (!Array.isArray(data)) return [];
  if (data.every(isNumber)) return data.map((y, k) => ({ x: k + 1, y }));
  if (data.every((e) => Array.isArray(e) && e.length === 2 && e.every(isNumber)))
    return (data as [number, number][]).map(([x, y]) => ({ x, y }));
  if (data.every((e) => e && typeof e === "object" && isNumber((e as PlotPoint).x) && isNumber((e as PlotPoint).y)))
    return data as PlotPoint[];
  return [];
}

const on = (v: string | undefined): boolean => v !== undefined && v !== "false";

/** `lo,hi` as a pair of finite numbers, else undefined. */
export function spanOf(text: string | undefined): [number, number] | undefined {
  const [a, b] = (text ?? "").split(",").map((s) => Number(s.trim()));
  return Number.isFinite(a) && Number.isFinite(b) ? [a!, b!] : undefined;
}

/**
 * `PlotStyle` as looks: a list is one style per curve, in order; anything else (a color, a
 * `Directive`) is the one style every curve takes. A style that does not read leaves its curve's own.
 */
export function plotStylesOf(written: string | undefined): GraphicsLook[] | undefined {
  const style = jsonOf(written);
  if (style === undefined) return undefined;
  const each = Array.isArray(style) && style[0] === "List" ? style.slice(1) : [style];
  return each.map((entry) => lookOf(entry) ?? {});
}

/**
 * The looks of a `Show`'s series, layer by layer: each layer's `PlotStyle` cycled over its own
 * curves, and a layer with none leaving its curves their own.
 */
export function layerStylesOf(
  layers: readonly { readonly style: string | undefined; readonly count: number }[],
): GraphicsLook[] {
  return layers.flatMap(({ style, count }) => {
    const styles = plotStylesOf(style);
    return Array.from({ length: count }, (_, k): GraphicsLook => (styles?.length ? styles[k % styles.length]! : {}));
  });
}

/** One direction's grid lines as its setting writes them: positions, `auto`, or nothing. */
const gridSpecOf = (text: string | undefined): GridSpec =>
  text === "auto" ? "Automatic" : text ? text.split(",").map(Number).filter(Number.isFinite) : null;

/** One axis' ticks as its setting writes them: `none`, `integers`, a JSON list of ticks, else the default. */
function tickSpecOf(text: string | undefined): TickSpec {
  if (text === "none") return "None";
  if (text === "integers") return "Integers";
  const list = jsonOf(text);
  if (!Array.isArray(list)) return "Automatic";
  return list.filter(
    (t): t is [number] | [number, string] => Array.isArray(t) && typeof t[0] === "number" && t.length <= 2,
  );
}

/** The grid, the ticks, the axes' crossing and the padding a frame's settings ask for. */
function chromeOf(
  settings: PlotSettings,
): Pick<PlotOptions, "gridLines" | "gridAt" | "ticks" | "ticksAt" | "axesOrigin" | "padding"> {
  const listed = settings["grid-x"] !== undefined || settings["grid-y"] !== undefined;
  const origin = spanOf(settings["axes-origin"]);
  const ticked = settings["ticks-x"] !== undefined || settings["ticks-y"] !== undefined;
  const padding = Number(settings["range-padding"]);
  return {
    gridLines: on(settings["grid"]),
    ...(listed && { gridAt: [gridSpecOf(settings["grid-x"]), gridSpecOf(settings["grid-y"])] as const }),
    ...(settings["ticks"] === "false" && { ticks: false }),
    ...(ticked && { ticksAt: [tickSpecOf(settings["ticks-x"]), tickSpecOf(settings["ticks-y"])] as const }),
    ...(origin && { axesOrigin: origin }),
    ...(settings["range-padding"] !== undefined && padding >= 0 && { padding }),
  };
}

/** One layer of a `Show` of the plane: its head and the settings it lowers to. */
export interface PlaneLayer {
  readonly head: string;
  readonly settings: Record<string, string>;
}

/** A `Show` of plots and graphics: its layers in order, and the frame its own options give. */
export interface PlaneShow {
  readonly layers: readonly PlaneLayer[];
  readonly frame: Readonly<Record<string, string>>;
}

/**
 * How a `Show` of the plane is drawn, once its plots are sampled (`seriesOf`, by layer): every
 * series in layer order, each with its layer's `PlotStyle`; the first plot's settings under the
 * `Show`'s own frame; a `Graphics` before the first plot under the curves, and one after it over
 * them. A `Show` of `Graphics` alone is one `Graphics` (`graphics`). Undefined when a plot has
 * no series.
 */
export function planeShowPlan(
  show: PlaneShow,
  seriesOf: (layer: PlaneLayer, index: number) => readonly PlotSeries[] | undefined,
):
  | {
      readonly settings: PlotSettings;
      readonly series: PlotSeries[];
      readonly styles: GraphicsLook[];
      readonly marks: { readonly prolog: Primitive[]; readonly epilog: Primitive[] };
    }
  | { readonly graphics: PlotSettings }
  | undefined {
  const series: PlotSeries[] = [];
  const styled: { style: string | undefined; count: number }[] = [];
  const marks = { prolog: [] as Primitive[], epilog: [] as Primitive[] };
  const written: unknown[] = [];
  let first: PlotSettings | undefined;
  for (const [index, layer] of show.layers.entries()) {
    if (layer.head === "Graphics") {
      const primitives = jsonOf(layer.settings["primitives"]);
      if (primitives === undefined) continue;
      written.push(primitives);
      (first === undefined ? marks.prolog : marks.epilog).push(...primitivesOf(primitives as never));
      continue;
    }
    const sampled = seriesOf(layer, index);
    if (sampled === undefined) return undefined;
    first ??= layer.settings;
    series.push(...sampled);
    styled.push({ style: layer.settings["plot-style"], count: sampled.length });
  }
  if (first === undefined)
    return {
      graphics: { ...show.layers[0]?.settings, ...show.frame, primitives: JSON.stringify(["List", ...written]) },
    };
  return { settings: { ...first, ...show.frame }, series, styles: layerStylesOf(styled), marks };
}

/** A `Show` of the plane as a `GraphicsBox`, its plots sampled by `seriesOf`; undefined when one has no series. */
export function planeShowBox(show: PlaneShow, seriesOf: Parameters<typeof planeShowPlan>[1]): Box | undefined {
  const plan = planeShowPlan(show, seriesOf);
  if (plan === undefined) return undefined;
  if ("graphics" in plan) return graphicsBoxOfSettings(plan.graphics);
  return plotBoxOfSamples(plan.settings, plan.series, { ...plan.marks, styles: plan.styles });
}

/** What a `Graphics`' settings say about its frame. */
export function graphicsOptionsOf(settings: PlotSettings): GraphicsOptions {
  const [x, y] = [spanOf(settings["plot-x-range"]), spanOf(settings["plot-range"])];
  const aspect = Number(settings["aspect"]);
  return {
    ...(x && y && { plotRange: [x, y] as const }),
    ...(aspect > 0 && { aspect }),
    axes: on(settings["axes"]),
    frame: on(settings["frame"]),
    ...chromeOf(settings),
    xLabel: settings["x-label"] || undefined,
    yLabel: settings["y-label"] || undefined,
    title: settings["label"] || undefined,
  };
}

/**
 * A `Graphics` as a `GraphicsBox`, or undefined when it has no primitives to read. A `window` is a
 * zoomed view: the same primitives over that range, in the whole figure's shape.
 */
export function graphicsBoxOfSettings(
  settings: PlotSettings,
  window?: { readonly x: readonly [number, number]; readonly y?: readonly [number, number] },
): Box | undefined {
  const written = jsonOf(settings["primitives"]);
  if (written === undefined) return undefined;
  const primitives = primitivesOf(written as never);
  const options = graphicsOptionsOf(settings);
  const whole = graphicsMarksBox(primitives, options);
  if (window?.y === undefined) return whole;
  const [width, height] = optionsOfBox(whole as BoxNode).ImageSize as [number, number];
  const { plotW, plotH } = plotArea(width, height, options.title !== undefined);
  return graphicsMarksBox(primitives, { ...options, plotRange: [window.x, window.y], aspect: plotH / plotW });
}

/**
 * `AspectRatio` as the plot box reads it: a number, `equal` for `Automatic` (true scale), and for a
 * parametric curve, which Wolfram draws at true scale, `equal` when the option is left out.
 */
function aspectOf(settings: PlotSettings): Pick<PlotOptions, "aspect"> {
  const written = settings["aspect"];
  if (written === "auto") return { aspect: "equal" };
  const ratio = Number(written);
  if (ratio > 0) return { aspect: ratio };
  return settings["parametric"] === "true" ? { aspect: "equal" } : {};
}

/** One fill target from its setting text (`axis`, `bottom`, `top`, a height, `#k`). */
function fillTargetOf(text: string): FillTarget | undefined {
  if (text === "true" || text === "axis" || text === "") return "axis";
  if (text === "bottom" || text === "top") return text;
  if (text.startsWith("#")) return { curve: Number(text.slice(1)) - 1 };
  const height = Number(text);
  return Number.isFinite(height) ? height : undefined;
}

/** `Filling` and `FillingStyle` as the plot box reads them: one target for every curve, or one per curve. */
function curveFillOf(settings: PlotSettings): Pick<PlotOptions, "fill" | "fillStyle"> {
  const text = settings["fill"];
  if (text === undefined || text === "false") return {};
  const style = plotStylesOf(settings["filling-style"])?.[0];
  const styled = style && Object.keys(style).length > 0 ? { fillStyle: style } : {};
  if (!text.includes(":")) return { fill: fillTargetOf(text) ?? false, ...styled };
  const byCurve: (FillTarget | undefined)[] = [];
  for (const part of text.split(",")) {
    const [k, target] = part.split(":");
    byCurve[Number(k) - 1] = fillTargetOf(target ?? "");
  }
  return { fill: byCurve, ...styled };
}

/** A list of names from its setting text. */
function namesListOf(text: string | undefined): string[] | undefined {
  const list = jsonOf(text);
  return Array.isArray(list) ? list.map(String) : undefined;
}

/** `PlotLegends` and `PlotLabels` as the plot box reads them. */
function namesOf(
  settings: PlotSettings,
): Pick<PlotOptions, "legend" | "legendNames" | "legendAt" | "curveLabels" | "curveLabelNames"> {
  const at = settings["legend-at"];
  const point = spanOf(at);
  const legendNames = namesListOf(settings["legend-names"]);
  const curveLabelNames = namesListOf(settings["plot-labels-names"]);
  return {
    legend: on(settings["legend"]),
    ...(legendNames && { legendNames }),
    ...(at === "right" || at === "below" ? { legendAt: at } : point ? { legendAt: point } : {}),
    ...(on(settings["plot-labels"]) && { curveLabels: true }),
    ...(curveLabelNames && { curveLabelNames }),
  };
}

/** What a plot's settings say about how to draw it: the chrome, the scales, the colors. */
export function plotOptionsOf(
  settings: PlotSettings,
  extra: {
    epilog?: readonly Primitive[];
    prolog?: readonly Primitive[];
    hover?: number;
    xRange?: readonly [number, number];
    plotRange?: readonly [number, number];
    /** Each series' look, where the series come from several layers with a `PlotStyle` each. */
    styles?: readonly GraphicsLook[];
    /** `PlotRangePadding -> None`, as a terminal draws: the window is the data's own extent. */
    tight?: boolean;
  } = {},
): PlotOptions {
  return {
    axes: settings["axes"] !== "false",
    frame: on(settings["frame"]),
    styles: plotStylesOf(settings["plot-style"]),
    xScale: settings["x-scale"],
    yScale: settings["y-scale"],
    plotRange: spanOf(settings["plot-range"]),
    xRange: spanOf(settings["plot-x-range"]),
    rangeAll: settings["plot-range-all"] === "true",
    ...chromeOf(settings),
    ...aspectOf(settings),
    ...curveFillOf(settings),
    ...namesOf(settings),
    xLabel: settings["x-label"] || undefined,
    yLabel: settings["y-label"] || undefined,
    title: settings["label"] || undefined,
    colorBy: settings["color-by"] === "x" ? "x" : settings["color-by"] === "y" ? "y" : undefined,
    gradient: settings["gradient"],
    discrete: settings["discrete"],
    reverse: on(settings["reverse"]),
    ...extra,
  };
}

/** A field plot's frame and axes: the frame unless `Frame -> False`, the axes where `Axes -> True`. */
const fieldChromeOf = (settings: PlotSettings): { frame: boolean; axes: boolean } => ({
  frame: settings["frame"] !== "false",
  axes: settings["axes"] === "true",
});

/** A vector or stream plot's settings: the ranges it samples over and how it is drawn. */
export function vectorOptionsOf(settings: PlotSettings): {
  x: [number, number];
  y: [number, number];
  options: VectorPlotOptions;
} {
  return {
    x: spanOf(settings["xrange"]) ?? [-2, 2],
    y: spanOf(settings["yrange"]) ?? [-2, 2],
    options: {
      type: settings["type"] === "stream" ? "stream" : "vector",
      n: Number(settings["n"]) > 0 ? Number(settings["n"]) : undefined,
      points: spanOf(settings["points"]),
      scaling: settings["scaling"] === "auto" ? "auto" : settings["scaling"] === "linear" ? "linear" : undefined,
      uncolored: settings["vector-color"] === "false",
      legend: on(settings["legend"]),
      steps: Number(settings["steps"]) || undefined,
      ...fieldChromeOf(settings),
      xLabel: settings["x-label"] || undefined,
      yLabel: settings["y-label"] || undefined,
      title: settings["label"] || undefined,
      gradient: settings["gradient"],
      reverse: on(settings["reverse"]),
    },
  };
}

/** The heads that draw a vector field from data, lowered whole. */
export const LIST_VECTOR_HEADS: readonly string[] = ["ListVectorPlot", "ListStreamPlot"];

/**
 * A `ListVectorPlot` or `ListStreamPlot` as its box: the field its data gives, over the rectangle
 * the data spans, drawn as `VectorPlot` and `StreamPlot` draw. Data that is neither vectors at
 * points nor a grid of vectors draws an empty frame and says so.
 */
export function vectorBoxOfData(settings: PlotSettings, colorFunction?: ColorAt): Box {
  const options = { ...vectorOptionsOf(settings).options, colorFunction };
  const data = fieldOfData(jsonOf(settings["data"]));
  if (data === undefined)
    return graphics([], {
      ViewKind: "fixed",
      Notes: ["The data is neither vectors at points nor a grid of vectors, so nothing is drawn."],
    });
  return vectorPlotBox(data.field, data.x[0], data.x[1], data.y[0], data.y[1], options);
}

const isPair = (e: unknown): boolean => Array.isArray(e) && e.length === 2 && e.every(isNumber);

/** `entries` as points: a number is its value against its place counted from 1 (as Wolfram's lists are), a pair or an `{x, y}` is the point; the rest is counted. */
function pointsOfEntries(entries: readonly unknown[]): { points: PlotPoint[]; dropped: number } {
  const points: PlotPoint[] = [];
  let dropped = 0;
  entries.forEach((e, k) => {
    if (isNumber(e)) points.push({ x: k + 1, y: e });
    else if (isPair(e)) points.push({ x: (e as number[])[0]!, y: (e as number[])[1]! });
    else if (e && typeof e === "object" && isNumber((e as PlotPoint).x) && isNumber((e as PlotPoint).y))
      points.push(e as PlotPoint);
    else dropped++;
  });
  return { points, dropped };
}

/**
 * A plot of data's series. A list of numbers, of pairs or of `{x, y}` is one series; a list of lists
 * that are not all pairs is one series per list (`[[1, 2, 3], [2, 3, 5]]`). An entry that is neither a
 * number nor a pair is not drawn, and the series says how many (`notes`), so nothing is lost silently.
 */
export function seriesOfData(data: unknown, style: "points" | "line"): PlotSeries[] {
  if (!Array.isArray(data) || data.length === 0)
    return [{ points: [], style, given: true, notes: ["There is no data to draw."] }];
  const lists = data.every(Array.isArray) && !data.every(isPair);
  const groups = lists ? (data as unknown[][]) : [data];
  const read = groups.map(pointsOfEntries);
  const dropped = read.reduce((n, r) => n + r.dropped, 0);
  const notes =
    dropped === 0
      ? []
      : [
          dropped === 1
            ? "1 entry is not a number or a pair, so it is not drawn."
            : `${dropped} entries are not numbers or pairs, so they are not drawn.`,
        ];
  return read.map((r, k) => ({ points: r.points, style, given: true, ...(k === 0 && notes.length > 0 && { notes }) }));
}

/** The series of a plot of data (`ListPlot`, `ListLinePlot`); undefined for a plot of an expression. */
export function plotDataSeries(settings: PlotSettings): PlotSeries[] | undefined {
  const type = settings["type"];
  if (type !== "list" && type !== "listline") return undefined;
  const style = type === "list" ? "points" : "line";
  try {
    return seriesOfData(JSON.parse(settings["data"] ?? "null"), style);
  } catch {
    return [{ points: [], style, notes: ["The data could not be read, so nothing is drawn."] }];
  }
}

/** A plot of an expression, not yet sampled: its expression and what samples it (`Producer`). */
export function unsampledBox(head: string, expr: unknown): Box {
  return interpretation(graphics([], { ViewKind: "fixed", Producer: head }), expr as never);
}

/** `[[θ, r], …]` (or a bare `[r, …]`, at θ = t0 + (t1 - t0)(k - 1)/n for k = 1..n: the end angle is not reached) as polar points. */
export function polarPointsOf(data: unknown, t0: number, t1: number): PolarPoint[] | undefined {
  if (!Array.isArray(data) || data.length === 0) return undefined;
  if (data.every((p) => Array.isArray(p) && p.length >= 2 && p.every(isNumber)))
    return (data as number[][]).map(([theta, r]) => ({ theta: theta!, r: r! }));
  if (data.every(isNumber)) {
    const n = data.length;
    return (data as number[]).map((r, i) => ({ theta: t0 + ((t1 - t0) * i) / n, r }));
  }
  return undefined;
}

/** A list of lists is several curves unless every list is an (angle, radius) pair, which is one curve of points. */
const isPolarPair = (e: unknown): boolean => Array.isArray(e) && e.length === 2 && e.every(isNumber);

/**
 * A `ListPolarPlot`'s curves: its data as one curve, or one per list when it is a list of lists; a
 * list that is neither `[[θ, r], …]` nor radii is not drawn, and a note says so.
 */
export function polarListOf(settings: PlotSettings): { curves: PolarPoint[][]; notes: string[] } {
  const [t0, t1] = spanOf(settings["trange"]) ?? [0, 2 * Math.PI];
  const data = jsonOf(settings["data"]);
  if (!Array.isArray(data) || data.length === 0) return { curves: [], notes: ["There is no data to draw."] };
  const groups = data.every(Array.isArray) && !data.every(isPolarPair) ? (data as unknown[]) : [data];
  const read = groups.map((group) => polarPointsOf(group, t0, t1));
  const lost = read.filter((points) => points === undefined).length;
  return {
    curves: read.filter((points): points is PolarPoint[] => points !== undefined),
    notes:
      lost > 0
        ? [`${lost} of ${groups.length} lists are not (angle, radius) pairs or radii, so they are not drawn.`]
        : [],
  };
}

/** One list of `PolarGridLines` as setting text: `auto`, else the places listed (`1,2,3`); undefined for none. */
const polarGridListOf = (text: string | undefined): PolarGridSpec | undefined =>
  text === "auto" ? "Automatic" : text ? text.split(",").map(Number).filter(Number.isFinite) : undefined;

/**
 * What a polar plot's settings say about how it is drawn: the ordinary curve options (equal scales and
 * the data's own extent unless the settings say otherwise), the polar grid, the path and the markers.
 * A zoomed view's `window` is the plane it shows.
 */
export function polarOptionsOf(
  settings: PlotSettings,
  window?: { readonly x: readonly [number, number]; readonly y?: readonly [number, number] },
  listed = false,
): PolarPlotOptions {
  const polarAxes = on(settings["polar-axes"]);
  // A curve's window is its own extent; a list of points is padded as `ListPlot`'s is, so a dot at the edge is whole.
  // `PolarAxes -> True` stands in for the Cartesian axes (the kernel's `Axes -> False`) unless `Axes` is given.
  const own = {
    aspect: "auto",
    ...(!listed && { "range-padding": "0" }),
    ...(polarAxes && { axes: "false" }),
    ...settings,
  };
  const [angles, radii] = [
    polarGridListOf(settings["polar-grid-angles"]),
    polarGridListOf(settings["polar-grid-radii"]),
  ];
  return {
    plot: plotOptionsOf(own, window && { xRange: window.x, ...(window.y && { plotRange: window.y }) }),
    closed: on(settings["closed"]),
    filled: on(settings["filled"]),
    markers: settings["markers"] === "true",
    joined: on(settings["joined"]),
    polarAxes,
    ...((angles || radii) && { polarGrid: { ...(angles && { angles }), ...(radii && { radii }) } }),
  };
}

/** Samples a polar plot takes over its angle, `PlotPoints` when it gives them: at most `POLAR_MAX_SAMPLES`. */
export const polarSampleCount = (settings: PlotSettings): number =>
  Math.max(2, Math.min(POLAR_MAX_SAMPLES, Math.round(Number(settings["n"]) || POLAR_SAMPLES)));
const [POLAR_SAMPLES, POLAR_MAX_SAMPLES] = [240, 2000];

/**
 * A polar plot of `curves` as a `GraphicsBox`, from its settings. A curve with no real value over its
 * range is not drawn, and a note under the plot says which.
 */
export function polarBoxOfSettings(
  settings: PlotSettings,
  curves: readonly (readonly PolarPoint[])[],
  extra: Pick<PolarPlotOptions, "listed"> & {
    notes?: readonly string[];
    window?: Parameters<typeof polarOptionsOf>[1];
  } = {},
): Box {
  const notes = [
    ...(extra.notes ?? []),
    ...curves.flatMap((points, k) =>
      sampledNoPoint(points, (p) => Number.isFinite(p.r))
        ? [noRealValueNote(curves.length > 1 ? `Curve ${k + 1}` : undefined)]
        : [],
    ),
  ];
  const { window, ...rest } = extra;
  return polarPlotBox(curves, { ...polarOptionsOf(settings, window, rest.listed), ...rest, notes });
}

/** Whether a `GraphicsBox` is a plot still to be sampled, and the expression it holds. */
export function unsampledPlot(box: Box): unknown {
  return graphicsOf(box)?.held;
}

/** A sampled plot of an expression as a `GraphicsBox`: its settings and the series sampled for them. */
export function plotBoxOfSamples(
  settings: PlotSettings,
  series: readonly PlotSeries[],
  extra: Parameters<typeof plotOptionsOf>[1] = {},
): Box {
  return plotBox(series, plotOptionsOf(settings, extra));
}

// ── Field plots ──────────────────────────────────────────────────────────────────────────

const isDensity = (head: string): boolean => head === "DensityPlot" || head === "ListDensityPlot";

/** A pre-sampled grid (`data`) as a rectangular matrix of numbers; undefined for anything else. */
export function fieldMatrixOf(data: unknown): number[][] | undefined {
  if (!Array.isArray(data) || data.length === 0 || !data.every((r) => Array.isArray(r))) return undefined;
  const rows = (data as unknown[][]).map((r) => r.filter(isNumber));
  return rows.every((r) => r.length === rows[0]!.length && r.length > 0) ? rows : undefined;
}

/** `Contours`: a bare count, or a JSON list of values. */
function levelsOf(raw: string | undefined): { levels?: readonly number[]; count?: number } {
  const text = raw?.trim();
  if (!text) return {};
  const count = Number(text);
  if (Number.isFinite(count) && !text.startsWith("[")) return { count };
  const parsed = jsonOf(text);
  return Array.isArray(parsed) && parsed.every(isNumber) ? { levels: parsed } : {};
}

/** A fill as `PlotStyle` writes it: a color, or `Opacity(a, color)`; a color alone keeps the default opacity. */
function fillOf(json: unknown): RegionFill | undefined {
  const paint = paintOf(json as never);
  if (paint === undefined || typeof paint.paint !== "string") return undefined;
  const opaque = Array.isArray(json) && json[0] === "Opacity";
  return { color: paint.paint, opacity: opaque ? paint.opacity : REGION_OPACITY };
}

/** What a `RegionPlot`'s settings say about its fills and edges (`PlotStyle`, `BoundaryStyle`, `ColorMixing`). */
function regionStyleOf(settings: PlotSettings): Pick<RegionOptions, "fills" | "boundary" | "mixing"> {
  const style = jsonOf(settings["plot-style"]);
  const fills =
    style === undefined
      ? undefined
      : Array.isArray(style) && style[0] === "List"
        ? style.slice(1).map(fillOf)
        : [fillOf(style)];
  const edge = jsonOf(settings["boundary-style"]);
  const boundary = edge === "None" ? null : edge === undefined ? undefined : colorOf(edge as never);
  return {
    ...(fills && { fills }),
    ...(boundary !== undefined && { boundary }),
    mixing: colorMixingOf(settings["color-mixing"] as never),
  };
}

/**
 * `ContourStyle` as the looks of a contour plot's levels: a list is one look each, where `None` (`null`) hides its
 * level's line or surface; anything else is one look for all. Undefined where an entry is no style.
 */
export function lineLooksOf(text: string | undefined): (GraphicsLook | null)[] | undefined {
  const written = jsonOf(text) as Json;
  if (!Array.isArray(written) || written[0] !== "List") return looksOf(text);
  const looks = (written.slice(1) as Json[]).map((entry) => (entry === "None" ? null : lookOf(entry)));
  return looks.every((look) => look !== undefined) && looks.length > 0 ? looks : undefined;
}

/**
 * What a `ContourPlot`'s settings say about its lines: `ContourStyle`'s looks (a list is one each, cycled), or `null`
 * for none (`ContourStyle -> None`, `ContourLines -> False`).
 */
function lineStylesOf(settings: PlotSettings): Pick<ContourOptions, "lineStyles"> {
  if (settings["contour-lines"] === "false" || jsonOf(settings["contour-style"]) === "None")
    return { lineStyles: null };
  const lineStyles = lineLooksOf(settings["contour-style"]);
  return lineStyles === undefined ? {} : { lineStyles };
}

/**
 * The width and opacity a shader draws `strokes` with, which its lines share; undefined where only the box draws
 * them: no line, a dashed one, or lines of differing widths or opacities.
 */
function sharedStroke(strokes: readonly LineStroke[]): { width: number; opacity: number } | undefined {
  const [first] = strokes;
  if (first === undefined) return undefined;
  const same = strokes.every(
    (stroke) => stroke.dashing.length === 0 && stroke.width === first.width && stroke.opacity === first.opacity,
  );
  return same ? { width: first.width, opacity: first.opacity } : undefined;
}

/** Whether a contour plot fills the bands between its levels: it does unless `ContourShading` says `false`. */
const shaded = (settings: PlotSettings): boolean => settings["contour-shading"] !== "false";

/** What a field plot's settings say about how it is drawn: the chrome, the levels, the colors. */
export function fieldOptionsOf(head: string, settings: PlotSettings): ContourOptions & DensityOptions & RegionOptions {
  return {
    ...fieldChromeOf(settings),
    xLabel: settings["x-label"] || undefined,
    yLabel: settings["y-label"] || undefined,
    title: settings["label"] || undefined,
    gradient: settings["gradient"],
    discrete: settings["discrete"],
    reverse: on(settings["reverse"]),
    ...(isDensity(head)
      ? { legend: on(settings["legend"]), zRange: spanOf(settings["zrange"]) }
      : head === "RegionPlot"
        ? regionStyleOf(settings)
        : {
            filled: shaded(settings),
            legend: on(settings["legend"]),
            ...levelsOf(settings["contours"]),
            ...lineStylesOf(settings),
          }),
  };
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/**
 * How a shader paints `count` regions or implicit curves (widths in the plot's own px), or undefined
 * where only the box draws them: fills mixed other than `ColorMixing -> Normal`, a color that is
 * not `#rrggbb`, or curves a `ContourStyle` draws as a shader cannot (`sharedStroke`, or not opaque). A curve a
 * `ContourStyle` hides has no edge.
 */
export function fieldPaintsOf(head: string, settings: PlotSettings, count: number): FieldPaints | undefined {
  const options = fieldOptionsOf(head, settings);
  const hex = (color: string | null): boolean => color === null || HEX_COLOR.test(color);
  if (settings["field"] === "curves") {
    const strokes = curveStrokes(count, options);
    const shared = sharedStroke(strokes.filter((stroke) => stroke !== undefined));
    const edges = strokes.map((stroke) => stroke?.color ?? null);
    return shared?.opacity === 1 && edges.every(hex) ? { edges, width: shared.width } : undefined;
  }
  if (settings["field"] !== "regions") return undefined;
  if (options.mixing !== undefined && options.mixing !== "First" && options.mixing !== "Normal") return undefined;
  const { fills, edges } = regionPaints(count, options);
  return fills.every((fill) => hex(fill.color)) && edges.every(hex)
    ? { fills, edges, width: BOUNDARY_WIDTH }
    : undefined;
}

/** The colors of a density's ramp under a `ColorFunction`, which may turn faster than the gradient's own colors do. */
const FUNCTION_RAMP_COLORS = 1024;
/**
 * The least share of its largest end a value plot's range may be for a shader: its single floats carry about seven
 * digits, and a color's place in a narrower range is lost to rounding.
 */
const SHADER_RANGE_SHARE = 1e-4;

/** What kind of value plot a shader draws for `head`: a density, a contour plot's filled bands or its lines, or neither. */
export const fieldValueKind = (head: string, settings: PlotSettings): "density" | "bands" | "contours" | undefined =>
  settings["field"] !== undefined
    ? undefined
    : head === "DensityPlot"
      ? "density"
      : head === "ContourPlot"
        ? shaded(settings)
          ? "bands"
          : "contours"
        : undefined;

/**
 * What a shader draws of a field plot, or undefined where its box draws it: `Gpu -> False`, or a plot no shader
 * draws (a plot of a grid of values).
 */
export function fieldShaderKind(head: string, settings: PlotSettings): FieldShaderSpec["kind"] | undefined {
  if (settings["gpu"] === "false") return undefined;
  const field = settings["field"];
  return field === "regions" || field === "curves" ? field : fieldValueKind(head, settings);
}

/**
 * How a shader colors a `DensityPlot`'s values, a filled `ContourPlot`'s bands or an unfilled one's lines, from
 * `grid`: the plot's samples as its box draws them (masked by any `RegionFunction`), whose scale this reads as the
 * box does (`densityScale`, `contourScale`). Undefined where only the box draws the plot: another head, no finite
 * sample, a density or bands under a `ColorFunction` of the value unscaled (it reads past the range's ends, where a
 * ramp only repeats its end colors), a constant contour plot (the box shades and draws none), no level or more
 * than the shader's slots, lines a `ContourStyle` draws as a shader cannot (`sharedStroke`), a range too narrow for
 * single floats, or a color that is not `#rrggbb`. A line's color is as a page draws it (`pageColor`). A level whose
 * line a `ContourStyle` hides is left out of an unfilled plot's levels and has no color (`null`) over bands, which
 * carry lines unless none is drawn.
 */
export function fieldScalePaintsOf(
  head: string,
  settings: PlotSettings,
  grid: readonly (readonly number[])[],
  colorFunction?: ColorAt,
): FieldPaints | undefined {
  const kind = fieldValueKind(head, settings);
  if (kind === undefined) return undefined;
  // A line's color is its level's alone, read where the box reads it.
  if (kind !== "contours" && colorFunction !== undefined && settings["color-scaling"] === "false") return undefined;
  const finite = grid.flat().filter(Number.isFinite);
  if (finite.length === 0) return undefined;
  const options = { ...fieldOptionsOf(head, settings), ...(colorFunction && { colorFunction }) };
  const wide = (min: number, max: number): boolean =>
    Number.isFinite(min) &&
    Number.isFinite(max) &&
    max - min >= SHADER_RANGE_SHARE * Math.max(Math.abs(min), Math.abs(max));
  let scale: FieldScale;
  /** The lines' width, in px. */
  let width = 0;
  if (kind === "density") {
    const { zmin, zmax, paint } = densityScale(finite, options);
    if (zmax !== zmin && !wide(zmin, zmax)) return undefined;
    // The gradient's own colors, one each; a color function is sampled finer.
    const count = colorFunction === undefined ? GRADIENT_COLORS : FUNCTION_RAMP_COLORS;
    const colors = Array.from({ length: count }, (_, k) => {
      const t = k / (count - 1);
      return paint(t, zmin + t * (zmax - zmin));
    });
    scale = { colors, range: [zmin, zmax] };
  } else {
    const { zmin, zmax, levels, paint, bandAt, lines } = contourScale(finite, options);
    if (!(zmax > zmin) || !wide(zmin, zmax) || levels.length > MAX_LEVELS) return undefined;
    const drawn = lines.flatMap((stroke, k) => (stroke === undefined ? [] : [{ stroke, level: levels[k]! }]));
    const strokes = drawn.map(({ stroke }) => stroke);
    const shared = sharedStroke(strokes);
    if (strokes.length > 0 && (shared === undefined || !strokes.every((stroke) => HEX_COLOR.test(stroke.color))))
      return undefined;
    if (kind === "contours") {
      if (shared === undefined) return undefined;
      scale = {
        colors: [],
        levels: drawn.map(({ level }) => level),
        lines: { colors: strokes.map(pageColor), opacity: shared.opacity },
      };
    } else {
      // A band's color is its place among the bands: the value itself is read only unscaled.
      const colors = Array.from({ length: levels.length + 1 }, (_, k) => paint(bandAt(k), levels[k - 1] ?? zmin));
      // The bands lie between all the levels, so a hidden line keeps its place among the lines' colors.
      const over = shared && {
        colors: lines.map((stroke) => (stroke ? pageColor(stroke) : null)),
        opacity: shared.opacity,
      };
      scale = { colors, levels, ...(over && { lines: over }) };
    }
    width = shared?.width ?? 0;
  }
  return scale.colors.every((color) => HEX_COLOR.test(color)) ? { edges: [], width, scale } : undefined;
}

/** Samples per side when `PlotPoints` gives none, and the most it may ask for, by head. */
const FIELD_GRID: Readonly<Record<string, readonly [fallback: number, cap: number]>> = {
  DensityPlot: [48, 160],
  // A region's edge is its picture: a finer grid than a contour's, whose lines interpolate.
  RegionPlot: [64, 160],
};
const CONTOUR_GRID = [40, 120] as const;
/** An implicit curve is one thin level, lost between samples sooner than a family of contours. */
const CURVES_GRID = [80, 160] as const;

/** The axes a field plot of an expression is sampled on: `PlotPoints` per side over `xrange` by `yrange`. */
export function fieldAxes(head: string, settings: PlotSettings): { xs: number[]; ys: number[] } {
  const [x0, x1] = spanOf(settings["xrange"]) ?? [-3, 3];
  const [y0, y1] = spanOf(settings["yrange"]) ?? [-3, 3];
  const [fallback, cap] = settings["field"] === "curves" ? CURVES_GRID : (FIELD_GRID[head] ?? CONTOUR_GRID);
  const n = Math.max(2, Math.min(cap, Math.round(Number(settings["plot-points"]) || fallback)));
  const axis = (lo: number, hi: number): number[] =>
    Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1));
  return { xs: axis(x0, x1), ys: axis(y0, y1) };
}

/**
 * A field plot of an expression, as a `GraphicsBox`: `grids` are its sources sampled in order
 * (`fieldSourcesOf`: the function, or a margin per region, or a function per implicit curve), and
 * `inside` its `RegionFunction`'s margin on the same axes, outside which nothing is drawn.
 */
export function fieldBoxOfGrids(
  head: string,
  settings: PlotSettings,
  grids: readonly (readonly (readonly number[])[])[],
  xs: readonly number[],
  ys: readonly number[],
  inside?: readonly (readonly number[])[],
  colorFunction?: ColorAt,
  cellOut?: CellOut,
): Box {
  const masked = inside === undefined ? grids : grids.map((g) => maskGrid(g, inside));
  // `Exclusions`: a density's cell is its node, left out beside any cell that is; the others skip the cell itself and
  // drop the nodes only left-out cells use, so they stay out of the plot's range.
  const shown = cellOut ? masked.map((g) => leaveOutNodes(g, cellOut, isDensity(head) ? "any" : "every")) : masked;
  const options = {
    ...fieldOptionsOf(head, settings),
    ...(colorFunction && { colorFunction }),
    ...(cellOut && { cellOut }),
  };
  if (settings["field"] === "regions") return regionPlotBox(shown, xs, ys, options);
  if (settings["field"] === "curves") return implicitPlotBox(shown, xs, ys, options);
  return isDensity(head)
    ? densityPlotBox(shown[0] ?? [], xs, ys, options)
    : contourPlotBox(shown[0] ?? [], xs, ys, options);
}

/**
 * `settings` with a value plot's scale written out from `grid`, its samples over the whole plot: the
 * contour levels, or the density's value range. A zoomed view resamples a window, and drawn with these
 * it keeps the whole plot's levels and colors instead of refitting them to what the window holds.
 */
export function fieldScaleOf(head: string, settings: PlotSettings, grid: readonly (readonly number[])[]): PlotSettings {
  if (settings["field"] !== undefined) return settings;
  const flat = grid.flat().filter(Number.isFinite);
  if (flat.length === 0) return settings;
  const [min, max] = minMax(flat);
  if (isDensity(head)) return spanOf(settings["zrange"]) ? settings : { ...settings, zrange: `${min},${max}` };
  const { levels, count } = levelsOf(settings["contours"]);
  return levels ? settings : { ...settings, contours: JSON.stringify(autoLevels(min, max, count ?? 8)) };
}

/** The names a field plot's `RegionFunction` is written over, each with the plot variable it stands for. */
export function regionFunctionVars(
  settings: PlotSettings,
  vx: string,
  vy: string,
): readonly (readonly [string, string])[] {
  const params = (settings["region-function-vars"] ?? "").split(",").filter(Boolean);
  return params.slice(0, 2).map((name, k) => [name, k === 0 ? vx : vy] as const);
}

/** A field plot of a grid of values, as a `GraphicsBox`. */
export function fieldBoxOfGrid(
  head: string,
  settings: PlotSettings,
  grid: readonly (readonly number[])[],
  xs: readonly number[],
  ys: readonly number[],
  colorFunction?: ColorAt,
): Box {
  const options = { ...fieldOptionsOf(head, settings), ...(colorFunction && { colorFunction }) };
  return isDensity(head) ? densityPlotBox(grid, xs, ys, options) : contourPlotBox(grid, xs, ys, options);
}

/** A `ListContourPlot` or `ListDensityPlot`, lowered whole: its matrix is its data. Undefined for a plot of an expression. */
export function fieldBoxOfData(head: string, settings: PlotSettings): Box | undefined {
  const grid = fieldMatrixOf(jsonOf(settings["data"]));
  if (grid === undefined) return undefined;
  return fieldBoxOfGrid(
    head,
    settings,
    grid,
    grid[0]!.map((_, i) => i + 1),
    grid.map((_, j) => j + 1),
  );
}
