// `Exclusions` on the other surfaces and the 2-D fields: a cell an excluded curve crosses, or the interval enclosure
// finds unbounded or undefined, is not painted or contoured. The verdicts are `surface-exclusions.ts`'s, the same
// ones `Plot3D` uses; these tests hold that they reach `RevolutionPlot3D`, `SphericalPlot3D`, `ContourPlot`,
// `DensityPlot` and `RegionPlot` through the example path (`boxOfExample`: the compile a host does).

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { leaveOutNodes } from "../src/field-exclusions.ts";
import { optionIssuesOf } from "../src/symbols.ts";
import { plainJson } from "../src/graphics-rules.ts";

const ce = declaredEngine();

const boxOf = (text: string): unknown => boxOfExample(ce, parseExpression(text, { ce }).json as never);

/** The faces of the surface a call draws. */
function faces(text: string): number {
  const drawing = (boxOf(text) as { [k: number]: unknown })[1] as unknown[];
  const [, , primitives] = drawing[0] as [string, number[][], [string, unknown, string][]];
  const surface = primitives.find(([, , role]) => role === "Surface")!;
  return (optionsOfBox(surface[1] as never).Indices as number[][]).length;
}

/** The cells a field's raster paints (a cell with a color), and the points its lines run through. */
function painted(text: string): { cells: number; points: number } {
  let cells = 0;
  let points = 0;
  const walk = (node: unknown): void => {
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (typeof node !== "object" || node === null) return;
    const options = node as Record<string, unknown>;
    if (Array.isArray(options["Colors"])) cells += (options["Colors"] as string[][]).flat().filter(Boolean).length;
    if (Array.isArray(options["Points"])) points += (options["Points"] as unknown[]).length;
    Object.values(options).forEach(walk);
  };
  walk(boxOf(text));
  return { cells, points };
}

const GRID = "PlotPoints -> 12";

test("RevolutionPlot3D leaves out the cells its height is unbounded over", () => {
  const ring = (option: string) =>
    faces(`RevolutionPlot3D(1/t, (t, -1, 1), PlotRange -> (-5, 5), PlotPoints -> (6, 5), Mesh -> None${option})`);
  // t = 0 is inside the middle cell of six nodes: a column of cells around the ring.
  expect(ring(", Exclusions -> Automatic")).toBeLessThan(ring(""));
  expect(ring(", Exclusions -> None")).toBe(ring(""));
});

test("RevolutionPlot3D takes an equation over the radius", () => {
  const ring = (option: string) => faces(`RevolutionPlot3D(t, (t, 0, 1), PlotPoints -> (6, 5), Mesh -> None${option})`);
  expect(ring(", Exclusions -> [r == 0.5]")).toBeLessThan(ring(""));
});

test("SphericalPlot3D leaves out the cells around a pole of its radius", () => {
  const ball = (option: string) =>
    faces(
      `SphericalPlot3D(1/Cos(t), (t, 0, Pi), (p, 0, 2*Pi), PlotRange -> (-3, 3), PlotPoints -> (8, 6), Mesh -> None${option})`,
    );
  expect(ball(", Exclusions -> Automatic")).toBeLessThan(ball(""));
  expect(ball(", Exclusions -> None")).toBe(ball(""));
});

test("DensityPlot leaves clear the cells an equation or the enclosure excludes", () => {
  const plot = (option: string) => painted(`DensityPlot(1/(x*y), (x, -2, 2), (y, -2, 2), ${GRID}${option})`).cells;
  const [plain, automatic] = [plot(""), plot(", Exclusions -> Automatic")];
  expect(automatic).toBeLessThan(plain);
  expect(plot(", Exclusions -> None")).toBe(plain);
  // x == 0 and y == 0 fall between nodes of an even grid: the cells beside them are clear, and no others.
  expect(plot(", Exclusions -> [x == 0.1, y == 0.1]")).toBeLessThan(plain);
});

test("ContourPlot draws no line across a pole it excludes", () => {
  const plot = (option: string) =>
    painted(`ContourPlot(Tan(x) + y, (x, -3, 3), (y, -3, 3), PlotPoints -> 40${option})`).points;
  const [plain, automatic] = [plot(""), plot(", Exclusions -> Automatic")];
  expect(automatic).toBeLessThan(plain);
  expect(plot(", Exclusions -> None")).toBe(plain);
  expect(plot(", Exclusions -> [x == Pi/2, x == -Pi/2]")).toBeLessThan(plain);
});

test("ContourPlot shaded bands leave the excluded cells clear", () => {
  const plot = (option: string) =>
    painted(`ContourPlot(Tan(x) + y, (x, -3, 3), (y, -3, 3), ContourShading -> True, PlotPoints -> 40${option})`).cells;
  expect(plot(", Exclusions -> Automatic")).toBeLessThan(plot(""));
});

test("RegionPlot leaves out the fill and the boundary across the cells it excludes", () => {
  const plot = (option: string) => painted(`RegionPlot(Tan(x) > y, (x, -3, 3), (y, -3, 3), PlotPoints -> 40${option})`);
  const [plain, automatic] = [plot(""), plot(", Exclusions -> Automatic")];
  expect(automatic.cells).toBeLessThan(plain.cells);
  expect(automatic.points).toBeLessThan(plain.points);
});

test("a steep but finite field keeps every cell", () => {
  const plot = (option: string) =>
    painted(`DensityPlot(100*x + y, (x, -1, 1), (y, -1, 1), PlotPoints -> 10${option})`).cells;
  expect(plot(", Exclusions -> Automatic")).toBe(plot(""));
});

test("a node is dropped by its cells: all of them for a contour, any for a density's cell", () => {
  const grid = [
    [1, 2, 3],
    [4, 5, 6],
    [7, 8, 9],
  ];
  const outFirst = (i: number, j: number) => i === 0 && j === 0;
  // The corner has the one cell; the node it shares with three more stays for `"every"`.
  expect(leaveOutNodes(grid, outFirst, "every").flat().filter(Number.isNaN)).toHaveLength(1);
  expect(leaveOutNodes(grid, outFirst, "any").flat().filter(Number.isNaN)).toHaveLength(4);
  const all = () => true;
  expect(leaveOutNodes(grid, all, "every").flat().every(Number.isNaN)).toBe(true);
});

test("the field heads read Exclusions, and a value they do not read is still said", () => {
  const issues = (call: string) =>
    optionIssuesOf(plainJson(parseExpression(call, { ce }).json as never) as never).filter((i) =>
      i.startsWith("Exclusions ->"),
    );
  for (const head of ["ContourPlot", "DensityPlot"])
    expect(issues(`${head}(x*y, (x, 0, 1), (y, 0, 1), Exclusions -> Automatic)`)).toEqual([]);
  expect(issues("RegionPlot(x > y, (x, 0, 1), (y, 0, 1), Exclusions -> [Automatic, x == 0.5])")).toEqual([]);
  expect(issues("ContourPlot(x*y, (x, 0, 1), (y, 0, 1), Exclusions -> Sin(x))")).not.toEqual([]);
});
