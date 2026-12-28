// The level-surface mesher (`isosurface.ts`) on functions whose surfaces are known: every vertex is on the level
// to within the grid's error, the normals are the gradient's, and a closed surface inside the box has no edge
// that only one triangle stands on. Its table of cell cuts is held case by case: neighbors agree on every face.

import { expect, test } from "vite-plus/test";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import {
  CELL_EDGES,
  CELL_FACES,
  cellTriangles,
  type Isosurface,
  isosurface,
  sampleScalarGrid,
} from "../src/isosurface.ts";

const sphere = (x: number, y: number, z: number): number => x * x + y * y + z * z - 1;
const TORUS = { major: 1, minor: 0.4 };
const torus = (x: number, y: number, z: number): number =>
  (Math.hypot(x, y) - TORUS.major) ** 2 + z * z - TORUS.minor ** 2;

const over = (f: (x: number, y: number, z: number) => number, [lo, hi]: readonly [number, number], n: number) => {
  const axis = gridAxis(lo, hi, n);
  return sampleScalarGrid(f, axis, axis, axis);
};

/** How many triangles stand on each edge. */
function edgeUses(surface: Isosurface): number[] {
  const uses = new Map<string, number>();
  for (const [a, b, c] of surface.triangles)
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = p < q ? `${p},${q}` : `${q},${p}`;
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  return [...uses.values()];
}

const euler = (surface: Isosurface): number =>
  surface.vertices.length - edgeUses(surface).length + surface.triangles.length;

/** The most triangles stand on one edge in one direction: 1 where every triangle winds the way its neighbors do. */
function rewound(surface: Isosurface): number {
  const uses = new Map<string, number>();
  for (const [a, b, c] of surface.triangles)
    for (const key of [`${a},${b}`, `${b},${c}`, `${c},${a}`]) uses.set(key, (uses.get(key) ?? 0) + 1);
  return Math.max(...uses.values());
}

/** How far the points of a surface's triangles (a lattice of 6 a side on each) are from where `distance` is 0. */
function offFaces(surface: Isosurface, distance: (p: readonly number[]) => number): number {
  let most = 0;
  for (const [a, b, c] of surface.triangles) {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    for (let i = 0; i <= 6; i++)
      for (let j = 0; i + j <= 6; j++)
        most = Math.max(most, distance([0, 1, 2].map((k) => (i * p[k]! + j * q[k]! + (6 - i - j) * r[k]!) / 6)));
  }
  return most;
}

test("a sphere's vertices are at radius 1, and none is NaN", () => {
  // 1.3 over 24 samples puts no node on the sphere.
  const surface = isosurface(over(sphere, [-1.3, 1.3], 24));
  expect(surface.triangles.length).toBeGreaterThan(500);
  expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
  // The function is linear along an edge of length L to within L²/4, which is L²/8 of radius: h²/8 to first order
  // at a vertex, on a cell's edge of length h, and 3h²/8 on a triangle, whose sides are no longer than a cell's
  // diagonal of √3 h.
  const h = 2.6 / 23;
  for (const p of surface.vertices) expect(Math.abs(Math.hypot(...p) - 1)).toBeLessThan((h * h) / 6);
  expect(offFaces(surface, (p) => Math.abs(Math.hypot(...p) - 1))).toBeLessThan((h * h) / 2);
});

test("a smooth surface is under 4 triangles for each cell's face of its area", () => {
  // A cell the surface crosses flat takes 2 triangles a face of area, and one it crosses askew up to 4 for less.
  const count = (f: typeof sphere, span: readonly [number, number], n: number): number =>
    isosurface(over(f, span, n)).triangles.length;
  for (const n of [20, 28]) {
    const faces = (area: number, side: number): number => area / (side / (n - 1)) ** 2;
    const [onSphere, onTorus] = [count(sphere, [-1.2, 1.2], n), count(torus, [-1.6, 1.6], n)];
    expect(onSphere).toBeLessThan(4 * faces(4 * Math.PI, 2.4));
    expect(onSphere).toBeGreaterThan(2 * faces(4 * Math.PI, 2.4));
    expect(onTorus).toBeLessThan(4 * faces(4 * Math.PI ** 2 * TORUS.major * TORUS.minor, 3.2));
  }
  // The unit sphere on the default grid of the plot, as its reference example draws it.
  expect(count(sphere, [-1.2, 1.2], 20)).toBeLessThan(2500);
});

