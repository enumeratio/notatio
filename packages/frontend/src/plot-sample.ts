// One plot sampler. A host compiles a figure's sources its own way (an engine in process, a kernel
// by message); from the compiled code on, every host draws the same figure by the same steps:
// samplers from the code, the plot's variable, its series over the domain or a zoomed window, its
// `Epilog` and `Prolog`, and a `Plot` or a `Show` of plots composed into one `GraphicsBox`.

import type { Box } from "@notatio/boxes";
import { debug } from "./debug.ts";
import { minMax } from "./extent.ts";
import type { PlotSeries } from "./plot-box.ts";
import type { CompiledItem, CompiledPlot, PlotCompileSpec } from "./plot-compile.ts";
import {
  graphicsBoxOfSettings,
  PLANE_LAYER_HEADS,
  type PlaneLayer,
  type PlaneShow,
  planeShowPlan,
  plotBoxOfSamples,
  plotDataSeries,
  type PlotSettings,
  polarBoxOfSettings,
  polarSampleCount,
  spanOf,
} from "./plot-lowering.ts";
import { barChart3dBox, curveBox, surfaceBox } from "./graphics-3d-box.ts";
import { contourPlan3dOf } from "./contour-plot-3d.ts";
import { regionPlan3dOf } from "./region-plot-3d.ts";
import { plotPalette, rampColor } from "./plot-color.ts";
import { colorOf } from "./graphics-rules.ts";
import { DEFAULT_PLOT_STYLE, graphics3dOptionsOf, gridAxis, stemBoxOfPoints } from "./graphics-3d-lowering.ts";
import type { Vertex3 } from "./mesh.ts";
import { heightFaceColors } from "./height-color.ts";
import { functionNamesOf } from "@notatio/formats/graphics-options";
import { type ColorAt, type NameAt, colorOfHead, pointFunctionOf } from "./point-function.ts";
import { meshSettingOf, parametricSurfaceBox, type SurfaceGrids, type SurfaceOptions } from "./parametric-surface.ts";
import { type PolarPoint, samplePolarAdaptive } from "./polarplot.ts";
import { sampleSpaceCurve } from "./space-curve.ts";
import { type Exclusions, type PlotWindow, plotSeriesIn } from "./plot.ts";
import type { Primitive } from "./primitives.ts";
import type { IntervalRuntime } from "@cortex-js/compute-engine/interval";
import { cellTestOf, intervalOf } from "./surface-exclusions.ts";

const log = debug("plot");

/** What a compiled function reads: the plot's variables, the wildcards, and its runtime. */
export type Scope = Record<string, unknown>;

/** One item, as a function of a scope; `NaN` where it has no real value. */
export type Sampler = (scope: Scope) => number;

/** What compiled code needs from its host. */
export interface PlotRuntime {
  /** compute-engine's helpers for compiled JavaScript (`_SYS`), where the code calls them. */
  readonly sys?: unknown;
  /** What the code reads from its scope besides variables: the analytic kernels (`__hz`, …). */
  readonly scope?: Scope;
  /**
   * An item compiling gave no code for (it declined, or `declined` says its compiled answer would be
   * wrong), sampled the host's way. Without one, or when it gives none, the plot cannot draw the item.
   */
  readonly evaluate?: (item: CompiledItem) => Sampler | undefined;
}

/** A compiled plot with its items ready to sample, and the scope they read from. */
export interface LoadedPlot {
  readonly plot: CompiledPlot;
  readonly samplers: readonly Sampler[];
  /** `samplers`' clause selectors (`CompiledItem.piece`), where an item has a `Which` to cut at. */
  readonly pieceSamplers: readonly (Sampler | undefined)[];
  /** The samplers of `plot.curves`, curve by curve and component by component. */
  readonly curveSamplers?: readonly (readonly Sampler[])[];
  /** Why an item cannot be sampled at all, when it has no code and the host has no way to sample it. */
  readonly failed?: string;
  /** A fresh scope for one sampling pass: the runtime the code calls, nothing else. */
  scope(): Scope;
}

/** Whether compiled code calls the analytic kernels, which it reads from its scope (`_.__hz(…)`). */
export const callsAnalytic = (plot: CompiledPlot): boolean =>
  plot.items.some((item) => item.code?.includes("_.__") === true);

/**
 * The analytic kernels as compiled code reads them from its scope, from `@notatio/analytic`'s
 * module: every host hands the same names, however it loads the module.
 */
export const analyticScopeOf = (analytic: {
  readonly hurwitzZetaReal: unknown;
  readonly zetaGeneralizedReal: unknown;
  readonly lerchPhiReal: unknown;
  readonly polyLogReal: unknown;
}): Scope => ({
  __hz: analytic.hurwitzZetaReal,
  __zg: analytic.zetaGeneralizedReal,
  __lp: analytic.lerchPhiReal,
  __pl: analytic.polyLogReal,
});

