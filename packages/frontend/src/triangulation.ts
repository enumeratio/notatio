// The Delaunay triangulation of scattered points in the plane (Bowyer-Watson): the cells of a `ListPlot3D` of
// scattered triples. Every insertion scans the live triangles, so it is quadratic in the points, which the few
// thousand a surface plot holds can afford.

/** A point of the plane. */
export type Pair = readonly [number, number];

/** A triangle as indices into the points, counterclockwise. */
export type Triangle = readonly [number, number, number];

/** The super-triangle's half-width, in units of the points' span: far enough that no hull triangle's circle reaches its corners. */
const REACH = 50;
/** A point must lie this far inside a circumcircle (in squared span units) to cut it; cocircular points keep their triangles. */
const SLACK = 1e-12;

interface Cell {
  readonly corners: Triangle;
  readonly cx: number;
  readonly cy: number;
  readonly radius2: number;
}

/**
 * The Delaunay triangles of `points`, counterclockwise. Points must be finite and pairwise distinct. Fewer than
 * three points, or all on one line, give none.
 */
export function delaunay(points: readonly Pair[]): Triangle[] {
  const n = points.length;
  if (n < 3) return [];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const span = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0);
  if (!(span > 0)) return [];
  // Unit span, so the circle test's tolerance means the same for any data.
  const at: [number, number][] = points.map((p) => [(p[0] - x0) / span, (p[1] - y0) / span]);
  at.push([0.5 - REACH, 0.5 - REACH], [0.5 + REACH, 0.5 - REACH], [0.5, 0.5 + REACH]);

  const cellOf = (a: number, b: number, c: number): Cell | undefined => {
    const [[ax, ay], [bx, by], [cx, cy]] = [at[a]!, at[b]!, at[c]!];
    const area2 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (area2 === 0) return undefined;
    const [dx, dy] = [bx - ax, by - ay];
    const [ex, ey] = [cx - ax, cy - ay];
    const d = 2 * (dx * ey - dy * ex);
    const ux = (ey * (dx * dx + dy * dy) - dy * (ex * ex + ey * ey)) / d;
    const uy = (dx * (ex * ex + ey * ey) - ex * (dx * dx + dy * dy)) / d;
    return { corners: area2 > 0 ? [a, b, c] : [a, c, b], cx: ax + ux, cy: ay + uy, radius2: ux * ux + uy * uy };
  };

  let cells: Cell[] = [cellOf(n, n + 1, n + 2)!];
  for (let k = 0; k < n; k++) {
    const [px, py] = at[k]!;
    const hit: Cell[] = [];
    const rest: Cell[] = [];
    for (const cell of cells)
      ((px - cell.cx) ** 2 + (py - cell.cy) ** 2 < cell.radius2 - SLACK ? hit : rest).push(cell);
    // The cavity's rim is the edges only one of its triangles has.
    const rim = new Map<number, [number, number]>();
    for (const { corners } of hit)
      for (let e = 0; e < 3; e++) {
        const [a, b] = [corners[e]!, corners[(e + 1) % 3]!];
        const key = Math.min(a, b) * (n + 3) + Math.max(a, b);
        if (rim.has(key)) rim.delete(key);
        else rim.set(key, [a, b]);
      }
    for (const [a, b] of rim.values()) {
      const cell = cellOf(a, b, k);
      if (cell) rest.push(cell);
    }
    cells = rest;
  }
  return cells.map((c) => c.corners).filter((t) => t.every((i) => i < n));
}
