// The boundary of a region whose margin is joined from several gaps (`marginPartsOf`), with its creases kept: where
// two conditions meet, the least (or greatest) of their gaps bends, and marching cubes over that one function cuts
// the edge off inside a cell. Each gap alone is smooth, so the surface is meshed as `region-surface.ts` does, over
// the same padded grid and with the same loops, and three things are read from the gaps instead of their join:
// where a loop's point is along its edge of the grid, which gap bounds the region there, and that gap's gradient.
// A loop whose points are bounded by two gaps or more is cut about a point of its own, where their tangent planes
// meet, and the triangles on either side of a loop's edge that crosses from one gap to another are turned to run
// between the two cells' points: the crease (extended marching cubes: Kobbelt, Botsch, Schwanecke and Seidel 2001,
// with the gaps in place of a test on the normals). The triangles are those of the plain mesh with edges turned and
// loops fanned, so the surface is closed as that one is.

import { type GapTree, marginReader } from "./field-margin.ts";
import { ambiguousFaces, CELL_EDGES, CELL_FACES, cellCut, type Isosurface, type ScalarGrid } from "./isosurface.ts";
import type { Vertex3 } from "./mesh.ts";

type Triple = [number, number, number];

/** Halvings of an edge of the grid to find where the margin crosses 0 on it: to a double's precision. */
const HALVINGS = 60;
/**
 * The least part of the greatest eigenvalue of the planes' normals for a direction to place a crease's point: two
 * faces that meet at less than about 11 degrees off flat (tan² of half the angle) are one face.
 */
const CREASE_RANK = 0.01;

/** More than the points a mesh has: a pair of them is one number. */
const PAIR = 2 ** 26;

const sub = (a: Vertex3, b: Vertex3): Vertex3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vertex3, b: Vertex3): Vertex3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vertex3, b: Vertex3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v: Vertex3): Vertex3 | undefined => {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 0 && Number.isFinite(length) ? [v[0] / length, v[1] / length, v[2] / length] : undefined;
};
const same = (a: Vertex3, b: Vertex3): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

/** The eigenvalues of a symmetric matrix, greatest first, each with its unit eigenvector (cyclic Jacobi). */
function eigen(matrix: readonly Triple[]): { value: number; vector: Vertex3 }[] {
  const a = matrix.map((row) => [...row]);
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  for (let sweep = 0; sweep < 32; sweep++) {
    const off = Math.abs(a[0]![1]!) + Math.abs(a[0]![2]!) + Math.abs(a[1]![2]!);
    if (off < 1e-300 || off <= 1e-17 * (Math.abs(a[0]![0]!) + Math.abs(a[1]![1]!) + Math.abs(a[2]![2]!))) break;
    for (const [p, q] of [
      [0, 1],
      [0, 2],
      [1, 2],
    ] as const) {
      if (a[p]![q] === 0) continue;
      const theta = (a[q]![q]! - a[p]![p]!) / (2 * a[p]![q]!);
      const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.hypot(theta, 1));
      const c = 1 / Math.hypot(t, 1);
      const s = t * c;
      for (let k = 0; k < 3; k++) {
        const [kp, kq] = [a[k]![p]!, a[k]![q]!];
        a[k]![p] = c * kp - s * kq;
        a[k]![q] = s * kp + c * kq;
      }
      for (let k = 0; k < 3; k++) {
        const [pk, qk] = [a[p]![k]!, a[q]![k]!];
        a[p]![k] = c * pk - s * qk;
        a[q]![k] = s * pk + c * qk;
      }
      for (let k = 0; k < 3; k++) {
        const [kp, kq] = [v[k]![p]!, v[k]![q]!];
        v[k]![p] = c * kp - s * kq;
        v[k]![q] = s * kp + c * kq;
      }
    }
  }
  return [0, 1, 2]
    .map((k) => ({ value: a[k]![k]!, vector: [v[0]![k]!, v[1]![k]!, v[2]![k]!] as Vertex3 }))
    .toSorted((x, y) => y.value - x.value);
}

