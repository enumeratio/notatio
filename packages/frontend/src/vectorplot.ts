// A vector field as a `GraphicsBox` (the wiki's Archive-Box-Primitives-Design, §6 slice 4): a field
// function in, arrows (`ArrowBox`) or streamlines (`LineBox` with an `ArrowBox` head) in data
// coordinates out, with the frame as options. Mirrors contour.ts's shape -- the element layer does
// the compute-engine work and hands this module a plain `(x, y) => [u, v]`. Both modes are pure and
// deterministic (fixed sample grid, fixed-step RK4, no randomness), so SSR and the browser draw the
// same picture. `renderPlot` draws the box.

import { arrow, type Box, graphics, line, type OptionValue, style, tag } from "@notatio/boxes";
import { fieldChrome, fieldImageSize, plotArea } from "./plot-box.ts";
import { categoryColors, COLOR_SCALE, type ColorOptions, gradientBar, plotPalette, rampColor } from "./plot-color.ts";
import { minMax } from "./extent.ts";
import type { ColorAt } from "./point-function.ts";

/** A planar vector field, in data coordinates. Returning a non-finite
 * component marks the point as a singularity (arrow/streamline stops there). */
export type Field2d = (x: number, y: number) => readonly [number, number];

export interface VectorSample {
  x: number;
  y: number;
  u: number;
  v: number;
  /** Euclidean magnitude, precomputed. */
  mag: number;
}

/**
 * Sample `field` at the centres of an `nx` × `ny` grid of cells covering
 * `[x0, x1] × [y0, y1]`. Cell centres (rather than the corners `Plot3D` uses)
 * keep every arrow fully inside the frame. Non-finite samples are dropped.
 */
export function sampleField(
  field: Field2d,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  nx: number,
  ny: number,
): VectorSample[] {
  const out: VectorSample[] = [];
  if (nx < 1 || ny < 1) return out;
  const dx = (x1 - x0) / nx;
  const dy = (y1 - y0) / ny;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = x0 + dx * (i + 0.5);
      const y = y0 + dy * (j + 0.5);
      let u = Number.NaN;
      let v = Number.NaN;
      try {
        [u, v] = field(x, y);
      } catch {
        continue;
      }
      if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
      out.push({ x, y, u, v, mag: Math.hypot(u, v) });
    }
  }
  return out;
}

export interface StreamlineOptions {
  /** Arc-length step, in data units. */
  step: number;
  /** Maximum steps taken in each direction (default 60). */
  maxSteps?: number;
  /** Integrate backwards from the seed as well (default true). */
  bidirectional?: boolean;
}

