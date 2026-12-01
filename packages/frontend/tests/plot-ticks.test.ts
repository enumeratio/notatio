// `Ticks -> {xticks, yticks}` on a 2-D plot: each axis is `Automatic`, `None`, or a list of positions and
// `{position, label}` pairs; and `DiscretePlot` of an expression labels the integers its dots stand at, not
// the ends of the padded window.

import { parseExpression } from "@notatio/formats/expression";
import { graphicsOf, type BoxNode } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { renderPlot } from "../src/plot-box.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf } from "../src/symbols.ts";

const ce = declaredEngine();

/** The texts a lowered plot draws as tick labels, left to right as the svg writes them. */
function labelsOf(written: string): string[] {
  const { json } = parseExpression(written, { ce });
  const box = boxOfExample(ce, json as never);
  const svg = renderPlot((graphicsOf(box)?.box ?? box) as BoxNode).svg;
  return [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
}

test("a Ticks list labels the positions it names, with the labels it gives", () => {
  const labels = labelsOf('Plot(Sin(x), (x, 0, 6), Ticks -> ((0, 3, (6, "six")), None))');
  expect(labels).toEqual(["0", "3", "six"]);
});

test("None on an axis leaves that axis without numbers, Automatic leaves it as it was", () => {
  const plain = labelsOf("Plot(Sin(x), (x, 0, 6))");
  const noY = labelsOf("Plot(Sin(x), (x, 0, 6), Ticks -> (Automatic, None))");
  const noX = labelsOf("Plot(Sin(x), (x, 0, 6), Ticks -> (None, Automatic))");
  expect(noX.length).toBeGreaterThan(0);
  expect(noY.length).toBeGreaterThan(0);
  expect(plain).toEqual([...noY, ...noX]);
  expect(labelsOf("Plot(Sin(x), (x, 0, 6), Ticks -> None)")).toEqual([]);
});

test("a tick outside the window is not drawn, and a ListPlot reads the list too", () => {
  expect(labelsOf("ListPlot([1, 4, 9], Ticks -> ((0, 1, 2, 50), (4, 9)))")).toEqual(["1", "2", "4", "9"]);
});

test("a Ticks value that is not a pair of axes is said, not drawn as another", () => {
  const { json } = parseExpression("Plot(Sin(x), (x, 0, 6), Ticks -> 3)", { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).some((i) => i.startsWith("Ticks ->"))).toBe(true);
});

test("DiscretePlot of an expression labels the integers its dots stand at", () => {
  const labels = labelsOf("DiscretePlot(n^2, (n, 1, 5))");
  expect(labels.slice(0, 5)).toEqual(["1", "2", "3", "4", "5"]);
  expect(labels).not.toContain("0.76");
  expect(labels).not.toContain("5.24");
});

test("a long DiscretePlot labels the round integers, not every one", () => {
  const labels = labelsOf("DiscretePlot(n, (n, 0, 60))").slice(0, -2).map(Number);
  expect(labels.length).toBeLessThanOrEqual(12);
  expect(labels.every(Number.isInteger)).toBe(true);
});

test("a DiscretePlot whose dots start at 1 labels no 0 from its padded window", () => {
  for (const hi of [12, 20]) {
    // The x axis' labels come first, then the y axis'.
    const labels = labelsOf(`DiscretePlot(n, (n, 1, ${hi}))`).slice(0, hi <= 12 ? hi : hi / 2);
    expect(labels, `1..${hi}`).not.toContain("0");
    expect(labels, `1..${hi}`).not.toContain(String(hi + 1));
    expect(labels.slice(0, 2), `1..${hi}`).toEqual(hi <= 12 ? ["1", "2"] : ["2", "4"]);
  }
});

test("list plots label the integers their data stands at, never the ends of the padded window", () => {
  for (const call of [
    "ListLogPlot([2, 4, 8, 16, 32, 64, 128, 256, 512, 1024])",
    "ListPlot([3, 1, 4, 1, 5, 9, 2, 6, 5, 3])",
    "ListLinePlot([3, 1, 4, 1, 5, 9, 2, 6, 5, 3])",
  ]) {
    const labels = labelsOf(call.replace(/\)$/, ", Ticks -> (Automatic, None))"));
    expect(labels, call).toEqual(Array.from({ length: 10 }, (_, k) => String(k + 1)));
  }
});

test("a Ticks setting of the plot's own wins over the sampled integers", () => {
  expect(labelsOf("ListPlot([1, 4, 9], Ticks -> ((1, 2, 50), (4, 9)))")).toEqual(["1", "2", "4", "9"]);
});

test("a curve plot labels round values inside the data on both axes, never a padded or domain end", () => {
  const labels = labelsOf("Plot(Sin(x), (x, -2 * Pi, 2 * Pi))");
  expect(labels.length).toBeGreaterThan(0);
  for (const l of labels) {
    expect(Number.isFinite(Number(l)), l).toBe(true);
    expect(Math.abs(Number(l)), l).toBeLessThanOrEqual(5);
  }
  expect(labels).not.toContain("6.28");
  expect(labels).not.toContain("-6.28");
  expect(labels).not.toContain("1.12");
  expect(labels).not.toContain("-1.12");
  // y labels (the last ones) lie inside [-1, 1]
  expect(labels.slice(-3).every((l) => Math.abs(Number(l)) <= 1)).toBe(true);
});

test("a curve plot's Ticks list still wins, and a PlotRange's round ends are labeled", () => {
  expect(labelsOf("Plot(Sin(x), (x, 0, 6), Ticks -> ((0, 3), (-1, 1)))")).toEqual(["0", "3", "-1", "1"]);
  const ranged = labelsOf("Plot(Sin(x), (x, 0, 6), PlotRange -> (-2, 2))");
  expect(ranged).toContain("-2");
  expect(ranged).toContain("2");
});

test("a log axis keeps its own ticks", () => {
  const labels = labelsOf("LogPlot(Exp(x), (x, 0, 4))");
  // The y axis' decades; the x axis is a curve's.
  expect(labels.slice(-2)).toEqual(["1", "10"]);
});

test("a sampled sine still labels its peaks, -1 and 1", () => {
  const labels = labelsOf("Plot(Sin(x), (x, -2 * Pi, 2 * Pi))");
  expect(labels).toContain("1");
  expect(labels).toContain("-1");
});