/** How a host compiles a curve plot's body: every element of a list on its own, to JavaScript. */
export const CURVE_SPEC: PlotCompileSpec = { target: "javascript", each: true };

/** `CURVE_SPEC` with the `interval-js` code of each item too: a surface's components for `Exclusions -> Automatic`. */
export const INTERVAL_SPEC: PlotCompileSpec = { ...CURVE_SPEC, interval: true };

/** The domain a plot is sampled over when it gives none, and its samples when it gives no count. */
export const DEFAULT_DOMAIN: readonly [number, number] = [-6.283185, 6.283185];
export const DEFAULT_SAMPLES = 160;

/** How far a complex sample's imaginary part may stray from 0, relative to its size, and still read as real. */
const REAL_TOLERANCE = 1e-12;

/** A sample's number: a real, or a complex value that is real up to rounding; `NaN` for any other. */
export const sampleNumber = (v: unknown): number => {
  if (typeof v === "number") return v;
  if (typeof v !== "object" || v === null) return Number.NaN;
  const { re, im } = v as { re?: unknown; im?: unknown };
  if (typeof re !== "number" || typeof im !== "number") return Number.NaN;
  return Math.abs(im) <= REAL_TOLERANCE * Math.max(1, Math.abs(re)) ? re : Number.NaN;
};

/**
 * An item sampled by `ce` itself, `subs` then `N` per sample: what a host runs for an item with no
 * compiled code, so the plot still draws what compiling declined. None for an item `ce` reads as
 * invalid (a wrong arity, a missing argument): it would sample to nothing.
 */
export const interpretedSampler =
  (ce: {
    box(json: never): { isValid: boolean; unknowns: readonly string[]; subs(s: never): { N(): { re: unknown } } };
  }) =>
  (item: CompiledItem): Sampler | undefined => {
    const expr = ce.box(item.json as never);
    if (!expr.isValid) return undefined;
    return (scope) => {
      const subs: Record<string, number> = {};
      for (const name of expr.unknowns) if (typeof scope[name] === "number") subs[name] = scope[name];
      return sampleNumber(expr.subs(subs as never).N().re);
    };
  };

/** `plot`'s items as samplers over `runtime`. */
export function loadCompiled(plot: CompiledPlot, runtime: PlotRuntime = {}): LoadedPlot {
  let failed: string | undefined;
  const samplerOf = (item: CompiledItem): Sampler => {
    if (item.code === undefined) {
      if (item.declined !== undefined) log("declined to compiled code", item.declined, item.label);
      const interpreted = runtime.evaluate?.(item);
      if (interpreted !== undefined) return interpreted;
      failed ??= item.declined ?? `${item.label} has no compiled code and cannot be interpreted`;
      log("no way to sample", item.label, failed);
      return () => Number.NaN;
    }
    return compiledSampler(item.code);
  };
  const compiledSampler = (code: string): Sampler => {
    // oxlint-disable-next-line no-implied-eval -- the code is the compiler's output
    const fn = new Function("_SYS", "_", `return (${code});`) as (sys: unknown, scope: Scope) => unknown;
    return (scope) => sampleNumber(fn(runtime.sys, scope));
  };
  // A selector that cannot be sampled only costs the cut at a clause change; it is not a failure.
  const pieceOf = ({ piece }: CompiledItem): Sampler | undefined =>
    piece === undefined
      ? undefined
      : piece.code === undefined
        ? runtime.evaluate?.(piece)
        : compiledSampler(piece.code);
  const samplers = plot.items.map(samplerOf);
  const pieceSamplers = plot.items.map(pieceOf);
  const curveSamplers = plot.curves?.map((curve) => curve.map(samplerOf));
  return {
    plot,
    samplers,
    pieceSamplers,
    ...(curveSamplers && { curveSamplers }),
    ...(failed !== undefined && { failed }),
    scope: () => ({ ...runtime.scope }),
  };
}

/** `Exclusions` as a setting reads it: `none`, or the list of places to cut at; absent for `Automatic`. */
function exclusionsOf(text: string | undefined): { exclusions?: Exclusions } {
  if (text === "none") return { exclusions: "none" };
  const places = jsonOf(text);
  return Array.isArray(places) ? { exclusions: places.filter((c): c is number => typeof c === "number") } : {};
}

/** A curve plot's series over its whole domain, and again over a window a reader has zoomed to. */
export interface Curves {
  readonly series: PlotSeries[];
  readonly inWindow?: (window: PlotWindow | undefined, pixels?: number) => PlotSeries[];
}

/**
 * A curve plot's series from its compiled body: the wildcards filled from `bindings`, the variable
 * the plot names or the free symbol left, sampled as its settings say. `unbound` names the symbols
 * that are neither: the plot would sample to nothing.
 */
