// A 2-D plot as a `GraphicsBox` (the wiki's Archive-Box-Primitives-Design, §3), and the box drawn:
// Wolfram's `Plot` returns `Graphics`, so sampled data lowers to primitives in data
// coordinates (a curve is a `LineBox`, dots a `PointBox`, a filled region a `PolygonBox`, an
// arrow an `ArrowBox`) and the chrome rides as options (`PlotRange`, `Axes`, `GridLines`,
// `ScalingFunctions`, `AxesLabel`, `PlotLabel`, `ImageSize`). The drawer maps the box onto a
// display list in pixels, which `svg()` writes; a terminal reads the same box.
//
// Non-finite y (poles, gaps) split a curve into segments rather than drawing a spurious jump;
// the lowering does that (it is data-space), the drawer only maps and adds chrome.

import {
  arrow,
  type Box,
  type BoxNode,
  graphics,
  inset,
  graphicsOf,
  isNode,
  line,
  type Options,
  type OptionValue,
  optionsOfBox,
  point,
  polygon,
  style,
  tag,
} from "@notatio/boxes";
import type { Edge } from "./graphics-rules.ts";
import { categoryColors, COLOR_SCALE, type ColorOptions, onPage, plotPalette, rampColor } from "./plot-color.ts";
import { type GraphicsLook, pixels } from "./directives.ts";
import type { Point, Primitive } from "./primitives.ts";
import { leftMarginFor, logTicks, xMarginsFor, paddedWindow, sampleWeights, windowValues } from "./plot-range.ts";
import { isLinear, scale } from "./scales.ts";
import { svg } from "./svg-draw.ts";
import type { DisplayList, GraphicsPrimitive, MarkItem } from "./tiles-canvas.ts";

const AXIS = "var(--notatio-border, var(--vp-c-divider, currentColor))";
const FG = "var(--notatio-fg, currentColor)";
const BG = "var(--notatio-bg, var(--vp-c-bg, #ffffff))";

export interface PlotPoint {
  x: number;
  y: number;
  /** The point's own color, where a curve is colored along its length (`AbsArgPlot`'s by argument). */
  color?: string;
  /** The curve is cut before this point (a jump or an excluded place): no line joins it to the one before. */
  cut?: boolean;
}

export interface PlotSeries {
  points: readonly PlotPoint[];
  /** `line` joins consecutive samples (default); `points` draws each as a dot. */
  style?: "line" | "points";
  /** Optional name shown in the hover readout. */
  label?: string;
  /** What the series is of, as written: its name where `PlotLabels` asks for one and lists none. */
  name?: string;
  /** `Callout`: a label with a leader to the curve, at `at` (an x) or where the curve has room. */
  callout?: { readonly text: string; readonly at?: number };
  /** What the series' source held that it did not draw, one sentence each; the plot says so under itself. */
  notes?: readonly string[];
  /** The points are given data, not samples of a curve: the window holds every one (no pole to trim). */
  given?: boolean;
}

/** The height one line of a `Notes` caption takes under a plot, in px. */
export const NOTE_LINE = 11;

/** The most characters a caption line holds at 9 px in the narrowest figure (a 260 px polar plot). */
const NOTE_WIDTH = 42;

/** `notes` as the lines a drawer writes under a figure: each wrapped at word breaks, at most three lines in all. */
export const noteLines = (value: unknown): string[] => {
  const lines: string[] = [];
  for (const note of Array.isArray(value) ? value : []) {
    if (typeof note !== "string") continue;
    let line = "";
    for (const word of note.split(/\s+/).filter(Boolean)) {
      if (line !== "" && line.length + 1 + word.length > NOTE_WIDTH) {
        lines.push(line);
        line = word;
      } else line = line === "" ? word : `${line} ${word}`;
    }
    if (line !== "") lines.push(line);
  }
  return lines.slice(0, 3);
};

/** What a series is filled to: the zero axis, the window's edge, a height, or another series (by index). */
export type FillTarget = "axis" | "bottom" | "top" | number | { readonly curve: number };

/** One direction's grid lines: where they are, at nice positions (`Automatic`), or none. */
export type GridSpec = readonly number[] | "Automatic" | null;

/** One tick: a position, and the text it is labeled with where that is not the number. */
export type TickMark = readonly [number] | readonly [number, string];

/**
 * One axis' `Ticks`: `Automatic` (the ends of a linear axis), `None`, `Integers` (a dot plot's: the integers in
 * the window), or the ticks listed.
 */
export type TickSpec = "Automatic" | "None" | "Integers" | readonly TickMark[];

export interface PlotOptions extends ColorOptions {
  width?: number;
  height?: number;
  /** Marks drawn over the curves in data coordinates (Wolfram's `Epilog`). */
  epilog?: readonly Primitive[];
  /** Marks drawn under the curves (Wolfram's `Prolog`). */
  prolog?: readonly Primitive[];
  /** Filled regions drawn under the curves, cut to the window as a filled curve is (a polar plot's `Filled`). */
  fillMarks?: readonly Primitive[];
  /** Draw the zero-axes and range labels (default true). */
  axes?: boolean;
  /** Scaling function name for the x / y axis (default "linear"). */
  xScale?: string;
  yScale?: string;
  /** Hover readout: the x (data space) under the pointer. Each series marks its nearest sample. */
  hover?: number;
  /** Force the y-window (data space), overriding the automatic one (PlotRange). */
  plotRange?: readonly [number, number];
  /** Force the x-window (data space), where the samples are a zoomed view's rather than the whole curve's. */
  xRange?: readonly [number, number];
  /** Draw light gridlines at nice tick positions (GridLines). */
  gridLines?: boolean;
  /**
   * `Filling`: every series filled to one target (`true` is the zero axis), or series by series; a
   * series with no target is not filled.
   */
  fill?: boolean | FillTarget | readonly (FillTarget | undefined)[];
  /** `FillingStyle`: the fill's color and opacity; what it leaves out is the series' color, faint. */
  fillStyle?: GraphicsLook;
  /** Draw a legend for the named series (PlotLegends). */
  legend?: boolean;
  /** The legend's names in series order, where `PlotLegends` lists them; else each series' own label. */
  legendNames?: readonly string[];
  /** Where the legend stands: outside to the right, under the plot, or at a scaled point of the plot area. */
  legendAt?: "right" | "below" | readonly [number, number];
  /** `PlotLabels`: each series named at its right end. */
  curveLabels?: boolean;
  /** The names `PlotLabels` lists, in series order. */
  curveLabelNames?: readonly string[];
  /** Axis labels (AxesLabel): x below-right, y above-left. */
  xLabel?: string;
  yLabel?: string;
  /** A title centred above the frame (PlotLabel). */
  title?: string;
  /** Recolor a series along the gradient by position (Wolfram's ColorFunction): by `x` or by `y`. */
  colorBy?: "x" | "y";
  /** `PlotRangePadding -> None`: the window is the data's own extent, to the pixel, as a terminal labels it. */
  tight?: boolean;
  /** `Frame -> True`: a box around the plot area in place of the zero-axes. */
  frame?: boolean;
  /** `Ticks -> None`: the axes carry no numbers. */
  ticks?: boolean;
  /** `Ticks -> {xticks, yticks}`: where each axis is labeled. */
  ticksAt?: readonly [TickSpec, TickSpec];
  /** `AxesOrigin -> (x, y)`: where the axes cross; where zero is, or the frame's corner, when left out. */
  axesOrigin?: readonly [number, number];
  /** `GridLines -> [xs, ys]`: the lines of each direction, at the positions listed or at nice ones. */
  gridAt?: readonly [GridSpec, GridSpec];
  /** `PlotRangePadding -> p`: the share of the range left clear around it (the y range, and the x range of data). */
  padding?: number;
  /** `PlotRange -> All`: the window holds every sample, a pole's flanks included. */
  rangeAll?: boolean;
  /** `PlotStyle`: each series' look in order, cycled; what a look leaves out is the series' own. */
  styles?: readonly GraphicsLook[];
  /**
   * `AspectRatio`: the plot area's height over its width, or `equal` for one unit of x as long as one
   * of y (Wolfram's `Automatic`; a `ParametricPlot`'s default). The window widens to keep the shape in
   * `ASPECT_MIN`..`ASPECT_MAX`.
   */
  aspect?: number | "equal";
}

/**
 * The plot area's geometry, so something drawn OVER the picture -- a hover readout, a
 * `<locator-box>` -- can go between data and viewBox coordinates both ways.
 */
export interface PlotFrame {
  /** The plot area in viewBox units: left, top, right, bottom. */
  readonly box: readonly [number, number, number, number];
  /** Data coordinates for a viewBox point. */
  readonly toData: (px: number, py: number) => [number, number];
  /** ViewBox coordinates for a data point. */
  readonly toPixel: (x: number, y: number) => [number, number];
}

/** A rendered plot plus the pixel→data mapping the element needs for hover. */
export interface RenderedPlot {
  svg: string;
  /** Data-space x for a viewBox x-coordinate (NaN when the plot is empty). */
  xAt: (px: number) => number;
  /** The plot area, or undefined for an empty plot. */
  frame?: PlotFrame;
}

