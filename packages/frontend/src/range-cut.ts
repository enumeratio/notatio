// A surface cut at its `PlotRange`: a face that leaves the box is clipped at the box's wall, not dropped
// whole, and a mesh line is cut where it crosses one. Each axis' bounds may be open (`±Infinity`).

import type { Vertex3 } from "./mesh.ts";

/** The box a figure is cut to: `[lo, hi]` for each of x, y and z. */
export type Bounds = readonly [readonly [number, number], readonly [number, number], readonly [number, number]];

/** Bounds that cut nothing. */
export const OPEN: Bounds = [
  [-Infinity, Infinity],
  [-Infinity, Infinity],
  [-Infinity, Infinity],
];

/** Whether `bounds` cut anything. */
export const cuts = (bounds: Bounds): boolean => bounds.some(([lo, hi]) => lo > -Infinity || hi < Infinity);

/** Whether `p` is inside `bounds`. */
export const inside = (p: Vertex3, bounds: Bounds): boolean =>
  bounds.every(([lo, hi], k) => p[k]! >= lo && p[k]! <= hi);

const crossing = (a: Vertex3, b: Vertex3, k: number, at: number): Vertex3 => {
  const f = (at - a[k]!) / (b[k]! - a[k]!);
  const p: [number, number, number] = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  // The clipped coordinate is exactly the wall.
  p[k] = at;
  return p;
};

/** A polygon clipped to `bounds` (Sutherland-Hodgman, a wall at a time); empty when nothing of it is inside. */
export function clipPolygon(polygon: readonly Vertex3[], bounds: Bounds): Vertex3[] {
  let ring = [...polygon];
  for (let k = 0; k < 3 && ring.length > 0; k++)
    for (const [wall, keep] of [
      [bounds[k]![0], (v: number) => v >= bounds[k]![0]],
      [bounds[k]![1], (v: number) => v <= bounds[k]![1]],
    ] as const) {
      if (!Number.isFinite(wall)) continue;
      const next: Vertex3[] = [];
      ring.forEach((p, n) => {
        const q = ring[(n + 1) % ring.length]!;
        const [pin, qin] = [keep(p[k]!), keep(q[k]!)];
        if (pin) next.push(p);
        if (pin !== qin) next.push(crossing(p, q, k, wall));
      });
      ring = next;
    }
  return ring.length >= 3 ? ring : [];
}

/**
 * The parts of `polygon` beyond each finite wall of `bounds`, flattened onto that wall (and kept within the other
 * walls): the cap `ClippingStyle` draws where a face was cut.
 */
export function capsOf(polygon: readonly Vertex3[], bounds: Bounds): Vertex3[][] {
  const caps: Vertex3[][] = [];
  for (let k = 0; k < 3; k++)
    for (const side of [0, 1] as const) {
      const wall = bounds[k]![side];
      if (!Number.isFinite(wall)) continue;
      const beyond = bounds.map((b, a) =>
        a !== k ? b : side === 1 ? [wall, Infinity] : [-Infinity, wall],
      ) as unknown as Bounds;
      const piece = clipPolygon(polygon, beyond);
      if (piece.length > 0) caps.push(piece.map((p) => p.map((v, a) => (a === k ? wall : v)) as unknown as Vertex3));
    }
  return caps;
}

/** The parts of a polyline inside `bounds`, each run cut at the wall it crosses. */
export function clipPolyline(points: readonly Vertex3[], bounds: Bounds): Vertex3[][] {
  const runs: Vertex3[][] = [];
  let run: Vertex3[] = [];
  const flush = (): void => {
    if (run.length >= 2) runs.push(run);
    run = [];
  };
  points.forEach((p, n) => {
    const pin = inside(p, bounds);
    if (n > 0) {
      const q = points[n - 1]!;
      const qin = inside(q, bounds);
      if (pin !== qin) {
        // A segment crosses a wall: find the nearest crossing along it, entering or leaving.
        const [a, b] = qin ? [q, p] : [p, q];
        let at = a;
        let best = 1;
        for (let k = 0; k < 3; k++)
          for (const wall of bounds[k]!) {
            if (!Number.isFinite(wall) || (a[k]! - wall) * (b[k]! - wall) > 0) continue;
            const f = (wall - a[k]!) / (b[k]! - a[k]!);
            if (f >= 0 && f < best) {
              best = f;
              at = crossing(a, b, k, wall);
            }
          }
        run.push(at);
      }
    }
    if (pin) run.push(p);
    else if (run.length > 0) flush();
  });
  flush();
  return runs;
}

// A surface cut at its `RegionFunction`: the function's margin is positive where the region holds
// (`field-margin.ts`), known at the nodes and taken to vary linearly along an edge, so a face is clipped
// where its margin crosses zero and a mesh line is cut there.

/** A margin that decides a node: `NaN` (no value there) is outside. */
const holds = (m: number): boolean => m >= 0;

const along = (a: Vertex3, b: Vertex3, ma: number, mb: number): Vertex3 => {
  const f = ma / (ma - mb);
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
};

/** `polygon` kept where `margins` (one per corner) is not negative (Sutherland-Hodgman); empty when nothing of it is. */
export function clipPolygonBy(polygon: readonly Vertex3[], margins: readonly number[]): Vertex3[] {
  const out: Vertex3[] = [];
  polygon.forEach((p, n) => {
    const [m, k] = [margins[n]!, (n + 1) % polygon.length];
    const [q, mq] = [polygon[k]!, margins[k]!];
    if (holds(m)) out.push(p);
    // An edge with a corner that has no value leaves where it enters the region from the other corner.
    if (holds(m) !== holds(mq)) out.push(along(p, q, Number.isNaN(m) ? -1 : m, Number.isNaN(mq) ? -1 : mq));
  });
  return out.length >= 3 ? out : [];
}

/** The parts of a polyline where `margins` (one per point) is not negative, each run cut where it crosses zero. */
export function clipPolylineBy(points: readonly Vertex3[], margins: readonly number[]): Vertex3[][] {
  const runs: Vertex3[][] = [];
  let run: Vertex3[] = [];
  const flush = (): void => {
    if (run.length >= 2) runs.push(run);
    run = [];
  };
  points.forEach((p, n) => {
    if (n > 0 && holds(margins[n]!) !== holds(margins[n - 1]!)) {
      const [ma, mb] = [margins[n - 1]!, margins[n]!];
      run.push(along(points[n - 1]!, p, Number.isNaN(ma) ? -1 : ma, Number.isNaN(mb) ? -1 : mb));
      if (!holds(mb)) flush();
    }
    if (holds(margins[n]!)) run.push(p);
  });
  flush();
  return runs;
}