export function curvesOf(
  settings: PlotSettings,
  loaded: LoadedPlot,
  bindings?: Readonly<Record<string, unknown>>,
): Curves | { readonly unbound: string[] } | { readonly failed: string } {
  const { plot, samplers } = loaded;
  const scope = loaded.scope();
  Object.assign(scope, bindings);
  const variable = settings["var"] || plot.unknowns.find((u) => !u.startsWith("_")) || "x";
  const unbound = plot.unknowns.filter((u) => !u.startsWith("_") && u !== variable && !(u in scope));
  if (unbound.length > 0) return { unbound };
  if (loaded.failed !== undefined) return { failed: loaded.failed };
  const atOf =
    (fns: readonly Sampler[]) =>
    (k: number) =>
    (t: number): number => {
      scope[variable] = t;
      return fns[k]!(scope);
    };
  const options = {
    pieces: (k: number): ((t: number) => number) | undefined => {
      const piece = loaded.pieceSamplers[k];
      return piece && ((t) => ((scope[variable] = t), piece(scope)));
    },
    domain: spanOf(settings["domain"]) ?? DEFAULT_DOMAIN,
    samples: Number(settings["samples"]) || DEFAULT_SAMPLES,
    mode: settings["mode"],
    adaptive: settings["adaptive"] !== "false",
    parametric: settings["parametric"] !== undefined && settings["parametric"] !== "false",
    ...exclusionsOf(settings["exclusions"]),
    ...(settings["x-scale"] && { xScale: settings["x-scale"] }),
    ...(settings["y-scale"] && { yScale: settings["y-scale"] }),
    ...(Number.isInteger(Number(settings["max-recursion"])) &&
      settings["max-recursion"] !== "" && { maxRecursion: Number(settings["max-recursion"]) }),
  };
  // Several parametric curves are drawn one after the other, each from its own pair of components.
  const several = options.parametric && plot.curves !== undefined && loaded.curveSamplers !== undefined;
  const drawn = (window?: PlotWindow, pixels?: number): PlotSeries[] =>
    several
      ? plot.curves!.flatMap((items, c) =>
          plotSeriesIn(items, atOf(loaded.curveSamplers![c]!), options, window, pixels),
        )
      : plotSeriesIn(plot.items, atOf(samplers), options, window, pixels);
  return { series: drawn(), inWindow: (window, pixels) => drawn(window, pixels) };
}

/** A polar plot's curves: each radius as a function of the angle, over the angles it covers. */
export interface PolarCurves {
  readonly radii: readonly ((theta: number) => number)[];
  readonly range: readonly [number, number];
  /** Samples a curve starts with over the whole range (`PlotPoints`). */
  readonly count: number;
  /** `MaxRecursion`, and whether the samples are halved where the curve bends at all. */
  readonly maxRecursion?: number;
  readonly adaptive: boolean;
}

/**
 * A polar plot's radii from its compiled body (a list is one curve per element): the variable the plot
 * names or the free symbol left, `unbound` for symbols that are neither, as `curvesOf` reports them.
 */
export function polarCurvesOf(
  settings: PlotSettings,
  loaded: LoadedPlot,
  bindings?: Readonly<Record<string, unknown>>,
): PolarCurves | { readonly unbound: string[] } | { readonly failed: string } {
  const { plot, samplers } = loaded;
  const scope = loaded.scope();
  Object.assign(scope, bindings);
  const variable = settings["tvar"] || settings["var"] || plot.unknowns.find((u) => !u.startsWith("_")) || "theta";
  const unbound = plot.unknowns.filter((u) => !u.startsWith("_") && u !== variable && !(u in scope));
  if (unbound.length > 0) return { unbound };
  if (loaded.failed !== undefined) return { failed: loaded.failed };
  return {
    radii: samplers.map((radius) => (theta: number): number => {
      scope[variable] = theta;
      return radius(scope);
    }),
    range: spanOf(settings["trange"]) ?? [0, 2 * Math.PI],
    count: polarSampleCount(settings),
    adaptive: settings["adaptive"] !== "false",
    ...(settings["max-recursion"] !== undefined &&
      Number.isInteger(Number(settings["max-recursion"])) && { maxRecursion: Number(settings["max-recursion"]) }),
  };
}

/** A polar plot's curves sampled over the whole range, as `Plot` samples its own. */
export const polarSamplesOf = ({ radii, range, count, adaptive, maxRecursion }: PolarCurves): PolarPoint[][] =>
  radii.map((radius) => samplePolarAdaptive(radius, range[0], range[1], count, { adaptive, maxRecursion }));

/** A polar plot of an expression as a `GraphicsBox`, every curve sampled over the whole range. */
export const polarBoxOfCurves = (settings: PlotSettings, curves: PolarCurves): Box =>
  polarBoxOfSettings(settings, polarSamplesOf(curves));

/** How a figure is looked at: the wildcards' values, a zoomed window, and what reads its marks. */
export interface FigureView {
  readonly bindings?: Readonly<Record<string, unknown>>;
  readonly window?: PlotWindow;
  /** The figure's width in CSS px, which a zoomed window's sampling density follows. */
  readonly pixels?: number;
  /** An `Epilog` or `Prolog` as written, read to primitives; without one a plot's marks are left out. */
  readonly marks?: (written: string) => readonly Primitive[] | undefined;
  /** `PlotRangePadding -> None`, for a terminal: the window is the data's own extent. */
  readonly tight?: boolean;
}

