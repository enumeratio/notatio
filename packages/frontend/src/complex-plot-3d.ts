import type { Box } from "@notatio/boxes";
import type { Complex, ComplexFunction, ComplexMargin } from "./complex-eval.ts";
import { type Graphics3dOptions, surfaceBox } from "./graphics-3d-box.ts";
import {
  type Graphics3dSettings,
  graphics3dOptionsOf,
  MAX_SURFACE_SAMPLES,
  thinGrid,
  thinIndices,
} from "./graphics-3d-lowering.ts";
import { DEFAULT_PHASE_GRADIENT, type Gradient, sampleGradient } from "./palettes.ts";
import { gradientOf } from "./plot-color.ts";
import { minMax } from "./extent.ts";
import type { ColorAt } from "./point-function.ts";

// Wolfram's `ComplexPlot3D`: |f(z)| as a surface over the complex plane, each face
// colored by arg f(z) -- the same hue wheel `notatio-complex-plot` paints, lifted into
// the third dimension. The portrait runs on the GPU one pixel at a time; a surface is a
// few thousand samples, cheap enough to take on the CPU: this samples a complex function
// (`complex-eval.ts`'s, or the GPU's grid) into a height grid and a hue grid, and lowers
// them to a `Graphics3DBox`. Pure: no DOM, no engine.

// --- sampling -------------------------------------------------------------------------

/** The plane to sample: `[re0, re1, im0, im1]`. */
export type ComplexDomain = readonly [number, number, number, number];

export interface ComplexSurfaceOptions {
  /** Real and imaginary extents (default `[-2, 2, -2, 2]`). */
  domain?: ComplexDomain;
  /** Samples per side, clamped to 2..400 (default 40); the CPU sampler stops at `MAX_SURFACE_SAMPLES`. */
  samples?: number;
  /**
   * Height ceiling. |f| is unbounded near a pole, and one spike would flatten the rest
   * of the surface to the floor; Wolfram clips the same way (default 4).
   */
  maxHeight?: number;
}

export interface ComplexSurface {
  /** `heights[j][i]` is min(|f(z)|, maxHeight) at the (i-th re, j-th im) sample. */
  readonly heights: number[][];
  /** `hues[j][i]` is arg f(z) / 2π, in [0, 1) -- NaN where f is not finite. */
  readonly hues: number[][];
  /** `res[j][i]` and `ims[j][i]` are f(z) itself, which `ColorFunction` reads. */
  readonly res: number[][];
  readonly ims: number[][];
  readonly xs: number[];
  readonly ys: number[];
}

/** `[re0, re1, im0, im1]` from a `re0,re1,im0,im1` attribute, or undefined. */
export function parseComplexDomain(raw: string | undefined): ComplexDomain | undefined {
  const parts = (raw ?? "").split(",").map((s) => Number(s.trim()));
  if (parts.length !== 4 || !parts.every(Number.isFinite)) return undefined;
  const [a, b, c, d] = parts;
  return a < b && c < d ? [a, b, c, d] : undefined;
}

/** The argument of a value as a position on the hue wheel: 0 at arg 0, ½ at arg π. */
export const hueOf = (z: Complex): number => {
  if (!Number.isFinite(z[0]) || !Number.isFinite(z[1])) return Number.NaN;
  const t = Math.atan2(z[1], z[0]) / (2 * Math.PI);
  return t < 0 ? t + 1 : t;
};

/** The sample coordinates of a domain, `samples` per side. */
export function complexGrid(opts: ComplexSurfaceOptions = {}): { xs: number[]; ys: number[] } {
  const [re0, re1, im0, im1] = opts.domain ?? [-2, 2, -2, 2];
  const n = Math.max(2, Math.min(400, Math.round(opts.samples ?? 40)));
  return {
    xs: Array.from({ length: n }, (_, i) => re0 + ((re1 - re0) * i) / (n - 1)),
    ys: Array.from({ length: n }, (_, j) => im0 + ((im1 - im0) * j) / (n - 1)),
  };
}

/**
 * Heights and hues from sampled values, row-major: `values[j * nx + i]` is `[re, im]`
 * at `(xs[i], ys[j])` -- as a flat `Float32Array` of pairs off the GPU, or a list.
 */