const WIDTH = 340;
const HEIGHT = 200;
const CURVE_WIDTH = 2;
const DOT_RADIUS = 2.5;
const MARK_RADIUS = 3;
const FILL_OPACITY = 0.12;
/** An arrow's head length in px when the box gives no `Arrowheads`. */
const HEAD = 8;
/** Margins around the plot area, in px. */
const [M_LEFT, M_RIGHT, M_BOTTOM] = [38, 10, 22];
/** The right margin that holds a color bar (`BarLegend`), in px. */
const M_RIGHT_BAR = 44;
/** A color bar's width and gap from the plot area, in px. */
const [BAR_WIDTH, BAR_GAP] = [10, 8];
const marginTop = (titled: boolean): number => (titled ? 26 : 12);

/** The plot area's size in px inside an `ImageSize` of `width` × `height`. */
export const plotArea = (
  width: number,
  height: number,
  titled: boolean,
  bar = false,
): { plotW: number; plotH: number } => ({
  plotW: width - M_LEFT - (bar ? M_RIGHT_BAR : M_RIGHT),
  plotH: height - marginTop(titled) - M_BOTTOM,
});

/** A field plot's `Frame` and `Axes`: the frame unless it is off, and the axes through the origin only without it. */
export const fieldChrome = (opts: { frame?: boolean; axes?: boolean }): { Axes: boolean; Frame: boolean } => {
  const framed = opts.frame !== false;
  return { Axes: !framed && opts.axes === true, Frame: framed };
};

/**
 * A field plot's `ImageSize`: `width` px wide (340 by default), and tall enough that the plot area is
 * `aspect` times as high as it is wide. Wolfram's default `AspectRatio` for a contour, density, vector
 * or stream plot is 1, so concentric circles draw as circles. An explicit `height` stands.
 */
export function fieldImageSize(
  opts: { width?: number; height?: number; titled?: boolean; bar?: boolean },
  aspect = 1,
): [number, number] {
  const width = opts.width ?? WIDTH;
  const plotW = width - M_LEFT - (opts.bar ? M_RIGHT_BAR : M_RIGHT);
  return [width, opts.height ?? Math.round(plotW * aspect + marginTop(opts.titled === true) + M_BOTTOM)];
}

const isSeriesList = (input: readonly PlotPoint[] | readonly PlotSeries[]): input is readonly PlotSeries[] =>
  input.length > 0 && "points" in input[0]!;

/** The numbers an axis labels: both ends of a linear axis, the round values of a log one (with its minor ticks). */
function axisTicks(name: string, lo: number, hi: number): AxisTicks {
  if (name === "log" || name === "log10" || name === "log2") {
    const log = logTicks(lo, hi);
    if (log.major.length >= 2) return { ...log, ends: false, text: wholeLabel };
  }
  return { major: [lo, hi], minor: [], ends: true, text: label };
}

/** The most integers a dot plot labels one by one; a longer axis labels the round ones. */
const INTEGER_TICKS_MAX = 12;

/**
 * The ticks of an axis whose window is padded around data: the integers the data stands at (every one, or the round ones
 * past `INTEGER_TICKS_MAX`), never the padding's ends, which no value stands at. Undefined where the data is not at
 * integers, which a plot labels as it labels any window.
 */
function sampledTicks(xs: readonly number[]): TickMark[] | undefined {
  const at = [...new Set(xs.filter(Number.isFinite))].toSorted((a, b) => a - b);
  if (at.length === 0 || !at.every(Number.isInteger)) return undefined;
  const major = at.length <= INTEGER_TICKS_MAX ? at : niceTicks(at[0]!, at.at(-1)!).filter(Number.isInteger);
  return major.map((v): TickMark => [v]);
}

/** The most round values a padded axis labels: `niceTicks` at 5 lands 11 on a span like 5 to 7 (steps of 0.2), too many for a short axis. */
const PADDED_TICKS_MAX = 6;

/** A round value within this share of the extent's span counts as inside it: a sampled sine peaks at 0.9999 and still labels 1. */
const INSIDE_TICK_TOLERANCE = 1e-3;

/**
 * The ticks of a padded axis whose values are not integers: round values inside the data's extent `[lo, hi]`, at most
 * `PADDED_TICKS_MAX` of them, never the padding's ends. An extent with no round value inside (one value, or a hair's
 * width) labels its own ends.
 */
function insideTicks(lo: number, hi: number): TickMark[] {
  let nice: number[] = [];
  const slack = (hi - lo) * INSIDE_TICK_TOLERANCE;
  for (let count = 4; count >= 1 && nice.length === 0; count--) {
    const found = niceTicks(lo - slack, hi + slack, count);
    if (found.length <= PADDED_TICKS_MAX) nice = found;
  }
  return (nice.length > 0 ? nice : [...new Set([lo, hi])]).map((v): TickMark => [v]);
}

/** One axis' ticks as its `Ticks` option reads: undefined for `None`, a list's own positions and labels, else the default. */
function axisTicksFor(spec: unknown, name: string, lo: number, hi: number): AxisTicks | undefined {
  if (spec === "None") return undefined;
  if (spec === "Integers") {
    const [first, last] = [Math.ceil(lo), Math.floor(hi)];
    const all = Array.from({ length: Math.max(0, last - first + 1) }, (_, k) => first + k);
    const major = all.length <= INTEGER_TICKS_MAX ? all : niceTicks(lo, hi).filter(Number.isInteger);
    return { major, minor: [], ends: false, text: wholeLabel };
  }
  if (Array.isArray(spec)) {
    const ticks = (spec as readonly unknown[]).filter(
      (t): t is TickMark => Array.isArray(t) && typeof t[0] === "number" && t[0] >= lo && t[0] <= hi,
    );
    const names = new Map(ticks.map((t) => [t[0], t[1] === undefined ? undefined : String(t[1])]));
    return { major: ticks.map((t) => t[0]), minor: [], ends: false, text: (v) => names.get(v) ?? label(v) };
  }
  return axisTicks(name, lo, hi);
}

interface AxisTicks {
  major: number[];
  minor: number[];
  /** Only the axis' two ends are labeled, at its corners. */
  ends: boolean;
  text: (v: number) => string;
}

/** A round tick value in digits (`1000`, not `1.0e+3`) until it is too long to read. */
const wholeLabel = (v: number): string => (Number.isInteger(v) && Math.abs(v) < 1e7 ? String(v) : label(v));

/** Format a number for an axis label: compact, at most 3 significant digits. */
export function label(x: number): string {
  if (!Number.isFinite(x)) return "";
  if (x === 0) return "0";
  const abs = Math.abs(x);
  return abs >= 1000 || abs < 0.01 ? x.toExponential(1) : String(Math.round(x * 100) / 100);
}

/**
 * "Nice" round tick values inside `[lo, hi]` (roughly `count` of them), the
 * 1/2/5·10ⁿ ladder every axis library uses.
 */
export function niceTicks(lo: number, hi: number, count = 5): number[] {
  if (!(hi > lo) || !Number.isFinite(lo) || !Number.isFinite(hi)) return [];
  const raw = (hi - lo) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm >= 5 ? 5 : norm >= 2 ? 2 : 1) * mag;
  const first = Math.ceil(lo / step) * step;
  const out: number[] = [];
  for (let v = first; v <= hi + step * 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}

// ── Lowering ─────────────────────────────────────────────────────────────────────────────

const pair = (p: readonly number[]): OptionValue => [p[0]!, p[1]!];
const stroke = (color: string, width: number, opacity = 1, dashing: readonly number[] = []): OptionValue => [
  [color, width, opacity, [...dashing]],
];

/** A mark's box: `look` is its `StyleBox`, `role` its `TagBox` (what draws it where). */
const item = (prim: Box, role: string, look: Options): Box => style(tag(prim, role), look);

/** A line's `EdgeForm` from a look: its color, thickness, opacity and dashes, over the drawer's own. */
const strokeOf = (look: GraphicsLook, ink: string, width: number): OptionValue =>
  stroke(
    look.color ?? ink,
    look.thickness ? pixels(look.thickness) : width,
    look.opacity ?? 1,
    (look.dashing ?? []).map(pixels),
  );

/**
 * A filled primitive's `StyleBox` options, as Wolfram draws it: the color in force, opaque unless
 * `Opacity` says, outlined only by an `EdgeForm`. `FaceForm()` leaves the inside empty.
 */
function faceOf(look: GraphicsLook, ink: string, edge: number): Options {
  const face = look.face === null ? undefined : { ...look, ...look.face };
  return {
    ...(face && { FaceForm: face.color ?? ink, Opacity: face.opacity ?? 1 }),
    ...(look.edge && { EdgeForm: strokeOf({ ...look, ...look.edge }, ink, edge) }),
  };
}

/**
 * The boxes of Wolfram-style primitives (a plot's `Prolog` or `Epilog`), in data coordinates, each
 * drawn with its look (`primitivesOf`).
 */