test("a sphere is closed: two triangles on every edge, Euler characteristic 2, and every vertex in a triangle", () => {
  const surface = isosurface(over(sphere, [-1.3, 1.3], 24));
  expect(new Set(edgeUses(surface))).toEqual(new Set([2]));
  expect(rewound(surface)).toBe(1);
  expect(euler(surface)).toBe(2);
  expect(new Set(surface.triangles.flat()).size).toBe(surface.vertices.length);
});

test("a torus has Euler characteristic 0", () => {
  const surface = isosurface(over(torus, [-1.55, 1.55], 32));
  expect(new Set(edgeUses(surface))).toEqual(new Set([2]));
  expect(rewound(surface)).toBe(1);
  expect(euler(surface)).toBe(0);
  const tube = (p: readonly number[]): number =>
    Math.abs(Math.hypot(Math.hypot(p[0]!, p[1]!) - TORUS.major, p[2]!) - TORUS.minor);
  expect(offFaces(surface, tube)).toBeLessThan((3.1 / 31) ** 2);
});

test("normals are unit, along the gradient, and the triangles wind about them", () => {
  const surface = isosurface(over(sphere, [-1.3, 1.3], 24));
  surface.vertices.forEach((p, k) => {
    const n = surface.normals[k]!;
    expect(Math.hypot(...n)).toBeCloseTo(1, 12);
    expect((n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / Math.hypot(...p)).toBeGreaterThan(0.99);
  });
  for (const [a, b, c] of surface.triangles) {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    const u = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const v = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const normal = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    expect(normal[0]! * p[0] + normal[1]! * p[1] + normal[2]! * p[2]).toBeGreaterThan(0);
  }
});

test("a sphere through the grid's nodes stays closed, with no triangle of no area", () => {
  // Nodes at multiples of 0.125: the six points where the sphere meets the axes are nodes.
  const surface = isosurface(over(sphere, [-1.5, 1.5], 25));
  expect(edgeUses(surface).every((uses) => uses % 2 === 0)).toBe(true);
  expect(surface.vertices.some((p) => Math.abs(p[0]) === 1 && p[1] === 0 && p[2] === 0)).toBe(true);
  for (const [a, b, c] of surface.triangles) expect(new Set([a, b, c]).size).toBe(3);
  for (const p of surface.vertices) expect(Math.abs(Math.hypot(...p) - 1)).toBeLessThan(0.01);
});

test("a level other than 0, and one the function never reaches", () => {
  const grid = over(sphere, [-2.1, 2.1], 20);
  for (const p of isosurface(grid, 3).vertices) expect(Math.abs(Math.hypot(...p) - 2)).toBeLessThan(0.02);
  expect(isosurface(grid, -2)).toEqual({ vertices: [], normals: [], triangles: [] });
});

test("a surface that leaves the box is open at its walls, and a value that is not finite is a hole", () => {
  const plane = isosurface(over((x, y, z) => z - 0.1 * x, [-1, 1], 9));
  expect(edgeUses(plane).filter((uses) => uses === 1).length).toBeGreaterThan(0);
  for (const p of plane.vertices) expect(p[2] - 0.1 * p[0]).toBeCloseTo(0, 12);
  const holed = isosurface(over((x, y, z) => (Math.hypot(x, y) < 0.3 ? Number.NaN : z - 0.1 * x), [-1, 1], 9));
  expect(holed.triangles.length).toBeGreaterThan(0);
  expect(holed.triangles.length).toBeLessThan(plane.triangles.length);
  expect(holed.vertices.flat().every(Number.isFinite)).toBe(true);
  expect(holed.normals.flat().every(Number.isFinite)).toBe(true);
});

test("a surface through nodes it only nearly meets is one sheet, wound one way", () => {
  // 27 steps over a period put nodes a third of a period apart, where the three cosines cancel to within rounding.
  const axis = gridAxis(-Math.PI, Math.PI, 28);
  const surface = isosurface(sampleScalarGrid((x, y, z) => Math.cos(x) + Math.cos(y) + Math.cos(z), axis, axis, axis));
  expect(rewound(surface)).toBe(1);
  expect(Math.max(...edgeUses(surface))).toBe(2);
  // Schwarz's P surface in one period's box, open at the walls.
  expect(euler(surface)).toBe(-4);
});

const crossed = (over: number, edge: number): boolean =>
  ((over >> CELL_EDGES[edge]!.from) & 1) !== ((over >> CELL_EDGES[edge]!.to) & 1);
const onFace = (face: number, edge: number): boolean =>
  CELL_FACES[face]!.includes(CELL_EDGES[edge]!.from) && CELL_FACES[face]!.includes(CELL_EDGES[edge]!.to);
const ambiguous = (over: number, face: number): boolean => {
  const [a, b, c, d] = CELL_FACES[face]!.map((corner) => (over >> corner) & 1);
  return a === c && b === d && a !== b;
};

test("every case of a cell is cut into disks whose rims are the faces' segments, the same from both sides of a face", () => {
  // A face's segments by its axis, its corners' sides and how it resolves, as the cell under the face draws them.
  const drawn = new Map<string, string>();
  let middles = 0;
  for (let over = 1; over < 255; over++)
    for (let joined = 0; joined < 64; joined++) {
      if ([0, 1, 2, 3, 4, 5].some((face) => (joined >> face) & 1 && !ambiguous(over, face))) continue;
      const cut = cellTriangles(over, joined);
      middles += cut.middles.length;
      const directed = new Set<string>();
      for (let t = 0; t < cut.triangles.length; t += 3) {
        const corners = [0, 1, 2].map((at) => cut.triangles[t + at]!);
        corners.forEach((a, at) => {
          const key = `${a},${corners[(at + 1) % 3]!}`;
          // No two triangles run along an edge the same way.
          expect(directed.has(key)).toBe(false);
          directed.add(key);
        });
      }
      const [leaves, enters] = [new Map<number, number>(), new Map<number, number>()];
      for (const run of directed) {
        const [a, b] = run.split(",").map(Number) as [number, number];
        const shared = [0, 1, 2, 3, 4, 5].filter((face) => a < 12 && b < 12 && onFace(face, a) && onFace(face, b));
        if (directed.has(`${b},${a}`)) {
          // An edge inside the cell joins no two edges of one face: the cell across that face could draw it too.
          expect(shared).toEqual([]);
          continue;
        }
        // An edge with one triangle is a segment on a face, and each crossing has one in and one out.
        expect(shared.length).toBe(1);
        leaves.set(a, (leaves.get(a) ?? 0) + 1);
        enters.set(b, (enters.get(b) ?? 0) + 1);
        const [face, axis] = [shared[0]!, shared[0]! >> 1];
        const flat = (edge: number): string =>
          [CELL_EDGES[edge]!.from, CELL_EDGES[edge]!.to].map((corner) => corner & ~(1 << axis)).join("-");
        const sides = CELL_FACES[face]!.map((corner) => corner & ~(1 << axis))
          .toSorted((p, q) => p - q)
          .map((corner) => (over >> (corner | ((face & 1) << axis))) & 1);
        const key = `${axis}:${sides.join("")}:${(joined >> face) & 1}:${flat(face & 1 ? a : b)}`;
        const segment = flat(face & 1 ? b : a);
        expect(drawn.get(key) ?? segment).toBe(segment);
        drawn.set(key, segment);
      }
      for (let edge = 0; edge < 12; edge++) {
        expect(leaves.get(edge) ?? 0).toBe(crossed(over, edge) ? 1 : 0);
        expect(enters.get(edge) ?? 0).toBe(crossed(over, edge) ? 1 : 0);
      }
    }
  // Some loops have no cut by diagonals and take a middle.
  expect(middles).toBeGreaterThan(0);
});

test("any samples whatever give a closed surface wound one way, a loop cut about its middle included", () => {
  // A generator with a fixed seed (mulberry32): the same grids every run.
  let state = 0x9e3779b9;
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const axis = gridAxis(0, 5, 6);
  const inside = (x: number): boolean => x > 0 && x < 5;
  let offEdges = 0;
  for (let round = 0; round < 60; round++) {
    // Noise inside a shell under the level: the surface cannot reach the walls.
    const surface = isosurface(
      sampleScalarGrid((x, y, z) => (inside(x) && inside(y) && inside(z) ? 2 * random() - 1 : -1), axis, axis, axis),
    );
    expect(new Set(edgeUses(surface))).toEqual(new Set([2]));
    expect(rewound(surface)).toBe(1);
    expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
    expect(surface.normals.flat().every(Number.isFinite)).toBe(true);
    // A crossing is on an edge of the grid: two of its coordinates are whole. A middle is not.
    offEdges += surface.vertices.filter((p) => p.filter(Number.isInteger).length < 2).length;
  }
  expect(offEdges).toBeGreaterThan(0);
});
