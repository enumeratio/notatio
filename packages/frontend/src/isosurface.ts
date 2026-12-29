// A level surface of a function sampled on a box grid, by marching cubes: the level crosses a cell's edges at
// points, each face of the cell joins its points by segments, and the segments close into loops that are cut into
// triangles. A face's segments depend on that face's four values alone, so the two cells that share it draw the
// same ones and the mesh has no cracks. Pure: the same samples give the same mesh.

import type { Vertex3 } from "./mesh.ts";

/** A function's values at the nodes of a box grid: node `(i, j, k)` is `values[(k * ny + j) * nx + i]`. */
export interface ScalarGrid {
  readonly xs: readonly number[];
  readonly ys: readonly number[];
  readonly zs: readonly number[];
  readonly values: ArrayLike<number>;
}

export interface Isosurface {
  /** The points where the level crosses the grid's edges, each once, and the middles of the loops cut about one. */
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

// A cell's corners are numbered by their steps from its least node: bit 0 is the step in x, bit 1 in y, bit 2 in z.

/** A cell's twelve edges, each from its lesser corner along one axis. */
export const CELL_EDGES: readonly { readonly from: number; readonly to: number; readonly axis: number }[] = [
  0, 1, 2,
].flatMap((axis) =>
  [0, 1, 2, 3, 4, 5, 6, 7]
    .filter((corner) => (corner & (1 << axis)) === 0)
    .map((from) => ({ from, to: from | (1 << axis), axis })),
);
const edgeBetween = (a: number, b: number): number =>
  CELL_EDGES.findIndex((edge) => edge.from === Math.min(a, b) && edge.to === Math.max(a, b));

/** A cell's six faces, each as its corners in order, counterclockwise seen from outside the cell. */
export const CELL_FACES: readonly (readonly number[])[] = [0, 1, 2].flatMap((axis) => {
  const [u, v] = [1 << ((axis + 1) % 3), 1 << ((axis + 2) % 3)];
  return [[0, v, u | v, u], [0, u, u | v, v].map((corner) => corner | (1 << axis))];
});
/** The edges of each face, in its order: edge `i` runs from the face's corner `i` to its next. */
const FACE_EDGES: readonly (readonly number[])[] = CELL_FACES.map((ring) =>
  ring.map((corner, i) => edgeBetween(corner, ring[(i + 1) % 4]!)),
);

/** The faces of each case (the corners over the level, as bits) whose corners alternate around them. */
const AMBIGUOUS: readonly (readonly number[])[] = Array.from({ length: 256 }, (_, over) =>
  [0, 1, 2, 3, 4, 5].filter((face) => {
    const [a, b, c, d] = CELL_FACES[face]!.map((corner) => (over >> corner) & 1);
    return a === c && b === d && a !== b;
  }),
);

/** A cell's cut: triangles as triples of its edges, and the loops cut about a middle of their own. */
export interface CellCut {
  readonly triangles: readonly number[];
  readonly middles: readonly (readonly number[])[];
  /** Each loop as its edges in order, and its triangles: those of `triangles` from corner `from` up to `to`. */
  readonly loops: readonly { readonly edges: readonly number[]; readonly from: number; readonly to: number }[];
}

/** The middle of an edge of the unit cell, doubled. */
const middle = (edge: number): readonly number[] =>
  [0, 1, 2].map((axis) => ((CELL_EDGES[edge]!.from >> axis) & 1) + ((CELL_EDGES[edge]!.to >> axis) & 1));
const apart = (a: number, b: number): number =>
  middle(a).reduce((sum, coordinate, axis) => sum + (coordinate - middle(b)[axis]!) ** 2, 0);

/**
 * The triangles that cut a cell, as triples of its edges: `over` is the corners at or over the level, and `joined`
 * the ambiguous faces across which those corners are joined (the rest keep them apart). On a face the level enters
 * at an edge that runs from under it to over it, counterclockwise from outside, and leaves at one that runs back
 * down; a segment runs from an exit to an entry, and an edge that is one face's exit is the other's entry, so the
 * segments close into loops wound one way: counterclockwise seen from the corners over the level.
 *
 * A loop is cut into triangles by its shortest diagonals, none between two edges of one ambiguous face: the cell
 * across that face may draw the same diagonal, and four triangles would stand on it. A loop with no such cut (some
 * of those through two ambiguous faces or more) is a fan about its middle: `middles` lists those loops, and corner
 * `12 + m` of a triangle is the middle of loop `m`.
 */
export function cellTriangles(over: number, joined: number): CellCut {
  const next = new Array<number>(12).fill(-1);
  const facing = new Set<number>();
  CELL_FACES.forEach((ring, face) => {
    const edges = FACE_EDGES[face]!;
    const up = ring.map((corner) => (over >> corner) & 1);
    const crossed = [0, 1, 2, 3].filter((i) => up[i] !== up[(i + 1) % 4]);
    if (crossed.length === 2) {
      const entry = crossed.find((i) => up[i] === 0)!;
      const exit = crossed.find((i) => up[i] === 1)!;
      next[edges[exit]!] = edges[entry]!;
    } else if (crossed.length === 4) {
      // Joined, each corner under the level is cut off by the segment around it; apart, each corner over it is.
      const cut = (joined >> face) & 1 ? 0 : 1;
      for (let i = 0; i < 4; i++) {
        if (up[i] !== cut) continue;
        const [before, after] = [edges[(i + 3) % 4]!, edges[i]!];
        if (cut === 1) next[after] = before;
        else next[before] = after;
      }
      for (const a of edges) for (const b of edges) facing.add(a * 12 + b);
    }
  });

  const triangles: number[] = [];
  const middles: number[][] = [];
  const loops: { edges: number[]; from: number; to: number }[] = [];
  const seen = new Set<number>();
  for (let start = 0; start < 12; start++) {
    if (next[start] === -1 || seen.has(start)) continue;
    const loop: number[] = [];
    for (let edge = start; !seen.has(edge); edge = next[edge]!) {
      seen.add(edge);
      loop.push(edge);
    }
    // The least total of squared diagonals over the loop's part from `i` to `j`, and the corner that splits it.
    const n = loop.length;
    const from = triangles.length;
    const cost = loop.map(() => new Array<number>(n).fill(0));
    const split = loop.map(() => new Array<number>(n).fill(-1));
    const diagonal = (i: number, j: number): number => {
      if (j - i === 1 || (i === 0 && j === n - 1)) return 0;
      return facing.has(loop[i]! * 12 + loop[j]!) ? Infinity : apart(loop[i]!, loop[j]!);
    };
    for (let span = 2; span < n; span++)
      for (let i = 0; i + span < n; i++) {
        const j = i + span;
        cost[i]![j] = Infinity;
        for (let k = i + 1; k < j; k++) {
          const total = cost[i]![k]! + cost[k]![j]! + diagonal(i, j);
          if (total < cost[i]![j]!) [cost[i]![j], split[i]![j]] = [total, k];
        }
      }
    const emit = (i: number, j: number): void => {
      if (j - i < 2) return;
      const k = split[i]![j]!;
      triangles.push(loop[i]!, loop[k]!, loop[j]!);
      emit(i, k);
      emit(k, j);
    };
    if (cost[0]![n - 1]! < Infinity) emit(0, n - 1);
    else {
      loop.forEach((edge, i) => triangles.push(12 + middles.length, edge, loop[(i + 1) % n]!));
      middles.push(loop);
    }
    loops.push({ edges: loop, from, to: triangles.length });
  }
  return { triangles, middles, loops };
}

const TABLE: (CellCut | undefined)[] = [];
/** `cellTriangles`, each case cut once. */
export const cellCut = (over: number, joined: number): CellCut =>
  (TABLE[over * 64 + joined] ??= cellTriangles(over, joined));
/** The faces of a case whose corners alternate around them: `joined` has a bit for each the level joins across. */
export const ambiguousFaces = (over: number): readonly number[] => AMBIGUOUS[over]!;

const sub = (a: Vertex3, b: Vertex3): Vertex3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vertex3, b: Vertex3): Vertex3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vertex3, b: Vertex3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * The surface where the grid's function equals `level`. A node counts as above the level when its value is at
 * least the level; a cell with a value that is not finite is a hole. A crossing at a node itself is that node's
 * one vertex, and a triangle that closes to nothing there is left out.
 *
 * Where a face's corners alternate about the level, the corners over it are joined across the face when the
 * function, bilinear over the face, is over the level at its saddle (the asymptotic decider: Nielson and Hamann
 * 1991). Inside a cell every loop is a disk, so a tunnel through one cell is drawn as two caps; a loop cut about
 * its middle has a vertex there, which is on the level only as nearly as the loop is flat.
 */