function primitiveBoxes(primitives: readonly Primitive[], role: string): Box[] {
  const out: Box[] = [];
  // With no directive in force a primitive is the page's foreground, as Wolfram's is black.
  const ink = FG;
  for (const p of primitives) {
    const look = p.look ?? {};
    const color = look.color ?? ink;
    switch (p.kind) {
      case "point":
        out.push(
          item(point({ Points: p.points.map(pair) }), role, {
            FaceForm: color,
            ...(look.opacity !== undefined && { Opacity: look.opacity }),
            ...(look.pointSize && { PointSize: pixels(look.pointSize) }),
          }),
        );
        break;
      case "line":
        if (p.points.length >= 2)
          out.push(item(line({ Points: p.points.map(pair) }), role, { EdgeForm: strokeOf(look, ink, 1.5) }));
        break;
      case "arrow":
        if (p.points.length >= 2)
          out.push(
            item(
              arrow({
                Points: p.points.map(pair),
                ...(look.arrowheads !== undefined && { Arrowheads: look.arrowheads }),
              }),
              role,
              { EdgeForm: strokeOf(look, ink, 1.5), FaceForm: color },
            ),
          );
        break;
      case "polygon":
        if (p.points.length >= 3) out.push(item(polygon({ Points: p.points.map(pair) }), role, faceOf(look, ink, 1)));
        break;
      case "circle": {
        // Sampled in data space, so it follows the axes when they are scaled apart.
        const ring = Array.from({ length: 64 }, (_, k): OptionValue => {
          const a = (2 * Math.PI * k) / 64;
          return [p.center[0] + p.r * Math.cos(a), p.center[1] + p.r * Math.sin(a)];
        });
        out.push(
          item(
            polygon({ Points: ring }),
            role,
            p.filled ? faceOf(look, ink, 1.5) : { EdgeForm: strokeOf(look, ink, 1.5) },
          ),
        );
        break;
      }
      case "rectangle":
        out.push(
          item(
            polygon({
              Points: [
                [p.min[0], p.min[1]],
                [p.max[0], p.min[1]],
                [p.max[0], p.max[1]],
                [p.min[0], p.max[1]],
              ],
            }),
            role,
            faceOf(look, ink, 1),
          ),
        );
        break;
      case "text":
        out.push(
          item(inset(p.text, { Center: pair(p.at), Size: look.fontSize ?? 10 }), role, {
            FaceForm: color,
            ...(look.opacity !== undefined && { Opacity: look.opacity }),
          }),
        );
        break;
    }
  }
  return out;
}

/** The grid, the ticks and the axes' crossing as a `GraphicsBox`'s options. */
const chromeOptions = (opts: {
  gridLines?: boolean;
  gridAt?: readonly [GridSpec, GridSpec];
  ticks?: boolean;
  ticksAt?: readonly [TickSpec, TickSpec];
  axesOrigin?: readonly [number, number];
}): Record<string, OptionValue> => ({
  ...(opts.gridAt
    ? { GridLines: opts.gridAt.map((spec): OptionValue => (Array.isArray(spec) ? [...spec] : spec)) }
    : opts.gridLines && { GridLines: true }),
  ...(opts.ticks === false
    ? { Ticks: false }
    : opts.ticksAt && {
        Ticks: opts.ticksAt.map((spec): OptionValue => (typeof spec === "string" ? spec : spec.map((t) => [...t]))),
      }),
  ...(opts.axesOrigin && { AxesOrigin: [opts.axesOrigin[0], opts.axesOrigin[1]] }),
});

/** `seg` over x in [lo, hi], its ends interpolated; a segment is in order of x. */
function clippedTo(seg: readonly PlotPoint[], lo: number, hi: number): [number, number][] {
  const at = (x: number): number | undefined => {
    for (let i = 1; i < seg.length; i++) {
      const [p, q] = [seg[i - 1]!, seg[i]!];
      if (p.x <= x && x <= q.x) return q.x === p.x ? p.y : p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
    }
    return undefined;
  };
  const inside = seg.filter((p) => lo < p.x && p.x < hi).map((p): [number, number] => [p.x, p.y]);
  const [first, last] = [at(lo), at(hi)];
  if (first === undefined || last === undefined) return [];
  return [[lo, first], ...inside, [hi, last]];
}

/** The band between two stretches of curve over the x they share, as a polygon; undefined where they share none. */
function bandBetween(a: readonly PlotPoint[], b: readonly PlotPoint[]): [number, number][] | undefined {
  const ordered = (seg: readonly PlotPoint[]): boolean => seg.every((p, i) => i === 0 || seg[i - 1]!.x <= p.x);
  if (a.length < 2 || b.length < 2 || !ordered(a) || !ordered(b)) return undefined;
  const lo = Math.max(a[0]!.x, b[0]!.x);
  const hi = Math.min(a.at(-1)!.x, b.at(-1)!.x);
  if (!(lo < hi)) return undefined;
  const [over, under] = [clippedTo(a, lo, hi), clippedTo(b, lo, hi)];
  return over.length > 1 && under.length > 1 ? [...over, ...under.toReversed()] : undefined;
}

/** Where along the window's x a callout points when it names no x. */
const CALLOUT_AT = 0.62;
/** Room past which a callout gains nothing from more: a share of the window's height. */
const CALLOUT_ROOM = 0.35;
/** How much a callout gives up in room to stand nearer `CALLOUT_AT`, per share of the window's width. */
const CALLOUT_PULL = 0.1;
/** A callout's leader: how far its label stands from the point, in px. */
const CALLOUT_REACH = 16;

/** A name's width in px at the small monospace size legends and labels are set in. */
const nameWidth = (name: string): number => Math.ceil(name.length * 5.6);
/** The widest a column of names outside the plot may be, in px. */
const OUTSIDE_MAX = 130;
/** A legend row's height, and a swatch's length with its gap, in px. */
const [LEGEND_ROW, LEGEND_SWATCH] = [13, 18];

/**
 * The room a box's legend and curve labels take outside the plot area: px added on the right and
 * under it. `plotBox` widens `ImageSize` by it and `drawPlot` keeps the margins, so the plot area
 * is the size it would be without them.
 */
function outsideOf(o: Record<string, unknown>): [number, number] {
  const names = (key: string): string[] =>
    Array.isArray(o[key]) ? (o[key] as unknown[][]).map((entry) => String(entry[0])) : [];
  const widest = (list: readonly string[]): number => Math.max(0, ...list.map(nameWidth));
  const labels = names("PlotLabels");
  const legend = names("PlotLegends");
  const right = Math.max(
    labels.length > 0 ? widest(labels) + 6 : 0,
    o["LegendPlacement"] === "right" ? widest(legend) + LEGEND_SWATCH + 8 : 0,
  );
  return [Math.min(OUTSIDE_MAX, right), o["LegendPlacement"] === "below" && legend.length > 0 ? LEGEND_ROW + 2 : 0];
}

/**
 * Sampled data as a `GraphicsBox`. Curves break at poles, at samples far outside the window and
 * at jumps wider than the window; the window is `PlotRange` or the 2nd–98th percentile of y, so a
 * pole's spike does not flatten the rest. Everything but the pointer's hover is in the box.
 */
