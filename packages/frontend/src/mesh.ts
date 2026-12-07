// The mesh builder: a grid of points to a welded mesh of vertices, faces and vertex normals. It needs
// no compiled expression, so a parametric surface (`plot-sample.ts`'s surface plan) and a round
// primitive of `Graphics3D` (`Sphere`, `Cylinder`, `Tube`) are the same function over a grid of
// different sizes. Pure: the same grid gives the same mesh.

/** A point in space. */
export type Vertex3 = readonly [number, number, number];

/**
 * A grid of points, `grid[j][i]` at the `i`-th of the first parameter `u` and the `j`-th of the
 * second `v`, so a row runs along `u`. A coordinate that is not finite is a hole.
 */
export type PointGrid = readonly (readonly Vertex3[])[];

export interface MeshBuildOptions {
  /** The first and last column are one seam (the surface closes in `u`): their coincident points are welded. */
  readonly wrapU?: boolean;
  /** The first and last row are one seam (the surface closes in `v`). */
  readonly wrapV?: boolean;
  /**
   * How near two points are to be one vertex, relative to the grid's bounding-box diagonal.
   * 1e-7 welds a seam sampled at `2 Pi` (a cosine there is off by 1e-16) and nothing a grid resolves.
   */
  readonly tolerance?: number;
}

export interface Mesh {
  /** The welded vertices that some face uses, in order of first use. */
  readonly vertices: readonly Vertex3[];
  /** A unit normal per vertex, the cross product of the partials `∂/∂u × ∂/∂v`: outward for `(θ, φ)` on a sphere. */
  readonly normals: readonly Vertex3[];
  /** Faces as vertex indices, counterclockwise seen from the normal: quads, and triangles where two corners meet (a pole). */
  readonly faces: readonly (readonly number[])[];
  /** The grid cell `j * (nu - 1) + i` each face came from. */
  readonly cells: readonly number[];
  /** The vertex of grid node `j * nu + i`, `-1` where it has none (a hole, or a vertex no face uses). */
  readonly index: Int32Array;
  /**
   * Pairs of vertices at one point that are not welded: a seam that closes with its orientation reversed
   * (a Möbius strip, a Klein bottle) keeps a vertex on each side, each with its own side's normal. The
   * topology counts them as one (`eulerCharacteristic`, `boundaryLoops`).
   */
  readonly sewn: readonly (readonly [number, number])[];
  readonly nu: number;
  readonly nv: number;
}

/** The default weld tolerance, relative to the bounding-box diagonal. */
export const WELD_TOLERANCE = 1e-7;

/** A face whose area, relative to the squared diagonal, is under this has no area to draw. */
const NO_AREA = 1e-18;

/** A normal shorter than this (relative to the product of its partials) is a pole's, not a direction. */
const DEGENERATE = 1e-9;

const finite = (p: Vertex3): boolean => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2]);
const sub = (a: Vertex3, b: Vertex3): Vertex3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vertex3, b: Vertex3): Vertex3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vertex3, b: Vertex3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a: Vertex3): number => Math.hypot(a[0], a[1], a[2]);

/** A union-find over node indices: welded nodes share a root. */
function roots(count: number): { find(a: number): number; union(a: number, b: number): void } {
  const parent = Int32Array.from({ length: count }, (_, k) => k);
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]!]!;
      a = parent[a]!;
    }
    return a;
  };
  return {
    find,
    union(a, b) {
      const [ra, rb] = [find(a), find(b)];
      // The lower index is the root, so a vertex is named by its first node.
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    },
  };
}

/**
 * The mesh of `grid`: finite nodes become vertices and each cell a quad. Nodes that coincide within
 * the tolerance weld where a seam says they should: the first and last column (`wrapU`), the first
 * and last row (`wrapV`), and within one edge of the grid always, so a row that collapses to a
 * point (a pole) is one vertex and its quads are triangles. A face with a non-finite corner is
 * dropped, and so is one with no area; nothing else is touched.
 */
