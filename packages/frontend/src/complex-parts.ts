// Plots of a complex-valued function by its parts: `ReImPlot` and `AbsArgPlot` over a real variable,
// and `ComplexContourPlot` over the plane. Each samples the function with the engine-free complex
// evaluator (`complexFunction`), so the page, the build and a terminal draw the same figure.

import type { Box } from "@notatio/boxes";
import type { Complex, ComplexFunction, ComplexMargin } from "./complex-eval.ts";
import { autoLevels, contourFamiliesBox } from "./contour.ts";
import { fieldSourcesOf } from "./field-margin.ts";
import type { PlotPoint, PlotSeries } from "./plot-box.ts";
import type { ColorAt } from "./point-function.ts";
import {
  fieldAxes,
  fieldBoxOfGrids,
  fieldOptionsOf,
  fieldScaleOf,
  type PlotSettings,
  spanOf,
} from "./plot-lowering.ts";
import { type PlotWindow, plotSeries, plotSeriesIn } from "./plot.ts";
import { minMax } from "./extent.ts";

/** The heads drawn from a complex function's parts, and the `parts` setting each fixes. */
export const COMPLEX_PART_HEADS: Readonly<Record<string, "reim" | "absarg" | "contours">> = {
  ReImPlot: "reim",
  AbsArgPlot: "absarg",
  ComplexContourPlot: "contours",
};

/** The real domain and sample count a parts plot is drawn over when it gives none: a curve plot's own. */
const DOMAIN: readonly [number, number] = [-6.283185, 6.283185];
const SAMPLES = 160;
/** Contour levels each family of lines draws when `Contours` gives no count. */
const LEVELS = 8;

/** `f` at a point, with no value where the evaluator cannot vouch for one. */
const valueAt = (f: ComplexFunction, z: Complex): Complex => {
  try {
    return f(z);
  } catch {
    return [Number.NaN, Number.NaN];
  }
};

const NO_VALUE: Complex = [Number.NaN, Number.NaN];

/** `w`, the value at `z`, where a `RegionFunction`'s margin is positive there; no value outside it, which no contour draws. */
const within = (region: ComplexMargin | undefined, z: Complex, w: Complex): Complex => {
  if (region === undefined) return w;
  try {
    return region(z, w) > 0 ? w : NO_VALUE;
  } catch {
    return NO_VALUE;
  }
};

/** The argument of a value as a color on the hue wheel: red at arg 0, cyan at arg π. */
export const argColor = ([re, im]: Complex): string | undefined => {
  if (!Number.isFinite(re) || !Number.isFinite(im)) return undefined;
  const turn = Math.atan2(im, re) / (2 * Math.PI);
  return `hsl(${Math.round(360 * (turn < 0 ? turn + 1 : turn))} 70% 50%)`;
};

/**
 * `ReImPlot`'s two curves, the real and the imaginary part of `f` over a real variable, or
 * `AbsArgPlot`'s one, its modulus with each point colored by its argument. Over `window` when a
 * reader has zoomed.
 */
export function complexPartSeries(
  kind: "reim" | "absarg",
  f: ComplexFunction,
  settings: PlotSettings,
  window?: PlotWindow,
  pixels?: number,
): PlotSeries[] {
  const items = kind === "reim" ? [{ label: "Re" }, { label: "Im" }] : [{ label: "Abs" }];
  const at =
    (k: number) =>
    (t: number): number => {
      const [re, im] = valueAt(f, [t, 0]);
      return kind === "absarg" ? Math.hypot(re, im) : k === 0 ? re : im;
    };
  const options = {
    domain: spanOf(settings["domain"]) ?? DOMAIN,
    samples: Number(settings["samples"]) || SAMPLES,
    adaptive: settings["adaptive"] !== "false",
    ...(settings["x-scale"] && { xScale: settings["x-scale"] }),
    ...(settings["y-scale"] && { yScale: settings["y-scale"] }),
  };
  const series =
    window === undefined ? plotSeries(items, at, options) : plotSeriesIn(items, at, options, window, pixels);
  if (kind !== "absarg") return series;
  return series.map((s) => ({
    ...s,
    points: s.points.map((p): PlotPoint => {
      const color = argColor(valueAt(f, [p.x, 0]));
      return color === undefined ? p : { ...p, color };
    }),
  }));
}