export function plotBox(input: readonly PlotPoint[] | readonly PlotSeries[], opts: PlotOptions = {}): Box {
  const series: readonly PlotSeries[] = isSeriesList(input) ? input : [{ points: input as readonly PlotPoint[] }];
  const points = series.flatMap((s) => s.points);
  const X = scale(opts.xScale);
  const Y = scale(opts.yScale);
  const notes = noteLines(series.flatMap((s) => s.notes ?? []));
  const noteSpace = NOTE_LINE * notes.length;
  const sizeFor = (aspect?: number): [number, number] => {
    const width = opts.width ?? WIDTH;
    const height =
      opts.height ??
      (aspect === undefined ? HEIGHT : fieldImageSize({ width, titled: Boolean(opts.title) }, aspect)[1]);
    return [width, height + noteSpace];
  };
  const options: Record<string, OptionValue> = {
    ImageSize: sizeFor(typeof opts.aspect === "number" && opts.aspect > 0 ? opts.aspect : undefined),
    Axes: opts.axes !== false,
    ...(opts.frame && { Frame: true }),
    ...(notes.length > 0 && { Notes: notes }),
    ScalingFunctions: [opts.xScale ?? "linear", opts.yScale ?? "linear"],
    ViewKind: "fixed",
    ...chromeOptions(opts),
    ...((opts.xLabel || opts.yLabel) && { AxesLabel: [opts.xLabel ?? null, opts.yLabel ?? null] }),
    ...(opts.title && { PlotLabel: opts.title }),
    ...(opts.tight && { PlotRangePadding: "None" }),
    ...(series.some((s) => s.label) && { SeriesLabels: series.map((s) => s.label ?? "") }),
  };

  // Everything downstream works in scaled space; only labels invert back.
  const txs = points.map((p) => X.fwd(p.x)).filter(Number.isFinite);
  const tys = points
    .filter((p) => Number.isFinite(X.fwd(p.x)))
    .map((p) => Y.fwd(p.y))
    .filter(Number.isFinite);
  const fillTargetOf = (k: number): FillTarget | undefined => {
    const target = Array.isArray(opts.fill) ? opts.fill[k] : (opts.fill as boolean | FillTarget | undefined);
    return target === true ? "axis" : target === false ? undefined : target;
  };
  const fillTargets = series.map((_, k) => fillTargetOf(k));
  // Stems stand on the zero axis, so the window holds it.
  const pinned =
    series.some((s, k) => s.style === "points" && fillTargets[k] === "axis") && isLinear(opts.yScale) ? [0] : [];
  tys.push(...pinned);
  if (txs.length === 0 || tys.length === 0) return graphics([], options);

  let [txmin, txmax] = opts.xRange
    ? [X.fwd(opts.xRange[0]), X.fwd(opts.xRange[1])]
    : [Math.min(...txs), Math.max(...txs)];
  // `ColorFunction` by x runs over the data's extent, not over the padding around it.
  const [colorX0, colorX1] = [txmin, txmax];
  // Data and dots stand clear of the frame so a marker at the end is whole; a curve runs to its domain's ends.
  const paddedAround = series.every((s) => s.given === true || s.style === "points");
  // The ticks a padded axis takes over from `Automatic`: inside the data, never at the padding's ends.
  let paddedXTicks: TickMark[] | undefined;
  let paddedYTicks: TickMark[] | undefined;
  if (!opts.xRange && !opts.tight && paddedAround) {
    const [dataX0, dataX1] = [txmin, txmax];
    [txmin, txmax] = paddedWindow(txmin, txmax, opts.padding);
    if (isLinear(opts.xScale)) paddedXTicks = sampledTicks(points.map((p) => p.x)) ?? insideTicks(dataX0, dataX1);
  } else if (isLinear(opts.xScale) && Number.isFinite(txmin + txmax)) {
    // A curve runs to its domain's ends and `PlotRange` is exact: round values inside the window, not its ends.
    paddedXTicks = insideTicks(txmin, txmax);
  }
  let tymin: number;
  let tymax: number;
  // An explicit `PlotRange` clips, on every route; `tight` and the automatic window apply without one.
  const given = opts.plotRange?.map((v) => Y.fwd(v));
  if (given && given[0]! < given[1]!) {
    [tymin, tymax] = given as [number, number];
    if (isLinear(opts.yScale)) paddedYTicks = insideTicks(tymin, tymax);
  } else if (opts.tight) {
    // Marks off the curve widen the window, so they are on the page rather than lost.
    const marked = [...(opts.epilog ?? []), ...(opts.prolog ?? [])].flatMap((p) =>
      p.kind === "point" ? p.points.map((q) => Y.fwd(q[1])) : [],
    );
    const ys = [...tys, ...marked.filter(Number.isFinite)];
    [tymin, tymax] = [Math.min(...ys), Math.max(...ys)];
    if (tymin === tymax) {
      tymin -= 1;
      tymax += 1;
    }
    if (isLinear(opts.yScale)) paddedYTicks = insideTicks(tymin, tymax);
  } else {
    // `PlotRange -> Automatic` drops a pole's flanks and `All` keeps every sample (`windowValues`);
    // given data and dots keep every value either way.
    const ys = [
      ...windowValues(
        series.map((s) => ({
          values: s.points.map((p) => (Number.isFinite(X.fwd(p.x)) ? Y.fwd(p.y) : Number.NaN)),
          whole: s.given === true || s.style === "points",
          weights: sampleWeights(s.points.map((p) => X.fwd(p.x))),
        })),
        opts.rangeAll,
      ),
      ...pinned,
    ];
    const [dataY0, dataY1] = [Math.min(...ys), Math.max(...ys)];
    [tymin, tymax] = paddedWindow(dataY0, dataY1, opts.padding);
    if (isLinear(opts.yScale) && Number.isFinite(dataY0 + dataY1)) paddedYTicks = insideTicks(dataY0, dataY1);
  }
  // A `Ticks` the reader gave (a list, `None`) stands; the padded axes' ticks replace only `Automatic`.
  const [xSpec, ySpec] = Array.isArray(options["Ticks"]) ? (options["Ticks"] as OptionValue[]) : [];
  const takes = (spec: OptionValue | undefined, integers: boolean): boolean =>
    spec === undefined || spec === "Automatic" || (integers && spec === "Integers");
  if (
    opts.ticks !== false &&
    (paddedXTicks || paddedYTicks) &&
    (options["Ticks"] === undefined || xSpec !== undefined)
  ) {
    const spelled = (ticks: TickMark[]): OptionValue => ticks.map((t) => [...t]);
    const xTicks: OptionValue = paddedXTicks && takes(xSpec, true) ? spelled(paddedXTicks) : (xSpec ?? "Automatic");
    const yTicks: OptionValue = paddedYTicks && takes(ySpec, false) ? spelled(paddedYTicks) : (ySpec ?? "Automatic");
    if (xTicks !== "Automatic" || yTicks !== "Automatic") options["Ticks"] = [xTicks, yTicks];
  }
  // A height a series is filled to is in the window, unless `PlotRange` set it.
  if (!(given && given[0]! < given[1]!))
    for (const target of fillTargets) {
      const ty = typeof target === "number" ? Y.fwd(target) : Number.NaN;
      if (Number.isFinite(ty)) [tymin, tymax] = [Math.min(tymin, ty), Math.max(tymax, ty)];
    }
  if (opts.aspect === "equal" && isLinear(opts.xScale) && isLinear(opts.yScale)) {
    // True scale: the shorter axis widens where the figure's shape is past what a plot is drawn at.
    const widen = (lo: number, hi: number, to: number): [number, number] => [
      (lo + hi) / 2 - to / 2,
      (lo + hi) / 2 + to / 2,
    ];
    const [dx, dy] = [txmax - txmin || 1, tymax - tymin || 1];
    if (dy / dx < ASPECT_MIN) [tymin, tymax] = widen(tymin, tymax, dx * ASPECT_MIN);
    else if (dy / dx > ASPECT_MAX) [txmin, txmax] = widen(txmin, txmax, dy / ASPECT_MAX);
    options["ImageSize"] = sizeFor((tymax - tymin) / (txmax - txmin));
  }
  const span = tymax - tymin;
  // A bound the reader or the samples gave is stated as it was: `exp(log(1000))` is 999.9999999999998.
  const asGiven = (name: string | undefined, t: number, known: readonly number[]): number => {
    const S = scale(name);
    return isLinear(name) ? t : (known.find((v) => S.fwd(v) === t) ?? S.inv(t));
  };
  const xKnown = [...(opts.xRange ?? []), ...points.map((p) => p.x)];
  const yKnown = [...(opts.plotRange ?? []), ...points.map((p) => p.y)];
  options["PlotRange"] = [
    [asGiven(opts.xScale, txmin, xKnown), asGiven(opts.xScale, txmax, xKnown)],
    [asGiven(opts.yScale, tymin, yKnown), asGiven(opts.yScale, tymax, yKnown)],
  ];

  const visible = (p: PlotPoint): boolean => {
    const ty = Y.fwd(p.y);
    return Number.isFinite(X.fwd(p.x)) && Number.isFinite(ty) && ty <= tymax + span && ty >= tymin - span;
  };
  const segmentsOf = (pts: readonly PlotPoint[]): PlotPoint[][] => {
    const segments: PlotPoint[][] = [];
    let current: PlotPoint[] = [];
    let prevTy = Number.NaN;
    const flush = (): void => {
      if (current.length > 0) segments.push(current);
      current = [];
    };
    for (const p of pts) {
      if (p.cut) {
        flush();
        prevTy = Number.NaN;
      }
      const ty = Y.fwd(p.y);
      const jump = Number.isFinite(prevTy) && Math.abs(ty - prevTy) > span;
      if (!visible(p) || jump) {
        flush();
        prevTy = Number.NaN;
        continue;
      }
      current.push(p);
      prevTy = ty;
    }
    flush();
    return segments;
  };

  const palette = plotPalette(opts);
  const seriesColors = [...categoryColors(palette, series.length)];
  // ColorFunction: a position normalized to the window, on the gradient.
  const rampAt = (p: PlotPoint): number =>
    opts.colorBy === "x"
      ? (X.fwd(p.x) - colorX0) / (colorX1 - colorX0 || 1)
      : (Y.fwd(p.y) - tymin) / (tymax - tymin || 1);
  const baseline = isLinear(opts.yScale) && tymin <= 0 && 0 <= tymax ? 0 : Y.inv(tymin);

  /** The height a fill target stands at; undefined for no fill, or a fill to another series. */
  const baseOf = (target: FillTarget | undefined): number | undefined =>
    target === "axis"
      ? baseline
      : target === "bottom"
        ? Y.inv(tymin)
        : target === "top"
          ? Y.inv(tymax)
          : typeof target === "number"
            ? target
            : undefined;
  const fillLook = (color: string): Record<string, OptionValue> => ({
    FaceForm: opts.fillStyle?.color ?? color,
    Opacity: opts.fillStyle?.opacity ?? FILL_OPACITY,
  });

  const fills: Box[] = [];
  const curves: Box[] = [];
  const drawn: PlotPoint[][][] = [];
  series.forEach((s, k) => {
    const styled = opts.styles?.length ? opts.styles[k % opts.styles.length]! : {};
    const color = styled.color ?? seriesColors[k]!;
    seriesColors[k] = color;
    const base = baseOf(fillTargets[k]);
    if (s.style === "points") {
      const dots = s.points.filter(visible);
      // `Filling` on dots: a stem from each down to the baseline.
      drawn[k] = [];
      if (base !== undefined && dots.length > 0)
        fills.push(
          item(
            line({
              Points: dots.flatMap((p) => [
                [p.x, base],
                [p.x, p.y],
              ]),
              Breaks: dots.slice(1).map((_, i) => 2 * (i + 1)),
            }),
            "Fill",
            { EdgeForm: stroke(opts.fillStyle?.color ?? color, 1, opts.fillStyle?.opacity ?? 0.45) },
          ),
        );
      curves.push(
        item(
          point({
            Points: dots.map((p) => [p.x, p.y]),
            ...(opts.colorBy && { PointColors: dots.map((p) => rampColor(palette, rampAt(p))) }),
          }),
          "Series",
          {
            FaceForm: color,
            ...(opts.colorBy && { [COLOR_SCALE]: true }),
            ...(styled.opacity !== undefined && { Opacity: styled.opacity }),
            ...(styled.pointSize && { PointSize: pixels(styled.pointSize) }),
          },
        ),
      );
      return;
    }
    // A curve has no isolated sample (a piece that is one point, or the same point twice); given data keeps its own.
    const segs = segmentsOf(s.points).filter(
      (g) => s.given === true || g.some((p) => p.x !== g[0]!.x || p.y !== g[0]!.y),
    );
    drawn[k] = segs;
    if (base !== undefined)
      for (const seg of segs.filter((g) => g.length > 1))
        fills.push(
          item(
            polygon({
              Points: [[seg[0]!.x, base], ...seg.map((p) => [p.x, p.y]), [seg.at(-1)!.x, base]],
            }),
            "Fill",
            fillLook(color),
          ),
        );
    const breaks: number[] = [];
    segs.reduce((at, seg) => {
      if (at > 0) breaks.push(at);
      return at + seg.length;
    }, 0);
    const pairColors: OptionValue[] = [];
    // A curve whose points carry colors is drawn in them, segment by segment.
    const own = s.points.some((p) => p.color !== undefined);
    if (own) for (const seg of segs) for (let i = 1; i < seg.length; i++) pairColors.push(seg[i]!.color ?? color);
    else if (opts.colorBy)
      for (const seg of segs)
        for (let i = 1; i < seg.length; i++)
          pairColors.push(rampColor(palette, (rampAt(seg[i - 1]!) + rampAt(seg[i]!)) / 2));
    curves.push(
      item(
        line({
          Points: segs.flat().map((p) => [p.x, p.y]),
          ...(breaks.length > 0 && { Breaks: breaks }),
          ...((own || opts.colorBy) && { SegmentColors: pairColors }),
        }),
        "Series",
        { EdgeForm: strokeOf(styled, color, CURVE_WIDTH), ...(opts.colorBy && !own && { [COLOR_SCALE]: true }) },
      ),
    );
  });
  // A fill between two series: over each stretch of x both are drawn on, the band between them.
  series.forEach((_, k) => {
    const target = fillTargets[k];
    const other = typeof target === "object" ? drawn[target.curve] : undefined;
    if (other === undefined) return;
    for (const a of drawn[k]!)
      for (const b of other) {
        const band = bandBetween(a, b);
        if (band) fills.push(item(polygon({ Points: band }), "Fill", fillLook(seriesColors[k]!)));
      }
  });
  const nameOf = (names: readonly string[] | undefined, s: PlotSeries, k: number): string | undefined =>
    names ? names[k] : s.label;
  if (opts.legend) {
    const named = series.flatMap((s, k) => {
      const name = nameOf(opts.legendNames, s, k);
      return name ? [[name, seriesColors[k]!] as OptionValue] : [];
    });
    if (named.length > 0) {
      options["PlotLegends"] = named;
      if (opts.legendAt)
        options["LegendPlacement"] = typeof opts.legendAt === "string" ? opts.legendAt : [...opts.legendAt];
    }
  }
  if (opts.curveLabels) {
    // Each series named at its last point in view.
    const ends = series.flatMap((s, k) => {
      const name = nameOf(opts.curveLabelNames, s, k) ?? s.name;
      const last = (s.style === "points" ? s.points.filter(visible) : (drawn[k]!.at(-1) ?? [])).at(-1);
      return name && last ? [[name, seriesColors[k]!, last.x, last.y] as OptionValue] : [];
    });
    if (ends.length > 0) options["PlotLabels"] = ends;
  }
  // A callout points at its curve's sample nearest the x it names. With none named, at the sample
  // with the most room: the farthest from every other curve, and near `CALLOUT_AT` of the window
  // among equals. Its label goes to the side away from the nearest other curve.
  const heightAt = (k: number, x: number): number | undefined => {
    for (const seg of drawn[k] ?? [])
      for (let i = 1; i < seg.length; i++) {
        const [p, q] = [seg[i - 1]!, seg[i]!];
        if (p.x <= x && x <= q.x) return q.x === p.x ? p.y : p.y + ((q.y - p.y) * (x - p.x)) / (q.x - p.x);
      }
    return undefined;
  };
  const callouts = series.flatMap((s, k) => {
    if (!s.callout) return [];
    const inView = (s.style === "points" ? s.points.filter(visible) : (drawn[k] ?? []).flat()).filter(
      (p) => X.fwd(p.x) >= txmin && X.fwd(p.x) <= txmax && Y.fwd(p.y) >= tymin && Y.fwd(p.y) <= tymax,
    );
    // The nearest other curve at `p`, as a signed share of the window's height: positive is above.
    const nearestOther = (p: PlotPoint): number => {
      let nearest = Number.POSITIVE_INFINITY;
      series.forEach((_, j) => {
        const y = j === k ? undefined : heightAt(j, p.x);
        const gap = y === undefined ? Number.NaN : (Y.fwd(y) - Y.fwd(p.y)) / (span || 1);
        if (Number.isFinite(gap) && Math.abs(gap) < Math.abs(nearest)) nearest = gap;
      });
      return nearest;
    };
    const preferred = X.inv(txmin + (txmax - txmin) * CALLOUT_AT);
    const off = (p: PlotPoint, x: number): number => Math.abs(X.fwd(p.x) - X.fwd(x)) / (txmax - txmin || 1);
    const named = s.callout.at;
    const score = (p: PlotPoint): number =>
      named !== undefined
        ? -off(p, named)
        : Math.min(Math.abs(nearestOther(p)), CALLOUT_ROOM) - CALLOUT_PULL * off(p, preferred);
    const hit = inView.reduce<PlotPoint | undefined>(
      (best, p) => (best === undefined || score(p) > score(best) ? p : best),
      undefined,
    );
    if (!hit) return [];
    return [[s.callout.text, seriesColors[k]!, hit.x, hit.y, nearestOther(hit) > 0 ? -1 : 1] as OptionValue];
  });
  if (callouts.length > 0) options["Callouts"] = callouts;
  const [extraW, extraH] = outsideOf(options);
  if (extraW > 0 || extraH > 0) {
    const [w, h] = options["ImageSize"] as [number, number];
    options["ImageSize"] = [w + extraW, h + extraH];
  }
  return graphics(
    [
      ...primitiveBoxes(opts.prolog ?? [], "Prolog"),
      ...fills,
      ...primitiveBoxes(opts.fillMarks ?? [], "Fill"),
      ...curves,
      ...primitiveBoxes(opts.epilog ?? [], "Epilog"),
    ],
    options,
  );
}