/**
 * The point nearest `middle` where the planes through `points` across `normals` meet, as nearly as they do (least
 * squares), moved only along the `rank` directions the normals span best.
 */
function planesMeet(points: readonly Vertex3[], normals: readonly Vertex3[], middle: Vertex3, rank: number): Vertex3 {
  const matrix: Triple[] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  const right: Triple = [0, 0, 0];
  normals.forEach((n, k) => {
    const offset = dot(n, sub(points[k]!, middle));
    for (let i = 0; i < 3; i++) {
      right[i]! += n[i]! * offset;
      for (let j = 0; j < 3; j++) matrix[i]![j]! += n[i]! * n[j]!;
    }
  });
  const spanned = eigen(matrix);
  const at: Triple = [...middle];
  spanned.slice(0, rank).forEach(({ value, vector }) => {
    if (!(value > CREASE_RANK * spanned[0]!.value)) return;
    const step = dot(vector, right) / value;
    for (let i = 0; i < 3; i++) at[i]! += vector[i]! * step;
  });
  return at;
}

/** The margin `tree` joins from `gaps`' values at every node of their grid. */
export function joinedMargin(gaps: readonly ScalarGrid[], tree: GapTree): ScalarGrid {
  const { xs, ys, zs } = gaps[0]!;
  const values = new Float64Array(xs.length * ys.length * zs.length);
  const margin = marginReader(tree);
  const here = new Float64Array(gaps.length);
  for (let n = 0; n < values.length; n++) {
    for (let gap = 0; gap < here.length; gap++) here[gap] = gaps[gap]!.values[n]!;
    margin.read(here);
    values[n] = margin.value;
  }
  return { xs, ys, zs, values };
}

/**
 * The surface that bounds the region where the margin `tree` joins from `gaps` is positive, closed, wound and lit
 * as `regionSurface`'s is, with the region's edges and corners where its conditions meet: a point of the surface on
 * an edge of the grid is where the gaps, each linear along the edge, put the margin's zero, so it is on a flat face
 * exactly and on a curved one as nearly as marching cubes is. Every face has vertices of its own with its gap's
 * gradient (a wall's with the wall's normal), so an edge between two faces is a crease. An edge within one gap is
 * not known here and stays cut off: a caller splits a gap that bends into its pieces first (`piecewisePartsOf`). A
 * crease's point is held to its cell, so an edge that reaches into a cell past none of its nodes, which no loop of
 * that cell cuts, is cut off at the cell's wall: an edge askew to the grid, or a corner narrower than a cell.
 *
 * The gaps share one grid and are finite at every node: a caller with a value that is not meshes `joinedMargin`
 * with `regionSurface`.
 */
