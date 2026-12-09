// A polar plot as the ordinary 2-D curve plot of its Cartesian points: (θ, r) samples lower to
// series that `plotBox` draws as it draws `Plot` and `ParametricPlot` (axes, ticks, the data's own
// extent as `PlotRange`, equal scales). The rings and spokes of a polar grid are drawn only where
// `PolarAxes` or `PolarGridLines` ask. No randomness, so the output is deterministic. The element
// layer evaluates r(θ) with the compute engine and hands this module plain numbers, exactly as
// contour.ts takes a sampled grid.

import { type Box, type BoxNode, graphics, optionsOfBox } from "@notatio/boxes";
import type { GraphicsLook } from "./directives.ts";
import { label, type PlotOptions, type PlotPoint, type PlotSeries, plotBox } from "./plot-box.ts";
import { categoryColors, plotPalette } from "./plot-color.ts";
import { adaptiveParam, budgeted, MAX_RECURSION, runsThrough, samplesFor } from "./plot.ts";
import type { Point, Primitive } from "./primitives.ts";

const AXIS = "var(--notatio-border, var(--vp-c-divider, currentColor))";

export interface PolarPoint {
  theta: number;
  r: number;
}

/** Polar → Cartesian. A negative `r` points the opposite way, as in Wolfram. */
export function polarToCartesian(theta: number, r: number): { x: number; y: number } {
  return { x: r * Math.cos(theta), y: r * Math.sin(theta) };
}

/**
 * Sample `f` at `n` evenly spaced angles across `[t0, t1]` (both endpoints
 * included). Non-finite radii are kept as-is -- the renderer turns them into
 * gaps rather than dropping them, so a pole doesn't join two branches.
 */
export function samplePolar(f: (theta: number) => number, t0: number, t1: number, n: number): PolarPoint[] {
  const count = Math.max(2, Math.round(n));
  return Array.from({ length: count }, (_, i) => {
    const theta = t0 + ((t1 - t0) * i) / (count - 1);
    return { theta, r: radiusAt(f, theta) };
  });
}

/** `f(theta)`, NaN where it throws or is not a number. */
function radiusAt(f: (theta: number) => number, theta: number): number {
  try {
    const r = f(theta);
    return typeof r === "number" ? r : Number.NaN;
  } catch {
    return Number.NaN;
  }
}

/**
 * `samplePolar` as `Plot` samples: `count` even angles, then halved (to `maxRecursion` times, `Plot`'s
 * default when left out) wherever the curve bends in the plane; `adaptive` off is the even samples alone.
 */
export function samplePolarAdaptive(
  f: (theta: number) => number,
  t0: number,
  t1: number,
  count: number,
  { adaptive = true, maxRecursion }: { adaptive?: boolean; maxRecursion?: number } = {},
): PolarPoint[] {
  if (!adaptive) return samplePolar(f, t0, t1, count);
  // `adaptiveParam` calls `f` once per angle, so the radii seen are the points it returns.
  const radii = new Map<number, number>();
  adaptiveParam(
    (theta) => {
      const r = radiusAt(f, theta);
      radii.set(theta, r);
      const c = polarToCartesian(theta, r);
      return [c.x, c.y];
    },
    t0,
    t1,
    {
      init: Math.max(2, Math.round(count)),
      ...(maxRecursion !== undefined && { maxDepth: Math.min(MAX_RECURSION, maxRecursion) }),
    },
  );
  return [...radii].toSorted((a, b) => a[0] - b[0]).map(([theta, r]) => ({ theta, r }));
}

/** The square of the plane a zoomed polar plot samples over. */
export interface PolarWindow {
  readonly center: readonly [number, number];
  /** Half its side. */
  readonly half: number;
}

/**
 * `samplePolar` for a zoomed view: only the stretches of `[t0, t1]` that pass through `window`,
 * a sample every couple of pixels of curve across `pixels`, with a non-finite point between
 * stretches so the path breaks there.
 */
