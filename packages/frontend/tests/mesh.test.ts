// The mesh builder (`mesh.ts`): welded seams hold the topology (a sphere is 2, a torus 0), the normals of
// a sphere are unit and outward, and a patch with no value leaves a hole and nothing else.

import { expect, test } from "vite-plus/test";
import { boundaryLoops, eulerCharacteristic, meshOfGrid, type PointGrid, type Vertex3 } from "../src/mesh.ts";

const TAU = 2 * Math.PI;
const span = (lo: number, hi: number, n: number): number[] =>
  Array.from({ length: n }, (_, k) => lo + ((hi - lo) * k) / (n - 1));
const gridOf = (us: number[], vs: number[], f: (u: number, v: number) => Vertex3): Vertex3[][] =>
  vs.map((v) => us.map((u) => f(u, v)));

/** A sphere by `(θ, φ)`: `u` is the polar angle, so its first and last columns are the poles. */
const sphere = (nu = 17, nv = 24): PointGrid =>
  gridOf(span(0, Math.PI, nu), span(0, TAU, nv), (t, p) => [
    Math.sin(t) * Math.cos(p),
    Math.sin(t) * Math.sin(p),
    Math.cos(t),
  ]);

const torus = (n = 20): PointGrid =>
  gridOf(span(0, TAU, n), span(0, TAU, n), (u, v) => [
    (2 + Math.cos(v)) * Math.cos(u),
    (2 + Math.cos(v)) * Math.sin(u),
    Math.sin(v),
  ]);

test("a sphere is a closed mesh: Euler characteristic 2, its poles one vertex each", () => {
  const mesh = meshOfGrid(sphere(), { wrapV: true });
  expect(eulerCharacteristic(mesh)).toBe(2);
  // (nu - 2) rings of (nv - 1) welded vertices, and two poles.
  expect(mesh.vertices.length).toBe(15 * 23 + 2);
  // Each pole's quads are triangles.
  expect(mesh.faces.filter((f) => f.length === 3).length).toBe(2 * 23);
});

test("a torus is a closed mesh: Euler characteristic 0, every vertex welded across both seams", () => {
  const mesh = meshOfGrid(torus(), { wrapU: true, wrapV: true });
  expect(eulerCharacteristic(mesh)).toBe(0);
  expect(mesh.vertices.length).toBe(19 * 19);
  expect(mesh.faces.every((f) => f.length === 4)).toBe(true);
});

test("without the seam flags a seam is a crack, and the topology says so", () => {
  expect(eulerCharacteristic(meshOfGrid(torus()))).not.toBe(0);
  expect(eulerCharacteristic(meshOfGrid(sphere()))).not.toBe(2);
});

test("the normals of a sphere are unit and point outward", () => {
  const mesh = meshOfGrid(sphere(), { wrapV: true });
  mesh.vertices.forEach((p, k) => {
    const n = mesh.normals[k]!;
    expect(Math.hypot(...n)).toBeCloseTo(1, 12);
    expect(n[0] * p[0] + n[1] * p[1] + n[2] * p[2]).toBeGreaterThan(0.99);
  });
});

test("the normals of a torus point away from the tube's core, across the seams too", () => {
  const mesh = meshOfGrid(torus(), { wrapU: true, wrapV: true });
  mesh.vertices.forEach((p, k) => {
    const n = mesh.normals[k]!;
    const ring = Math.hypot(p[0], p[1]);
    const out: Vertex3 = [(p[0] / ring) * (ring - 2), (p[1] / ring) * (ring - 2), p[2]];
    expect(n[0] * out[0] + n[1] * out[1] + n[2] * out[2]).toBeGreaterThan(0.98);
  });
});

test("a patch with no value is a hole: its faces go, every other face stays", () => {
  const whole = meshOfGrid(torus(12), { wrapU: true, wrapV: true });
  const holey = torus(12).map((row) => [...row]);
  holey[5]![5] = [Number.NaN, 0, 0];
  const mesh = meshOfGrid(holey, { wrapU: true, wrapV: true });
  // The four cells around the node, and nothing else.
  expect(mesh.faces.length).toBe(whole.faces.length - 4);
  expect(mesh.vertices.every((p) => p.every(Number.isFinite))).toBe(true);
  expect(mesh.normals.every((n) => n.every(Number.isFinite))).toBe(true);
});

test("a pole row makes triangles, and a quad with no area is dropped", () => {
  const mesh = meshOfGrid([
    [
      [0, 0, 0],
      [0, 0, 0],
      [0, 0, 0],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [2, 2, 0],
    ],
  ]);
  expect(mesh.faces.map((f) => f.length)).toEqual([3]);
  const line = meshOfGrid([
    [
      [0, 0, 0],
      [1, 0, 0],
    ],
    [
      [2, 0, 0],
      [3, 0, 0],
    ],
  ]);
  expect(line.faces).toEqual([]);
});

