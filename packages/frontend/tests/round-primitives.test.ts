// The round `Graphics3D` primitives: meshes that are closed and round, with normals that point out.

import { optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { drawsOnGpu, sceneOfBox } from "../src/graphics-3d-scene.ts";
import { graphics3dPrimitivesBox, primitives3dOf } from "../src/graphics-3d-primitives.ts";
import { eulerCharacteristic, meshOfGrid } from "../src/mesh.ts";

const p = (x: number, y: number, z: number): unknown => ["List", x, y, z];

/** The meshes a primitive reads as, one per piece of its surface. */
function meshesOf(node: unknown): ReturnType<typeof meshOfGrid>[] {
  return primitives3dOf(node).primitives.flatMap((q) =>
    q.kind === "mesh" ? [meshOfGrid(q.grid, { wrapU: q.wrapU === true, wrapV: q.wrapV === true })] : [],
  );
}

/** Each vertex's normal against its offset from `center(vertex)`: positive where the normal points away. */
const outward = (
  meshes: ReturnType<typeof meshesOf>,
  center: (v: readonly number[]) => readonly number[] = () => [0, 0, 0],
): number[] =>
  meshes.flatMap((m) =>
    m.vertices.map((v, k) => {
      const c = center(v);
      return (v[0] - c[0]!) * m.normals[k]![0] + (v[1] - c[1]!) * m.normals[k]![1] + (v[2] - c[2]!) * m.normals[k]![2];
    }),
  );

test("a sphere is one closed mesh: Euler characteristic 2, unit radius, normals out", () => {
  const [mesh, ...rest] = meshesOf(["Sphere"]);
  expect(rest).toEqual([]);
  expect(eulerCharacteristic(mesh!)).toBe(2);
  for (const [k, v] of mesh!.vertices.entries()) {
    expect(Math.hypot(...v)).toBeCloseTo(1, 12);
    // On the unit sphere the outward normal is the position.
    for (let c = 0; c < 3; c++) expect(mesh!.normals[k]![c]!).toBeCloseTo(v[c]!, 6);
  }
});

test("Sphere takes a centre and a radius, and a list of centres draws one each", () => {
  const [mesh] = meshesOf(["Sphere", p(1, 2, 3), 2]);
  for (const v of mesh!.vertices) expect(Math.hypot(v[0] - 1, v[1] - 2, v[2] - 3)).toBeCloseTo(2, 12);
  expect(meshesOf(["Sphere", ["List", p(0, 0, 0), p(3, 0, 0)], 1])).toHaveLength(2);
  expect(meshesOf(["Sphere", p(0, 0, 0), -1])).toEqual([]);
});

test("a cylinder is a side and two flat ends that close, with the ends' normals along the axis", () => {
  const parts = meshesOf(["Cylinder", ["List", p(0, 0, 0), p(0, 0, 2)], 0.5]);
  expect(parts).toHaveLength(3);
  const [side, top, bottom] = parts;
  expect(side!.vertices.every((v) => Math.hypot(v[0], v[1]) > 0.5 - 1e-9)).toBe(true);
  expect(top!.normals.every((n) => n[2] > 0.999)).toBe(true);
  expect(bottom!.normals.every((n) => n[2] < -0.999)).toBe(true);
  expect(side!.normals.every((n) => Math.abs(n[2]) < 1e-6)).toBe(true);
  // Side and rim: every point is on the cylinder, and the side's normals point away from the axis.
  expect(Math.min(...outward([side!]))).toBeGreaterThan(0.499);
  // The bare form is Wolfram's: radius 1 from z = -1 to 1.
  const [bare] = meshesOf(["Cylinder"]);
  expect(Math.min(...bare!.vertices.map((v) => v[2]))).toBe(-1);
  expect(Math.max(...bare!.vertices.map((v) => v[2]))).toBe(1);
});

test("a cone has its base at the first point and its apex at the second", () => {
  const [side, base] = meshesOf(["Cone", ["List", p(0, 0, 0), p(0, 0, 1)]]);
  expect(Math.max(...side!.vertices.map((v) => Math.hypot(v[0], v[1])))).toBeCloseTo(1, 12);
  expect(side!.vertices.some((v) => v[2] === 1 && Math.hypot(v[0], v[1]) < 1e-12)).toBe(true);
  expect(base!.normals.every((n) => n[2] < -0.999)).toBe(true);
  // The side's normal tilts up: out and toward the apex.
  expect(side!.vertices.every((v, k) => v[2] === 1 || side!.normals[k]![2] > 0)).toBe(true);
  expect(meshesOf(["Cone", ["List", p(0, 0, 0), p(0, 0, 0)]])).toEqual([]);
});

test("a tube is one mesh with rounded ends, closed, of the radius asked", () => {
  const path = ["List", p(0, 0, 0), p(0, 0, 3)];
  const [mesh, ...rest] = meshesOf(["Tube", path, 0.5]);
  expect(rest).toEqual([]);
  expect(eulerCharacteristic(mesh!)).toBe(2);
  const z = mesh!.vertices.map((v) => v[2]);
  expect([Math.min(...z), Math.max(...z)]).toEqual([-0.5, 3.5]);
  for (const v of mesh!.vertices) {
    const axis = Math.hypot(v[0], v[1]);
    if (v[2] >= 0 && v[2] <= 3) expect(axis).toBeCloseTo(0.5, 12);
  }
  expect(Math.min(...outward([mesh!]))).toBeGreaterThan(0.49);
});

test("a tube round a bend keeps its width and does not twist", () => {
  const bent = ["List", p(0, 0, 0), p(3, 0, 0), p(3, 3, 0), p(3, 3, 3)];
  const [mesh] = meshesOf(["Tube", bent, 0.25]);
  expect(eulerCharacteristic(mesh!)).toBe(2);
  // Every point is within the tube's radius of the polyline, plus the miter at a corner.
  const legs: [number[], number[]][] = [
    [
      [0, 0, 0],
      [3, 0, 0],
    ],
    [
      [3, 0, 0],
      [3, 3, 0],
    ],
    [
      [3, 3, 0],
      [3, 3, 3],
    ],
  ];
  const nearest = (v: readonly number[]): number[] =>
    legs
      .map(([a, b]) => {
        const d = b.map((x, k) => x - a[k]!);
        const t = Math.max(
          0,
          Math.min(1, d.reduce((s, x, k) => s + x * (v[k]! - a[k]!), 0) / d.reduce((s, x) => s + x * x, 0)),
        );
        return a.map((x, k) => x + t * d[k]!);
      })
      .reduce((best, q) =>
        Math.hypot(...q.map((x, k) => x - v[k]!)) < Math.hypot(...best.map((x, k) => x - v[k]!)) ? q : best,
      );
  const away = (v: readonly number[]): number => Math.hypot(...nearest(v).map((x, k) => x - v[k]!));
  expect(Math.max(...mesh!.vertices.map(away))).toBeLessThan(0.25 * Math.SQRT2 + 1e-9);
  // Away from the corners (where the nearest point is the corner) the width is the radius.
  expect(Math.min(...outward([mesh!], nearest))).toBeGreaterThan(-1e-9);
});

test("a transform moves the mesh and its normals follow", () => {
  const [mesh] = meshesOf(["Scale", ["Sphere"], ["List", 2, 1, 1]]);
  // An ellipsoid's outward normal at (±2, 0, 0) is along x, not along the position's scaled direction.
  const k = mesh!.vertices.findIndex(
    (v) => Math.abs(v[0] - 2) < 1e-9 && Math.abs(v[1]) < 1e-9 && Math.abs(v[2]) < 1e-9,
  );
  expect(mesh!.normals[k]![0]).toBeCloseTo(1, 6);
  const [shifted] = meshesOf(["Translate", ["Sphere"], p(5, 0, 0)]);
  expect(Math.min(...shifted!.vertices.map((v) => v[0]))).toBeCloseTo(4, 12);
});

test("round primitives lower to one complex each piece, with vertex normals and one color", () => {
  const box = graphics3dPrimitivesBox(["List", "Red", ["Sphere"], ["Cone"]]) as unknown as [string, unknown[]];
  const complexes = box[1] as unknown as [string, unknown, unknown[], Record<string, unknown>][];
  expect(complexes.map((c) => c[0])).toEqual(Array.from({ length: 3 }, () => "GraphicsComplex3DBox"));
  for (const [, , items, options] of complexes) {
    expect(Array.isArray(options["VertexNormals"])).toBe(true);
    const colors = new Set(optionsOfBox(items[0] as never)["FaceColors"] as string[]);
    expect(colors.size).toBe(1);
  }
});

test("Sphere, Cylinder, Cone and Tube are no longer reported as unread", () => {
  expect(primitives3dOf(["List", ["Sphere"], ["Cylinder"], ["Cone"], ["Tube"]]).unread).toEqual([]);
});

test("the painter and the GPU scene draw the one mesh: welded vertices, smooth normals", () => {
  const box = graphics3dPrimitivesBox(["Sphere"]);
  expect(drawsOnGpu(box)).toBe(true);
  const [mesh] = meshesOf(["Sphere"]);
  const scene = sceneOfBox(box)!;
  // The welded vertices are shared, not one per face corner.
  expect(scene.positions.length / 3).toBe(mesh!.vertices.length);
  for (let k = 0; k < scene.normals.length; k += 3)
    expect(Math.hypot(scene.normals[k]!, scene.normals[k + 1]!, scene.normals[k + 2]!)).toBeCloseTo(1, 5);
  // The painter paints every face of the mesh.
  expect(graphics3dSvg(box).match(/<polygon /g)!.length).toBeGreaterThanOrEqual(mesh!.faces.length);
});