export function samplePolarIn(
  f: (theta: number) => number,
  t0: number,
  t1: number,
  window: PolarWindow,
  pixels: number,
  coarse = 720,
): PolarPoint[] {
  const radius = (theta: number): number => {
    try {
      const r = f(theta);
      return typeof r === "number" ? r : Number.NaN;
    } catch {
      return Number.NaN;
    }
  };
  const trace = (theta: number): [number, number] => {
    const c = polarToCartesian(theta, radius(theta));
    return [c.x, c.y];
  };
  const { center: c, half } = window;
  const box = { x: [c[0] - half, c[0] + half], y: [c[1] - half, c[1] + half] } as const;
  const gap: PolarPoint = { theta: Number.NaN, r: Number.NaN };
  const runs = runsThrough(trace, t0, t1, Math.max(2, Math.min(1000, coarse)), box);
  const counts = budgeted(runs.map((run) => samplesFor(run, box, pixels)));
  return runs.flatMap((run, i) => [gap, ...samplePolar(radius, run.lo, run.hi, counts[i]!)]).slice(1);
}

const isFinitePoint = (p: PolarPoint): boolean => Number.isFinite(p.r) && Number.isFinite(p.theta);

/** The angle between an automatic polar grid's spokes: twenty-four in the turn, as the kernel draws them. */
const SPOKE_STEP = Math.PI / 12;
/** Where a ring's radius is written: between two spokes, clear of the x-axis' numbers. */
const RING_LABEL_ANGLE = Math.PI / 24;
const RING_OPACITY = 0.35;
const SPOKE_OPACITY = 0.2;
/** The most rings a grid draws, so a window of any size has a bounded grid. */
const MAX_RINGS = 50;
/** The most spokes a list of angles draws. */
const MAX_SPOKES = 360;
/** The segments a ring is drawn in, clipped to the window piece by piece. */
const RING_SEGMENTS = 180;
/** The share of a fill's color that shows through, as a filled curve's. */
const FILL_OPACITY = 0.18;

/** The rings an automatic grid aims at over its radius. */
const RING_TARGET = 5;

/** A "nice" ring spacing: 1, 2, 2.5 or 5 × a power of ten, giving about `RING_TARGET` rings to `max`. */
function ringStep(max: number): number {
  if (!(max > 0) || !Number.isFinite(max)) return 1;
  const raw = max / RING_TARGET;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  return ([1, 2, 2.5, 5, 10].find((n) => n >= norm * (1 - 1e-9)) ?? 10) * mag;
}

/** The radii of an automatic grid over `extent`: every nice step, up to the first ring past it (kernel: `PlotRange -> 2.5` for a radius of 2). */
function autoRadii(extent: number): number[] {
  const step = ringStep(extent);
  const count = Math.min(MAX_RINGS, Math.floor(extent / step + 1e-9) + 1);
  return Array.from({ length: count }, (_, k) => (k + 1) * step);
}

/** One list of a `PolarGridLines` pair: at nice places (`Automatic`), or at the places listed. */
export type PolarGridSpec = "Automatic" | readonly number[];

/** `PolarGridLines -> {angles, radii}`: the spokes' angles and the rings' radii; a list left out draws none. */
export interface PolarGrid {
  readonly angles?: PolarGridSpec;
  readonly radii?: PolarGridSpec;
}

/** What a polar plot is drawn with besides the ordinary 2-D curve options. */
export interface PolarPlotOptions {
  /** The ordinary curve options (axes, ticks, window, aspect, title, styles): a polar plot takes them as `Plot` does. */
  plot?: PlotOptions;
  /** Close the path back to its first point (default false). */
  closed?: boolean;
  /** Fill the enclosed region of the curve (default false). */
  filled?: boolean;
  /** `PlotMarkers -> Automatic`: a joined list keeps a dot at each point (default false). */
  markers?: boolean;
  /** The points are given data (`ListPolarPlot`): dots, and the line only where `joined` or `closed` ask. */
  listed?: boolean;
  /** `Joined -> True`: a list's points are joined by a line. */
  joined?: boolean;
  /** `PolarAxes -> True`: the polar grid with its radii written, on a square window to the outer ring; the Cartesian axes are the caller's. */
  polarAxes?: boolean;
  /** `PolarGridLines`: the faint spokes and rings; none when left out (`PolarAxes` takes both lists as `Automatic`). */
  polarGrid?: PolarGrid;
  /** What the plot did not draw, said under it. */
  notes?: readonly string[];
}

