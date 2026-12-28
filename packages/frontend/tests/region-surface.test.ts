// The closed boundary of a region sampled on a box grid (`region-surface.ts`): the margin's zero level inside the
// box and flat caps on the walls the region reaches, as one closed surface wound outward.

import { expect, test } from "vite-plus/test";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import { type Isosurface, sampleScalarGrid } from "../src/isosurface.ts";
import { regionSurface } from "../src/region-surface.ts";

type Margin = (x: number, y: number, z: number) => number;

const over = (f: Margin, [lo, hi]: readonly [number, number], n: number) => {
  const axis = gridAxis(lo, hi, n);
  return sampleScalarGrid(f, axis, axis, axis);
};
const ball: Margin = (x, y, z) => 1 - (x * x + y * y + z * z);

/** The mesh with the vertices at one position made one: a cap's rim repeats the positions of the boundary's. */
function welded(surface: Isosurface): { count: number; triangles: number[][] } {
  const known = new Map<string, number>();
  const index = surface.vertices.map((p) => {
    const key = p.join(",");
    if (!known.has(key)) known.set(key, known.size);
    return known.get(key)!;
  });
  return { count: known.size, triangles: surface.triangles.map((t) => t.map((v) => index[v]!)) };
}

/** How many triangles use each directed edge of the welded mesh, and each undirected one. */
function edges(surface: Isosurface): { directed: number[]; undirected: number[]; euler: number } {
  const { count, triangles } = welded(surface);
  const [directed, undirected] = [new Map<string, number>(), new Map<string, number>()];
  for (const t of triangles)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k]!, t[(k + 1) % 3]!];
      directed.set(`${a}>${b}`, (directed.get(`${a}>${b}`) ?? 0) + 1);
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      undirected.set(key, (undirected.get(key) ?? 0) + 1);
    }
  return {
    directed: [...directed.values()],
    undirected: [...undirected.values()],
    euler: count - undirected.size + triangles.length,
  };
}

/** A closed surface wound one way: every edge is in two triangles, once each way. */
function expectClosed(surface: Isosurface): void {
  const { directed, undirected } = edges(surface);
  expect(new Set(undirected)).toEqual(new Set([2]));
  expect(new Set(directed)).toEqual(new Set([1]));
}

/** The volume a closed surface wound outward holds: a sixth of the sum of its triangles' triple products. */
const volume = (surface: Isosurface): number =>
  surface.triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    return (
      sum +
      (p[0] * (q[1] * r[2] - q[2] * r[1]) + p[1] * (q[2] * r[0] - q[0] * r[2]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6
    );
  }, 0);

const onWall = (p: readonly number[], lo: number, hi: number): boolean => p.some((c) => c === lo || c === hi);

test("a ball strictly inside the box is a closed surface of Euler characteristic 2, wound outward", () => {
  const surface = regionSurface(over(ball, [-1.3, 1.3], 24));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(2);
  // No vertex repeats a position: nothing is on a wall, so there is no cap.
  expect(welded(surface).count).toBe(surface.vertices.length);
  const h = 2.6 / 23;
  surface.vertices.forEach((p, k) => {
    expect(Math.abs(Math.hypot(...p) - 1)).toBeLessThan((h * h) / 6);
    const n = surface.normals[k]!;
    expect(Math.hypot(...n)).toBeCloseTo(1, 12);
    expect((n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / Math.hypot(...p)).toBeGreaterThan(0.99);
  });
  // The mesh is inscribed, so it holds a little less than the ball.
  expect(volume(surface)).toBeGreaterThan(0.98 * ((4 / 3) * Math.PI));
  expect(volume(surface)).toBeLessThan((4 / 3) * Math.PI);
});

test("a ball that passes the walls is capped there: closed, Euler characteristic 2, flat caps with the walls' normals", () => {
  // Radius 1 in a box of half-side 0.8: each wall cuts a disk off the ball, and the disks do not meet.
  const surface = regionSurface(over(ball, [-0.8, 0.8], 21));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(2);
  const h = 1.6 / 20;
  for (const p of surface.vertices) {
    expect(p.every((c) => Math.abs(c) <= 0.8)).toBe(true);
    if (!onWall(p, -0.8, 0.8)) expect(Math.abs(Math.hypot(...p) - 1)).toBeLessThan((h * h) / 6);
    else expect(Math.hypot(...p)).toBeLessThan(1 + (h * h) / 6);
  }
  const flat = surface.triangles.filter((t) =>
    [0, 1, 2].some((axis) => t.every((v) => Math.abs(surface.vertices[v]![axis]!) === 0.8)),
  );
  expect(flat.length).toBeGreaterThan(6 * 20);
  for (const t of flat) {
    const axis = [0, 1, 2].find((a) => t.every((v) => Math.abs(surface.vertices[v]![a]!) === 0.8))!;
    const out = [0, 0, 0];
    out[axis] = Math.sign(surface.vertices[t[0]]![axis]!);
    for (const v of t) expect(surface.normals[v]).toEqual(out);
  }
  // A cap is a disk of radius 0.6: six of them, to the grid's error at the rim.
  const area = flat.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [surface.vertices[a]!, surface.vertices[b]!, surface.vertices[c]!];
    const [u, v] = [q.map((x, k) => x - p[k]!), r.map((x, k) => x - p[k]!)];
    return (
      sum + Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2
    );
  }, 0);
  expect(area / (6 * Math.PI * 0.36)).toBeGreaterThan(0.97);
  expect(area / (6 * Math.PI * 0.36)).toBeLessThan(1);
});

