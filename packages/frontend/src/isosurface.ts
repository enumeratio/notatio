// A level surface of a function sampled on a box grid, by marching tetrahedra: each cell of the grid is six
// tetrahedra around its diagonal, and a tetrahedron the level passes through gives one triangle or two. The cut
// of a cell's face is the same from both cells that share it, so the mesh has no cracks, and there is no table
// of cases to disambiguate. Pure: the same samples give the same mesh.

import type { Vertex3 } from "./mesh.ts";

/** A function's values at the nodes of a box grid: node `(i, j, k)` is `values[(k * ny + j) * nx + i]`. */
export interface ScalarGrid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly zs: readonly number[];
  readonly values: ArrayLike<number>;
}

export interface Isosurface {
  /** The points where the level crosses the grid's edges, each once. */
  readonly vertices: readonly Vertex3[];
  /** A unit normal per vertex, along the function's gradient: outward where the function grows outward. */
  readonly normals: readonly Vertex3[];
  /** Triangles as vertex indices, counterclockwise seen from the side the function grows toward. */
  readonly triangles: readonly (readonly [number, number, number])[];
}

/** `f` at every node of the grid over `xs`, `ys` and `zs`. */
export function sampleScalarGrid(
  f: (x: number, y: number, z: number) => number,
  xs: readonly number[],
  ys: readonly number[],
  zs: readonly number[],
): ScalarGrid {
  const [nx, ny] = [xs.length, ys.length];
  const values = new Float64Array(nx * ny * zs.length);
  zs.forEach((z, k) => ys.forEach((y, j) => xs.forEach((x, i) => (values[(k * ny + j) * nx + i] = f(x, y, z)))));
  return { xs, ys, zs, values };
}

/**
 * A cell's six tetrahedra, by its corners (bit 0 is the step in x, bit 1 in y, bit 2 in z): each runs from corner
 * 0 to corner 7 by one order of the three steps. A face's diagonal runs from its least corner to its greatest in
 * every cell, so neighbors agree on it.
 */
const TETRAHEDRA: readonly (readonly [number, number, number, number])[] = [
  [0, 1, 3, 7],
  [0, 1, 5, 7],
  [0, 2, 3, 7],
  [0, 2, 6, 7],
  [0, 4, 5, 7],
  [0, 4, 6, 7],
];

const sub = (a: Vertex3, b: Vertex3): Vertex3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vertex3, b: Vertex3): Vertex3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vertex3, b: Vertex3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The surface where the grid's function equals `level`. A node counts as above the level when its value is at
 * least the level; a tetrahedron with a value that is not finite is a hole. A crossing at a node itself is that
 * node's one vertex, and a triangle that closes to no area there is left out.
 */