/**
 * Polar curves (`PolarPlot`, or `ListPolarPlot` with `markers`) as the 2-D curve plot of their
 * Cartesian points: `curves` is one list of points or several, each its own series in its own color.
 * A non-finite radius cuts the path, and the axes, ticks, window and aspect are `plotBox`'s.
 */
export function polarPlotBox(
  curves: readonly PolarPoint[] | readonly (readonly PolarPoint[])[],
  opts: PolarPlotOptions = {},
): Box {
  const each: readonly (readonly PolarPoint[])[] = Array.isArray(curves[0])
    ? (curves as readonly (readonly PolarPoint[])[])
    : [curves as readonly PolarPoint[]];
  const plot = opts.plot ?? {};
  const palette = categoryColors(plotPalette(), each.length);
  const series: PlotSeries[] = [];
  const styles: GraphicsLook[] = [];
  const fills: Primitive[] = [];
  each.forEach((points, k) => {
    const look = plot.styles?.length ? plot.styles[k % plot.styles.length]! : {};
    const ink = look.color ?? palette[k]!;
    // The finite points in runs: a point with no value ends one, and the next finite point starts another.
    const runs: PlotPoint[][] = [];
    let open = false;
    for (const p of points) {
      if (!isFinitePoint(p)) {
        open = false;
        continue;
      }
      if (!open) runs.push([]);
      open = true;
      runs.at(-1)!.push(polarToCartesian(p.theta, p.r));
    }
    const closing = opts.closed || opts.filled;
    const path = runs.flatMap((run, j): PlotPoint[] => {
      const joined = closing && j === runs.length - 1 ? [...run, run[0]!] : run;
      return j === 0 ? joined : [{ ...joined[0]!, cut: true }, ...joined.slice(1)];
    });
    if (opts.filled)
      for (const run of runs)
        fills.push({
          kind: "polygon",
          points: run.map((p): [number, number] => [p.x, p.y]),
          look: { color: ink, opacity: FILL_OPACITY },
        });
    // A list is plain dots; `Joined` draws the line (a closed or filled one has its line too), and a joined list keeps its dots only with `PlotMarkers`.
    const lined = !opts.listed || opts.joined || closing;
    const dotted = opts.listed && (!opts.joined || opts.markers);
    if (lined) {
      series.push({
        points: path,
        style: "line",
        ...(opts.listed && { given: true }),
        ...(k === 0 && opts.notes?.length && { notes: opts.notes }),
      });
      styles.push({ ...look, color: ink });
    }
    if (dotted) {
      series.push({
        points: runs.flat(),
        style: "points",
        given: true,
        ...(!lined && k === 0 && opts.notes?.length && { notes: opts.notes }),
      });
      styles.push({ color: ink });
    }
  });
  // `PolarAxes` shows a square window to the first ring past the largest radius, as the kernel does, unless a window is given.
  const radius = Math.max(0, ...each.flatMap((points) => points.filter(isFinitePoint).map((p) => Math.abs(p.r))));
  const squared = opts.polarAxes && radius > 0 && plot.xRange === undefined && plot.plotRange === undefined;
  const outer = squared ? autoRadii(radius).at(-1)! : undefined;
  const build = (under: readonly Primitive[]): Box =>
    plotBox(series, {
      ...plot,
      ...(outer !== undefined && { xRange: [-outer, outer], plotRange: [-outer, outer] }),
      styles,
      prolog: [...under, ...(plot.prolog ?? [])],
      ...(fills.length > 0 && { fillMarks: fills }),
    });
  const drawn = build([]);
  const range = optionsOfBox(drawn as BoxNode).PlotRange as [[number, number], [number, number]] | undefined;
  const grid: PolarGrid | undefined =
    opts.polarGrid ?? (opts.polarAxes ? { angles: "Automatic", radii: "Automatic" } : undefined);
  if (range === undefined || (!opts.polarAxes && !grid)) return drawn;
  // The grid is cut to the window, as the curves are.
  const window: Window = { x: range[0], y: range[1] };
  const under: Primitive[] = [];
  // The spokes reach the window's farthest corner; automatic rings go to the first past the radius
  // (the data's, in the window `PolarAxes` chose), or past the corner.
  const reach = Math.hypot(
    Math.max(Math.abs(window.x[0]), Math.abs(window.x[1])),
    Math.max(Math.abs(window.y[0]), Math.abs(window.y[1])),
  );
  const radii =
    grid?.radii === undefined
      ? []
      : grid.radii === "Automatic"
        ? autoRadii(outer === undefined ? reach : radius)
        : grid.radii.filter((r) => r > 0 && Number.isFinite(r)).slice(0, MAX_RINGS);
  const angles =
    grid?.angles === undefined
      ? []
      : grid.angles === "Automatic"
        ? Array.from({ length: 24 }, (_, k) => k * SPOKE_STEP)
        : grid.angles.filter(Number.isFinite).slice(0, MAX_SPOKES);
  const faint = (opacity: number): GraphicsLook => ({ color: AXIS, opacity, thickness: { px: 1 } });
  const lines = (points: readonly Point[], opacity: number): Primitive[] =>
    clipRuns(points, window).map((run): Primitive => ({ kind: "line", points: run, look: faint(opacity) }));
  for (const r of radii)
    under.push(
      ...lines(
        Array.from({ length: RING_SEGMENTS + 1 }, (_, k): Point => {
          const a = (2 * Math.PI * k) / RING_SEGMENTS;
          return [r * Math.cos(a), r * Math.sin(a)];
        }),
        RING_OPACITY,
      ),
    );
  for (const a of angles)
    under.push(
      ...lines(
        [
          [0, 0],
          [reach * Math.cos(a), reach * Math.sin(a)],
        ],
        SPOKE_OPACITY,
      ),
    );
  if (opts.polarAxes)
    for (const r of radii) {
      const at: Point = [r * Math.cos(RING_LABEL_ANGLE), r * Math.sin(RING_LABEL_ANGLE)];
      if (inside(at, window)) under.push({ kind: "text", text: label(r), at, look: { opacity: 0.6, fontSize: 10 } });
    }
  const withGrid = build(under) as BoxNode;
  return graphics(withGrid[1] as Box[], { ...optionsOfBox(withGrid), ...(opts.polarAxes && { PolarAxes: true }) });
}