/** What a `ComplexContourPlot`'s first argument asks to be drawn, each function one the complex evaluator samples. */
export interface ComplexContourSource {
  /**
   * - `value`: one function, a `ContourPlot` of its values where they are real, else its parts' level curves.
   * - `each`: a list's functions, drawn by the level curves of each.
   * - `curves`: `f - g` per equation `f == g`, each drawn where it is zero.
   */
  readonly kind: "value" | "each" | "curves";
  readonly functions: readonly ComplexFunction[];
}

/**
 * The functions a `ComplexContourPlot` of `body` samples: an equation or a list of them is read as `ContourPlot`
 * reads it (`fieldSourcesOf`), any other list is its functions. `compiled` is the complex evaluator's function of an
 * expression, which a caller loads; undefined where it has none for one of them, and for an empty list.
 */
export function complexContourSourceOf(
  body: unknown,
  compiled: (expr: unknown) => ComplexFunction | undefined,
): ComplexContourSource | undefined {
  const field = fieldSourcesOf("ContourPlot", body);
  const listed = Array.isArray(body) && body[0] === "List";
  const kind = field?.kind === "curves" ? "curves" : listed ? "each" : "value";
  const sources = kind === "curves" ? field!.sources : listed ? (body.slice(1) as unknown[]) : [body];
  const functions = sources.flatMap((source) => compiled(source) ?? []);
  return functions.length === 0 || functions.length < sources.length ? undefined : { kind, functions };
}

/**
 * A `ComplexContourPlot`'s levels, fitted to the whole plot once, a family each: one function's where its values are
 * all real, its real part's then its imaginary part's where they are not, each function's of a list, none of an
 * equation's curves.
 */
export type ComplexLevels = readonly (readonly number[])[];

/** Whether every value `f` took is real, up to the rounding of the arithmetic that gave it. */
const isReal = (values: readonly (readonly Complex[])[]): boolean => {
  const finite = values.flat().filter(([re, im]) => Number.isFinite(re) && Number.isFinite(im));
  return finite.length > 0 && finite.every(([re, im]) => Math.abs(im) <= 1e-9 * Math.max(1, Math.abs(re)));
};

/** Whether a contour option was given asking for other than lines alone on the sampled grid, with no color bar. */
const GIVEN: Readonly<Record<string, (settings: PlotSettings) => boolean>> = {
  ContourStyle: (settings) => settings["contour-style"] !== undefined,
  ContourLines: (settings) => settings["contour-lines"] === "false",
  Contours: (settings) => settings["contours"] !== undefined,
  PlotLegends: (settings) => settings["legend"] === "true",
  ColorFunction: (settings) => ["gradient", "reverse", "color-function"].some((key) => settings[key] !== undefined),
  ColorFunctionScaling: (settings) => settings["color-scaling"] === "false",
  Gpu: (settings) => (settings["gpu"] ?? "false") !== "false",
};

/** The contour options no family of lines reads: each is a color of its own, drawn from the sampled grid. */
const LINES_UNREAD = ["PlotLegends", "ColorFunction", "ColorFunctionScaling", "Gpu"];

/**
 * The contour options each form of lines leaves unread, and what it is drawn by. A complex function's two families
 * keep their lines and their colors whatever is asked; a list's functions and an equation's curves read
 * `ContourStyle` and `ContourLines`, and an equation has the one level, where its sides agree.
 */
const UNREAD = {
  parts: {
    names: ["ContourStyle", "ContourLines", ...LINES_UNREAD],
    why: "a function of complex values, drawn by its real and imaginary parts' level curves",
  },
  each: { names: LINES_UNREAD, why: "a list of functions, drawn by the level curves of each" },
  curves: { names: ["Contours", ...LINES_UNREAD], why: "an equation, drawn by the curve where its sides agree" },
};

/** The options of `settings` a form of lines leaves unread, a sentence each. An option that asks for what it draws anyway is read. */
const familiesUnread = (settings: PlotSettings, form: keyof typeof UNREAD): string[] => {
  const { names, why } = UNREAD[form];
  return Object.keys(GIVEN)
    .filter((name) => names.includes(name) && GIVEN[name]!(settings))
    .map((name) => `${name}: not read for ${why}`);
};