export function isosurface(grid: ScalarGrid, level = 0): Isosurface {
  const { xs, ys, zs, values } = grid;
  const [nx, ny, nz] = [xs.length, ys.length, zs.length];
  const strides = [1, nx, nx * ny] as const;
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
  // The vertex on the edge from each node along each axis, and the vertex at a node the level passes through.
  const onEdge = new Int32Array(3 * nx * ny * nz).fill(-1);
  const onNode = new Int32Array(nx * ny * nz).fill(-1);
  // The vertex on the edge from node `from` along `axis`. A crossing that rounds to an end of its edge is that
  // node's one vertex: two vertices at one point would close triangles to no area between them.
  const crossing = (from: number, axis: number): number => {
    const known = onEdge[3 * from + axis]!;
    if (known !== -1) return known;
    const to = from + strides[axis]!;
    const [above, below] = values[from]! >= level ? [from, to] : [to, from];
    const [va, vb] = [values[above]! - level, values[below]! - level];
    const t = va / (va - vb);
    const [p, q] = [point(above), point(below)];
    const mix = (a: Vertex3, b: Vertex3): Vertex3 => [
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    ];
    const at = mix(p, q);
    const node = at[axis] === p[axis] ? above : at[axis] === q[axis] ? below : -1;
    if (node !== -1 && onNode[node] !== -1) return (onEdge[3 * from + axis] = onNode[node]!);
    if (node !== -1) onNode[node] = vertices.length;
    slopes.push(mix(gradient(above), gradient(below)));
    return (onEdge[3 * from + axis] = vertices.push(at) - 1);
  };

  const triangles: [number, number, number][] = [];
  const corner = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let [over, finite] = [0, true];
        for (let c = 0; c < 8; c++) {
          const n = ((k + (c >> 2)) * ny + j + ((c >> 1) & 1)) * nx + i + (c & 1);
          corner[c] = n;
          if (!Number.isFinite(values[n]!)) finite = false;
          else if (values[n]! >= level) over |= 1 << c;
        }
        // Every corner on one side: the level does not pass through the cell.
        if (!finite || over === 0 || over === 255) continue;
        let joined = 0;
        for (const face of AMBIGUOUS[over]!) {
          // The saddle's value has the sign of the product over the level less the product under it.
          const [a, b, c, d] = CELL_FACES[face]!.map((at) => values[corner[at]!]! - level) as [
            number,
            number,
            number,
            number,
          ];
          if ((a >= 0 ? a * c - b * d : b * d - a * c) >= 0) joined |= 1 << face;
        }
        const cut = cellCut(over, joined);
        const on = (edge: number): number => crossing(corner[CELL_EDGES[edge]!.from]!, CELL_EDGES[edge]!.axis);
        const middles = cut.middles.map((loop) => {
          const around = loop.map(on);
          const mean = (of: readonly Vertex3[], axis: number): number =>
            around.reduce((sum, v) => sum + of[v]![axis]!, 0) / around.length;
          slopes.push([mean(slopes, 0), mean(slopes, 1), mean(slopes, 2)]);
          return vertices.push([mean(vertices, 0), mean(vertices, 1), mean(vertices, 2)]) - 1;
        });
        for (let t = 0; t < cut.triangles.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((at) => {
            const edge = cut.triangles[t + at]!;
            return edge < 12 ? on(edge) : middles[edge - 12]!;
          }) as [number, number, number];
          if (a === b || b === c || a === c) continue;
          const normal = cross(sub(vertices[b]!, vertices[a]!), sub(vertices[c]!, vertices[a]!));
          if (dot(normal, normal) > 0) triangles.push([a, b, c]);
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
