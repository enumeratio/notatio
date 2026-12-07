// The thin 3-D heads (the wiki's Speculative-Plotting §10.4) against the direct form each is a rewrite onto.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { type Box, makeBoxes, optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { sampledSurface } from "../scripts/example-boxes.ts";
import { barChart3dBox, scatterBox } from "../src/graphics-3d-box.ts";
import { unsampledGraphics3d } from "../src/graphics-3d-draw.ts";
import { automaticBinEdges, binEdges } from "../src/graphics-3d-lowering.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { PLOT_NOTATION } from "../src/plot-notation.ts";

/** Every node of `head` in `box`, in order. */
function nodes(box: unknown, head: string, out: Record<string, unknown>[][] = []): Record<string, unknown>[][] {
  if (!Array.isArray(box)) return out;
  if (box[0] === head) out.push(box as never);
  for (const part of box) nodes(part, head, out);
  return out;
}
const optionsOf = (node: unknown): Record<string, unknown> => optionsOfBox(node as never);

const lowered = (text: string): Box => {
  const { json, errors } = parseExpression(text);
  expect(errors).toEqual([]);
  return makeBoxes(plainJson(json as never) as never, PLOT_NOTATION);
};

const ce = new ComputeEngine();
const sampled = (text: string): Box => sampledSurface(ce, unsampledGraphics3d(lowered(text)) as never);

test("ListLinePlot3D is one Line3DBox over its triples, or one a list", () => {
  const a = [
    [0, 0, 0],
    [1, 1, 2],
    [2, 0, 0],
  ];
  const b = [
    [0, 1, 2],
    [1, 0, 1],
  ];
  expect(nodes(lowered(`ListLinePlot3D(${JSON.stringify(a)})`), "Line3DBox").map((n) => optionsOf(n).Points)).toEqual([
    a,
  ]);
  const several = nodes(lowered(`ListLinePlot3D([${JSON.stringify(a)}, ${JSON.stringify(b)}])`), "Line3DBox");
  expect(several.map((n) => optionsOf(n).Points)).toEqual([a, b]);
  // Lines are told apart by color.
  const [first, second] = several.map((n) => (optionsOf(n).VertexColors as string[])[0]);
  expect(first).not.toBe(second);
});

test("ListLinePlot3D declines what is not a list of triples", () => {
  expect(nodes(lowered("ListLinePlot3D([1, 2, 3])"), "Line3DBox")).toEqual([]);
  expect(nodes(lowered("ListLinePlot3D([[0, 0], [1, 1]])"), "Line3DBox")).toEqual([]);
});

// Counts, probabilities and densities of `HistogramList[data, spec]` in Wolfram Language 15.0.
const DATA = [
  [1, 2],
  [2, 3],
  [3, 3],
  [4, 1],
  [2, 2],
  [3, 4],
  [1, 1],
  [5, 5],
  [4, 4],
  [2, 3],
  [3, 2],
  [4, 3],
  [1, 3],
  [5, 4],
  [2, 1],
  [3, 3],
  [4, 4],
  [2, 2],
  [3, 5],
  [1, 2],
];

/** The heights of a histogram's bars as `heights[x bin][y bin]`, zero where it draws none, from the bars' places. */
function heights(box: Box, xBins: number, yBins: number): number[][] {
  const out = Array.from({ length: xBins }, () => Array.from({ length: yBins }, () => 0));
  for (const bar of nodes(box, "CuboidBox")) {
    const { Min, Max } = optionsOf(bar) as { Min: number[]; Max: number[] };
    out[Math.floor(((Min[0]! + Max[0]!) / 2) * xBins)]![Math.floor(((Min[1]! + Max[1]!) / 2) * yBins)] = Max[2]!;
  }
  return out;
}

const histogram = (spec: string): Box => lowered(`Histogram3D(${JSON.stringify(DATA)}${spec})`);

test("Histogram3D bins as Wolfram's HistogramList does for a count", () => {
  expect(
    binEdges(
      DATA.map((p) => p[0]!),
      3,
    ),
  ).toEqual([0, 2, 4, 6]);
  expect(
    binEdges(
      DATA.map((p) => p[0]!),
      2,
    ),
  ).toEqual([0, 5, 10]);
  expect(heights(histogram(", 3"), 3, 3)).toEqual([
    [1, 3, 0],
    [1, 7, 2],
    [1, 1, 4],
  ]);
  expect(heights(histogram(", [2, 3]"), 2, 3)).toEqual([
    [3, 11, 4],
    [0, 0, 2],
  ]);
});

