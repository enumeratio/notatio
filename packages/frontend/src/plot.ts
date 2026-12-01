// 2-D plot sampling: an expression's curves as points, adaptively where they bend. The drawing is
// `plot-box.ts` (sampled points lower to a `GraphicsBox`, which `svg()` writes); the element layer
// (`<graphics-box>`) does the compute-engine sampling. A parametric curve is just a series whose
// points aren't x-sorted.

import type { PlotPoint, PlotSeries } from "./plot-box.ts";
import { minMax } from "./extent.ts";
import { type Exclusions, excluded } from "./plot-exclusions.ts";
import { isLinear, scale } from "./scales.ts";

export type { Exclusions } from "./plot-exclusions.ts";

export {
  linePlot,
  linePlotSvg,
  niceTicks,
  type PlotFrame,
  type PlotOptions,
  type PlotPoint,
  type PlotSeries,
  type RenderedPlot,
} from "./plot-box.ts";

/** Wolfram's default `MaxRecursion` for `Plot`. */
export const DEFAULT_RECURSION = 6;
/** The most halvings `MaxRecursion` may ask for: past it a step is under 1e-4 of itself, and `maxPoints` ends the refinement first. */
export const MAX_RECURSION = 12;

export interface AdaptiveOptions {
  /** Uniform samples taken before refinement (default 41). */
  init?: number;
  /** Maximum times a segment may be halved (Wolfram's MaxRecursion; default `DEFAULT_RECURSION`, at most `MAX_RECURSION`). */
  maxDepth?: number;
  /** Relative bend tolerance: split when the midpoint deviates from the chord
   * by more than `tol` of the sampled y-span (default 0.004). */
  tol?: number;
  /** Hard cap on total evaluations, so a pathological curve stays bounded. */
  maxPoints?: number;
  /** The axes' `ScalingFunctions`: the samples are even, and the bend measured, in the scaled plane. Linear when left out. */
  xScale?: string;
  yScale?: string;
}

/** Whether `[lo, hi]` is sampled in the scale `name`'s coordinate: a warping scale that carries both ends (`Log` cannot carry 0). */
export function warpsDomain(lo: number, hi: number, name?: string): boolean {
  if (isLinear(name)) return false;
  const [tlo, thi] = [scale(name).fwd(lo), scale(name).fwd(hi)];
  return Number.isFinite(tlo) && Number.isFinite(thi) && tlo < thi;
}

/**
 * `count` samples of `[lo, hi]` even in the scale `name`'s coordinate, the ends exact. A linear scale,
 * and a domain the scale cannot carry, give the even grid of the domain itself.
 */
export function scaledGrid(lo: number, hi: number, count: number, name?: string): number[] {
  const X = scale(name);
  const warped = warpsDomain(lo, hi, name);
  const [tlo, thi] = warped ? [X.fwd(lo), X.fwd(hi)] : [lo, hi];
  return Array.from({ length: count }, (_, i) => {
    if (!warped) return lo + ((hi - lo) * i) / (count - 1);
    return i === 0 ? lo : i === count - 1 ? hi : X.inv(tlo + ((thi - tlo) * i) / (count - 1));
  });
}

/**
 * Sample `f` over `[lo, hi]` the way Wolfram's `Plot` does: a uniform pass, then
 * recursive refinement wherever the curve bends (or crosses in/out of the
 * finite domain), so smooth stretches stay cheap and sharp features get extra
 * points. `f` is the only side of this that touches compute-engine; the routine
 * itself is pure and unit-tested. Returns points in ascending x.
 */
