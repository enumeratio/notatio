// A region joined from several comparisons, meshed with its creases (`region-creases.ts`): the faces are where each
// gap is 0, the edges and corners where two and three of them are, and the surface is closed as the plain one is.

import { expect, test } from "vite-plus/test";
import type { GapTree } from "../src/field-margin.ts";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import { type Isosurface, sampleScalarGrid, type ScalarGrid } from "../src/isosurface.ts";
import { creasedRegionSurface, joinedMargin } from "../src/region-creases.ts";
import { regionSurface } from "../src/region-surface.ts";

type Gap = (x: number, y: number, z: number) => number;
type Range = readonly [number, number];

const over = (gaps: readonly Gap[], ranges: readonly [Range, Range, Range], n: number): ScalarGrid[] => {
  const [xs, ys, zs] = ranges.map(([lo, hi]) => gridAxis(lo, hi, n)) as [number[], number[], number[]];
  return gaps.map((gap) => sampleScalarGrid(gap, xs, ys, zs));
};
const cubeBox = (half: number): [Range, Range, Range] => [
  [-half, half],
  [-half, half],
  [-half, half],
];

/** The Euler characteristic of a surface whose every edge is in two triangles, once each way; vertices at one position are one. */
function closedEuler(surface: Isosurface): number | undefined {
  const known = new Map<string, number>();
  const at = surface.vertices.map((p) => {
    const key = p.join(",");
    if (!known.has(key)) known.set(key, known.size);
    return known.get(key)!;
  });
  const [directed, edges] = [new Map<string, number>(), new Set<string>()];
  for (const t of surface.triangles)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [at[t[k]!]!, at[t[(k + 1) % 3]!]!];
      directed.set(`${a}>${b}`, (directed.get(`${a}>${b}`) ?? 0) + 1);
      edges.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
    }
  const paired = [...directed.entries()].every(([key, uses]) => {
    const [a, b] = key.split(">");
    return uses === 1 && directed.get(`${b}>${a}`) === 1;
  });
  return paired ? known.size - edges.size + surface.triangles.length : undefined;
}

/** Each triangle's normal, its length twice the triangle's area. */
const faceNormals = (surface: Isosurface): number[][] =>
  surface.triangles.map(([a, b, c]) => {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    const [u, v] = [q.map((x, k) => x - p[k]!), r.map((x, k) => x - p[k]!)];
    return [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
  });
const area = (surface: Isosurface): number =>
  faceNormals(surface).reduce((sum, n) => sum + Math.hypot(n[0]!, n[1]!, n[2]!) / 2, 0);
const volume = (surface: Isosurface): number =>
  surface.triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    return (
      sum +
      (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6
    );
  }, 0);
const near = (p: readonly number[], q: readonly number[], within = 1e-12): boolean =>
  p.every((c, k) => Math.abs(c - q[k]!) < within);

const CUBE: readonly Gap[] = [(x) => 1 - Math.abs(x), (_x, y) => 1 - Math.abs(y), (_x, _y, z) => 1 - Math.abs(z)];
const ALL: GapTree = ["Min", 0, 1, 2];
const CORNERS = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1]);

