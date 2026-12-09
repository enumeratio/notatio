import { expect, test } from "vite-plus/test";
import { polarToCartesian, samplePolar } from "../src/polarplot.ts";

// ---------------------------------------------------------------------------
// polarToCartesian
// ---------------------------------------------------------------------------

test("the four cardinal angles map to the axes", () => {
  expect(polarToCartesian(0, 1).x).toBeCloseTo(1, 9);
  expect(polarToCartesian(0, 1).y).toBeCloseTo(0, 9);
  expect(polarToCartesian(Math.PI / 2, 2).x).toBeCloseTo(0, 9);
  expect(polarToCartesian(Math.PI / 2, 2).y).toBeCloseTo(2, 9);
  expect(polarToCartesian(Math.PI, 1).x).toBeCloseTo(-1, 9);
});

test("a negative radius points the opposite way", () => {
  const a = polarToCartesian(0, -1);
  expect(a.x).toBeCloseTo(-1, 9);
  expect(a.y).toBeCloseTo(0, 9);
});

// ---------------------------------------------------------------------------
// samplePolar
// ---------------------------------------------------------------------------

test("sampling includes both endpoints", () => {
  const pts = samplePolar((t) => t, 0, 1, 3);
  expect(pts.map((p) => p.theta)).toEqual([0, 0.5, 1]);
  expect(pts.map((p) => p.r)).toEqual([0, 0.5, 1]);
});

test("a throwing or non-finite r comes back as NaN, not a dropped sample", () => {
  const pts = samplePolar((t) => (t === 0 ? Number.POSITIVE_INFINITY : 1), 0, 1, 3);
  expect(pts.length).toBe(3);
  expect(Number.isFinite(pts[0].r)).toBe(false);
  const thrown = samplePolar(
    () => {
      throw new Error("pole");
    },
    0,
    1,
    2,
  );
  expect(thrown.every((p) => Number.isNaN(p.r))).toBe(true);
});

test("the sample count is clamped to at least two", () => {
  expect(samplePolar(() => 1, 0, 1, 1).length).toBe(2);
});