export function adaptiveSample(
  f: (x: number) => number,
  lo: number,
  hi: number,
  opts: AdaptiveOptions = {},
): PlotPoint[] {
  const init = Math.max(2, opts.init ?? 41);
  const maxDepth = Math.min(MAX_RECURSION, Math.max(0, opts.maxDepth ?? DEFAULT_RECURSION));
  const tol = opts.tol ?? 0.004;
  const maxPoints = opts.maxPoints ?? 4000;

  const X = scale(opts.xScale);
  const Y = scale(opts.yScale);
  const x0 = scaledGrid(lo, hi, init, opts.xScale);
  // Halving runs in the scaled coordinate; a domain the scale cannot carry is halved as it is.
  const warped = warpsDomain(lo, hi, opts.xScale);

  const ys = new Map<number, number>();
  const at = (x: number): number => {
    let y = ys.get(x);
    if (y === undefined) {
      y = f(x);
      ys.set(x, y);
    }
    return y;
  };
  for (const x of x0) at(x);

  // The bend is read in the scaled heights: a value the scale cannot carry (`Log` of 0) is a gap.
  const sy = (y: number): number => Y.fwd(y);
  const finite = [...ys.values()].map(sy).filter(Number.isFinite);
  const [yLo, yHi] = minMax(finite);
  const span = finite.length > 0 ? yHi - yLo || Math.abs(finite[0]) || 1 : 1;

  const shouldSplit = (a: number, m: number, b: number): boolean => {
    const [ta, tm, tb] = [sy(a), sy(m), sy(b)];
    const fa = Number.isFinite(ta);
    const fm = Number.isFinite(tm);
    const fb = Number.isFinite(tb);
    // A finiteness transition (a pole/edge) is worth localizing.
    if (fa !== fm || fm !== fb) return true;
    if (!fm) return false;
    // How far the midpoint sits off the straight chord, relative to the span.
    return Math.abs(tm - (ta + tb) / 2) > tol * span;
  };

  const rec = (xa: number, xb: number, ya: number, yb: number, depth: number): void => {
    if (depth >= maxDepth || ys.size >= maxPoints) return;
    const xm = warped ? X.inv((X.fwd(xa) + X.fwd(xb)) / 2) : (xa + xb) / 2;
    if (!(xm > xa && xm < xb)) return; // floating-point floor
    const ym = at(xm);
    if (shouldSplit(ya, ym, yb)) {
      rec(xa, xm, ya, ym, depth + 1);
      rec(xm, xb, ym, yb, depth + 1);
    }
  };
  for (let i = 0; i < x0.length - 1; i++) rec(x0[i], x0[i + 1], at(x0[i]), at(x0[i + 1]), 0);

  return [...ys.entries()].toSorted((p, q) => p[0] - q[0]).map(([x, y]) => ({ x, y }));
}

/**
 * Adaptive parametric sampling: refine `f(t) = [x, y]` over `[lo, hi]` where the
 * traced curve bends in the plane (not just in y), so a Lissajous figure or a
 * tight loop gets extra points on its corners while straight runs stay cheap.
 * Points are returned in ascending `t` (curve order), never re-sorted by x.
 */
export function adaptiveParam(
  f: (t: number) => readonly [number, number],
  lo: number,
  hi: number,
  opts: AdaptiveOptions = {},
): PlotPoint[] {
  const init = Math.max(2, opts.init ?? 41);
  const maxDepth = Math.max(0, opts.maxDepth ?? 6);
  const tol = opts.tol ?? 0.004;
  const maxPoints = opts.maxPoints ?? 4000;
  const [X, Y] = [scale(opts.xScale), scale(opts.yScale)];
  // The curve bends in the plane the axes draw: a point is read through the scales, a value they cannot carry is a gap.
  const flat = (p: readonly [number, number]): readonly [number, number] => [X.fwd(p[0]), Y.fwd(p[1])];

  const pts = new Map<number, readonly [number, number]>();
  const at = (t: number): readonly [number, number] => {
    let p = pts.get(t);
    if (p === undefined) {
      p = f(t);
      pts.set(t, p);
    }
    return p;
  };
  const t0 = Array.from({ length: init }, (_, i) => lo + ((hi - lo) * i) / (init - 1));
  for (const t of t0) at(t);

  // Scale the deviation test by the curve's bounding-box diagonal.
  const finite = [...pts.values()].map(flat).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const xs = finite.map((p) => p[0]);
  const ys = finite.map((p) => p[1]);
  const [xLo, xHi] = minMax(xs);
  const [yLo, yHi] = minMax(ys);
  const diag = Math.hypot(xHi - xLo, yHi - yLo) || 1;

  const ok = (p: readonly [number, number]): boolean => Number.isFinite(p[0]) && Number.isFinite(p[1]);
  const shouldSplit = (
    a: readonly [number, number],
    m: readonly [number, number],
    b: readonly [number, number],
  ): boolean => {
    [a, m, b] = [flat(a), flat(m), flat(b)];
    if (ok(a) !== ok(m) || ok(m) !== ok(b)) return true;
    if (!ok(m)) return false;
    // Distance of the midpoint from the chord's midpoint, relative to the box.
    return Math.hypot(m[0] - (a[0] + b[0]) / 2, m[1] - (a[1] + b[1]) / 2) > tol * diag;
  };
  const rec = (ta: number, tb: number, depth: number): void => {
    if (depth >= maxDepth || pts.size >= maxPoints) return;
    const tm = (ta + tb) / 2;
    if (tm === ta || tm === tb) return;
    if (shouldSplit(at(ta), at(tm), at(tb))) {
      rec(ta, tm, depth + 1);
      rec(tm, tb, depth + 1);
    }
  };
  for (let i = 0; i < t0.length - 1; i++) rec(t0[i], t0[i + 1], 0);

  return [...pts.entries()].toSorted((p, q) => p[0] - q[0]).map(([, [x, y]]) => ({ x, y }));
}