/** The plane a plot shows: its x and y ranges. */
interface Window {
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

const inside = (p: Point, w: Window): boolean => p[0] >= w.x[0] && p[0] <= w.x[1] && p[1] >= w.y[0] && p[1] <= w.y[1];

/** The part of the segment `a`-`b` inside `w` (Liang-Barsky), or undefined when none of it is. */
function clipSegment(a: Point, b: Point, w: Window): [Point, Point] | undefined {
  let [t0, t1] = [0, 1];
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const edges: [number, number][] = [
    [-dx, a[0] - w.x[0]],
    [dx, w.x[1] - a[0]],
    [-dy, a[1] - w.y[0]],
    [dy, w.y[1] - a[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return undefined;
    } else {
      const t = q / p;
      if (p < 0) t0 = Math.max(t0, t);
      else t1 = Math.min(t1, t);
    }
  }
  return t0 > t1
    ? undefined
    : [
        [a[0] + t0 * dx, a[1] + t0 * dy],
        [a[0] + t1 * dx, a[1] + t1 * dy],
      ];
}

/** The runs of the path `points` that lie inside `w`, each as long as the path stays in. */
function clipRuns(points: readonly Point[], w: Window): Point[][] {
  const runs: Point[][] = [];
  for (let i = 1; i < points.length; i++) {
    const piece = clipSegment(points[i - 1]!, points[i]!, w);
    if (piece === undefined) continue;
    const last = runs.at(-1);
    const end = last?.at(-1);
    if (last && end && end[0] === piece[0][0] && end[1] === piece[0][1]) last.push(piece[1]);
    else runs.push([piece[0], piece[1]]);
  }
  return runs;
}