const mobius = (nu = 24, nv = 7): PointGrid =>
  gridOf(span(0, TAU, nu), span(-0.5, 0.5, nv), (u, w) => [
    (1 + w * Math.cos(u / 2)) * Math.cos(u),
    (1 + w * Math.cos(u / 2)) * Math.sin(u),
    w * Math.sin(u / 2),
  ]);

/** The figure-eight Klein bottle: its `u` seam closes reversed in `v`, its `v` seam as it is. */
const klein = (n = 24): PointGrid =>
  gridOf(span(0, TAU, n), span(0, TAU, n), (u, v) => {
    const r = 2 + Math.cos(u / 2) * Math.sin(v) - Math.sin(u / 2) * Math.sin(2 * v);
    return [r * Math.cos(u), r * Math.sin(u), Math.sin(u / 2) * Math.sin(v) + Math.cos(u / 2) * Math.sin(2 * v)];
  });

test("a reversed seam keeps a vertex on each side, each with its own side's unit normal", () => {
  const mesh = meshOfGrid(mobius(), { wrapU: true });
  // Nothing is welded across the half twist: every node is a vertex.
  expect(mesh.vertices.length).toBe(24 * 7);
  expect(mesh.sewn.length).toBe(7);
  for (const n of mesh.normals) expect(Math.hypot(...n)).toBeCloseTo(1, 9);
  for (const [a, b] of mesh.sewn) {
    // Same point, opposite sides: the normals are opposite, not averaged to nothing.
    expect(
      Math.hypot(...(mesh.vertices[a]!.map((c, k) => c - mesh.vertices[b]![k]!) as unknown as Vertex3)),
    ).toBeLessThan(1e-9);
    const [p, q] = [mesh.normals[a]!, mesh.normals[b]!];
    expect(p[0] * q[0] + p[1] * q[1] + p[2] * q[2]).toBeLessThan(-0.9);
  }
});

test("a Möbius strip has characteristic 0 and one boundary loop, a cylinder two", () => {
  const strip = meshOfGrid(mobius(), { wrapU: true });
  expect(eulerCharacteristic(strip)).toBe(0);
  expect(boundaryLoops(strip)).toBe(1);
  const cylinder = meshOfGrid(
    gridOf(span(0, TAU, 24), span(-0.5, 0.5, 7), (u, w) => [Math.cos(u), Math.sin(u), w]),
    { wrapU: true },
  );
  expect(eulerCharacteristic(cylinder)).toBe(0);
  expect(boundaryLoops(cylinder)).toBe(2);
});

test("the figure-eight Klein bottle has characteristic 0 and no boundary", () => {
  const bottle = meshOfGrid(klein(), { wrapU: true, wrapV: true });
  expect(eulerCharacteristic(bottle)).toBe(0);
  expect(boundaryLoops(bottle)).toBe(0);
  expect(boundaryLoops(meshOfGrid(torus(), { wrapU: true, wrapV: true }))).toBe(0);
});

test("only seams and poles weld: a crossing that lands on grid nodes keeps its vertices", () => {
  // A figure-eight curve swept along z: its crossing at u = π is node 12 of 25, on the point where the seam closes.
  const eight = meshOfGrid(
    gridOf(span(0, TAU, 25), span(0, 1, 5), (u, z) => [Math.sin(u), Math.sin(u) * Math.cos(u), z]),
    { wrapU: true },
  );
  // Welded across the seam, 24 columns of 5; the crossing node is not welded to them.
  expect(eight.vertices.length).toBe(24 * 5);
  const crossing = eight.vertices.filter((p) => Math.hypot(p[0], p[1]) < 1e-9);
  // The seam column and the crossing column are both at the origin: two vertices per row.
  expect(crossing.length).toBe(2 * 5);
});

test("a seam off by half the tolerance welds, whichever hash bucket its points fall in", () => {
  for (const shift of [0, 0.013, 0.37, 0.5, 1.1, 2.9, 7.3]) {
    const grid = torus(12).map((row) => row.map((p): Vertex3 => [p[0] + shift, p[1] - shift, p[2] + shift / 3]));
    const diagonal = Math.hypot(6 + 1, 6 + 1, 2);
    const off = 0.5 * 1e-7 * diagonal;
    const nudged = grid.map((row) => row.map((p, i): Vertex3 => (i === row.length - 1 ? [p[0] + off, p[1], p[2]] : p)));
    const mesh = meshOfGrid(nudged, { wrapU: true, wrapV: true });
    expect(eulerCharacteristic(mesh), `shift ${shift}`).toBe(0);
    expect(mesh.vertices.length).toBe(11 * 11);
  }
});
