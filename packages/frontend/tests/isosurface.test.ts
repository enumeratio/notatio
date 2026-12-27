// The level-surface mesher (`isosurface.ts`) on functions whose surfaces are known: every vertex is on the level
// to within the grid's error, the normals are the gradient's, and a closed surface inside the box has no edge
// that only one triangle stands on.

import { expect, test } from "vite-plus/test";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import { type Isosurface, isosurface, sampleScalarGrid } from "../src/isosurface.ts";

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

test("a sphere's vertices are at radius 1, and none is NaN", () => {
  // 1.3 over 24 samples puts no node on the sphere.
  const surface = isosurface(over(sphere, [-1.3, 1.3], 24));
  expect(surface.triangles.length).toBeGreaterThan(500);
  expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
  // The function is linear along an edge of length L to within L²/4, which is L²/8 of radius; a cell of side h
  // has diagonals of √3 h, so 3h²/8 to first order.
  const h = 2.6 / 23;
  for (const p of surface.vertices) expect(Math.abs(Math.hypot(...p) - 1)).toBeLessThan((h * h) / 2);
});

test("a sphere is closed: two triangles on every edge, Euler characteristic 2, and every vertex in a triangle", () => {
  const surface = isosurface(over(sphere, [-1.3, 1.3], 24));
  expect(new Set(edgeUses(surface))).toEqual(new Set([2]));
  expect(euler(surface)).toBe(2);
  expect(new Set(surface.triangles.flat()).size).toBe(surface.vertices.length);
});

test("a torus has Euler characteristic 0", () => {
  const surface = isosurface(over(torus, [-1.55, 1.55], 32));
  expect(new Set(edgeUses(surface))).toEqual(new Set([2]));
  expect(euler(surface)).toBe(0);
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