export function complexSurfaceOf(
  values: Float32Array | readonly Complex[],
  xs: readonly number[],
  ys: readonly number[],
  maxHeight?: number,
): ComplexSurface {
  const cap = maxHeight !== undefined && maxHeight > 0 ? maxHeight : 4;
  const nx = xs.length;
  const heights: number[][] = [];
  const hues: number[][] = [];
  const res: number[][] = [];
  const ims: number[][] = [];
  for (let j = 0; j < ys.length; j++) {
    const hRow: number[] = [];
    const cRow: number[] = [];
    const reRow: number[] = [];
    const imRow: number[] = [];
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const w: Complex = values instanceof Float32Array ? [values[k * 2], values[k * 2 + 1]] : values[k];
      const r = Math.hypot(w[0], w[1]);
      // A pole is a real feature: keep the height, clipped, so the surface rises to the
      // ceiling around it rather than tearing a hole.
      hRow.push(Number.isNaN(r) ? Number.NaN : Math.min(r, cap));
      cRow.push(hueOf(w));
      reRow.push(w[0]);
      imRow.push(w[1]);
    }
    heights.push(hRow);
    hues.push(cRow);
    res.push(reRow);
    ims.push(imRow);
  }
  return { heights, hues, res, ims, xs: [...xs], ys: [...ys] };
}

/** `surface` thinned to at most `cap` samples a side, from the samples it holds: the painter's grid for a finer one off the GPU. */
export function thinSurface(surface: ComplexSurface, cap: number = MAX_SURFACE_SAMPLES): ComplexSurface {
  const [rows, cols] = [thinIndices(surface.ys.length, cap), thinIndices(surface.xs.length, cap)];
  return {
    heights: thinGrid(surface.heights, rows, cols),
    hues: thinGrid(surface.hues, rows, cols),
    res: thinGrid(surface.res, rows, cols),
    ims: thinGrid(surface.ims, rows, cols),
    xs: cols.map((i) => surface.xs[i]!),
    ys: rows.map((j) => surface.ys[j]!),
  };
}

/** Sample |f| and arg f over the domain. Never throws: a sample that blows up is NaN. */
export function sampleComplexSurface(f: ComplexFunction, opts: ComplexSurfaceOptions = {}): ComplexSurface {
  const { xs, ys } = complexGrid({ ...opts, samples: Math.min(opts.samples ?? 40, MAX_SURFACE_SAMPLES) });
  const values: Complex[] = [];
  for (const y of ys) {
    for (const x of xs) {
      try {
        values.push(f([x, y]));
      } catch {
        values.push([Number.NaN, Number.NaN]);
      }
    }
  }
  return complexSurfaceOf(values, xs, ys, opts.maxHeight);
}

// --- coloring ------------------------------------------------------------------------

/** The face color for an argument in [0, 1): the same gradient the portrait paints (the
 * `phase` wheel unless told otherwise). A face with no argument (a pole hit exactly) is a
 * neutral gray -- concrete, so it paints on a canvas too. */
export const hueColor = (t: number, gradient: Gradient = gradientOf({}, DEFAULT_PHASE_GRADIENT)): string =>
  Number.isFinite(t) ? sampleGradient(gradient, t) : "hsl(0 0% 55%)";

/**
 * The hue of a face from its four corners. Arg jumps by 2π across the negative real
 * axis, so a plain mean of the corners' hues would paint every cell straddling the cut
 * with the color opposite to both sides; averaging the unit vectors instead lands
 * between them, whichever way round they came.
 */
export function faceHue(corners: readonly number[]): number {
  let cx = 0;
  let cy = 0;
  let count = 0;
  for (const t of corners) {
    if (!Number.isFinite(t)) continue;
    cx += Math.cos(2 * Math.PI * t);
    cy += Math.sin(2 * Math.PI * t);
    count++;
  }
  if (count === 0) return Number.NaN;
  const t = Math.atan2(cy, cx) / (2 * Math.PI);
  return t < 0 ? t + 1 : t;
}

/** What a `ComplexPlot3D`'s settings say about how its box is drawn: the view, the chrome and the gradient, those it names. */
export const complexSurfaceOptionsOf = (settings: Graphics3dSettings): Graphics3dOptions =>
  Object.fromEntries(Object.entries(graphics3dOptionsOf(settings)).filter(([, value]) => value !== undefined));

/** The arguments of a `ComplexPlot3D`'s `ColorFunction`, in Wolfram's order: `z` and `f(z)` each as Re, Im, Abs and Arg. */
const polar = (re: number, im: number): number[] => [re, im, Math.hypot(re, im), Math.atan2(im, re)];

/**
 * A `ColorFunction` as the colors of a surface's faces, each at the mean of its corners' `z` and `f(z)`. Its arguments
 * are scaled to 0..1 over the figure, as they are in Wolfram: each of `z`'s over the rectangle and each of `f(z)`'s over the
 * samples, the arguments over the turn. A face with no value for `f` is left to the arg's hue.
 */
