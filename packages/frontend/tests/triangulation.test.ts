import { expect, test } from "vite-plus/test";
import { delaunay, type Pair } from "../src/triangulation.ts";

const area = (a: Pair, b: Pair, c: Pair): number => ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;

/** A fixed pseudo-random cloud (a linear congruential sequence), so the check is the same on every run. */
function cloud(n: number): Pair[] {
  let seed = 12345;
  const next = (): number => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return Array.from({ length: n }, () => [next() * 10, next() * 4] as const);
}

const inCircle = (a: Pair, b: Pair, c: Pair, p: Pair): number => {
  const [ax, ay, bx, by, cx, cy] = [a[0] - p[0], a[1] - p[1], b[0] - p[0], b[1] - p[1], c[0] - p[0], c[1] - p[1]];
  return (
    (ax * ax + ay * ay) * (bx * cy - cx * by) -
    (bx * bx + by * by) * (ax * cy - cx * ay) +
    (cx * cx + cy * cy) * (ax * by - bx * ay)
  );
};

test("no triangle without three points not on a line", () => {
  expect(delaunay([])).toEqual([]);
  expect(delaunay([[0, 0]])).toEqual([]);
  expect(
    delaunay([
      [0, 0],
      [1, 1],
    ]),
  ).toEqual([]);
  expect(
    delaunay([
      [0, 0],
      [1, 1],
      [2, 2],
      [3, 3],
    ]),
  ).toEqual([]);
});

test("a square and its middle make four counterclockwise triangles that tile it", () => {
  const points: Pair[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
    [0.5, 0.5],
  ];
  const triangles = delaunay(points);
  expect(triangles).toHaveLength(4);
  for (const [a, b, c] of triangles) expect(area(points[a]!, points[b]!, points[c]!)).toBeGreaterThan(0);
  expect(triangles.reduce((sum, [a, b, c]) => sum + area(points[a]!, points[b]!, points[c]!), 0)).toBeCloseTo(1, 12);
});

test("every circumcircle of a cloud is empty, and the triangles tile its hull", () => {
  const points = cloud(120);
  const triangles = delaunay(points);
  for (const [a, b, c] of triangles) {
    expect(area(points[a]!, points[b]!, points[c]!)).toBeGreaterThan(0);
    points.forEach((p, k) => {
      if (k !== a && k !== b && k !== c) expect(inCircle(points[a]!, points[b]!, points[c]!, p)).toBeLessThan(1e-9);
    });
  }
  // The triangles share edges pairwise inside and once on the hull: Euler's 2n - 2 - h triangles.
  const edges = new Map<string, number>();
  for (const [a, b, c] of triangles)
    for (const [u, v] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const key = u < v ? `${u},${v}` : `${v},${u}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  const hull = [...edges.values()].filter((n) => n === 1).length;
  expect([...edges.values()].every((n) => n <= 2)).toBe(true);
  expect(triangles).toHaveLength(2 * points.length - 2 - hull);
});

test("a lattice (every cell cocircular) still tiles with unit-area halves", () => {
  const points: Pair[] = Array.from({ length: 25 }, (_, k) => [k % 5, Math.floor(k / 5)] as const);
  const triangles = delaunay(points);
  expect(triangles).toHaveLength(32);
  expect(triangles.reduce((sum, [a, b, c]) => sum + area(points[a]!, points[b]!, points[c]!), 0)).toBeCloseTo(16, 9);
});
