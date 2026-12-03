// Bare-list plot heads index from 1, as Wolfram's lists do, and a padded window labels only round values inside the
// data, never the ends of its padding.

import { parseExpression } from "@notatio/formats/expression";
import { graphicsOf, type BoxNode } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { renderPlot } from "../src/plot-box.ts";

const ce = declaredEngine();

const boxOf = (written: string): BoxNode => {
  const { json } = parseExpression(written, { ce });
  const box = boxOfExample(ce, json as never);
  return (graphicsOf(box)?.box ?? box) as BoxNode;
};

const rangeOf = (written: string): number[][] =>
  (boxOf(written) as unknown as [string, unknown, { PlotRange: number[][] }])[2].PlotRange;

/** The numbers a plot labels, one axis only: the other's `Ticks` is `None`. */
const labelsOf = (written: string): number[] =>
  [...renderPlot(boxOf(written)).svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => Number(m[1]));

test("a bare list's first point is at 1 on ListPlot and ListLinePlot", () => {
  for (const head of ["ListPlot", "ListLinePlot"])
    expect(JSON.stringify(boxOf(`${head}([5, 7, 6])`)), head).toContain('"Points":[[1,5],[2,7],[3,6]]');
});

test("a matrix runs its columns and rows from 1 on ListDensityPlot, ListContourPlot and ListPlot3D", () => {
  expect(rangeOf("ListDensityPlot([[1, 2, 3], [2, 4, 2]])")).toEqual([
    [1, 3],
    [1, 2],
  ]);
  expect(rangeOf("ListContourPlot([[1, 2, 3], [2, 4, 2], [3, 1, 2]])")).toEqual([
    [1, 3],
    [1, 3],
  ]);
  expect(rangeOf("ListPlot3D([[1, 2, 1, 0], [2, 4, 2, 1]])").slice(0, 2)).toEqual([
    [1, 4],
    [1, 2],
  ]);
});

test("a padded y axis labels round values inside the data, never the padding's ends", () => {
  // A `DiscretePlot` of an expression takes no `Ticks`; its x labels (as many as it has dots) come first.
  for (const [call, lo, hi, xLabels] of [
    ["DiscretePlot(n^2, (n, 1, 10))", 0, 100, 10],
    ["DiscretePlot(Sin(n), (n, 1, 12))", -1, 1, 12],
    ["ListPlot([3, 1, 4, 1, 5, 9, 2, 6, 5, 3], Ticks -> (None, Automatic))", 1, 9, 0],
    ["ListLinePlot([5.2, 6.9, 6.1], Ticks -> (None, Automatic))", 5.2, 6.9, 0],
  ] as const) {
    const labels = labelsOf(call).slice(xLabels);
    expect(labels.length, call).toBeGreaterThan(1);
    expect(labels.length, call).toBeLessThanOrEqual(6);
    for (const v of labels) {
      expect(v, call).toBeGreaterThanOrEqual(lo);
      expect(v, call).toBeLessThanOrEqual(hi);
    }
  }
});

test("a pair list of non-integers labels round values inside the x data", () => {
  const labels = labelsOf("ListPlot([[0.5, 2], [1.3, 3.7], [2.2, 1.1]], Ticks -> (Automatic, None))");
  expect(labels).toEqual([0.5, 1, 1.5, 2]);
});

test("a Ticks list of the plot's own wins over the padded axes' round values", () => {
  expect(labelsOf("ListPlot([[0.5, 2], [1.3, 3.7], [2.2, 1.1]], Ticks -> ((1, 2), (1, 3)))")).toEqual([1, 2, 1, 3]);
  expect(labelsOf("ListPlot([[0.5, 2], [1.3, 3.7], [2.2, 1.1]], Ticks -> None)")).toEqual([]);
  expect(labelsOf("ListPlot([[0.5, 2], [1.3, 3.7], [2.2, 1.1]], Ticks -> ((1, 2), None))")).toEqual([1, 2]);
});