export function creasedRegionSurface(gaps: readonly ScalarGrid[], tree: GapTree): Isosurface {
  const { xs, ys, zs } = gaps[0]!;
  const counts = [xs.length, ys.length, zs.length] as const;
  const [nx, ny, nz] = counts;
  if (nx < 2 || ny < 2 || nz < 2) return { vertices: [], normals: [], triangles: [] };
  const margin = joinedMargin(gaps, tree).values;
  let greatest = 0;
  for (let n = 0; n < margin.length; n++) greatest = Math.max(greatest, Math.abs(margin[n]!));
  const outside = greatest > 0 ? greatest : 1;

  // The grid with a layer of nodes outside each wall, at the wall's coordinate (`region-surface.ts`).
  const pad = (axis: readonly number[]): number[] => [axis[0]!, ...axis, axis[axis.length - 1]!];
  const axes = [pad(xs), pad(ys), pad(zs)] as const;
  const [px, py, pz] = [nx + 2, ny + 2, nz + 2];
  const strides = [1, px, px * py] as const;
  const steps = (node: number): Triple => [node % px, Math.floor(node / px) % py, Math.floor(node / (px * py))];
  /** The grid's node a padded node is, or -1 for one outside a wall. */
  const real = (node: number): number => {
    const [i, j, k] = steps(node);
    return i < 1 || i > nx || j < 1 || j > ny || k < 1 || k > nz ? -1 : ((k - 1) * ny + j - 1) * nx + i - 1;
  };
  const point = (node: number): Vertex3 => {
    const [i, j, k] = steps(node);
    return [axes[0][i]!, axes[1][j]!, axes[2][k]!];
  };
  // The margin negated, which grows outward: what `regionSurface` meshes, so the loops are its loops.
  const outward = new Float64Array(px * py * pz).fill(outside);
  for (let node = 0; node < outward.length; node++) {
    const n = real(node);
    if (n !== -1) outward[node] = -margin[n]!;
  }

  // A gap's gradient at a node: a centered difference along each axis, one-sided at the walls.
  const realStrides = [1, nx, nx * ny] as const;
  const realAxes = [xs, ys, zs] as const;
  const gradient = (gap: number, n: number): Vertex3 => {
    const at = [n % nx, Math.floor(n / nx) % ny, Math.floor(n / (nx * ny))];
    const values = gaps[gap]!.values;
    return [0, 1, 2].map((axis) => {
      const [lo, hi] = [Math.max(0, at[axis]! - 1), Math.min(counts[axis]! - 1, at[axis]! + 1)];
      return (
        (values[n + (hi - at[axis]!) * realStrides[axis]!]! - values[n + (lo - at[axis]!) * realStrides[axis]!]!) /
        (realAxes[axis]![hi]! - realAxes[axis]![lo]!)
      );
    }) as unknown as Vertex3;
  };

  // A point's face is the gap that bounds the region there, or a wall: `gaps.length + 2 * axis + side`.
  const walls = gaps.length;
  const wallNormal = (face: number): Vertex3 => {
    const out: Triple = [0, 0, 0];
    out[(face - walls) >> 1] = (face - walls) & 1 ? 1 : -1;
    return out;
  };
  const positions: Vertex3[] = [];
  const faceOf: number[] = [];
  const outOf: (Vertex3 | undefined)[] = [];
  /** The loop's points a point cut about is among; undefined for a point on an edge of the grid. */
  const around: (readonly number[] | undefined)[] = [];
  const add = (p: Vertex3, face: number, out: Vertex3 | undefined, loop?: readonly number[]): number => {
    faceOf.push(face);
    outOf.push(out);
    around.push(loop);
    return positions.push(p) - 1;
  };

  const onEdge = new Int32Array(3 * px * py * pz).fill(-1);
  const bound = marginReader(tree);
  const [inner, outer, between] = [0, 1, 2].map(() => new Float64Array(gaps.length)) as [
    Float64Array,
    Float64Array,
    Float64Array,
  ];
  /** The surface's point on the edge from padded node `from` along `axis`, whose ends the surface parts. */
  const crossing = (from: number, axis: number): number => {
    const known = onEdge[3 * from + axis]!;
    if (known !== -1) return known;
    const to = from + strides[axis]!;
    const [a, b] = [real(from), real(to)];
    if (a === -1 || b === -1) {
      // An edge of no length out of a wall: the wall's node, on the wall's face.
      const face = walls + 2 * axis + (a === -1 ? 0 : 1);
      return (onEdge[3 * from + axis] = add(point(a === -1 ? to : from), face, wallNormal(face)));
    }
    const [within, beyond] = margin[a]! > 0 ? [a, b] : [b, a];
    for (let gap = 0; gap < gaps.length; gap++) {
      const values = gaps[gap]!.values;
      inner[gap] = values[within]!;
      outer[gap] = values[beyond]!;
    }
    /** Reads the margin `t` of the way out along the edge, each gap linear on it. */
    const along = (t: number): void => {
      for (let gap = 0; gap < between.length; gap++) between[gap] = inner[gap]! + (outer[gap]! - inner[gap]!) * t;
      bound.read(between);
    };
    let [lo, hi] = [0, 1];
    for (let k = 0; k < HALVINGS; k++) {
      const mid = (lo + hi) / 2;
      if (mid === lo || mid === hi) break;
      along(mid);
      if (bound.value > 0) lo = mid;
      else hi = mid;
    }
    const [p, q] = within === a ? [point(from), point(to)] : [point(to), point(from)];
    const mix = (u: Vertex3, v: Vertex3): Vertex3 => [
      u[0] + (v[0] - u[0]) * hi,
      u[1] + (v[1] - u[1]) * hi,
      u[2] + (v[2] - u[2]) * hi,
    ];
    along(hi);
    const slope = mix(gradient(bound.gap, within), gradient(bound.gap, beyond));
    // The region is where the margin is positive: out of it is down the gap that bounds it, or up one negated.
    const out = unit([-bound.sign * slope[0], -bound.sign * slope[1], -bound.sign * slope[2]]);
    return (onEdge[3 * from + axis] = add(hi === 1 ? q : mix(p, q), bound.gap, out));
  };

  const triangles: [number, number, number, number][] = [];
  /** A triangle on `face`, unless two of its corners are one point: such a triangle closes to nothing. */
  const emit = (a: number, b: number, c: number, face: number): void => {
    const [p, q, r] = [positions[a]!, positions[b]!, positions[c]!];
    if (!same(p, q) && !same(q, r) && !same(p, r)) triangles.push([a, b, c, face]);
  };
  /** The triangles that wait on a loop's edge from one gap's face to another's, for the cell across it. */
  const waiting = new Map<number, readonly [number, number, number]>();
  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < pz - 1; k++)
    for (let j = 0; j < py - 1; j++)
      for (let i = 0; i < px - 1; i++) {
        let over = 0;
        for (let c = 0; c < 8; c++) {
          const node = ((k + (c >> 2)) * py + j + ((c >> 1) & 1)) * px + i + (c & 1);
          corner[c] = node;
          if (outward[node]! >= 0) over |= 1 << c;
        }
        if (over === 0 || over === 255) continue;
        let joined = 0;
        for (const face of ambiguousFaces(over)) {
          const [a, b, c, d] = CELL_FACES[face]!.map((at) => outward[corner[at]!]!) as [number, number, number, number];
          if ((a >= 0 ? a * c - b * d : b * d - a * c) >= 0) joined |= 1 << face;
        }
        const cut = cellCut(over, joined);
        const on = (edge: number): number => crossing(corner[CELL_EDGES[edge]!.from]!, CELL_EDGES[edge]!.axis);
        // A cell of the layer outside a wall has no thickness: what it cuts is flat on its wall.
        const at = [i, j, k];
        const layers = [0, 1, 2].filter((axis) => at[axis] === 0 || at[axis] === counts[axis]!);
        const wall = layers.length === 0 ? -1 : walls + 2 * layers[0]! + (at[layers[0]!] === 0 ? 0 : 1);
        const [least, most] = [point(corner[0]!), point(corner[7]!)];
        for (const loop of cut.loops) {
          const points = loop.edges.map(on);
          const bounding = new Set(points.map((v) => faceOf[v]!).filter((face) => face < walls));
          const middle = (): Vertex3 =>
            [0, 1, 2].map(
              (axis) => points.reduce((sum, v) => sum + positions[v]![axis]!, 0) / points.length,
            ) as unknown as Vertex3;
          if (bounding.size < 2) {
            // One face: the loop as marching cubes cuts it.
            const face = wall === -1 ? faceOf[points[0]!]! : wall;
            const middles = new Map<number, number>();
            const vertex = (edge: number): number => {
              if (edge < 12) return on(edge);
              if (!middles.has(edge)) middles.set(edge, add(middle(), -1, undefined, points));
              return middles.get(edge)!;
            };
            for (let t = loop.from; t < loop.to; t += 3)
              emit(vertex(cut.triangles[t]!), vertex(cut.triangles[t + 1]!), vertex(cut.triangles[t + 2]!), face);
            continue;
          }
          // Two faces or more: a fan about the point where they meet, held to the cell.
          const planes = points.filter((v) => outOf[v] !== undefined);
          const met = planesMeet(
            [...planes.map((v) => positions[v]!), ...(wall === -1 ? [] : [positions[points[0]!]!])],
            [...planes.map((v) => outOf[v]!), ...(wall === -1 ? [] : [wallNormal(wall)])],
            middle(),
            Math.min(3, bounding.size + (wall === -1 ? 0 : 1)),
          );
          const center = add(
            met.map((c, axis) => Math.min(most[axis]!, Math.max(least[axis]!, c))) as unknown as Vertex3,
            -1,
            undefined,
            points,
          );
          points.forEach((u, n) => {
            const v = points[(n + 1) % points.length]!;
            const [fu, fv] = [faceOf[u]!, faceOf[v]!];
            if (fu >= walls || fv >= walls || fu === fv) return emit(center, u, v, wall === -1 ? fu : wall);
            // The crease crosses this edge of the loop: with the cell across it, the two triangles on the edge
            // become two on the segment between the cells' points, one on each face.
            const pair = Math.min(u, v) * PAIR + Math.max(u, v);
            const across = waiting.get(pair);
            if (across === undefined) return void waiting.set(pair, [center, u, v]);
            waiting.delete(pair);
            if (across[1] !== v) {
              emit(across[0], across[1], across[2], faceOf[across[1]]!);
              return emit(center, u, v, fu);
            }
            emit(center, u, across[0], fu);
            emit(center, across[0], v, fv);
          });
        }
      }
  // An edge no cell answered across keeps its triangle.
  for (const [center, u, v] of waiting.values()) emit(center, u, v, faceOf[u]!);

  // A vertex for each face a point is on, with that face's normal; where a gap's gradient gives no direction, its
  // triangles' own.
  const faces = walls + 6;
  const flat = new Map<number, Triple>();
  for (const [a, b, c, face] of triangles) {
    const normal = cross(sub(positions[b]!, positions[a]!), sub(positions[c]!, positions[a]!));
    for (const v of [a, b, c]) {
      const sum = flat.get(v * faces + face) ?? flat.set(v * faces + face, [0, 0, 0]).get(v * faces + face)!;
      for (let axis = 0; axis < 3; axis++) sum[axis]! += normal[axis]!;
    }
  }
  const normalOf = (v: number, face: number): Vertex3 | undefined => {
    if (face >= walls) return wallNormal(face);
    if (around[v] === undefined) return faceOf[v] === face ? outOf[v] : undefined;
    const sum: Triple = [0, 0, 0];
    for (const member of around[v])
      if (faceOf[member] === face && outOf[member] !== undefined)
        for (let axis = 0; axis < 3; axis++) sum[axis]! += outOf[member]![axis]!;
    return unit(sum);
  };
  const vertices: Vertex3[] = [];
  const normals: Vertex3[] = [];
  const placed = new Map<number, number>();
  const place = (v: number, face: number): number => {
    const key = v * faces + face;
    const known = placed.get(key);
    if (known !== undefined) return known;
    normals.push(normalOf(v, face) ?? unit(flat.get(key)!) ?? [0, 0, 1]);
    const index = vertices.push(positions[v]!) - 1;
    placed.set(key, index);
    return index;
  };
  return {
    triangles: triangles.map(([a, b, c, face]) => [place(a, face), place(b, face), place(c, face)] as const),
    vertices,
    normals,
  };
}