/** A compiled curve as `plotSeries` reads it: its label, or the point it is. */
export interface SeriesItem {
  readonly label: string;
  readonly point?: readonly [number, number];
  readonly callout?: PlotSeries["callout"];
}

export interface SeriesOptions {
  readonly domain: readonly [number, number];
  readonly samples: number;
  /** `points` draws dots; anything else, lines (data points default to dots). */
  readonly mode?: string;
  readonly adaptive?: boolean;
  /** Read a pair of items as `(x(t), y(t))`. */
  readonly parametric?: boolean;
  /** Where a curve of x is cut (`Exclusions`); `Automatic`, the jumps the samples show, when left out. */
  readonly exclusions?: Exclusions;
  /** Item `k`'s clause selector (a `Piecewise`'s active clause as a function of x), where it has one; `Automatic` also cuts where it jumps. */
  readonly pieces?: (k: number) => ((x: number) => number) | undefined;
  /** Times a step may be halved where the curve bends (`MaxRecursion`); `DEFAULT_RECURSION` when left out. */
  readonly maxRecursion?: number;
  /** The axes' `ScalingFunctions`: samples are even, and bends measured, in the scaled plane; linear when left out. */
  readonly xScale?: string;
  readonly yScale?: string;
}

/** The scales of `options` as the samplers read them. */
const scalesOf = ({ xScale, yScale }: SeriesOptions): { xScale?: string; yScale?: string } => ({
  ...(xScale !== undefined && { xScale }),
  ...(yScale !== undefined && { yScale }),
});

/**
 * A curve of x over `[lo, hi]`: `count` samples, refined where it bends unless `refine` is off, and cut
 * where `exclusions` says (lines only; dots are left as they are).
 */
function sampleCurve(
  f: (x: number) => number,
  [lo, hi]: readonly [number, number],
  count: number,
  options: SeriesOptions,
  refine: boolean,
  line: boolean,
  piece?: (x: number) => number,
): PlotPoint[] {
  const sampled = refine
    ? adaptiveSample(f, lo, hi, {
        init: count,
        ...(options.maxRecursion !== undefined && { maxDepth: options.maxRecursion }),
        ...scalesOf(options),
      })
    : scaledGrid(lo, hi, count, options.xScale).map((x) => ({ x, y: f(x) }));
  return line ? excluded(f, sampled, options.exclusions, piece) : sampled;
}

/** What a parametric plot says of a body that is not `(x(t), y(t))`: it draws nothing and names why. */
const notPair = (count: number): string =>
  `A parametric curve is (x(t), y(t)); this has ${count} component${count === 1 ? "" : "s"}, so nothing is drawn.`;

/** What a curve says when it has samples and none is a point: it would draw an empty frame. */
const NO_REAL_VALUE = "This has no real value at any sample, so nothing is drawn for it.";

/** `name`'s note that it sampled but never to a point; without a name, the sentence alone. */
export const noRealValueNote = (name?: string): string => (name ? `${name}: ${NO_REAL_VALUE}` : NO_REAL_VALUE);

/** Whether `samples` has some and none is a point (an undeclared head, a domain outside its definition). */
export const sampledNoPoint = <T>(samples: readonly T[], isPoint: (sample: T) => boolean): boolean =>
  samples.length > 0 && !samples.some(isPoint);

