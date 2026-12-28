// `ComplexPlot3D`'s `RegionFunction`: a predicate of the point and the value there, both complex, as the portrait's
// is (`complex-region.ts`). Its margin at the grid's nodes trims the surface, the faces its rim crosses cut there.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { boundByOption } from "@notatio/formats/graphics-options";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { complexSurfaceBox, sampleComplexSurface } from "../src/complex-plot-3d.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";

const ce = declaredEngine();

const CUBIC = "ComplexPlot3D(z^3 - 1, (z, -2 - 2i, 2 + 2i)";

const jsonOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors, text).toEqual([]);
  return json;
};

/** The surface's faces, each a ring of `[x, y, |f|]`. */
const facesOf = (box: unknown): number[][][] => {
  const drawing = (box as { [k: number]: unknown })[1] as unknown[];
  const complex = drawing[0] as [string, number[][], unknown[]];
  expect(complex[0]).toBe("GraphicsComplex3DBox");
  const tagged = complex[2][0] as ["TagBox", unknown, string];
  expect(tagged[2]).toBe("Surface");
  const { Indices } = optionsOfBox(tagged[1] as never) as unknown as { Indices: number[][] };
  return Indices.map((face) => face.map((v) => complex[1][v]!));
};

const drawn = (option?: string): number[][][] =>
  facesOf(
    boxOfExample(ce, jsonOf(option === undefined ? `${CUBIC})` : `${CUBIC}, RegionFunction -> ${option})`) as never),
  );

/** The area a face covers of the plane. */
const areaOf = (face: readonly number[][]): number =>
  Math.abs(
    face.reduce(
      (sum, p, n) => sum + p[0]! * face[(n + 1) % face.length]![1]! - face[(n + 1) % face.length]![0]! * p[1]!,
      0,
    ),
  ) / 2;

test("a predicate of the point keeps the surface over its region, the faces on the rim cut there", () => {
  const whole = drawn();
  expect(whole.reduce((sum, face) => sum + areaOf(face), 0)).toBeCloseTo(16, 9);
  const disk = drawn("Abs(z) < 1");
  const radii = disk.flat().map(([x, y]) => Math.hypot(x!, y!));
  // |z| is convex along an edge, so a cut placed where its chord is 1 lies inside the circle, just.
  expect(Math.max(...radii)).toBeLessThanOrEqual(1 + 1e-9);
  expect(Math.max(...radii)).toBeGreaterThan(0.99);
  // Cut, not dropped: the cells wholly inside cover a tenth less than the disk.
  const area = disk.reduce((sum, face) => sum + areaOf(face), 0);
  expect(area).toBeLessThanOrEqual(Math.PI);
  expect(area).toBeGreaterThan(Math.PI * 0.99);
  expect(disk.some((face) => face.length !== 4)).toBe(true);
  // A Function names the point itself.
  expect(drawn("Function(Abs(w) < 1, w)")).toEqual(disk);
});

test("a predicate of the value reads it as f, or as a Function's second parameter", () => {
  const band = drawn("1 <= Abs(f) <= 2");
  const heights = band.flat().map((p) => p[2]!);
  expect(heights.length).toBeGreaterThan(0);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(1 - 1e-9);
  expect(Math.max(...heights)).toBeLessThanOrEqual(2 + 1e-9);
  expect(band.length).toBeLessThan(drawn().length);
  expect(drawn("Function(1 <= Abs(w) <= 2, p, w)")).toEqual(band);
  // The half plane where the value's real part is positive: of the value, not of the point.
  const right = drawn("Re(f) > 0");
  expect(right).not.toEqual(drawn("Re(z) > 0"));
  expect(right.length).toBeGreaterThan(0);
});

test("the settings carry the margin, and f is the option's own name: no wildcard, no control", () => {
  const settings = (option: string) =>
    graphics3dSettingsOf(plainJson(jsonOf(`${CUBIC}, RegionFunction -> ${option})`) as never) as never)!;
  expect(settings("Abs(z) < 1")["region-function"]).toBeDefined();
  expect(settings("Abs(z) < 1")["region-function-vars"]).toBeUndefined();
  expect(settings("Function(Abs(w) < 1, p, w)")["region-function-vars"]).toBe("p,w");
  expect(boundByOption("ComplexPlot3D", "RegionFunction")).toEqual(["f"]);
  // `ColorFunction` keeps its eight real arguments.
  expect(boundByOption("ComplexPlot3D", "ColorFunction")).toHaveLength(8);
});

test("a predicate with no margin, or a Function of more than the two, is reported and the surface drawn whole", () => {
  for (const option of ["Element(z, Integers)", "Abs(z)", "Function(a > 0, a, b, c)"]) {
    const plain = plainJson(jsonOf(`${CUBIC}, RegionFunction -> ${option})`) as never);
    const issues = optionIssuesOf(plain as never);
    expect(issues, option).toHaveLength(1);
    expect(issues[0], option).toMatch(/^RegionFunction ->/);
    expect(graphics3dSettingsOf(plain as never)!["region-function"], option).toBeUndefined();
    expect(drawn(option), option).toEqual(drawn());
  }
});

test("a node with no margin is outside, and an infinite margin still cuts at a place", () => {
  const surface = sampleComplexSurface((z) => z, { samples: 5 });
  const at = (margin: (x: number, y: number) => number): number[][][] =>
    facesOf(complexSurfaceBox(surface, {}, undefined, ([x, y]) => margin(x, y)));
  expect(at(() => Number.NaN)).toEqual([]);
  const spike = at((x, y) => (x === 0 && y === 0 ? Infinity : -1));
  expect(spike.length).toBeGreaterThan(0);
  expect(spike.flat(2).every(Number.isFinite)).toBe(true);
  const hole = at((x, y) => (x === 0 && y === 0 ? -Infinity : 1));
  expect(hole.flat(2).every(Number.isFinite)).toBe(true);
  expect(hole.reduce((sum, face) => sum + areaOf(face), 0)).toBeLessThan(16);
});