/** What a `Graphics` says about its frame. */
export interface GraphicsOptions {
  width?: number;
  /** The window, `[[xmin, xmax], [ymin, ymax]]`; the primitives' own extent, padded, when left out. */
  plotRange?: readonly [readonly [number, number], readonly [number, number]];
  /** The plot area's height over its width; the window's own shape when left out (`AspectRatio -> Automatic`). */
  aspect?: number;
  axes?: boolean;
  frame?: boolean;
  gridLines?: boolean;
  ticks?: boolean;
  ticksAt?: readonly [TickSpec, TickSpec];
  axesOrigin?: readonly [number, number];
  gridAt?: readonly [GridSpec, GridSpec];
  /** `PlotRangePadding -> p`: the share of the primitives' extent left clear around it. */
  padding?: number;
  xLabel?: string;
  yLabel?: string;
  title?: string;
}

/** The share of a `Graphics`' extent left clear around it. */
const GRAPHICS_PADDING = 0.04;
/** The tallest and the flattest a `Graphics` is drawn, as height over width. */
const [ASPECT_MIN, ASPECT_MAX] = [0.2, 2];

/** Every point a primitive reaches, for the window that holds it. */
function extentOf(p: Primitive): Point[] {
  switch (p.kind) {
    case "circle":
      return [
        [p.center[0] - p.r, p.center[1] - p.r],
        [p.center[0] + p.r, p.center[1] + p.r],
      ];
    case "rectangle":
      return [p.min, p.max];
    case "text":
      return [p.at];
    default:
      return p.points;
  }
}