/** A figure of the plane, read once: what to compile, and how to draw it from the compiled code. */
export interface FigurePlan {
  /** Each plot's body as Epsil, in layer order, to compile with `CURVE_SPEC`. */
  readonly sources: readonly string[];
  /**
   * The figure as a `GraphicsBox` from `loaded`, one per source in order. Undefined when a plot has
   * nothing to draw; `unbound` when one names symbols with no value; `failed` when one has an item no
   * host way could sample (`LoadedPlot.failed`).
   */
  draw(
    loaded: readonly LoadedPlot[],
    view?: FigureView,
  ): Box | { readonly unbound: string[] } | { readonly failed: string } | undefined;
}

/**
 * The plan for a curve plot, a plot of data, a `Graphics`, or a `Show` of them (`show`, from
 * `planeShowOf`); a lone plot is a `Show` of one layer with no frame of its own.
 */
export function figurePlanOf(show: PlaneShow): FigurePlan {
  // A plot of data needs no compiling; a `Graphics` has no series.
  const sampled = show.layers.flatMap((layer, index) =>
    layer.head !== "Graphics" && plotDataSeries(layer.settings) === undefined && layer.settings["value"]?.trim()
      ? [index]
      : [],
  );
  return {
    sources: sampled.map((index) => show.layers[index]!.settings["value"]!),
    draw(loaded, view = {}) {
      const unbound: string[] = [];
      let failed: string | undefined;
      const own: { prolog: Primitive[]; epilog: Primitive[] } = { prolog: [], epilog: [] };
      const plan = planeShowPlan(show, (layer, index) => {
        for (const name of ["prolog", "epilog"] as const) {
          const written = layer.settings[name]?.trim();
          if (written) own[name].push(...(view.marks?.(written) ?? []));
        }
        const data = plotDataSeries(layer.settings);
        if (data !== undefined) return data;
        const at = sampled.indexOf(index);
        if (at < 0 || loaded[at] === undefined) return undefined;
        const curves = curvesOf(layer.settings, loaded[at]!, view.bindings);
        if ("failed" in curves) {
          failed ??= curves.failed;
          return [];
        }
        if ("unbound" in curves) {
          unbound.push(...curves.unbound);
          return [];
        }
        return view.window !== undefined && curves.inWindow ? curves.inWindow(view.window, view.pixels) : curves.series;
      });
      if (unbound.length > 0) return { unbound: [...new Set(unbound)] };
      if (failed !== undefined) return { failed };
      if (plan === undefined) return undefined;
      if ("graphics" in plan) return graphicsBoxOfSettings(plan.graphics, view.window);
      const w = view.window;
      return plotBoxOfSamples(plan.settings, plan.series, {
        prolog: [...plan.marks.prolog, ...own.prolog],
        epilog: [...plan.marks.epilog, ...own.epilog],
        styles: plan.styles,
        ...(view.tight && { tight: true }),
        ...(w && { xRange: w.x, ...(w.y && { plotRange: w.y }) }),
      });
    },
  };
}

/** A lone plot of the plane as the one-layer `Show` it is drawn as; undefined for any other head. */
export function lonePlotOf(head: string, settings: Record<string, string>): PlaneShow | undefined {
  if (!PLANE_LAYER_HEADS.includes(head)) return undefined;
  const layer: PlaneLayer = { head, settings };
  return { layers: [layer], frame: {} };
}

// ── Surfaces and curves in space ─────────────────────────────────────────────────────────

/** Samples along each parameter of a surface, and along a space curve, when `PlotPoints` gives none. */
export const SURFACE_POINTS = 32;
/** A height field's samples a side when `PlotPoints` gives none. */
export const HEIGHT_POINTS = 26;
export const SPACE_CURVE_POINTS = 120;

/** Most samples along a parameter on the CPU, and with `Gpu -> n`. */
const SURFACE_POINTS_MAX = 120;
const SURFACE_POINTS_GPU_MAX = 400;

/** The domain of a parameter that names none. */
const PARAMETER_DOMAIN: readonly [number, number] = [-3, 3];

/** The components a surface was sampled as on the GPU, to hand `SurfacePlan.draw`. */
export interface SampledSurface {
  readonly us: readonly number[];
  readonly vs: readonly number[];
  /** x, y and z, each `grid[j][i]` at the `i`-th of `us` and the `j`-th of `vs`. */
  readonly grids: readonly (readonly (readonly number[])[])[];
}