test("Histogram3D's default bins centre integer data on the half-integers, as HistogramList does", () => {
  const edges = (values: number[]): number[] => automaticBinEdges(values);
  expect(edges(DATA.map((p) => p[0]!))).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  expect(edges(DATA.map((p) => p[1]!))).toEqual([0.5, 1.5, 2.5, 3.5, 4.5, 5.5]);
  // Integers spread wider than a bin per value take round-number edges; so does continuous data.
  expect(edges(Array.from({ length: 60 }, (_, k) => (k * 7) % 101))).toEqual([0, 20, 40, 60, 80, 100]);
  expect(edges([0.1, 0.2, 0.2, 0.3, 0.2, 0.4, 0.5, 0.3])).toEqual([0.05, 0.15, 0.25, 0.35, 0.45, 0.55]);
});

test("Histogram3D scales its heights as HistogramList does", () => {
  const near = (got: number[][], want: number[][]): void =>
    got.forEach((row, i) => row.forEach((v, j) => expect(v).toBeCloseTo(want[i]![j]!, 10)));
  near(heights(histogram(', 3, "Probability"'), 3, 3), [
    [0.05, 0.15, 0],
    [0.05, 0.35, 0.1],
    [0.05, 0.05, 0.2],
  ]);
  near(heights(histogram(', 3, "PDF"'), 3, 3), [
    [0.0125, 0.0375, 0],
    [0.0125, 0.0875, 0.025],
    [0.0125, 0.0125, 0.05],
  ]);
});

test("Histogram3D is BarChart3D of its counts, the bars touching", () => {
  const counts = [
    [1, 1, 1],
    [3, 7, 1],
    [0, 2, 4],
  ];
  expect(histogram(", 3")).toEqual(barChart3dBox(counts, { gap: 0 }));
});

test("DiscretePlot3D is a ListPointPlot3D of its grid on stems", () => {
  const box = sampled("DiscretePlot3D(m * n, (m, 1, 3), (n, 2, 4))");
  const grid = [2, 3, 4].flatMap((n) => [1, 2, 3].map((m) => [m, n, m * n]));
  expect(nodes(box, "Point3DBox").map((n) => optionsOf(n).Points)).toEqual([grid]);
  expect(optionsOf(nodes(scatterBox(grid.map((p) => p as never)), "Point3DBox")[0]).Points).toEqual(grid);
  // A stem stands on the zero plane under each point.
  expect(nodes(box, "Line3DBox").map((n) => optionsOf(n).Points)).toEqual(
    grid.map(([x, y, z]) => [
      [x, y, 0],
      [x, y, z],
    ]),
  );
});

test("DiscretePlot3D with ExtentSize -> Full draws bars centred on the integers, in data coordinates", () => {
  const box = sampled("DiscretePlot3D(m * n, (m, 1, 3), (n, 2, 4), ExtentSize -> Full)");
  const bars = nodes(box, "CuboidBox").map((n) => optionsOf(n) as { Min: number[]; Max: number[] });
  expect(bars.map((b) => [b.Min[0], b.Max[0], b.Min[1], b.Max[1], b.Max[2]])).toEqual(
    [2, 3, 4].flatMap((n) => [1, 2, 3].map((m) => [m - 0.5, m + 0.5, n - 0.5, n + 0.5, m * n])),
  );
  expect(optionsOf(box).PlotRange).toEqual([
    [0.5, 3.5],
    [1.5, 4.5],
    [0, 12],
  ]);
  expect(optionsOf(box).Axes).toBe(true);
});

test("DiscretePlot3D steps an iterator, and starts a short one at 1", () => {
  const zs = (text: string): number[][] =>
    nodes(sampled(text), "Point3DBox").flatMap((n) => optionsOf(n).Points as number[][]);
  expect(zs("DiscretePlot3D(m + n, (m, 0, 4, 2), (n, 3))").map(([m, n]) => [m, n])).toEqual([
    [0, 1],
    [2, 1],
    [4, 1],
    [0, 2],
    [2, 2],
    [4, 2],
    [0, 3],
    [2, 3],
    [4, 3],
  ]);
});

test("DiscretePlot3D declines a grid it would have to truncate, and a range with no numbers", () => {
  expect(() => sampled("DiscretePlot3D(m * n, (m, 1, 51), (n, 1, 3))")).toThrow(/at most 50/);
  expect(() => sampled("DiscretePlot3D(m * n, (m, 1, k), (n, 1, 3))")).toThrow(/numeric range/);
});