/**
 * Wolfram's `Graphics(primitives)` as a `GraphicsBox`: the primitives in a frame of their own, each
 * with its look. No axes unless asked, and one unit of x as long as one of y unless `AspectRatio` says.
 */
export function graphicsMarksBox(primitives: readonly Primitive[], opts: GraphicsOptions = {}): Box {
  const reached = primitives.flatMap(extentOf).filter((q) => q.every(Number.isFinite));
  const bound = (axis: 0 | 1): [number, number] => {
    const given = opts.plotRange?.[axis];
    if (given && given[0] < given[1]) return [given[0], given[1]];
    if (reached.length === 0) return [-1, 1];
    let [lo, hi] = [Math.min(...reached.map((q) => q[axis])), Math.max(...reached.map((q) => q[axis]))];
    if (lo === hi) [lo, hi] = [lo - 1, hi + 1];
    const pad = (hi - lo) * (opts.padding ?? GRAPHICS_PADDING);
    return [lo - pad, hi + pad];
  };
  let [x, y] = [bound(0), bound(1)];
  if (opts.aspect === undefined && opts.plotRange === undefined) {
    // Keep true scale inside the limits on the figure's shape by widening the shorter axis.
    const widen = ([lo, hi]: [number, number], to: number): [number, number] => {
      const mid = (lo + hi) / 2;
      return [mid - to / 2, mid + to / 2];
    };
    const [dx, dy] = [x[1] - x[0], y[1] - y[0]];
    if (dy / dx < ASPECT_MIN) y = widen(y, dx * ASPECT_MIN);
    else if (dy / dx > ASPECT_MAX) x = widen(x, dy / ASPECT_MAX);
  }
  const aspect = opts.aspect ?? Math.min(ASPECT_MAX, Math.max(ASPECT_MIN, (y[1] - y[0]) / (x[1] - x[0])));
  const titled = opts.title !== undefined && opts.title !== "";
  return graphics(primitiveBoxes(primitives, "Graphics"), {
    ImageSize: fieldImageSize({ ...(opts.width !== undefined && { width: opts.width }), titled }, aspect),
    Axes: opts.axes === true,
    ...(opts.frame && { Frame: true }),
    ScalingFunctions: ["linear", "linear"],
    ViewKind: "fixed",
    PlotRange: [x, y],
    ...chromeOptions(opts),
    ...((opts.xLabel || opts.yLabel) && { AxesLabel: [opts.xLabel ?? null, opts.yLabel ?? null] }),
    ...(titled && { PlotLabel: opts.title! }),
  });
}

// ── Drawing ──────────────────────────────────────────────────────────────────────────────

export interface PlotDrawing {
  /** The marks in a y-up pixel frame (`svg()` mirrors them back). */
  readonly list: DisplayList;
  readonly size: readonly [number, number];
  /** The rectangle curves are cut to, in px. */
  readonly clip: readonly [number, number, number, number];
  readonly xAt: (px: number) => number;
  readonly frame?: PlotFrame;
}

const numbers = (value: unknown): number[] | undefined =>
  Array.isArray(value) && value.every((v) => typeof v === "number") ? (value as number[]) : undefined;
const pointList = (value: unknown): number[][] =>
  Array.isArray(value) ? value.flatMap((p) => (numbers(p) ? [numbers(p)!] : [])) : [];

/** Rows of colors, or undefined where the value is no grid of strings. */
const colorRows = (value: unknown): string[][] | undefined =>
  Array.isArray(value) &&
  value.length > 0 &&
  value.every((r) => Array.isArray(r) && r.every((c) => typeof c === "string"))
    ? (value as string[][])
    : undefined;

/** `((xmin, xmax), (ymin, ymax))` as numbers. */
const rangeOf = (value: unknown): [[number, number], [number, number]] | undefined => {
  const [x, y] = Array.isArray(value) ? value : [];
  const [nx, ny] = [numbers(x), numbers(y)];
  return nx?.length === 2 && ny?.length === 2
    ? [
        [nx[0]!, nx[1]!],
        [ny[0]!, ny[1]!],
      ]
    : undefined;
};

/** A color bar's option (`barLegend`): `(colors from the least value up, (least, greatest), whether it keys marks)`. */
const barLegendOf = (value: unknown): { colors: string[]; range: [number, number]; marks: boolean } | undefined => {
  if (!Array.isArray(value)) return undefined;
  const colors = value[0];
  const range = numbers(value[1]);
  return Array.isArray(colors) && colors.length > 0 && colors.every((c) => typeof c === "string") && range?.length === 2
    ? { colors: colors as string[], range: [range[0]!, range[1]!], marks: value[2] === true }
    : undefined;
};

/** Whether `box` is a plot's `GraphicsBox` (one `plotBox` made), as opposed to a figure's. */
export const isPlotBox = (box: Box): boolean => {
  const drawing = graphicsOf(box)?.box;
  return drawing !== undefined && optionsOfBox(drawing).ScalingFunctions !== undefined;
};

/** The items of a plot box, each with its role and look. */
export function plotItems(box: BoxNode): { role: string; prim: BoxNode; look: Options }[] {
  const items = box[1] as readonly Box[];
  const out: { role: string; prim: BoxNode; look: Options }[] = [];
  for (const it of items) {
    let look: Options = {};
    let tagged = it;
    if (isNode(tagged) && tagged[0] === "StyleBox") [tagged, look] = [tagged[1] as Box, tagged[2] as Options];
    if (isNode(tagged) && tagged[0] === "TagBox" && isNode(tagged[1]))
      out.push({ role: tagged[2] as string, prim: tagged[1] as BoxNode, look });
  }
  return out;
}

const edgesOf = (value: unknown): Edge[] =>
  Array.isArray(value)
    ? value.flatMap((e) =>
        Array.isArray(e) && typeof e[0] === "string"
          ? [{ color: e[0], width: Number(e[1]), opacity: Number(e[2]), dashing: numbers(e[3]) ?? [] }]
          : [],
      )
    : [];

const solid = (color: string, width: number, opacity = 1, dashing: readonly number[] = []): Edge => ({
  color,
  width,
  opacity,
  dashing,
});

/**
 * A plot box mapped to pixels: chrome (grid, axes, ticks, labels, legend, title), the box's marks,
 * and, with `hover`, a readout at that x. Pure; `svg()` writes it.
 */