/** How a surface or curve is looked at: the wildcards' values, and components a host sampled itself. */
export interface SurfaceView {
  readonly bindings?: Readonly<Record<string, unknown>>;
  /** The three components over `us` by `vs`, from the GPU, in place of the CPU's samples. */
  readonly sampled?: SampledSurface;
  /** `createIntervalRuntime()`, for `Exclusions -> Automatic` (`SurfacePlan.interval`); absent draws without it. */
  readonly intervalRuntime?: IntervalRuntime;
}

/** What drawing a surface came to: its box, or why it has none. */
export type SurfaceDrawn =
  | { readonly box: Box }
  | { readonly unbound: string[] }
  | { readonly failed: string }
  | { readonly empty: string };

/** A surface or space curve, read once: what to compile, and how to draw it from the compiled code. */
export interface SurfacePlan {
  readonly head: string;
  /** The components as Epsil, to compile with `CURVE_SPEC`: one source, three items. */
  readonly sources: readonly string[];
  /** A curve (one parameter) or a surface (two). */
  readonly curve: boolean;
  /** `Gpu -> n`: the grid side the components are evaluated at on the GPU, when asked. */
  readonly gpu: number | undefined;
  /** The grid's samples along `u` and `v`. */
  readonly points: readonly [number, number];
  /**
   * `Exclusions -> Automatic`: the host also compiles each item of the first source to `interval-js`, as
   * `CompiledItem.interval`, and the cells the function is unbounded or undefined over are left out. Without that
   * code the surface is drawn as it is without the option.
   */
  readonly interval: boolean;
  /** The parameters' domains. */
  readonly domains: readonly [readonly [number, number], readonly [number, number]];
  /** The parameters' names: the ones the settings name, else the free symbols of the compiled components. */
  variables(loaded: LoadedPlot): readonly [string, string];
  /**
   * The `box` from `loaded`, one per source in order. `unbound` names symbols with no value, `failed`
   * an item no host way could sample, `empty` a figure with no real value anywhere.
   */
  draw(loaded: readonly LoadedPlot[], view?: SurfaceView): SurfaceDrawn;
}

const flag = (v: string | undefined): boolean => v !== undefined && v !== "" && v !== "false";