export function meshOfGrid(grid: PointGrid, options: MeshBuildOptions = {}): Mesh {
  const nv = grid.length;
  const nu = nv > 0 ? grid[0]!.length : 0;
  const at = (i: number, j: number): Vertex3 => grid[j]![i]!;
  const node = (i: number, j: number): number => j * nu + i;
  const empty: Mesh = {
    vertices: [],
    normals: [],
    faces: [],
    cells: [],
    index: new Int32Array(nu * nv).fill(-1),
    sewn: [],
    nu,
    nv,
  };
  if (nu < 2 || nv < 2) return empty;

  // The scale every tolerance is relative to.
  const lo: [number, number, number] = [Infinity, Infinity, Infinity];
  const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const row of grid)
    for (const p of row)
      if (finite(p))
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k]!, p[k]!);
          hi[k] = Math.max(hi[k]!, p[k]!);
        }
  const diagonal = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
  if (!(diagonal > 0)) return empty;
  const tolerance = (options.tolerance ?? WELD_TOLERANCE) * diagonal;
  const position = (n: number): Vertex3 => at(n % nu, Math.floor(n / nu));

  // Weld only what a seam or a pole says: the first and last column against each other (`wrapU`), the first
  // and last row (`wrapV`), and the nodes along one edge that are all one point (a pole). Two interior
  // nodes that coincide are a self-intersection, not a seam, and stay two vertices.
  const welds = roots(nu * nv);
  const near = (a: number, b: number): boolean => length(sub(position(a), position(b))) <= tolerance;
  const column = (i: number): number[] => Array.from({ length: nv }, (_, j) => node(i, j));
  const row = (j: number): number[] => Array.from({ length: nu }, (_, i) => node(i, j));
  const sewn: [number, number][] = [];
  /** Two edges of the grid as one seam: welded node by node when they coincide in order; when they coincide
   * in reverse (a half twist) the strip closes on itself with its orientation flipped, so the nodes keep
   * a vertex each, each with its own side's normal, and the pairs are recorded in `sewn`. */
  const seam = (first: readonly number[], last: readonly number[]): void => {
    const pairs = (other: readonly number[]): [number, number][] =>
      first.flatMap((n, k): [number, number][] =>
        finite(position(n)) && finite(position(other[k]!)) ? [[n, other[k]!]] : [],
      );
    const agrees = (other: readonly number[]): boolean =>
      first.every((n, k) => finite(position(n)) === finite(position(other[k]!))) &&
      pairs(other).length > 0 &&
      pairs(other).every(([a, b]) => near(a, b));
    if (agrees(last)) for (const [a, b] of pairs(last)) welds.union(a, b);
    else if (agrees(last.toReversed())) sewn.push(...pairs(last.toReversed()));
  };
  if (options.wrapU === true) seam(column(0), column(nu - 1));
  if (options.wrapV === true) seam(row(0), row(nv - 1));
  // An edge whose nodes are all one point is a pole: one vertex.
  for (const edge of [row(0), row(nv - 1), column(0), column(nu - 1)]) {
    const points = edge.filter((n) => finite(position(n)));
    if (points.length > 1 && points.every((n) => near(n, points[0]!)))
      for (const n of points) welds.union(n, points[0]!);
  }

  // Faces over the welded vertices, then the vertices those faces use.
  const rawFaces: number[][] = [];
  const cells: number[] = [];
  for (let j = 0; j < nv - 1; j++)
    for (let i = 0; i < nu - 1; i++) {
      const corners = [node(i, j), node(i + 1, j), node(i + 1, j + 1), node(i, j + 1)];
      if (corners.some((n) => !finite(position(n)))) continue;
      const ring = corners.map((n) => welds.find(n)).filter((r, k, all) => r !== all[(k + 3) % 4]);
      // Removing repeats can leave the first and last equal: a ring is cyclic.
      while (ring.length > 1 && ring[0] === ring[ring.length - 1]) ring.pop();
      if (ring.length < 3 || new Set(ring).size < ring.length) continue;
      const area = ring.slice(1, -1).reduce<Vertex3>(
        (sum, r, k) => {
          const c = cross(sub(position(r), position(ring[0]!)), sub(position(ring[k + 2]!), position(ring[0]!)));
          return [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
        },
        [0, 0, 0],
      );
      if (length(area) <= NO_AREA * diagonal * diagonal) continue;
      rawFaces.push(ring);
      cells.push(j * (nu - 1) + i);
    }

  const vertexOf = new Map<number, number>();
  const vertices: Vertex3[] = [];
  const faces = rawFaces.map((ring) =>
    ring.map((r) => {
      let v = vertexOf.get(r);
      if (v === undefined) {
        v = vertices.length;
        vertexOf.set(r, v);
        vertices.push(position(r));
      }
      return v;
    }),
  );
  const index = new Int32Array(nu * nv).fill(-1);
  for (let n = 0; n < nu * nv; n++) index[n] = vertexOf.get(welds.find(n)) ?? -1;

  // Normals: the cross product of the partials at a node, by central differences on the grid (one-sided
  // at an unwelded edge, stepping across a seam that is welded to itself); where that is no direction
  // (a pole) or the nodes of one vertex disagree, the area-weighted mean of the faces at the vertex.
  const welded = (a: number, b: number): boolean => welds.find(a) === welds.find(b);
  const step = (i: number, j: number, di: number, dj: number): number[] => {
    // The node `(i, j)` moved by one step along an axis, through the seam when the grid is welded across it.
    let [a, b] = [i + di, j + dj];
    if (a < 0 || a >= nu) {
      if (options.wrapU !== true || !welded(node(0, j), node(nu - 1, j))) return [];
      a = a < 0 ? nu - 2 : 1;
    }
    if (b < 0 || b >= nv) {
      if (options.wrapV !== true || !welded(node(i, 0), node(i, nv - 1))) return [];
      b = b < 0 ? nv - 2 : 1;
    }
    return finite(at(a, b)) ? [node(a, b)] : [];
  };
  const partial = (i: number, j: number, di: number, dj: number): Vertex3 | undefined => {
    const [after] = step(i, j, di, dj);
    const [before] = step(i, j, -di, -dj);
    const [a, b] = [after ?? node(i, j), before ?? node(i, j)];
    const d = sub(position(a), position(b));
    // A step across a pole (nodes at one point, off by rounding, like `sin(π)`) has no direction.
    return a === b || length(d) <= tolerance ? undefined : d;
  };
  const faceNormals: [number, number, number][] = vertices.map(() => [0, 0, 0]);
  for (const face of faces)
    for (let k = 1; k + 1 < face.length; k++) {
      const p = vertices[face[0]!]!;
      const c = cross(sub(vertices[face[k]!]!, p), sub(vertices[face[k + 1]!]!, p));
      for (const v of [face[0]!, face[k]!, face[k + 1]!]) {
        faceNormals[v]![0] += c[0];
        faceNormals[v]![1] += c[1];
        faceNormals[v]![2] += c[2];
      }
    }
  const unit = (a: Vertex3): Vertex3 => {
    const l = length(a);
    return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
  };
  const members: number[][] = vertices.map(() => []);
  for (let n = 0; n < nu * nv; n++) if (index[n]! >= 0) members[index[n]!]!.push(n);
  const normals: Vertex3[] = vertices.map((_, v) => {
    const found: Vertex3[] = [];
    for (const n of members[v]!) {
      const [i, j] = [n % nu, Math.floor(n / nu)];
      const [pu, pv] = [partial(i, j, 1, 0), partial(i, j, 0, 1)];
      if (pu === undefined || pv === undefined) continue;
      const c = cross(pu, pv);
      if (length(c) > DEGENERATE * length(pu) * length(pv)) found.push(unit(c));
    }
    const first = found[0];
    return first !== undefined && found.every((c) => dot(c, first) > 0.9) ? first : unit(faceNormals[v]!);
  });

  const sewnVertices = sewn
    .map(([a, b]): [number, number] => [index[a]!, index[b]!])
    .filter(([a, b]) => a >= 0 && b >= 0 && a !== b);
  return { vertices, normals, faces, cells, index, sewn: sewnVertices, nu, nv };
}