/** `series` with a note on each that sampled but never to a point. */
const notingEmpty = (series: PlotSeries[]): PlotSeries[] =>
  series.map((s) =>
    s.notes === undefined && sampledNoPoint(s.points, (p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      ? { ...s, notes: [noRealValueNote(s.name)] }
      : s,
  );

/**
 * The series `<Plot>` draws: `items` sampled over the domain by `at(k)`, item `k` as a
 * function of the plot variable. A pair of items is a parametric curve when asked; items that
 * are all points are data; otherwise each item is a curve, sampled adaptively unless not.
 */
function seriesOver(
  items: readonly SeriesItem[],
  at: (k: number) => (t: number) => number,
  options: SeriesOptions,
): PlotSeries[] {
  const [lo, hi] = options.domain;
  const count = Math.max(2, Math.min(1000, options.samples));
  const ts = Array.from({ length: count }, (_, i) => lo + ((hi - lo) * i) / (count - 1));
  const style = options.mode === "points" ? "points" : "line";
  const useAdaptive = options.adaptive !== false && style === "line";
  if (options.parametric === true && items.length !== 2) return [{ points: [], notes: [notPair(items.length)] }];
  if (options.parametric === true) {
    // (x(t), y(t)) traced over the domain in t; refined by planar bend.
    const fxn = at(0);
    const fyn = at(1);
    const trace = (t: number): [number, number] => [fxn(t), fyn(t)];
    const points = useAdaptive
      ? adaptiveParam(trace, lo, hi, { init: count, ...scalesOf(options) })
      : ts.map((t) => {
          const [x, y] = trace(t);
          return { x, y };
        });
    return [{ points, style }];
  }
  if (items.length > 0 && items.every((item) => item.point !== undefined)) {
    // A list of numeric pairs: data points, drawn as dots unless told otherwise.
    const points = items.map((item) => ({ x: item.point![0], y: item.point![1] }));
    return [{ points, style: options.mode === "line" ? "line" : "points" }];
  }
  return items.map((item, k) => {
    const en = at(k);
    return {
      points: sampleCurve(en, [lo, hi], count, options, useAdaptive, style === "line", options.pieces?.(k)),
      style,
      label: items.length > 1 ? item.label : undefined,
      name: item.label,
      ...(item.callout && { callout: item.callout }),
    };
  });
}

// ── Sampling a view ──────────────────────────────────────────────────────────────────────

/** The part of the plane a zoomed plot shows; `y` is absent where the plot fits it to the samples. */
export interface PlotWindow {
  readonly x: readonly [number, number];
  readonly y?: readonly [number, number];
}

/** Most samples one pass takes (as `plotSeries`' own cap). */
const MAX_SAMPLES = 1000;
/** A curve's coarse pass, when finding where it crosses a window. */
const COARSE_SAMPLES = 400;
/** Pixels between samples along a curve in view. */
const PIXELS_PER_SAMPLE = 2;
/** How far past the window (as a fraction of it) a run of samples reaches, so a pan has no gap at its edge. */
const REACH = 0.05;

const clampCount = (n: number): number => Math.max(2, Math.min(MAX_SAMPLES, Math.round(n)));

/** A gap between runs of samples; `plotBox` breaks the curve there. */
const GAP: PlotPoint = { x: Number.NaN, y: Number.NaN };

/** A stretch of a curve's parameter, and the length of curve (in the plane) it covers. */
export interface CurveRun {
  readonly lo: number;
  readonly hi: number;
  readonly length: number;
}

/**
 * The runs of `[lo, hi]` where the curve `trace` passes through `window`, found from a coarse
 * pass of `count` samples.
 */
export function runsThrough(
  trace: (t: number) => readonly [number, number],
  lo: number,
  hi: number,
  count: number,
  window: Required<PlotWindow>,
): CurveRun[] {
  const [wx, wy] = [window.x, window.y];
  const [px, py] = [(wx[1] - wx[0]) * REACH, (wy[1] - wy[0]) * REACH];
  const inside = (a: readonly [number, number], b: readonly [number, number]): boolean =>
    [a[0], a[1], b[0], b[1]].every(Number.isFinite) &&
    Math.max(a[0], b[0]) >= wx[0] - px &&
    Math.min(a[0], b[0]) <= wx[1] + px &&
    Math.max(a[1], b[1]) >= wy[0] - py &&
    Math.min(a[1], b[1]) <= wy[1] + py;
  const ts = Array.from({ length: count }, (_, i) => lo + ((hi - lo) * i) / (count - 1));
  const ps = ts.map((t) => trace(t));
  const runs: CurveRun[] = [];
  let run: { lo: number; hi: number; length: number } | undefined;
  for (let i = 0; i < count - 1; i++) {
    if (inside(ps[i]!, ps[i + 1]!)) {
      run ??= { lo: ts[i]!, hi: ts[i]!, length: 0 };
      run.hi = ts[i + 1]!;
      run.length += Math.hypot(ps[i + 1]![0] - ps[i]![0], ps[i + 1]![1] - ps[i]![1]);
    } else if (run) {
      runs.push(run);
      run = undefined;
    }
  }
  if (run) runs.push(run);
  return runs;
}

/** Samples along a run for a window `pixels` wide: one every couple of pixels of curve in view. */
export const samplesFor = (run: CurveRun, window: PlotWindow, pixels: number): number =>
  clampCount((run.length / (window.x[1] - window.x[0])) * (pixels / PIXELS_PER_SAMPLE));

/** The coarse pass a window's runs are found from. */
export const coarseSamples = (samples: number): number => clampCount(Math.max(COARSE_SAMPLES, samples));

/** Most samples a window's runs take together in one pass, however many runs there are. */
export const MAX_WINDOW_SAMPLES = 4000;

/** `counts` (one per run) scaled down together so they sum to at most `MAX_WINDOW_SAMPLES`. */
export function budgeted(counts: readonly number[]): number[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total <= MAX_WINDOW_SAMPLES) return [...counts];
  return counts.map((n) => Math.max(2, Math.floor((n * MAX_WINDOW_SAMPLES) / total)));
}

/**
 * `plotSeries` over a window of the plane, at the density of `pixels` across it. A curve of `x`
 * is sampled over the window's x-range alone, `pixels` points wide; a parametric curve over the
 * runs of `t` that pass through the window. No window is `plotSeries` itself.
 */
function seriesIn(
  items: readonly SeriesItem[],
  at: (k: number) => (t: number) => number,
  options: SeriesOptions,
  window?: PlotWindow,
  pixels = 340,
): PlotSeries[] {
  if (
    window === undefined ||
    (options.parametric === true && items.length !== 2) ||
    (items.length > 0 && items.every((item) => item.point !== undefined))
  )
    return seriesOver(items, at, options);
  const [lo, hi] = options.domain;
  const style = options.mode === "points" ? "points" : "line";
  const refine = options.adaptive !== false && style === "line";
  if (options.parametric === true && items.length === 2) {
    if (window.y === undefined) return seriesOver(items, at, options);
    const [fxn, fyn] = [at(0), at(1)];
    const trace = (t: number): [number, number] => [fxn(t), fyn(t)];
    const runs = runsThrough(trace, lo, hi, coarseSamples(options.samples), window as Required<PlotWindow>);
    const inits = budgeted(runs.map((run) => samplesFor(run, window, pixels)));
    const points = runs
      .flatMap((run, i) => {
        const init = inits[i]!;
        const sampled = refine
          ? adaptiveParam(trace, run.lo, run.hi, { init, maxPoints: init * 2, ...scalesOf(options) })
          : Array.from({ length: init }, (_, i) => {
              const [x, y] = trace(run.lo + ((run.hi - run.lo) * i) / (init - 1));
              return { x, y };
            });
        return [GAP, ...sampled];
      })
      .slice(1);
    return [{ points, style }];
  }
  // A curve of x exists over its domain only.
  const [a, b] = [Math.max(lo, window.x[0]), Math.min(hi, window.x[1])];
  const count = clampCount(pixels);
  return items.map((item, k) => {
    const en = at(k);
    const sampled = !(a < b)
      ? []
      : sampleCurve(en, [a, b], count, options, refine, style === "line", options.pieces?.(k));
    return {
      points: sampled,
      style,
      label: items.length > 1 ? item.label : undefined,
      name: item.label,
      ...(item.callout && { callout: item.callout }),
    };
  });
}

/** The series `<Plot>` draws (`seriesOver`), each that sampled to no point saying so. */
export const plotSeries = (...args: Parameters<typeof seriesOver>): PlotSeries[] => notingEmpty(seriesOver(...args));

/** `plotSeries` over a window (`seriesIn`). */
export const plotSeriesIn = (...args: Parameters<typeof seriesIn>): PlotSeries[] => notingEmpty(seriesIn(...args));

/** `iv` moved by `by`, kept within `whole`. */
export function slideInterval(
  iv: readonly [number, number],
  whole: readonly [number, number],
  by: number,
): [number, number] {
  const width = iv[1] - iv[0];
  const lo = Math.min(whole[1] - width, Math.max(whole[0], iv[0] + by));
  return [lo, lo + width];
}