function jsonOf(text: string | undefined): unknown {
  try {
    return text === undefined ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** `n` or `nu,nv` as grid sides, each clamped to `[3, max]`; `fallback` for a side that names none. */
function sidesOf(text: string | undefined, fallback: number, max: number): [number, number] {
  const [a, b] = (text ?? "").split(",").map((s) => Number(s.trim()));
  const side = (n: number | undefined): number =>
    n !== undefined && Number.isFinite(n) && n >= 3 ? Math.min(max, Math.round(n)) : Math.min(max, fallback);
  return [side(a), side(b ?? a)];
}

/** The arguments of a height field's node `(i, j)`: `(x, y, z)`. */
const heightArguments = (
  grid: readonly (readonly number[])[],
  xs: readonly number[],
  ys: readonly number[],
  i: number,
  j: number,
): number[] => [xs[i]!, ys[j]!, grid[j]![i]!];

/** What a figure's function-valued options came to, each as a function of a point's arguments. */
export interface PointFunctions {
  readonly colorFunction?: ColorAt;
  /** `RegionFunction`'s margin at the point's arguments as they are. */
  readonly regionMargin?: (raw: readonly number[]) => number;
  readonly meshFunctions?: (raw: readonly number[]) => readonly number[];
  readonly exclusions?: (raw: readonly number[]) => readonly number[];
}

/** A figure's function-valued options: the sources to compile beside its own, and how to read the compiled code. */
export interface FunctionOptions {
  /** One Epsil source per option the settings carry (`ColorFunction`, `RegionFunction`, `MeshFunctions`, `Exclusions`). */
  readonly sources: readonly string[];
  /**
   * Each option as a function of a point, from `loaded` (one per source, in order) and the names its
   * arguments go by. `unbound` lists a name the options read that nothing gives a value.
   */
  read(
    loaded: readonly LoadedPlot[],
    names: readonly NameAt[],
    bindings?: Readonly<Record<string, unknown>>,
  ): PointFunctions | { readonly unbound: string[] };
}

/** The function-valued options `functionOptionsOf` reads: `ColorFunction`, `RegionFunction`, `MeshFunctions`, `Exclusions`. */
const ALL_KINDS: ReadonlySet<string> = new Set(["color", "region", "mesh", "exclusions"]);

/** A level surface's options: its `ColorFunction` and the `RegionFunction` that trims it. */
const TRIMMED_KINDS: ReadonlySet<string> = new Set(["color", "region"]);

/** A field plot's `ColorFunction` alone: its `RegionFunction` is sampled by the plot itself, on its grid. */
export const COLOR_KIND: ReadonlySet<string> = new Set(["color"]);

/**
 * The function-valued options of a figure's settings through the one point function (`point-function.ts`), for
 * every head that reads them: a surface, a space curve, a list's grid, a complex surface.
 */
export function functionOptionsOf(
  settings: Readonly<Record<string, string>>,
  kinds: ReadonlySet<string> = ALL_KINDS,
): FunctionOptions {
  const text = (kind: string, key: string): string | undefined =>
    (kinds.has(kind) ? settings[key]?.trim() : undefined) || undefined;
  const colorText = text("color", "color-function");
  const colorParams = (settings["color-function-vars"] ?? "").split(",").filter(Boolean);
  const colorKind = settings["color-function-kind"] ?? "number";
  const colorScaled = settings["color-scaling"] !== "false";
  const regionText = text("region", "region-function");
  const regionParams = (settings["region-function-vars"] ?? "").split(",").filter(Boolean);
  const meshText = text("mesh", "mesh-functions");
  const meshParams = (jsonOf(settings["mesh-functions-vars"]) as string[][] | undefined) ?? [];
  const excludeText = text("exclusions", "exclusions");
  // Each option, in the order it is compiled; its place among the sources.
  const extras = [colorText, regionText, meshText, excludeText];
  const placeOf = (k: number): number =>
    extras[k] === undefined ? -1 : extras.slice(0, k).filter((t) => t !== undefined).length;
  const [colorAt, regionAt, meshAt, excludeAt] = [0, 1, 2, 3].map(placeOf);
  return {
    sources: extras.filter((t): t is string => t !== undefined),
    read(loaded, names, bindings) {
      const compiled = (at: number, params: readonly (readonly string[])[]) =>
        loaded[at] === undefined ? undefined : pointFunctionOf(loaded[at]!, names, params, bindings);
      const out: { -readonly [K in keyof PointFunctions]: PointFunctions[K] } = {};
      const color = colorText === undefined ? undefined : compiled(colorAt!, [colorParams]);
      const region = regionText === undefined ? undefined : compiled(regionAt!, [regionParams]);
      const mesh = meshText === undefined ? undefined : compiled(meshAt!, meshParams);
      const exclude = excludeText === undefined ? undefined : compiled(excludeAt!, [[]]);
      for (const fn of [color, region, mesh, exclude]) if (fn !== undefined && "unbound" in fn) return fn;
      if (color !== undefined && "at" in color)
        out.colorFunction = (scaled, raw) => {
          const value = color.at(colorScaled ? scaled : raw);
          return colorKind === "number" ? value[0] : colorOfHead(colorKind, value);
        };
      if (region !== undefined && "at" in region) out.regionMargin = (raw) => region.at(raw)[0]!;
      if (mesh !== undefined && "at" in mesh) out.meshFunctions = (raw) => mesh.at(raw);
      if (exclude !== undefined && "at" in exclude) out.exclusions = (raw) => exclude.at(raw);
      return out;
    },
  };
}

/** The names a vector field's color function reads: `(x, y, vx, vy, norm)`, then the call's own two variables. */
export const vectorColorNames = (settings: Readonly<Record<string, string>>): NameAt[] => [
  ...argumentNames("VectorPlot"),
  [settings["xvar"] || "x", 0],
  [settings["yvar"] || "y", 1],
];

/** A head's arguments as names at their places, for the options it reads (`functionNamesOf`). */
export const argumentNames = (head: string): NameAt[] =>
  (functionNamesOf(head)?.args ?? []).map((name, k) => [name, k]);

/**
 * A space curve's `ColorFunction` at each of its points, from `(x, y, z, u)`: scaled to 0..1 over the curve's own extent
 * and the parameter's domain, or as they are. A number is placed on the palette; a point it has no value at takes `fallback`.
 */
function curveColors(
  colorFunction: ColorAt,
  points: readonly Vertex3[],
  us: readonly number[],
  domain: readonly [number, number],
  options: SurfaceOptions,
  fallback = "currentColor",
): string[] {
  const spans = [0, 1, 2].map((k) => minMax(points.map((p) => p[k]!)));
  const unit = (v: number, [lo, hi]: readonly [number, number]): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  const palette = plotPalette(options);
  return points.map((p, i) => {
    const raw = [...p, us[i]!];
    const scaled = [...p.map((v, k) => unit(v, spans[k]!)), unit(us[i]!, domain)];
    const chosen = colorFunction(scaled, raw);
    if (typeof chosen === "string") return chosen;
    return chosen !== undefined && Number.isFinite(chosen)
      ? rampColor(palette, Math.max(0, Math.min(1, chosen)))
      : fallback;
  });
}

/** The most integers a side of a `DiscretePlot3D` samples: its stems and bars are one primitive each. */
export const DISCRETE_3D_SIDE_MAX = 50;

/** `lo,hi` stepped by `step` (default 1): the values a `DiscretePlot3D` variable takes, or undefined without a numeric range. */
function discreteAxis(domain: string | undefined, step: string | undefined): number[] | undefined {
  const span = spanOf(domain);
  const by = step === undefined ? 1 : Number(step);
  if (span === undefined || !(by > 0)) return undefined;
  const count = Math.floor((span[1] - span[0]) / by + 1e-9) + 1;
  return Array.from({ length: Math.max(0, count) }, (_, k) => span[0] + k * by);
}

/**
 * The plan for `Plot3D`, `DiscretePlot3D`, `ParametricPlot3D`, `RevolutionPlot3D` or `SphericalPlot3D` from its settings (the
 * heads that rewrite onto a parametric form give `value` as the three components already). `Plot3D` is a
 * height field: each expression of its list is a surface `z = f(x, y)`. Two parameters are a surface, on a
 * `PlotPoints` grid; one is a space curve, sampled by bisection on bend. `ContourPlot3D` has a plan of its own
 * (`contourPlan3dOf`): a function of three variables, drawn where it is at a level; so has `RegionPlot3D`
 * (`regionPlan3dOf`): a predicate of three, drawn as the surface of where it holds.
 */
export function surfacePlanOf(head: string, settings: Readonly<Record<string, string>>): SurfacePlan {
  if (head === "ContourPlot3D") return contourPlan3dOf(settings, functionOptionsOf(settings, TRIMMED_KINDS));
  if (head === "RegionPlot3D") return regionPlan3dOf(settings, functionOptionsOf(settings, COLOR_KIND));
  const discrete = head === "DiscretePlot3D";
  const height = head === "Plot3D" || discrete;
  const curve = !height && settings["vvar"] === undefined && settings["v-domain"] === undefined;
  const gpuRaw = settings["gpu"];
  const gpu = !curve && flag(gpuRaw) ? Math.max(3, Math.min(SURFACE_POINTS_GPU_MAX, Number(gpuRaw) || 120)) : undefined;
  const [pu, pv] = curve
    ? ([
        Math.max(2, Math.min(SURFACE_POINTS_GPU_MAX, Number(settings["plot-points"]) || SPACE_CURVE_POINTS)),
        0,
      ] as const)
    : sidesOf(
        settings["plot-points"],
        gpu ?? (height ? HEIGHT_POINTS : SURFACE_POINTS),
        gpu !== undefined ? SURFACE_POINTS_GPU_MAX : SURFACE_POINTS_MAX,
      );
  const uDomain = spanOf(settings[height ? "x-domain" : "u-domain"]) ?? PARAMETER_DOMAIN;
  const vDomain = spanOf(settings[height ? "y-domain" : "v-domain"]) ?? PARAMETER_DOMAIN;
  const [uName, vName] = height ? [settings["xvar"], settings["yvar"]] : [settings["uvar"], settings["vvar"]];
  const radius = head === "RevolutionPlot3D" ? "xy" : head === "SphericalPlot3D" ? "xyz" : undefined;
  const style = settings["plot-style"] === undefined ? undefined : colorOf(jsonOf(settings["plot-style"]) as never);
  const ratios = (settings["box-ratios"] ?? "").split(",").map((s) => Number(s.trim()));
  const view3 = graphics3dOptionsOf(settings);
  const variables = (loaded: LoadedPlot): readonly [string, string] => {
    const free = loaded.plot.unknowns.filter((u) => !u.startsWith("_"));
    const u = uName || free[0] || (height ? "x" : "u");
    return [u, vName || free.find((n) => n !== u) || (height ? "y" : "v")];
  };
  const functions = functionOptionsOf(settings);
  const interval = !curve && settings["exclusions-automatic"] === "true";
  const sources = [settings["value"] ?? "", ...functions.sources];
  return {
    head,
    sources,
    curve,
    gpu,
    interval,
    points: [pu, pv],
    domains: [uDomain, vDomain],
    variables,
    draw(loaded, view = {}) {
      const main = loaded[0];
      if (main === undefined || (height ? main.plot.items.length === 0 : main.plot.items.length !== 3))
        return { empty: height ? "no surface" : "not three components" };
      const [u, v] = variables(main);
      const scope = main.scope();
      Object.assign(scope, view.bindings);
      const known = (n: string): boolean => n === u || (!curve && n === v) || n in scope;
      const unbound = main.plot.unknowns.filter((n) => !n.startsWith("_") && !known(n));
      if (unbound.length > 0) return { unbound };
      if (main.failed !== undefined) return { failed: main.failed };
      // The names a function-valued option reads, in the head's argument order: the coordinates, then the call's own.
      const names: NameAt[] = height
        ? [
            ["x", 0],
            ["y", 1],
            ["z", 2],
            [u, 0],
            [v, 1],
          ]
        : [["x", 0], ["y", 1], ["z", 2], ...(radius === undefined ? [] : ([["r", 5]] as NameAt[])), [u, 3], [v, 4]];
      const read = functions.read(loaded.slice(1), names, view.bindings);
      if ("unbound" in read) return read;
      const { colorFunction } = read;
      // A space curve takes a color alone, from `(x, y, z, u)`; the rest are a surface's.
      const { regionMargin, meshFunctions, exclusions } = curve ? ({} as PointFunctions) : read;
      const empty = { empty: `no real value of ${settings["value"]} on the plotted domain` };
      if (discrete) {
        const [xs, ys] = [
          discreteAxis(settings["x-domain"], settings["x-step"]),
          discreteAxis(settings["y-domain"], settings["y-step"]),
        ];
        if (xs === undefined || ys === undefined)
          return { empty: "DiscretePlot3D needs a numeric range for each variable" };
        if (xs.length > DISCRETE_3D_SIDE_MAX || ys.length > DISCRETE_3D_SIDE_MAX)
          return { empty: `DiscretePlot3D samples at most ${DISCRETE_3D_SIDE_MAX} values a side` };
        const heights = ys.map((y) =>
          xs.map((x) => {
            scope[u] = x;
            scope[v] = y;
            return main.samplers[0]!(scope);
          }),
        );
        if (!heights.some((row) => row.some(Number.isFinite))) return empty;
        if (settings["extent-size"] === "full") {
          return { box: barChart3dBox(heights, { ...view3, gap: 0, places: { xs, ys } }) };
        }
        const points = ys.flatMap((y, j) => xs.map((x, i) => [x, y, heights[j]![i]!] as const));
        return { box: stemBoxOfPoints(points, settings) };
      }
      if (curve) {
        // A point's parameter, by the point itself: the refinement hands back the points it was given.
        const params = new Map<Vertex3, number>();
        const at = (t: number): Vertex3 => {
          scope[u] = t;
          const p: Vertex3 = [main.samplers[0]!(scope), main.samplers[1]!(scope), main.samplers[2]!(scope)];
          params.set(p, t);
          return p;
        };
        const points = sampleSpaceCurve(at, uDomain[0], uDomain[1], { points: pu }).filter((p) =>
          p.every(Number.isFinite),
        );
        const colors =
          colorFunction &&
          curveColors(
            colorFunction,
            points,
            points.map((p) => params.get(p)!),
            uDomain,
            view3,
            style,
          );
        return points.length < 2
          ? empty
          : {
              box: curveBox(points, {
                ...view3,
                closed: false,
                solid: { ...(style !== undefined && { color: style }), ...(colors && { colors }) },
              }),
            };
      }
      // `Exclusions -> Automatic`: a test for each surface's cells, from the interval code the host compiled.
      const bound = { ...scope, ...view.bindings };
      const cellTests = interval
        ? (height ? main.plot.items.map((item) => [item]) : [main.plot.items]).map((items) =>
            cellTestOf(view.intervalRuntime, items.map(intervalOf), [u, v], bound),
          )
        : undefined;
      const sampled = view.sampled;
      const us = sampled?.us ?? gridAxis(uDomain[0], uDomain[1], pu);
      const vs = sampled?.vs ?? gridAxis(vDomain[0], vDomain[1], pv);
      const grids =
        sampled?.grids ??
        main.samplers.map((sampler) =>
          vs.map((vj) =>
            us.map((ui) => {
              scope[u] = ui;
              scope[v] = vj;
              return sampler(scope);
            }),
          ),
        );
      if (!grids.some((g) => g.some((row) => row.some(Number.isFinite)))) return empty;
      if (height) {
        // A height field keeps its own framing, and its mesh is on unless `Mesh` says otherwise.
        const faceColor = colorFunction && heightFaceColors(colorFunction, grids[0]!, us, vs, view3);
        return {
          box: surfaceBox(grids, us, vs, {
            ...view3,
            mesh: meshSettingOf(settings["mesh"]),
            ...(meshFunctions && { meshFunctions }),
            ...(exclusions && { exclusions }),
            ...(cellTests && { cellExclusions: cellTests }),
            ...(faceColor && { faceColor }),
            ...(regionMargin && {
              regionMargin: (i: number, j: number) => regionMargin(heightArguments(grids[0]!, us, vs, i, j)),
            }),
          }),
        };
      }
      const surfaceOptions: SurfaceOptions = {
        ...view3,
        mesh: meshSettingOf(settings["mesh"]),
        ...(meshFunctions && { meshFunctions }),
        ...(exclusions && { exclusions }),
        ...(cellTests && { cellExclusions: cellTests }),
        ...(ratios.length === 3 && ratios.every((n) => Number.isFinite(n) && n > 0)
          ? { boxRatios: ratios as unknown as [number, number, number] }
          : {}),
        // One color unless `ColorFunction` asks for a gradient or a function: a gradient of height is arbitrary on a torus.
        ...(colorFunction === undefined && (style !== undefined || settings["gradient"] === undefined)
          ? { color: style ?? DEFAULT_PLOT_STYLE }
          : {}),
        ...(colorFunction !== undefined && { colorFunction }),
        ...(regionMargin !== undefined && { regionOfPoint: regionMargin }),
        ...(radius !== undefined && { radius }),
      };
      const surface: SurfaceGrids = { us, vs, x: grids[0]!, y: grids[1]!, z: grids[2]! };
      return { box: parametricSurfaceBox(surface, surfaceOptions) };
    },
  };
}