interface Bounds {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/** One classical RK4 step of the *normalised* field, so `h` is arc length and
 * a fast region doesn't outrun a slow one. Returns undefined at a singularity
 * or a stagnation point (|F| = 0), which ends the streamline. */
function rk4(field: Field2d, x: number, y: number, h: number): [number, number] | undefined {
  const dir = (px: number, py: number): [number, number] | undefined => {
    let u: number;
    let v: number;
    try {
      [u, v] = field(px, py);
    } catch {
      return undefined;
    }
    const m = Math.hypot(u, v);
    if (!Number.isFinite(m) || m === 0) return undefined;
    return [u / m, v / m];
  };
  const k1 = dir(x, y);
  if (!k1) return undefined;
  const k2 = dir(x + (h / 2) * k1[0], y + (h / 2) * k1[1]);
  if (!k2) return undefined;
  const k3 = dir(x + (h / 2) * k2[0], y + (h / 2) * k2[1]);
  if (!k3) return undefined;
  const k4 = dir(x + h * k3[0], y + h * k3[1]);
  if (!k4) return undefined;
  const nx = x + (h / 6) * (k1[0] + 2 * k2[0] + 2 * k3[0] + k4[0]);
  const ny = y + (h / 6) * (k1[1] + 2 * k2[1] + 2 * k3[1] + k4[1]);
  return Number.isFinite(nx) && Number.isFinite(ny) ? [nx, ny] : undefined;
}

/**
 * Trace the streamline of `field` through `(sx, sy)` by fixed-step RK4 on the
 * normalised field, clipped to `bounds`. Deterministic: no adaptive stepping,
 * no randomness -- the same seed always yields the same polyline. Points come
 * back in flow order (upstream tail first when bidirectional).
 */
export function streamline(
  field: Field2d,
  sx: number,
  sy: number,
  bounds: Bounds,
  opts: StreamlineOptions,
): { x: number; y: number }[] {
  const maxSteps = Math.max(1, Math.round(opts.maxSteps ?? 60));
  const inside = (x: number, y: number): boolean =>
    x >= bounds.x0 && x <= bounds.x1 && y >= bounds.y0 && y <= bounds.y1;
  if (!inside(sx, sy)) return [];

  const march = (h: number): { x: number; y: number }[] => {
    const pts: { x: number; y: number }[] = [];
    let x = sx;
    let y = sy;
    for (let k = 0; k < maxSteps; k++) {
      const next = rk4(field, x, y, h);
      if (!next) break;
      [x, y] = next;
      if (!inside(x, y)) break;
      pts.push({ x, y });
    }
    return pts;
  };

  const fwd = march(opts.step);
  const back = opts.bidirectional === false ? [] : march(-opts.step);
  return [...back.toReversed(), { x: sx, y: sy }, ...fwd];
}

/** A field given as data: the field between its samples, and the rectangle the samples span. */
export interface FieldData {
  readonly field: Field2d;
  readonly x: readonly [number, number];
  readonly y: readonly [number, number];
}

const isPair = (e: unknown): e is [number, number] =>
  Array.isArray(e) && e.length === 2 && e.every((v) => typeof v === "number" && Number.isFinite(v));

/**
 * The field a `ListVectorPlot` or `ListStreamPlot` is given, as Wolfram reads its data:
 *
 * - `[[[x, y], [vx, vy]], …]`, vectors at points: between them the field is their average weighted
 *   by inverse squared distance, which is the vector itself at a point that has one;
 * - a grid `[[[vx, vy], …], …]`, rows up the page and columns across, at the whole numbers from 1:
 *   between them the field is bilinear.
 *
 * A list where every entry is a pair of pairs is the first form (a grid two columns wide is written
 * as points). Undefined for anything else, or for points that span no rectangle.
 */
export function fieldOfData(data: unknown): FieldData | undefined {
  if (!Array.isArray(data) || data.length < 2) return undefined;
  const pairs = (e: unknown): e is [number, number][] => Array.isArray(e) && e.length > 0 && e.every(isPair);
  if (!data.every(pairs)) return undefined;
  const rows = data as [number, number][][];
  if (rows.every((row) => row.length === 2)) {
    const at = rows.map(([p]) => p!);
    const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
    const [[x0, x1], [y0, y1]] = [minMax(xs), minMax(ys)];
    if (!(x1 > x0) || !(y1 > y0)) return undefined;
    const field: Field2d = (x, y) => {
      let [u, v, total] = [0, 0, 0];
      for (const [p, vec] of rows) {
        const d2 = (x - p![0]) ** 2 + (y - p![1]) ** 2;
        if (d2 === 0) return vec!;
        u += vec![0] / d2;
        v += vec![1] / d2;
        total += 1 / d2;
      }
      return [u / total, v / total];
    };
    return { field, x: [x0, x1], y: [y0, y1] };
  }
  const columns = rows[0]!.length;
  if (columns < 2 || rows.some((row) => row.length !== columns)) return undefined;
  const field: Field2d = (x, y) => {
    // Clamped to the grid, so a sample on its edge reads the edge.
    const [gx, gy] = [Math.min(Math.max(x - 1, 0), columns - 1), Math.min(Math.max(y - 1, 0), rows.length - 1)];
    const [i, j] = [Math.min(Math.floor(gx), columns - 2), Math.min(Math.floor(gy), rows.length - 2)];
    const [tx, ty] = [gx - i, gy - j];
    const mix = (k: 0 | 1): number =>
      (rows[j]![i]![k] * (1 - tx) + rows[j]![i + 1]![k] * tx) * (1 - ty) +
      (rows[j + 1]![i]![k] * (1 - tx) + rows[j + 1]![i + 1]![k] * tx) * ty;
    return [mix(0), mix(1)];
  };
  return { field, x: [1, columns], y: [1, rows.length] };
}

export interface VectorPlotOptions extends ColorOptions {
  width?: number;
  height?: number;
  /** Arrow grid (`vector`) or streamline seed grid (`stream`) resolution. */
  n?: number;
  /** `VectorPoints -> (nx, ny)`: the arrow grid, each way. */
  points?: readonly [number, number];
  /**
   * `VectorScaling`: `none` (default) draws every arrow one length, magnitude being in the color;
   * `auto` scales length with |F| up to the color cap and never under `MIN_SHARE` of full; `linear`
   * is strictly proportional to the largest |F|.
   */
  scaling?: "none" | "auto" | "linear";
  /** `VectorColorFunction -> None` (or `StreamColorFunction`): one color, in place of |F| on the gradient. */
  uncolored?: boolean;
  /**
   * A function-valued `VectorColorFunction` or `StreamColorFunction`, called with `(x, y, vx, vy, norm)`: scaled to
   * 0..1 over the plot range and the samples, or as they are. A streamline takes its seed's.
   */
  colorFunction?: ColorAt | undefined;
  /** Draw a color bar for |F| (`PlotLegends`; default false). Only a field colored by |F| has one. */
  legend?: boolean;
  /** `vector` (default) draws arrows; `stream` integrates streamlines. */
  type?: "vector" | "stream";
  /** Draw the frame with range labels (`Frame`; default true). */
  frame?: boolean;
  /** Draw the axes through the origin where there is no frame (`Axes`; default false). */
  axes?: boolean;
  /** Streamline arc-length steps per direction (default 60). */
  steps?: number;
  xLabel?: string;
  yLabel?: string;
  title?: string;
}

const ARROW_WIDTH = 1.2;
const STREAM_WIDTH = 1.1;
const STREAM_OPACITY = 0.8;
/** The shortest arrow drawn, in px: a shorter one is a smear, not a direction. */
const MIN_ARROW = 0.4;
/** An arrow's head is at most this many px (stored as a fraction of the plot width), and at most this fraction of its length. */
const HEAD_PX = 4;
const HEAD_FRACTION = 0.45;
/**
 * The share of the samples whose |F| the gradient spans: its top is this quantile, not the largest,
 * so one sample by a pole takes the top color and leaves the ramp to the rest of the field.
 */
const COLOR_CAP_QUANTILE = 0.95;
/** The shortest an arrow gets under `VectorScaling -> Automatic`, as a share of full length: a slow region still shows its direction. */
const MIN_SHARE = 0.2;

/** The |F| the gradient's top stands at: the `COLOR_CAP_QUANTILE` of the positive magnitudes, or their largest when that is zero. */
function colorCap(samples: readonly VectorSample[]): number {
  const mags = samples.map((s) => s.mag).filter((m) => m > 0);
  if (mags.length === 0) return 0;
  mags.sort((a, b) => a - b);
  return mags[Math.min(mags.length - 1, Math.floor(COLOR_CAP_QUANTILE * (mags.length - 1)))]! || mags.at(-1)!;
}

/** A mark's color, and what its look says of where the color came from. */
interface Paint {
  readonly color: string;
  readonly look: Record<string, OptionValue>;
}

const stroke = (color: string, width: number, opacity = 1): OptionValue => [[color, width, opacity, []]];

/**
 * Render `field` over `[x0, x1] × [y0, y1]` as a grid of arrows (Wolfram's `VectorPlot`) or as
 * streamlines seeded on that grid (`StreamPlot`), as a `GraphicsBox`. Arrow length and color both
 * scale with |F|; a streamline is colored by its seed's |F| and carries one mid-line head. A pure
 * function of its inputs -- same field, same box.
 */
export function vectorPlotBox(
  field: Field2d,
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  opts: VectorPlotOptions = {},
): Box {
  const colorFunction = opts.uncolored ? undefined : opts.colorFunction;
  const bar = opts.legend === true && !opts.uncolored && colorFunction === undefined;
  const [W, H] = fieldImageSize({ ...opts, titled: Boolean(opts.title), bar });
  const kind = opts.type === "stream" ? "stream" : "vector";
  const { plotW, plotH } = plotArea(W, H, Boolean(opts.title), bar);
  const options: Record<string, OptionValue> = {
    ImageSize: [W, H],
    ...fieldChrome(opts),
    ScalingFunctions: ["linear", "linear"],
    ViewKind: "fixed",
    ...((opts.xLabel || opts.yLabel) && { AxesLabel: [opts.xLabel ?? null, opts.yLabel ?? null] }),
    ...(opts.title && { PlotLabel: opts.title }),
  };
  if (!(x1 > x0) || !(y1 > y0) || plotW <= 0 || plotH <= 0) return graphics([], options);
  options["PlotRange"] = [
    [x0, x1],
    [y0, y1],
  ];
  // Data units per px, each way, so a length chosen in px lands the same on screen.
  const dx = (x1 - x0) / plotW;
  const dy = (y1 - y0) / plotH;

  const count = (v: number | undefined, fallback: number): number =>
    Math.max(2, Math.min(40, Math.round(v ?? fallback)));
  const n = count(opts.n, kind === "stream" ? 9 : 14);
  const [nx, ny] = kind === "vector" && opts.points ? [count(opts.points[0], n), count(opts.points[1], n)] : [n, n];
  // Magnitude on the gradient: its first stop at |F| = 0, its last at the cap.
  const palette = plotPalette(opts);
  const samples = sampleField(field, x0, x1, y0, y1, nx, ny);
  const maxMag = samples.reduce((m, s) => Math.max(m, s.mag), 0);
  const cap = colorCap(samples);
  const [oneColor] = categoryColors(palette, 1);
  const [uSpan, vSpan, magSpan] = (["u", "v", "mag"] as const).map((key) => minMax(samples.map((s) => s[key])));
  const unit = (value: number, [lo, hi]: readonly [number, number]): number =>
    hi > lo ? (value - lo) / (hi - lo) : 0.5;
  // A mark colored from the gradient says so, for a page to keep it in contrast.
  const onGradient = (t: number): Paint => ({ color: rampColor(palette, t), look: { [COLOR_SCALE]: true } });
  const plain: Paint = { color: oneColor!, look: {} };
  const paintOf = (s: VectorSample): Paint => {
    if (opts.uncolored) return plain;
    if (colorFunction === undefined) return onGradient(cap > 0 ? Math.min(1, s.mag / cap) : 0);
    const chosen = colorFunction(
      [unit(s.x, [x0, x1]), unit(s.y, [y0, y1]), unit(s.u, uSpan!), unit(s.v, vSpan!), unit(s.mag, magSpan!)],
      [s.x, s.y, s.u, s.v, s.mag],
    );
    if (typeof chosen === "string") return { color: chosen, look: {} };
    return chosen !== undefined && Number.isFinite(chosen) ? onGradient(Math.max(0, Math.min(1, chosen))) : plain;
  };
  if (opts.legend === true && colorFunction !== undefined)
    options["Notes"] = ["A color function has no color bar, so none is drawn."];
  // The bar runs to the cap: a stronger field is drawn in the top color.
  if (bar && cap > 0) options["BarLegend"] = gradientBar(palette, [0, cap], true);

  const marks: Box[] = [];
  if (kind === "vector") {
    // An arrow is at most ~90% of a cell, so neighbours never overlap. Its length is the same for
    // every arrow (Wolfram's default), or scaled with |F| where `VectorScaling` asks.
    const maxLen = 0.9 * Math.min(plotW / nx, plotH / ny);
    const share = (mag: number): number =>
      opts.scaling === "linear"
        ? maxMag > 0
          ? mag / maxMag
          : 0
        : opts.scaling === "auto"
          ? Math.max(MIN_SHARE, cap > 0 ? Math.min(1, mag / cap) : 0)
          : 1;
    for (const s of samples) {
      // A zero vector has no direction to show.
      if (!(s.mag > 0)) continue;
      const len = maxLen * share(s.mag);
      if (!(len > MIN_ARROW)) continue;
      // Centre the arrow on its sample point.
      const hx = ((s.u / s.mag) * len * dx) / 2;
      const hy = ((s.v / s.mag) * len * dy) / 2;
      const { color, look: scaled } = paintOf(s);
      marks.push(
        style(
          tag(
            arrow({
              Points: [
                [s.x - hx, s.y - hy],
                [s.x + hx, s.y + hy],
              ],
              Arrowheads: Math.min(HEAD_PX, len * HEAD_FRACTION) / plotW,
            }),
            "Series",
          ),
          { EdgeForm: stroke(color, ARROW_WIDTH), FaceForm: color, ...scaled },
        ),
      );
    }
  } else {
    const step = Math.min(x1 - x0, y1 - y0) / (n * 2);
    const bounds = { x0, x1, y0, y1 };
    for (const s of samples) {
      const pts = streamline(field, s.x, s.y, bounds, {
        step,
        maxSteps: Math.max(2, Math.round(opts.steps ?? 60)),
      });
      if (pts.length < 2) continue;
      const { color, look: scaled } = paintOf(s);
      const look = { EdgeForm: stroke(color, STREAM_WIDTH, STREAM_OPACITY), FaceForm: color, ...scaled };
      marks.push(style(tag(line({ Points: pts.map((p) => [p.x, p.y]) }), "Series"), look));
      // A single mid-line head shows the flow direction without clutter.
      const mid = Math.floor(pts.length / 2);
      if (mid >= 1) {
        const a = pts[mid - 1]!;
        const b = pts[mid]!;
        marks.push(
          style(
            tag(
              arrow({
                Points: [
                  [a.x, a.y],
                  [b.x, b.y],
                ],
                Arrowheads: HEAD_PX / plotW,
              }),
              "Series",
            ),
            { EdgeForm: stroke(color, STREAM_WIDTH), FaceForm: color, ...scaled },
          ),
        );
      }
    }
  }
  return graphics(marks, options);
}
