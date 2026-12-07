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