/**
 * `ComplexContourPlot` over a rectangle of the plane (`xrange` by `yrange`). A function whose values are real is a
 * `ContourPlot` of them, its bands filled unless `ContourShading` says not; any other is the level curves of its
 * real part and of its imaginary part, in two colors, whatever the options say of lines, shading and legend. A
 * list is the level curves of each of its functions, never filled, and an equation `f == g` the curve where `f - g`
 * is zero, as `ContourPlot` draws it. Undefined for a list or an equation of values that are not real: an equation
 * between complex values holds at points, not along a curve. `levels` are a zoomed view's: the whole plot's, so a
 * window keeps them. `shown` is a real function's samples, which a shader's paints are scaled from
 * (`fieldScalePaintsOf`). `colorFunction` is a function-valued `ColorFunction`, of a real function's value as
 * `ContourPlot`'s is; the families of lines keep their own colors. `unread` are the options lines alone leave unread
 * (`familiesUnread`), which only the samples tell: a real function alone reads them all. `colored` is a real
 * function's box of the same samples under another color function, for a caller that compiles one only once the
 * samples say it is read. `region` is a `RegionFunction`'s margin of the point and a function's value there: a
 * sample outside it has no value, so whether a function is real is told by its values inside.
 */
export function complexContourBoxOf(
  source: ComplexContourSource,
  settings: PlotSettings,
  levels?: ComplexLevels,
  colorFunction?: ColorAt,
  region?: ComplexMargin,
):
  | {
      box: Box;
      levels: ComplexLevels;
      shown?: readonly (readonly number[])[];
      unread?: readonly string[];
      colored?: (colorFunction?: ColorAt) => Box;
    }
  | undefined {
  // Lines alone leave no color bar to draw.
  const lines: PlotSettings = { ...settings, legend: "false" };
  const curves: PlotSettings = { ...lines, field: "curves" };
  const { xs, ys } = fieldAxes("ComplexContourPlot", source.kind === "curves" ? curves : settings);
  const values = source.functions.map((f) => ys.map((y) => xs.map((x) => within(region, [x, y], valueAt(f, [x, y])))));
  const part = (k: number, of: readonly (readonly Complex[])[]): number[][] => of.map((row) => row.map((z) => z[k]!));
  const options = fieldOptionsOf("ContourPlot", lines);
  const fitted = (grid: number[][]): readonly number[] => {
    if (options.levels) return options.levels;
    const flat = grid.flat().filter(Number.isFinite);
    return flat.length === 0 ? [] : autoLevels(...minMax(flat), options.count || LEVELS);
  };
  if (source.kind !== "value") {
    if (levels === undefined && !values.every(isReal)) return undefined;
    const grids = values.map((of) => part(0, of));
    const unread = familiesUnread(settings, source.kind);
    if (source.kind === "curves")
      return { box: fieldBoxOfGrids("ContourPlot", curves, grids, xs, ys), levels: [], unread };
    const drawn = levels ?? grids.map(fitted);
    return { box: contourFamiliesBox(grids, xs, ys, drawn, options), levels: drawn, unread };
  }
  const [re, im] = [part(0, values[0]!), part(1, values[0]!)];
  if (levels === undefined ? isReal(values[0]!) : levels.length === 1) {
    const scaled =
      levels === undefined
        ? fieldScaleOf("ContourPlot", settings, re)
        : { ...settings, contours: JSON.stringify(levels[0]) };
    const colored = (by?: ColorAt): Box => fieldBoxOfGrids("ContourPlot", scaled, [re], xs, ys, undefined, by);
    return {
      box: colored(colorFunction),
      levels: levels ?? [fieldOptionsOf("ContourPlot", scaled).levels ?? []],
      shown: re,
      colored,
    };
  }
  const drawn = levels ?? [fitted(re), fitted(im)];
  const { lineStyles: _styles, ...plain } = options;
  return {
    box: contourFamiliesBox([re, im], xs, ys, drawn, plain),
    levels: drawn,
    unread: familiesUnread(settings, "parts"),
  };
}