/** The vertices of `mesh` as classes: one class per vertex, and the two sides of a reversed seam as one. */
function classesOf(mesh: Pick<Mesh, "vertices" | "sewn">): number[] {
  const parent = mesh.vertices.map((_, k) => k);
  const find = (a: number): number => (parent[a] === a ? a : (parent[a] = find(parent[a]!)));
  for (const [a, b] of mesh.sewn ?? []) parent[find(a)] = find(b);
  return parent.map((_, k) => find(k));
}

/** The edges of `mesh` by their two vertex classes, each with how many faces use it. */
function edgesOf(mesh: Pick<Mesh, "vertices" | "faces" | "sewn">): Map<string, number> {
  const cls = classesOf(mesh);
  const edges = new Map<string, number>();
  for (const face of mesh.faces)
    face.forEach((a, k) => {
      const [p, q] = [cls[a]!, cls[face[(k + 1) % face.length]!]!];
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  return edges;
}

/**
 * The Euler characteristic of a mesh, `V - E + F`: 2 for a closed sphere, 0 for a torus, a Möbius strip or
 * a Klein bottle, with the two sides of a reversed seam counted as one. A test's check that a seam is
 * sewn, so there is no crack to count.
 */
export function eulerCharacteristic(mesh: Pick<Mesh, "vertices" | "faces"> & Partial<Pick<Mesh, "sewn">>): number {
  const full = { sewn: [], ...mesh };
  const used = new Set(classesOf(full).filter((_, k) => mesh.faces.some((f) => f.includes(k))));
  return used.size - edgesOf(full).size + mesh.faces.length;
}

/** The boundary of a mesh as closed loops: the edges one face uses, joined where they share a vertex. */
export function boundaryLoops(mesh: Pick<Mesh, "vertices" | "faces"> & Partial<Pick<Mesh, "sewn">>): number {
  const edges = [...edgesOf({ sewn: [], ...mesh })]
    .filter(([, uses]) => uses === 1)
    .map(([key]) => key.split(",").map(Number));
  const parent = new Map<number, number>();
  const find = (a: number): number => {
    if (!parent.has(a)) parent.set(a, a);
    return parent.get(a) === a ? a : (parent.set(a, find(parent.get(a)!)), parent.get(a)!);
  };
  for (const [a, b] of edges) parent.set(find(a!), find(b!));
  return new Set([...parent.keys()].map(find)).size;
}