export function drawPlot(box: BoxNode, hover?: number): PlotDrawing {
  const o = optionsOfBox(box);
  const [W, H] = (numbers(o.ImageSize) ?? [WIDTH, HEIGHT]) as [number, number];
  const [xs, ys] = Array.isArray(o.ScalingFunctions) ? (o.ScalingFunctions as string[]) : ["linear", "linear"];
  const X = scale(xs);
  const Y = scale(ys);
  const titled = typeof o.PlotLabel === "string";
  const mT = marginTop(titled);
  const bar = barLegendOf(o.BarLegend);
  const notes = noteLines(o.Notes);
  const [outsideW, outsideH] = outsideOf(o);
  const range = Array.isArray(o.PlotRange) ? (o.PlotRange as number[][]) : undefined;
  const numbered = o.Ticks !== false && (o.Axes !== false || o.Frame === true);
  const [xSpec, ySpec] = Array.isArray(o.Ticks) ? (o.Ticks as unknown[]) : [];
  const xTicks = range && numbered ? axisTicksFor(xSpec, xs, range[0]![0]!, range[0]![1]!) : undefined;
  const yTicks = range && numbered ? axisTicksFor(ySpec, ys, range[1]![0]!, range[1]![1]!) : undefined;
  // The left margin holds the widest number of the y axis whole.
  const mB = M_BOTTOM + NOTE_LINE * notes.length + outsideH;
  // The x labels stand centred on their ticks, so the ends' labels also get half their width.
  const xLabels =
    range && xTicks && !xTicks.ends
      ? xTicks.major.map((v) => ({
          text: xTicks.text(v),
          fraction: (X.fwd(v) - X.fwd(range[0]![0]!)) / (X.fwd(range[0]![1]!) - X.fwd(range[0]![0]!) || 1),
        }))
      : [];
  const [mL, mR] = xMarginsFor(
    xLabels,
    W,
    leftMarginFor(yTicks?.major.map(yTicks.text) ?? [], M_LEFT),
    (bar ? M_RIGHT_BAR : M_RIGHT) + outsideW,
  );
  const plotW = W - mL - mR;
  const plotH = H - mT - mB;
  const clip = [mL - 3, mT, plotW + 6, plotH] as const;
  const marks: MarkItem[] = [];
  // `svg()` mirrors the list, so a pixel row r is y = H - r.
  const at = (x: number, y: number): [number, number] => [x, H - y];
  const push = (mark: GraphicsPrimitive, look: MarkItem["style"], clipped = false): void => {
    marks.push({ address: [0, 0], at: [0, 0], mark, style: look, selected: false, ...(clipped && { clipped }) });
  };
  const text = (
    x: number,
    y: number,
    anchor: "start" | "middle" | "end",
    s: string,
    size = 10,
    extra: object = {},
  ): void => push({ head: "Text", text: s, size, at: at(x, y), look: { anchor, ...extra } }, { color: FG, edges: [] });
  // What the plot did not draw, said in small type under it.
  const done = (xAt: (px: number) => number, frame?: PlotFrame): PlotDrawing => {
    notes.forEach((note, k) =>
      text(6, H - 3 - NOTE_LINE * (notes.length - 1 - k), "start", note, 9, { opacity: 0.75 }),
    );
    return {
      list: { kind: "marks", view: "fixed", marks, links: [], complete: true },
      size: [W, H],
      clip,
      xAt,
      ...(frame && { frame }),
    };
  };
  if (!range) {
    if (titled) text(W / 2, 14, "middle", o.PlotLabel as string, 12);
    return done(() => Number.NaN);
  }
  const [txmin, txmax] = [X.fwd(range[0]![0]!), X.fwd(range[0]![1]!)];
  const [tymin, tymax] = [Y.fwd(range[1]![0]!), Y.fwd(range[1]![1]!)];
  const sx = (x: number): number => mL + ((X.fwd(x) - txmin) / (txmax - txmin || 1)) * plotW;
  const syT = (ty: number): number => mT + ((tymax - ty) / (tymax - tymin || 1)) * plotH;
  const sy = (y: number): number => syT(Y.fwd(y));
  const xAt = (px: number): number => X.inv(txmin + ((px - mL) / plotW) * (txmax - txmin));
  const frame: PlotFrame = {
    box: [mL, mT, W - mR, H - mB],
    toData: (px, py) => [xAt(px), Y.inv(tymax - ((py - mT) / plotH) * (tymax - tymin))],
    toPixel: (x, y) => [sx(x), sy(y)],
  };
  // The axes cross at `AxesOrigin` where it is in view, else at zero, else at the frame's corner.
  const origin = numbers(o.AxesOrigin);
  const within = (t: number, lo: number, hi: number): boolean => lo <= t && t <= hi;
  const xZero = origin
    ? within(X.fwd(origin[0]!), txmin, txmax)
      ? sx(origin[0]!)
      : mL
    : isLinear(xs) && within(0, txmin, txmax)
      ? sx(0)
      : mL;
  const yZero = origin
    ? within(Y.fwd(origin[1]!), tymin, tymax)
      ? sy(origin[1]!)
      : H - mB
    : isLinear(ys) && within(0, tymin, tymax)
      ? syT(0)
      : H - mB;
  const px = (p: readonly number[]): [number, number] => at(sx(p[0]!), sy(p[1]!));
  const stripe = (x1: number, y1: number, x2: number, y2: number, edge: Edge): void =>
    push({ head: "Line", points: [at(x1, y1), at(x2, y2)] }, { edges: [edge] });

  // `GridLines`: `true` rules both directions at nice positions; a pair says each direction's own.
  const [gridX, gridY] =
    o.GridLines === true ? ["Automatic", "Automatic"] : Array.isArray(o.GridLines) ? o.GridLines : [];
  // Automatic lines of a log axis stand at its round values, not at equal steps of the number.
  const linesOf = (spec: unknown, lo: number, hi: number, name: string): number[] => {
    if (spec !== "Automatic") return (numbers(spec) ?? []).filter((v) => v >= lo && v <= hi);
    const log = axisTicks(name, lo, hi);
    return log.ends ? niceTicks(lo, hi) : log.major;
  };
  const grid = solid(AXIS, 0.5, 0.25);
  for (const tx of linesOf(gridX, X.inv(txmin), X.inv(txmax), xs)) stripe(sx(tx), mT, sx(tx), H - mB, grid);
  for (const ty of linesOf(gridY, Y.inv(tymin), Y.inv(tymax), ys)) stripe(mL, sy(ty), W - mR, sy(ty), grid);

  const items = plotItems(box);
  const pointsOf = (prim: BoxNode): number[][] => pointList(optionsOfBox(prim).Points);
  const mark = (prim: BoxNode, look: Options, clipped: boolean): void => {
    const p = optionsOfBox(prim);
    // A color that is a value on the gradient is drawn mixed toward the page's foreground.
    const paint = look[COLOR_SCALE] === true ? onPage : (c: string): string => c;
    const edges = edgesOf(look.EdgeForm).map((e) => ({ ...e, color: paint(e.color) }));
    const color = typeof look.FaceForm === "string" ? paint(look.FaceForm) : undefined;
    const opacity = typeof look.Opacity === "number" ? look.Opacity : undefined;
    switch (prim[0]) {
      case "LineBox": {
        const breaks = numbers(p.Breaks);
        const points = pointsOf(prim).map(px);
        const colors = Array.isArray(p.SegmentColors) ? (p.SegmentColors as string[]).map(paint) : undefined;
        if (!colors) return push({ head: "Line", points, ...(breaks && { breaks }) }, { edges }, clipped);
        // One colored segment per adjacent pair that the pen does not lift between.
        let k = 0;
        for (let i = 1; i < points.length; i++) {
          if (breaks?.includes(i)) continue;
          push(
            { head: "Line", points: [points[i - 1]!, points[i]!] },
            { edges: [solid(colors[k++] ?? "", edges[0]?.width ?? CURVE_WIDTH)] },
            clipped,
          );
        }
        return;
      }
      case "PointBox": {
        const colors = Array.isArray(p.PointColors) ? (p.PointColors as string[]).map(paint) : undefined;
        // `PointSize` is a point's diameter in px.
        const size = typeof look.PointSize === "number" ? look.PointSize / 2 : undefined;
        pointsOf(prim).forEach((q, i) =>
          push(
            { head: "Disk", radius: size ?? (clipped ? DOT_RADIUS : MARK_RADIUS), center: px(q) },
            {
              ...((colors?.[i] ?? color) && { color: colors?.[i] ?? color }),
              ...(opacity !== undefined && { opacity }),
              edges: [],
            },
            clipped,
          ),
        );
        return;
      }
      case "PolygonBox":
        return push(
          { head: "Polygon", points: pointsOf(prim).map(px) },
          { ...(color && { color }), ...(opacity !== undefined && { opacity }), edges },
          clipped,
        );
      case "ArrowBox": {
        const points = pointsOf(prim).map(px);
        push({ head: "Line", points }, { edges }, clipped);
        if (points.length >= 2) {
          const [b, a] = [points.at(-1)!, points.at(-2)!];
          const angle = Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!);
          // Wolfram's `Arrowheads` size is a fraction of the plot width.
          const head = typeof p.Arrowheads === "number" ? p.Arrowheads * plotW : HEAD;
          const wing = (turn: number): [number, number] => [
            b[0]! - head * Math.cos(angle + turn),
            b[1]! - head * Math.sin(angle + turn),
          ];
          push(
            { head: "Polygon", points: [b, wing(0.4), wing(-0.4)] },
            // The head takes the shaft's stroke too, so a short head keeps the weight of a drawn barb.
            { ...(color && { color }), edges },
            clipped,
          );
        }
        return;
      }
      case "RasterBox": {
        const colors = colorRows(p.Colors);
        const [[x0, x1], [y0, y1]] = rangeOf(p.DataRange) ?? (range as [[number, number], [number, number]]);
        if (colors) push({ head: "Raster", from: px([x0, y0]), to: px([x1, y1]), colors }, { edges: [] }, clipped);
        return;
      }
      case "InsetBox": {
        const c = numbers(p.Center);
        if (c && typeof prim[1] === "string" && color)
          push(
            { head: "Text", text: prim[1], size: Number(p.Size), at: px(c), look: { anchor: "middle" } },
            { color, ...(opacity !== undefined && { opacity }), edges: [] },
          );
        return;
      }
      default:
    }
  };
  for (const { role, prim, look } of items) if (role === "Prolog") mark(prim, look, false);
  // A region's fill is a raster too, under the frame; its boundary is drawn with the series.
  for (const { role, prim, look } of items) if (role === "Raster" || role === "Region") mark(prim, look, true);

  const framed = o.Frame === true;
  if (o.Axes !== false || framed) {
    const axis = solid(AXIS, 1, 0.5);
    if (framed)
      push(
        { head: "Polygon", points: [at(mL, mT), at(W - mR, mT), at(W - mR, H - mB), at(mL, H - mB)] },
        { edges: [axis] },
      );
    else {
      stripe(mL, yZero, W - mR, yZero, axis);
      stripe(xZero, mT, xZero, H - mB, axis);
    }
    const tick = { opacity: 0.6, mono: true };
    if (xTicks || yTicks) {
      const [xl0, xl1] = [X.inv(txmin), X.inv(txmax)];
      const [yl0, yl1] = [Y.inv(tymin), Y.inv(tymax)];
      // The ends of a linear axis hang from its corners; a log axis' round values stand at their places.
      if (xTicks?.ends) {
        text(mL, H - mB + 16, "start", label(xl0), 10, tick);
        text(W - mR, H - mB + 16, "end", label(xl1), 10, tick);
      } else if (xTicks) {
        for (const v of xTicks.major) {
          stripe(sx(v), H - mB, sx(v), H - mB - 4, axis);
          text(sx(v), H - mB + 16, "middle", xTicks.text(v), 10, tick);
        }
        for (const v of xTicks.minor) stripe(sx(v), H - mB, sx(v), H - mB - 2, axis);
      }
      if (yTicks?.ends) {
        text(mL - 4, mT + 6, "end", label(yl1), 10, tick);
        text(mL - 4, H - mB, "end", label(yl0), 10, tick);
      } else if (yTicks) {
        for (const v of yTicks.major) {
          stripe(mL, sy(v), mL + 4, sy(v), axis);
          text(mL - 4, sy(v) + 3.5, "end", yTicks.text(v), 10, tick);
        }
        for (const v of yTicks.minor) stripe(mL, sy(v), mL + 2, sy(v), axis);
      }
    }
    const [xl, yl] = Array.isArray(o.AxesLabel) ? o.AxesLabel : [];
    const caption = { opacity: 0.75, mono: true, italic: true };
    if (typeof xl === "string") text(W - mR, mT + 10, "end", xl, 10, caption);
    if (typeof yl === "string") text(mL + 4, mT + 10, "start", yl, 10, caption);
  }

  for (const { role, prim, look } of items) if (role === "Fill") mark(prim, look, true);
  for (const { role, prim, look } of items)
    if (role === "Series" || role === "Boundary" || role === "Graphics") mark(prim, look, true);
  for (const { role, prim, look } of items) if (role === "Epilog") mark(prim, look, false);

  if (bar) {
    const bx = W - mR + BAR_GAP;
    if (bar.marks) {
      // A bar that keys marks is drawn in their colors as the page shows them, a band each.
      const step = (H - mB - mT) / bar.colors.length;
      for (const [k, color] of bar.colors.entries()) {
        // Each band but the top runs half a px under the next, so no seam shows between them.
        const [y0, y1] = [H - mB - k * step, H - mB - (k + 1) * step - (k < bar.colors.length - 1 ? 0.5 : 0)];
        push(
          { head: "Polygon", points: [at(bx, y0), at(bx + BAR_WIDTH, y0), at(bx + BAR_WIDTH, y1), at(bx, y1)] },
          { color: onPage(color), edges: [] },
        );
      }
    } else
      push(
        { head: "Raster", from: at(bx, H - mB), to: at(bx + BAR_WIDTH, mT), colors: bar.colors.map((c) => [c]) },
        { edges: [] },
      );
    push(
      {
        head: "Polygon",
        points: [at(bx, mT), at(bx + BAR_WIDTH, mT), at(bx + BAR_WIDTH, H - mB), at(bx, H - mB)],
      },
      { edges: [solid(AXIS, 1, 0.5)] },
    );
    const tick = { opacity: 0.6, mono: true };
    text(bx + BAR_WIDTH + 2, mT + 7, "start", label(bar.range[1]), 9, tick);
    text(bx + BAR_WIDTH + 2, H - mB, "start", label(bar.range[0]), 9, tick);
  }

  const legend = Array.isArray(o.PlotLegends) ? (o.PlotLegends as [string, string][]) : [];
  const placed = o.LegendPlacement;
  const entry = (x: number, y: number, name: string, color: string): void => {
    stripe(x, y, x + 14, y, solid(color, 2));
    text(x + LEGEND_SWATCH, y + 3, "start", name, 9, { mono: true, halo: BG });
  };
  if (placed === "below") {
    // One row under the axis' numbers, from the plot area's left edge.
    let x = mL;
    for (const [name, color] of legend) {
      entry(x, H - mB + M_BOTTOM + LEGEND_ROW / 2, name, color);
      x += LEGEND_SWATCH + nameWidth(name) + 12;
    }
  } else {
    const wide = Math.max(0, ...legend.map(([name]) => nameWidth(name))) + LEGEND_SWATCH;
    const point = numbers(placed);
    // Inside the plot area: its top right corner, or the scaled point the column is centered on.
    const [x0, y0] =
      placed === "right"
        ? [W - mR + 8, mT + 6]
        : point?.length === 2
          ? [
              Math.min(Math.max(mL + point[0]! * plotW - wide / 2, mL + 2), W - mR - wide - 2),
              Math.min(
                Math.max(mT + (1 - point[1]!) * plotH - (LEGEND_ROW * (legend.length - 1)) / 2, mT + 6),
                H - mB - LEGEND_ROW * (legend.length - 1) - 4,
              ),
            ]
          : [W - mR - 60, mT + 6];
    legend.forEach(([name, color], k) => entry(x0, y0 + LEGEND_ROW * k, name, color));
  }
  // `Callout`: a label off its point, on the side its box names, and a thin leader.
  const called = Array.isArray(o.Callouts) ? (o.Callouts as [string, string, number, number, number?][]) : [];
  for (const [name, color, x, y, side = 1] of called) {
    const [cx, cy] = [sx(x), sy(y)];
    // The side the box names, unless the label would leave the plot area there.
    const [roomUp, roomDown] = [cy - mT > CALLOUT_REACH + 10, H - mB - cy > CALLOUT_REACH + 10];
    const up = side > 0 ? roomUp || !roomDown : !roomDown && roomUp;
    const left = cx + CALLOUT_REACH + nameWidth(name) > W - mR;
    const [lx, ly] = [cx + (left ? -CALLOUT_REACH : CALLOUT_REACH), cy + (up ? -CALLOUT_REACH : CALLOUT_REACH)];
    stripe(cx, cy, lx, ly, solid(color, 0.75));
    push(
      {
        head: "Text",
        text: name,
        size: 9,
        at: at(lx + (left ? -2 : 2), ly + (up ? -1 : 8)),
        look: { anchor: left ? "end" : "start", mono: true, halo: BG },
      },
      { color, edges: [] },
    );
  }
  // `PlotLabels`: each name right of its curve's end, moved apart where two ends are close.
  const ends = Array.isArray(o.PlotLabels) ? (o.PlotLabels as [string, string, number, number][]) : [];
  const rows = ends
    .map(([name, color, x, y]) => ({ name, color, x: sx(x), y: Math.min(Math.max(sy(y), mT + 4), H - mB - 2) }))
    .toSorted((a, b) => a.y - b.y);
  rows.forEach((row, k) => {
    if (k > 0 && row.y - rows[k - 1]!.y < 10) row.y = rows[k - 1]!.y + 10;
    push(
      {
        head: "Text",
        text: row.name,
        size: 9,
        at: at(Math.min(row.x, W - mR) + 4, row.y + 3),
        look: { anchor: "start", mono: true },
      },
      { color: row.color, edges: [] },
    );
  });
  if (titled) text(W / 2, 14, "middle", o.PlotLabel as string, 12);

  if (hover !== undefined && Number.isFinite(hover)) {
    const hx = X.fwd(hover);
    const names = Array.isArray(o.SeriesLabels) ? (o.SeriesLabels as string[]) : [];
    const hits = items
      .filter((i) => i.role === "Series")
      .flatMap(({ prim, look }, k) => {
        let best: number[] | undefined;
        for (const p of pointsOf(prim))
          if (!best || Math.abs(X.fwd(p[0]!) - hx) < Math.abs(X.fwd(best[0]!) - hx)) best = p;
        const color = typeof look.FaceForm === "string" ? look.FaceForm : (edgesOf(look.EdgeForm)[0]?.color ?? FG);
        return best ? [{ p: best, color, name: names[k] }] : [];
      });
    if (hits.length > 0) {
      const gx = sx(hits[0]!.p[0]!);
      stripe(gx, mT, gx, H - mB, solid(AXIS, 1, 0.7, [3, 3]));
      hits.forEach((h, k) => {
        push({ head: "Disk", radius: 3.5, center: px(h.p) }, { color: BG, edges: [solid(h.color, 2)] });
        const readout = `${h.name ? `${h.name}: ` : ""}(${label(h.p[0]!)}, ${label(h.p[1]!)})`;
        push(
          {
            head: "Text",
            text: readout,
            size: 10,
            at: at(mL + 6, mT + 11 + 12 * k),
            look: { anchor: "start", mono: true, halo: BG },
          },
          { color: h.color, edges: [] },
        );
      });
    }
  }
  return done(xAt, frame);
}

/** A plot box as SVG, with the pixel→data mapping hover needs. */
export function renderPlot(box: BoxNode, hover?: number): RenderedPlot {
  const d = drawPlot(box, hover);
  const [W, H] = d.size;
  const out = svg(
    d.list,
    W,
    H,
    { center: [W / 2, H / 2], extent: H / 2 },
    { rounded: true, clip: d.clip, label: "plot" },
  );
  return { svg: out, xAt: d.xAt, ...(d.frame && { frame: d.frame }) };
}

/** Render sampled points as an SVG line plot: `plotBox` drawn. */
export function linePlot(input: readonly PlotPoint[] | readonly PlotSeries[], opts: PlotOptions = {}): RenderedPlot {
  return renderPlot(plotBox(input, opts) as BoxNode, opts.hover);
}

/** As `linePlot`, the SVG alone. */
export function linePlotSvg(input: readonly PlotPoint[] | readonly PlotSeries[], opts: PlotOptions = {}): string {
  return linePlot(input, opts).svg;
}

// What a chart's drawer reads from its boxes the same way.
export {
  edgesOf as optionEdges,
  strokeOf as lookStroke,
  numbers as optionNumbers,
  pointList as optionPoints,
  solid as solidEdge,
};