test("a cube inside the box: flat faces, edges that reach the cube's, and its eight corners", () => {
  const gaps = over(CUBE, cubeBox(1.5), 20);
  const cube = creasedRegionSurface(gaps, ALL);
  expect(closedEuler(cube)).toBe(2);
  // Every vertex is on the cube: on a face, and within the others.
  for (const p of cube.vertices) {
    expect(Math.abs(Math.max(...p.map(Math.abs)) - 1)).toBeLessThan(1e-12);
  }
  for (const corner of CORNERS) expect(cube.vertices.some((p) => near(p, corner))).toBe(true);
  // An edge of the cube is drawn along it, end to end: a vertex for each cell it passes, near the cell's middle.
  const h = 3 / 19;
  for (const [a, b] of [
    [0, 1],
    [0, 2],
    [1, 2],
  ] as const) {
    const free = 3 - a - b;
    const along = cube.vertices
      .filter((p) => Math.abs(p[a] - 1) < 1e-12 && Math.abs(p[b] - 1) < 1e-12)
      .map((p) => p[free])
      .toSorted((x, y) => x - y);
    expect(along[0]).toBeCloseTo(-1, 12);
    expect(along.at(-1)).toBeCloseTo(1, 12);
    for (let k = 1; k < along.length; k++) expect(along[k]! - along[k - 1]!).toBeLessThan(2 * h);
  }
  // Each triangle is flat on a face, wound outward, and lit by that face's normal at all three corners.
  faceNormals(cube).forEach((n, t) => {
    const size = Math.hypot(n[0]!, n[1]!, n[2]!);
    if (size === 0) return;
    const axis = [0, 1, 2].find((k) => Math.abs(Math.abs(n[k]!) - size) < 1e-9 * size)!;
    expect(axis).toBeDefined();
    const [a] = cube.triangles[t]!;
    expect(Math.sign(n[axis]!)).toBe(Math.sign(cube.vertices[a]![axis]!));
    for (const v of cube.triangles[t]!) {
      expect(cube.normals[v]![axis]! * Math.sign(n[axis]!)).toBeCloseTo(1, 12);
      expect(Math.hypot(...cube.normals[v]!)).toBeCloseTo(1, 12);
    }
  });
  expect(volume(cube)).toBeCloseTo(8, 10);
  expect(area(cube)).toBeCloseTo(24, 10);
  // The one function's mesh cuts the edges off.
  const cut = regionSurface(joinedMargin(gaps, ALL));
  expect(closedEuler(cut)).toBe(2);
  expect(volume(cut)).toBeLessThan(7.95);
  // The crease costs a few triangles a cell it passes, not a finer grid.
  expect(cube.triangles.length).toBeLessThan(1.5 * cut.triangles.length);
});

test("a cube whose faces are on the grid's nodes stays closed and whole", () => {
  for (const n of [13, 31]) {
    const cube = creasedRegionSurface(over(CUBE, cubeBox(1.5), n), ALL);
    expect(closedEuler(cube)).toBe(2);
    expect(volume(cube)).toBeCloseTo(8, 9);
    for (const p of cube.vertices) expect(Math.abs(Math.max(...p.map(Math.abs)) - 1)).toBeLessThan(1e-12);
  }
});

test("a cylinder between two planes: flat ends, and a rim on the cylinder", () => {
  const ranges: [Range, Range, Range] = [
    [-1.3, 1.3],
    [-1.3, 1.3],
    [-0.4, 1.4],
  ];
  const gaps = over([(x, y) => 1 - (x * x + y * y), (_x, _y, z) => z, (_x, _y, z) => 1 - z], ranges, 20);
  const tree: GapTree = ["Min", 0, ["Min", 1, 2]];
  const can = creasedRegionSurface(gaps, tree);
  expect(closedEuler(can)).toBe(2);
  const h = 2.6 / 19;
  const radius = (p: readonly number[]): number => Math.hypot(p[0]!, p[1]!);
  for (const p of can.vertices) {
    expect(p[2]).toBeGreaterThan(-1e-12);
    expect(p[2]).toBeLessThan(1 + 1e-12);
    // The side is the chords' error inside the cylinder, and the rim, where tangent planes meet, as far outside it.
    expect(radius(p)).toBeLessThan(1 + (h * h) / 4);
    if (p[2] > 1e-9 && p[2] < 1 - 1e-9) expect(radius(p)).toBeGreaterThan(1 - (h * h) / 6);
  }
  for (const end of [0, 1]) {
    const rim = can.vertices.filter((p) => Math.abs(p[2] - end) < 1e-12 && radius(p) > 1 - h * h);
    // The rim goes around: a vertex in every twelfth of a turn.
    const turns = new Set(rim.map((p) => Math.floor((Math.atan2(p[1], p[0]) / Math.PI + 1) * 6) % 12));
    expect(turns.size).toBe(12);
    // An end's vertices carry the plane's normal, and the side's at the same points the cylinder's.
    const lit = can.vertices.flatMap((p, k) => (rim.includes(p) ? [can.normals[k]!] : []));
    expect(lit.some((n) => Math.abs(n[2]) === 1)).toBe(true);
    expect(lit.some((n) => Math.abs(n[2]) < 1e-9)).toBe(true);
    expect(lit.every((n) => Math.abs(n[2]) === 1 || Math.abs(n[2]) < 1e-9)).toBe(true);
  }
  const cut = regionSurface(joinedMargin(gaps, tree));
  expect(volume(can) / Math.PI).toBeGreaterThan(0.985);
  expect(volume(can) / Math.PI).toBeLessThan(1.005);
  expect(volume(can)).toBeGreaterThan(volume(cut) + 0.02);
});