export function complexFaceColors(
  colorFunction: ColorAt,
  surface: ComplexSurface,
  gradient: Gradient,
): (i: number, j: number) => string | undefined {
  const { xs, ys, res, ims } = surface;
  const [x0, x1, y0, y1] = [xs[0]!, xs[xs.length - 1]!, ys[0]!, ys[ys.length - 1]!];
  // |z| is least at the rectangle's point nearest the origin and greatest at its farthest corner.
  const reach = (lo: number, hi: number): number => (lo <= 0 && hi >= 0 ? 0 : Math.min(Math.abs(lo), Math.abs(hi)));
  const sizes = res.flatMap((row, j) => row.map((re, i) => Math.hypot(re, ims[j]![i]!))).filter(Number.isFinite);
  const spans: readonly (readonly [number, number])[] = [
    [x0, x1],
    [y0, y1],
    [
      Math.hypot(reach(x0, x1), reach(y0, y1)),
      Math.hypot(Math.max(Math.abs(x0), Math.abs(x1)), Math.max(Math.abs(y0), Math.abs(y1))),
    ],
    [-Math.PI, Math.PI],
    extentOf(res.flat()),
    extentOf(ims.flat()),
    extentOf(sizes),
    [-Math.PI, Math.PI],
  ];
  const unit = (v: number, [lo, hi]: readonly [number, number]): number => (hi > lo ? (v - lo) / (hi - lo) : 0.5);
  return (i, j) => {
    const corners = [
      [i, j],
      [i + 1, j],
      [i + 1, j + 1],
      [i, j + 1],
    ] as const;
    const mean = (at: (a: number, b: number) => number): number => corners.reduce((n, [a, b]) => n + at(a, b), 0) / 4;
    const [re, im] = [mean((a, b) => res[b]![a]!), mean((a, b) => ims[b]![a]!)];
    if (!Number.isFinite(re) || !Number.isFinite(im)) return undefined;
    const raw = [
      ...polar(
        mean((a) => xs[a]!),
        mean((_, b) => ys[b]!),
      ),
      ...polar(re, im),
    ];
    const chosen = colorFunction(
      raw.map((v, k) => unit(v, spans[k]!)),
      raw,
    );
    if (typeof chosen === "string") return chosen;
    return chosen !== undefined && Number.isFinite(chosen)
      ? sampleGradient(gradient, Math.max(0, Math.min(1, chosen)))
      : undefined;
  };
}

const MARGIN_LIMIT = 1e300;
/** A margin an edge can be cut along: an infinite one (a pole's `Abs(f)`) has no place between its ends. */
const bounded = (margin: number): number => Math.max(-MARGIN_LIMIT, Math.min(MARGIN_LIMIT, margin));

/** The finite extent of `values`, `[0, 1]` for none. */
function extentOf(values: readonly number[]): readonly [number, number] {
  const finite = values.filter(Number.isFinite);
  return finite.length === 0 ? [0, 1] : minMax(finite);
}

/**
 * The surface as a `Graphics3DBox`: the heights of a lone surface, each face colored by the circular mean
 * of its corners' hues, or by `colorFunction`. The grid is sampled on the CPU here, and on the web by `<graphics-3d-box>`,
 * on the GPU where it can. `region` is a `RegionFunction`'s margin of a node's `z` and `f(z)`: the faces are kept
 * where it is not negative, and cut where it crosses zero.
 */
export function complexSurfaceBox(
  surface: ComplexSurface,
  opts: Graphics3dOptions = {},
  colorFunction?: ColorAt,
  region?: ComplexMargin,
): Box {
  const { heights, hues, xs, ys, res, ims } = surface;
  const gradient = gradientOf(opts, DEFAULT_PHASE_GRADIENT);
  const unit = (t: number): [number, number] =>
    Number.isFinite(t) ? [Math.cos(2 * Math.PI * t), Math.sin(2 * Math.PI * t)] : [0, 0];
  const chosen = colorFunction && complexFaceColors(colorFunction, surface, gradient);
  // |f| >= 0, and Wolfram's z range starts at 0, so `Filling -> Bottom` walls down to the zero plane.
  const floored = opts.filling !== undefined && opts.plotRange?.z === undefined;
  const top = Math.max(0, ...heights.flat().filter(Number.isFinite));
  return surfaceBox([heights], xs, ys, {
    ...opts,
    ...(floored && { plotRange: { ...opts.plotRange, z: [0, top > 0 ? top : 1] as const } }),
    elevation: opts.elevation ?? 25,
    ...(region && {
      regionMargin: (i: number, j: number) => bounded(region([xs[i]!, ys[j]!], [res[j]![i]!, ims[j]![i]!])),
    }),
    faceColor: (i, j) => {
      const picked = chosen?.(i, j);
      if (picked !== undefined) return picked;
      const corners = [hues[j]![i]!, hues[j]![i + 1]!, hues[j + 1]![i + 1]!, hues[j + 1]![i]!].map(unit);
      const x = corners.reduce((n, c) => n + c[0], 0);
      const y = corners.reduce((n, c) => n + c[1], 0);
      if (x === 0 && y === 0) return hueColor(Number.NaN, gradient);
      const t = Math.atan2(y, x) / (2 * Math.PI);
      return hueColor(t < 0 ? t + 1 : t, gradient);
    },
  });
}