test("a region that fills the box is the box: twelve triangles a wall's cell, and the box's volume", () => {
  const surface = regionSurface(over(() => 1, [0, 2], 5));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(2);
  expect(surface.triangles.length).toBe(6 * 4 * 4 * 2);
  expect(volume(surface)).toBeCloseTo(8, 12);
  // A corner of the box is a vertex of three walls, each with its own normal.
  expect(surface.vertices.filter((p) => p.every((c) => c === 0)).length).toBe(3);
});

test("a half-space is capped on five walls and cut flat on the sixth side", () => {
  const surface = regionSurface(over((x, y, z) => 0.5 - z + 0.25 * x, [-1, 1], 9));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(2);
  // Under the plane z = 0.5 + x/4 over a square of side 2: the mean height above z = -1 is 1.5.
  expect(volume(surface)).toBeCloseTo(6, 12);
  for (const p of surface.vertices) expect(onWall(p, -1, 1) || Math.abs(0.5 - p[2] + 0.25 * p[0]) < 1e-12).toBe(true);
});

test("a box less a ball has two surfaces: the walls, and the hole wound the other way", () => {
  const surface = regionSurface(over((x, y, z) => -ball(x, y, z), [-1.3, 1.3], 24));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(4);
  const held = volume(surface);
  expect(held).toBeGreaterThan(2.6 ** 3 - (4 / 3) * Math.PI);
  expect(held).toBeLessThan(2.6 ** 3 - 0.98 * (4 / 3) * Math.PI);
  // The hole's normals point into the ball, out of the region.
  surface.vertices.forEach((p, k) => {
    if (onWall(p, -1.3, 1.3)) return;
    const n = surface.normals[k]!;
    expect((n[0] * p[0] + n[1] * p[1] + n[2] * p[2]) / Math.hypot(...p)).toBeLessThan(-0.99);
  });
});

test("a margin that is 0 at a node is outside there: a region of no volume has no surface", () => {
  // z <= 0 over a box from z = 0: the margin is 0 on the floor and negative above.
  expect(regionSurface(over((x, y, z) => -z, [0, 1], 5))).toEqual({ vertices: [], normals: [], triangles: [] });
  // z >= 0 over the same box is the box.
  const full = regionSurface(over((x, y, z) => z, [0, 1], 5));
  expectClosed(full);
  expect(volume(full)).toBeCloseTo(1, 12);
});

test("a ball that touches the walls at nodes stays closed", () => {
  // Nodes at multiples of 0.125 over the ball's own box: the six points of tangency are nodes.
  const surface = regionSurface(over(ball, [-1, 1], 17));
  expectClosed(surface);
  expect(edges(surface).euler).toBe(2);
  for (const [a, b, c] of surface.triangles) expect(new Set([a, b, c]).size).toBe(3);
});

test("a margin that is not a number is outside, and an infinite one is inside or outside by its sign", () => {
  const margin: Margin = (x, y, z) =>
    z < -0.5 ? Number.NaN : y > 0.5 ? -Infinity : x > 0.5 ? Infinity : ball(x, y, z);
  const surface = regionSurface(over(margin, [-0.8, 0.8], 13));
  expectClosed(surface);
  expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
  expect(surface.normals.flat().every(Number.isFinite)).toBe(true);
  expect(surface.vertices.every((p) => p[2] > -0.55 && p[1] < 0.55)).toBe(true);
  // The far wall is the grid's last node, which rounding may leave beside 0.8.
  const wall = gridAxis(-0.8, 0.8, 13)[12]!;
  expect(surface.vertices.some((p) => p[0] === wall)).toBe(true);
});

test("a grid with no cell has no surface", () => {
  expect(regionSurface(sampleScalarGrid(() => 1, [0], [0, 1], [0, 1])).triangles).toEqual([]);
});
