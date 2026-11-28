// The mesh builder (`mesh.ts`): welded seams hold the topology (a sphere is 2, a torus 0), the normals of
// a sphere are unit and outward, and a patch with no value leaves a hole and nothing else.

import { expect, test } from "vite-plus/test";
import { eulerCharacteristic, meshOfGrid, type Vertex3, type PointGrid } from "../src/mesh.ts";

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

test("a quad with two corners at one point is a triangle, and one with no area is dropped", () => {
  const mesh = meshOfGrid([
    [
      [0, 0, 0],
      [0, 0, 0],
      [1, 0, 0],
    ],
    [
      [0, 1, 0],
      [1, 1, 0],
      [2, 2, 0],
    ],
  ]);
  expect(mesh.faces.map((f) => f.length)).toEqual([3, 4]);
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

test("a Möbius strip's seam welds with its width reversed: a strip with one boundary, characteristic 0", () => {
  const strip = gridOf(span(0, TAU, 24), span(-0.5, 0.5, 7), (u, w) => [
    (1 + w * Math.cos(u / 2)) * Math.cos(u),
    (1 + w * Math.cos(u / 2)) * Math.sin(u),
    w * Math.sin(u / 2),
  ]);
  expect(eulerCharacteristic(meshOfGrid(strip, { wrapU: true }))).toBe(0);
});
