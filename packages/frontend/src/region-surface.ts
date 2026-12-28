// The boundary of a region sampled on a box grid: the region is where its margin is positive, its boundary inside
// the box is the margin's zero level, and where the region meets the box it is closed by its faces on the walls.
// Both come from one marching-cubes pass (`isosurface.ts`) over the grid with a layer of nodes outside each wall,
// at the wall's own coordinate: the cells of that layer have no thickness, so what they cut is flat on the wall.

import { type Isosurface, isosurface, type ScalarGrid } from "./isosurface.ts";
import type { Vertex3 } from "./mesh.ts";

type Triangle = readonly [number, number, number];

const sub = (a: Vertex3, b: Vertex3): Vertex3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vertex3, b: Vertex3): Vertex3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: Vertex3): Vertex3 | undefined => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : undefined;
};

/** The cell of an ascending axis that holds `value`, and how far along it (0 to 1) the value is. */
function along(axis: readonly number[], value: number): readonly [number, number] {
  let [lo, hi] = [0, axis.length - 1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (axis[mid]! <= value) lo = mid;
    else hi = mid;
  }
  const width = axis[hi]! - axis[lo]!;
  return [lo, width > 0 ? Math.min(1, Math.max(0, (value - axis[lo]!) / width)) : 0];
}

/**
 * The surface that bounds the region where the grid's margin is positive, closed: triangles are counterclockwise
 * seen from outside the region and normals point out of it. A node where the margin is 0 is outside (a region
 * `z <= 0` over a box from `z = 0` up has no volume and no surface), as is one where it is not a number; an
 * infinite margin counts as the greatest finite one.
 *
 * A triangle flat on a wall of the box has vertices of its own, with the wall's normal, so a cap is lit flat and
 * the rim where it meets the boundary inside is a crease: those vertices repeat the positions of the boundary's.
 * The rest take the margin's gradient, as a level surface does. A grid with fewer than two nodes a side has no
 * cells and no surface.
 */
export function regionSurface(grid: ScalarGrid): Isosurface {
  const { xs, ys, zs, values } = grid;
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  if (nx < 2 || ny < 2 || nz < 2) return { vertices: [], normals: [], triangles: [] };
  let greatest = 0;
  for (let n = 0; n < values.length; n++) {
    const magnitude = Math.abs(values[n]!);
    if (Number.isFinite(magnitude) && magnitude > greatest) greatest = magnitude;
  }
  const outside = greatest > 0 ? greatest : 1;
  // The function meshed is the margin negated: it grows outward, and the mesher counts its zeros as over the level.
  const outward = (n: number): number => {
    const margin = values[n]!;
    return Number.isNaN(margin) ? outside : Math.max(-outside, Math.min(outside, -margin));
  };

  const pad = (axis: readonly number[]): number[] => [axis[0]!, ...axis, axis[axis.length - 1]!];
  const [px, py, pz] = [nx + 2, ny + 2, nz + 2];
  const padded = new Float64Array(px * py * pz).fill(outside);
  for (let k = 0; k < nz; k++)
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) padded[((k + 1) * py + j + 1) * px + i + 1] = outward((k * ny + j) * nx + i);
  const closed = isosurface({ xs: pad(xs), ys: pad(ys), zs: pad(zs), values: padded }, 0);

  const axes = [xs, ys, zs] as const;
  const walls = axes.map((axis) => [axis[0]!, axis[axis.length - 1]!] as const);
  /** The wall a triangle is flat on, as `2 * axis + side`, or -1: one whose vertices are all at that wall's coordinate. */
  const wallOf = ([a, b, c]: Triangle): number => {
    for (let axis = 0; axis < 3; axis++)
      for (let side = 0; side < 2; side++) {
        const at = walls[axis]![side]!;
        if ([a, b, c].every((v) => closed.vertices[v]![axis] === at)) return 2 * axis + side;
      }
    return -1;
  };

  // The margin's gradient at a node: a centered difference along each axis, one-sided at the walls.
  const strides = [1, nx, nx * ny] as const;
  const counts = [nx, ny, nz] as const;
  const slope = (at: readonly number[], axis: number): number => {
    const n = (at[2]! * ny + at[1]!) * nx + at[0]!;
    const [lo, hi] = [Math.max(0, at[axis]! - 1), Math.min(counts[axis] - 1, at[axis]! + 1)];
    const here = at[axis]!;
    return (
      (outward(n + (hi - here) * strides[axis]!) - outward(n + (lo - here) * strides[axis]!)) /
      (axes[axis]![hi]! - axes[axis]![lo]!)
    );
  };
  /** The gradient at a point of the box, from its cell's corners: along an edge of the grid it is between the edge's ends. */
  const gradientAt = (p: Vertex3): Vertex3 => {
    const cell = [along(xs, p[0]), along(ys, p[1]), along(zs, p[2])] as const;
    const sum = [0, 0, 0];
    for (let corner = 0; corner < 8; corner++) {
      let weight = 1;
      const at = [0, 0, 0];
      for (let axis = 0; axis < 3; axis++) {
        const step = (corner >> axis) & 1;
        weight *= step ? cell[axis]![1] : 1 - cell[axis]![1];
        at[axis] = cell[axis]![0] + step;
      }
      if (weight === 0) continue;
      for (let axis = 0; axis < 3; axis++) sum[axis]! += weight * slope(at, axis);
    }
    return sum as unknown as Vertex3;
  };

  const vertices: Vertex3[] = [];
  const normals: Vertex3[] = [];
  const triangles: [number, number, number][] = [];
  // Where the gradient gives no direction (a flat spot, a node that is not a number), a vertex takes its triangles' own.
  const faces: [number, number, number][] = closed.vertices.map(() => [0, 0, 0]);
  const flat = closed.triangles.map(wallOf);
  closed.triangles.forEach(([a, b, c], t) => {
    if (flat[t] !== -1) return;
    const normal = cross(sub(closed.vertices[b]!, closed.vertices[a]!), sub(closed.vertices[c]!, closed.vertices[a]!));
    for (const v of [a, b, c]) for (let axis = 0; axis < 3; axis++) faces[v]![axis]! += normal[axis]!;
  });
  const placed = new Map<number, number>();
  const place = (v: number, wall: number): number => {
    const key = v * 7 + wall + 1;
    const known = placed.get(key);
    if (known !== undefined) return known;
    const p = closed.vertices[v]!;
    const out = [0, 0, 0];
    if (wall !== -1) out[wall >> 1] = wall & 1 ? 1 : -1;
    normals.push(wall === -1 ? (unit(gradientAt(p)) ?? unit(faces[v]!) ?? [0, 0, 1]) : (out as unknown as Vertex3));
    const index = vertices.push(p) - 1;
    placed.set(key, index);
    return index;
  };
  closed.triangles.forEach(([a, b, c], t) => {
    const wall = flat[t]!;
    triangles.push([place(a, wall), place(b, wall), place(c, wall)]);
  });
  return { vertices, normals, triangles };
}