export function isosurface(grid: ScalarGrid, level = 0): Isosurface {
  const { xs, ys, zs, values } = grid;
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  const nodes = nx * ny * nz;
  const point = (n: number): Vertex3 => [xs[n % nx]!, ys[Math.floor(n / nx) % ny]!, zs[Math.floor(n / (nx * ny))]!];

  // The gradient at a node: a centered difference along each axis, one-sided at the box's walls and beside a hole.
  const slope = (n: number, at: number, count: number, stride: number, axis: readonly number[]): number => {
    const lo = at > 0 && Number.isFinite(values[n - stride]!) ? n - stride : n;
    const hi = at < count - 1 && Number.isFinite(values[n + stride]!) ? n + stride : n;
    if (lo === hi) return 0;
    return (values[hi]! - values[lo]!) / (axis[at + (hi - n) / stride]! - axis[at + (lo - n) / stride]!);
  };
  const gradient = (n: number): Vertex3 => [
    slope(n, n % nx, nx, 1, xs),
    slope(n, Math.floor(n / nx) % ny, ny, nx, ys),
    slope(n, Math.floor(n / (nx * ny)), nz, nx * ny, zs),
  ];

  const vertices: Vertex3[] = [];
  const slopes: Vertex3[] = [];
  const index = new Map<number, number>();
  // The vertex on the edge from `above` (at or over the level) to `below` it.
  const crossing = (above: number, below: number): number => {
    const [va, vb] = [values[above]! - level, values[below]! - level];
    const key = va === 0 ? above * nodes + above : Math.min(above, below) * nodes + Math.max(above, below);
    const known = index.get(key);
    if (known !== undefined) return known;
    const t = va / (va - vb);
    const [p, q] = [point(above), point(below)];
    const [g, h] = [gradient(above), gradient(below)];
    const mix = (a: Vertex3, b: Vertex3): Vertex3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    index.set(key, vertices.length);
    slopes.push(mix(g, h));
    return vertices.push(mix(p, q)) - 1;
  };

  const triangles: [number, number, number][] = [];
  const emit = (a: number, b: number, c: number, toward: Vertex3): void => {
    if (a === b || b === c || a === c) return;
    const normal = cross(sub(vertices[b]!, vertices[a]!), sub(vertices[c]!, vertices[a]!));
    if (dot(normal, normal) === 0) return;
    triangles.push(dot(normal, toward) >= 0 ? [a, b, c] : [a, c, b]);
  };

  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let [over, under] = [0, 0];
        for (let c = 0; c < 8; c++) {
          const n = ((k + (c >> 2)) * ny + j + ((c >> 1) & 1)) * nx + i + (c & 1);
          corner[c] = n;
          if (values[n]! >= level) over++;
          else if (values[n]! < level) under++;
        }
        // Every corner on one side: the level does not pass through the cell.
        if (over === 8 || under === 8) continue;
        for (const tetrahedron of TETRAHEDRA) {
          const at = tetrahedron.map((c) => corner[c]!);
          if (!at.every((n) => Number.isFinite(values[n]!))) continue;
          const above = at.filter((n) => values[n]! >= level);
          const below = at.filter((n) => values[n]! < level);
          if (above.length === 0 || below.length === 0) continue;
          // From the middle of the nodes under the level to the middle of those over it: the way the function grows.
          const middle = (of: readonly number[]): Vertex3 => {
            const sum = of.map(point).reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]] as const);
            return [sum[0] / of.length, sum[1] / of.length, sum[2] / of.length];
          };
          const toward = sub(middle(above), middle(below));
          if (above.length === 2) {
            const [a, b] = above as [number, number];
            const [c, d] = below as [number, number];
            const ring = [crossing(a, c), crossing(a, d), crossing(b, d), crossing(b, c)] as const;
            emit(ring[0], ring[1], ring[2], toward);
            emit(ring[0], ring[2], ring[3], toward);
          } else {
            const cut =
              above.length === 1 ? below.map((n) => crossing(above[0]!, n)) : above.map((n) => crossing(n, below[0]!));
            emit(cut[0]!, cut[1]!, cut[2]!, toward);
          }
        }
      }

  // Where the gradient gives no direction (a flat spot, a hole's rim), a vertex takes its triangles' own.
  const faces: [number, number, number][] = vertices.map(() => [0, 0, 0]);
  for (const [a, b, c] of triangles) {
    const normal = cross(sub(vertices[b]!, vertices[a]!), sub(vertices[c]!, vertices[a]!));
    for (const v of [a, b, c]) for (let axis = 0; axis < 3; axis++) faces[v]![axis]! += normal[axis]!;
  }
  const unit = (v: Vertex3): Vertex3 | undefined => {
    const length = Math.hypot(v[0], v[1], v[2]);
    return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : undefined;
  };
  const normals = vertices.map((_, v): Vertex3 => unit(slopes[v]!) ?? unit(faces[v]!) ?? [0, 0, 1]);

  // A vertex only triangles of no area met is left out.
  const used = new Int32Array(vertices.length).fill(-1);
  const kept: Vertex3[] = [];
  const keptNormals: Vertex3[] = [];
  const place = (v: number): number => {
    if (used[v] === -1) {
      used[v] = kept.push(vertices[v]!) - 1;
      keptNormals.push(normals[v]!);
    }
    return used[v]!;
  };
  return {
    triangles: triangles.map(([a, b, c]) => [place(a), place(b), place(c)] as const),
    vertices: kept,
    normals: keptNormals,
  };
}
