// A mesh trimmed to a region (`surface-trim.ts`): what is kept is where the margin is not negative, a triangle the
// region's edge crosses is cut where the margin is zero, and the two sides of a cut edge share its point.

import { expect, test } from "vite-plus/test";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import { type Isosurface, isosurface, sampleScalarGrid } from "../src/isosurface.ts";
import { trimSurface } from "../src/surface-trim.ts";

const axis = gridAxis(-1.3, 1.3, 12);
const sphere = isosurface(
  sampleScalarGrid((x, y, z) => x * x + y * y + z * z - 1, axis, axis, axis),
  0,
);
const area = (mesh: Isosurface): number =>
  mesh.triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [mesh.vertices[a]!, mesh.vertices[b]!, mesh.vertices[c]!];
    const [u, v] = [q.map((w, k) => w - p[k]!), r.map((w, k) => w - p[k]!)];
    return (
      sum + Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2
    );
  }, 0);
/** How many triangles are on each edge. */
const edgeCounts = (mesh: Isosurface): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const t of mesh.triangles)
    t.forEach((a, n) => {
      const b = t[(n + 1) % 3]!;
      const key = `${Math.min(a, b)}-${Math.max(a, b)}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
  return counts;
};

test("a margin that holds everywhere keeps the mesh, and one that holds nowhere keeps nothing", () => {
  expect(
    trimSurface(
      sphere,
      sphere.vertices.map(() => 1),
    ),
  ).toEqual(sphere);
  for (const outside of [-1, Number.NaN]) {
    const none = trimSurface(
      sphere,
      sphere.vertices.map(() => outside),
    );
    expect(none).toEqual({ vertices: [], normals: [], triangles: [] });
  }
});

test("a triangle the edge crosses is cut where the margin is zero: the two halves make the whole", () => {
  // A plane through no vertex: every crossed triangle is cut into a triangle and a quadrilateral.
  const margin = (p: readonly number[]): number => p[2]! - 0.3 * p[0]! - 0.0137;
  const upper = trimSurface(sphere, sphere.vertices.map(margin));
  const lower = trimSurface(
    sphere,
    sphere.vertices.map((p) => -margin(p)),
  );
  for (const p of upper.vertices) expect(margin(p)).toBeGreaterThan(-1e-12);
  for (const p of lower.vertices) expect(margin(p)).toBeLessThan(1e-12);
  expect(area(upper) + area(lower)).toBeCloseTo(area(sphere), 10);
  expect(upper.triangles.length + lower.triangles.length).toBeGreaterThan(sphere.triangles.length);
  expect(upper.normals.length).toBe(upper.vertices.length);
  for (const n of upper.normals) expect(Math.hypot(n[0], n[1], n[2])).toBeCloseTo(1, 12);
  // A triangle keeps its winding: its normal is still along its vertices'.
  for (const [a, b, c] of upper.triangles) {
    const [p, q, r] = [upper.vertices[a]!, upper.vertices[b]!, upper.vertices[c]!];
    const [u, v] = [q.map((w, k) => w - p[k]!), r.map((w, k) => w - p[k]!)];
    const face = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
    const n = upper.normals[a]!;
    expect(face[0]! * n[0] + face[1]! * n[1] + face[2]! * n[2]).toBeGreaterThan(0);
  }
});

test("no cracks: a cut edge's point is shared, and the trimmed mesh is open only along the cut", () => {
  const margin = (p: readonly number[]): number => p[2]! - 0.3 * p[0]! - 0.0137;
  const upper = trimSurface(sphere, sphere.vertices.map(margin));
  expect(new Set(upper.vertices.map((p) => p.join(","))).size).toBe(upper.vertices.length);
  const rim = new Set<number>();
  for (const [key, count] of edgeCounts(upper)) {
    expect(count).toBeLessThanOrEqual(2);
    if (count === 1) for (const v of key.split("-")) rim.add(Number(v));
  }
  expect(rim.size).toBeGreaterThan(10);
  for (const v of rim) expect(Math.abs(margin(upper.vertices[v]!))).toBeLessThan(1e-12);
  expect(new Set(upper.triangles.flat()).size).toBe(upper.vertices.length);
});

test("a margin of zero at a vertex is inside, and makes no second vertex there", () => {
  const square: Isosurface = {
    vertices: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ],
    normals: [0, 1, 2, 3].map(() => [0, 0, 1] as const),
    triangles: [
      [0, 1, 2],
      [0, 2, 3],
    ],
  };
  // The margin `y - x` is zero along the diagonal the two triangles share: the upper one is kept as it is.
  const half = trimSurface(
    square,
    square.vertices.map((p) => p[1] - p[0]),
  );
  expect(half.triangles.length).toBe(1);
  expect(half.vertices).toEqual([
    [0, 0, 0],
    [1, 1, 0],
    [0, 1, 0],
  ]);
  // A corner alone on the edge closes its triangles to nothing, and is left out.
  const corner = trimSurface(
    square,
    square.vertices.map((p) => -p[0] - p[1]),
  );
  expect(corner).toEqual({ vertices: [], normals: [], triangles: [] });
});