test("Or and Not crease too: a cube less a quarter has an edge inward along its axis", () => {
  // |x|, |y|, |z| <= 1 and not (x >= 0 and y >= 0).
  const gaps = over([...CUBE, (x) => x, (_x, y) => y], cubeBox(1.5), 20);
  const tree: GapTree = ["Min", 0, 1, 2, ["Negate", ["Min", 3, 4]]];
  const less = creasedRegionSurface(gaps, tree);
  expect(closedEuler(less)).toBe(2);
  expect(volume(less)).toBeCloseTo(6, 10);
  // The cube's 24 less a quarter of its top and bottom: the cut's two faces are the halves of the sides it takes.
  expect(area(less)).toBeCloseTo(22, 10);
  const axis = less.vertices.filter((p) => Math.abs(p[0]) < 1e-12 && Math.abs(p[1]) < 1e-12);
  expect(axis.some((p) => near(p, [0, 0, 1]))).toBe(true);
  expect(axis.some((p) => near(p, [0, 0, -1]))).toBe(true);
  expect(axis.length).toBeGreaterThan(20);
  // The faces of the cut face out of the region: toward +x on the plane y = 0, and toward +y on x = 0.
  less.vertices.forEach((p, k) => {
    const n = less.normals[k]!;
    if (Math.abs(p[1]) < 1e-12 && p[0] > 0.1 && p[0] < 0.9 && Math.abs(p[2]) < 0.9) expect(n[1]).toBeCloseTo(1, 12);
    if (Math.abs(p[0]) < 1e-12 && p[1] > 0.1 && p[1] < 0.9 && Math.abs(p[2]) < 0.9) expect(n[0]).toBeCloseTo(1, 12);
  });
  // A union's edge: two slabs crossed.
  const crossed = creasedRegionSurface(over(CUBE, cubeBox(1.5), 20), ["Min", 2, ["Max", 0, 1]]);
  expect(closedEuler(crossed)).toBe(2);
  // Each slab is 2 by 3 by 2 in the box, and they share a 2 by 2 by 2 cube.
  expect(volume(crossed)).toBeCloseTo(16, 10);
});

test("a prism that passes the walls: its ends are squares on them, corners and all", () => {
  const ranges: [Range, Range, Range] = [
    [-1.5, 1.5],
    [-1.5, 1.5],
    [-1, 1],
  ];
  const prism = creasedRegionSurface(over(CUBE.slice(0, 2), ranges, 20), ["Min", 0, 1]);
  expect(closedEuler(prism)).toBe(2);
  expect(volume(prism)).toBeCloseTo(8, 10);
  expect(area(prism)).toBeCloseTo(24, 10);
  for (const corner of CORNERS) expect(prism.vertices.some((p) => near(p, corner))).toBe(true);
  // A corner is a vertex of three faces: the wall's, with the wall's own normal, and the two sides'.
  const top = prism.vertices.flatMap((p, k) => (near(p, [1, 1, 1]) ? [prism.normals[k]!] : []));
  expect(top.some((n) => n[2] === 1)).toBe(true);
  expect(top.some((n) => Math.abs(n[0] - 1) < 1e-12)).toBe(true);
  expect(top.some((n) => Math.abs(n[1] - 1) < 1e-12)).toBe(true);
});

test("one gap alone is the plain mesh's surface, and the joined margin is the tree's value at each node", () => {
  const ball: Gap = (x, y, z) => 1 - (x * x + y * y + z * z);
  const gaps = over([ball, (_x, _y, z) => -z], cubeBox(0.8), 13);
  const joined = joinedMargin(gaps, ["Max", ["Negate", 0], 1]);
  Array.from(joined.values).forEach((value, n) =>
    expect(value).toBe(Math.max(-gaps[0]!.values[n]!, gaps[1]!.values[n]!)),
  );
  const [creased, plain] = [creasedRegionSurface([gaps[0]!], 0), regionSurface(gaps[0]!)];
  expect(closedEuler(creased)).toBe(2);
  expect(creased.triangles.length).toBe(plain.triangles.length);
  expect(volume(creased)).toBeCloseTo(volume(plain), 10);
  expect(
    creasedRegionSurface(
      over(
        [ball],
        [
          [0, 1],
          [0, 1],
          [0, 1],
        ],
        1,
      ),
      0,
    ).triangles,
  ).toEqual([]);
});
