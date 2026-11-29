// A curve in space sampled by bisection on bend: the 3-D twin of the plane's adaptive curve sampler.
// Pure: the same function and range give the same points.

import type { Vertex3 } from "./mesh.ts";

export interface SpaceCurveOptions {
  /** Samples before refining. */
  readonly points: number;
  /**
   * A segment is split where its midpoint is off the chord by more than this fraction of the chord:
   * about 0.5 degrees of bend, which a knot's tight turns need and a straight run never trips.
   */
  readonly bend?: number;
}

/** The default bend that splits a segment. */
export const SPACE_CURVE_BEND = 0.01;

/** How deep one initial segment may be split: 2^6 further points at most. */
const MAX_DEPTH = 6;

/** The refinement may add at most this many times the initial samples; past it the curve is as sampled. */
const GROWTH_CAP = 4;

const finite = (p: Vertex3): boolean => p.every(Number.isFinite);

/**
 * `at` over `[lo, hi]`: `points` even samples, then each segment whose midpoint strays from its chord
 * is split, to a depth and a total the caps bound. A point with no value stays in its place as
 * `NaN`, so a caller can break the curve there.
 */
export function sampleSpaceCurve(
  at: (t: number) => Vertex3,
  lo: number,
  hi: number,
  { points, bend = SPACE_CURVE_BEND }: SpaceCurveOptions,
): Vertex3[] {
  const count = Math.max(2, Math.floor(points));
  const ts = Array.from({ length: count }, (_, k) => lo + ((hi - lo) * k) / (count - 1));
  const ps = ts.map(at);
  const budget = { left: (GROWTH_CAP - 1) * count };
  const out: Vertex3[] = [ps[0]!];
  const refine = (t0: number, p0: Vertex3, t1: number, p1: Vertex3, depth: number): void => {
    if (depth < MAX_DEPTH && budget.left > 0 && finite(p0) && finite(p1)) {
      const tm = (t0 + t1) / 2;
      const pm = at(tm);
      if (finite(pm)) {
        const chord = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
        const off = Math.hypot(pm[0] - (p0[0] + p1[0]) / 2, pm[1] - (p0[1] + p1[1]) / 2, pm[2] - (p0[2] + p1[2]) / 2);
        if (off > bend * chord) {
          budget.left -= 1;
          refine(t0, p0, tm, pm, depth + 1);
          out.push(pm);
          refine(tm, pm, t1, p1, depth + 1);
          return;
        }
      }
    }
  };
  for (let k = 0; k + 1 < count; k++) {
    refine(ts[k]!, ps[k]!, ts[k + 1]!, ps[k + 1]!, 0);
    out.push(ps[k + 1]!);
  }
  return out;
}
