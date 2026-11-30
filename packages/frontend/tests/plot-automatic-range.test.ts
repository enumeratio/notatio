// A plot's window, margin and log ticks: the automatic `PlotRange` drops a pole's flanks and `All`
// keeps them, data keeps every point with room around it, the left margin holds the widest tick
// label, and a log axis is labeled at round values.

import { expect, test } from "vite-plus/test";
import { barChartBox, drawChart } from "../src/chart.ts";
import { adaptiveSample, type PlotPoint } from "../src/plot.ts";
import type { BoxNode } from "@notatio/boxes";
import { drawPlot, plotBox } from "../src/plot-box.ts";
import { logTicks, paddedWindow, windowValues } from "../src/plot-range.ts";

const rangeOf = (box: unknown): number[][] => (box as [string, unknown, { PlotRange: number[][] }])[2].PlotRange;

/** The text marks of a drawing, with where each stands and how it is anchored. */
const texts = (list: unknown): { text: string; x: number; y: number; anchor: string }[] =>
  (list as { marks: readonly { mark: unknown }[] }).marks.flatMap(({ mark }) => {
    const m = mark as { head: string; text?: string; at?: [number, number]; look?: { anchor?: string } };
    return m.head === "Text" ? [{ text: m.text!, x: m.at![0], y: m.at![1], anchor: m.look?.anchor ?? "start" }] : [];
  });

// A monospace label is 0.6 em wide: the width a label needs, measured apart from the drawer's estimate.
const widthOf = (text: string, size = 10): number => text.length * 0.6 * size;

const tan = adaptiveSample(Math.tan, -6.283, 6.283);

test("the automatic range of Tan leaves the poles' flanks out of the frame", () => {
  const [, [lo, hi]] = rangeOf(plotBox(tan));
  // The bulk of tan over two periods is within a few units; the poles reach thousands.
  expect(hi!).toBeGreaterThan(3);
  expect(hi!).toBeLessThan(12);
  expect(lo!).toBeCloseTo(-hi!, 6);
});

test("PlotRange -> All keeps every sample, a pole's flanks included", () => {
  const [, [lo, hi]] = rangeOf(plotBox(tan, { rangeAll: true }));
  const extreme = Math.max(...tan.map((p) => Math.abs(p.y)).filter(Number.isFinite));
  expect(hi!).toBeGreaterThanOrEqual(extreme);
  expect(lo!).toBeLessThanOrEqual(-extreme);
});

test("growth that ends the curve is not a pole: Exp to 20 keeps its end", () => {
  const exp = adaptiveSample(Math.exp, 0, 20);
  const [, [, hi]] = rangeOf(plotBox(exp));
  expect(hi!).toBeGreaterThanOrEqual(Math.exp(20));
});

test("a narrow peak between flat stretches stays in the window", () => {
  const peak = adaptiveSample((x) => Math.exp(-40 * x * x), -2, 2);
  const [, [, hi]] = rangeOf(plotBox(peak));
  expect(hi!).toBeGreaterThanOrEqual(1);
});

test("a finite peak beside a gap is not a pole: sin(x)/x keeps its value at 0", () => {
  const sinc = adaptiveSample((x) => Math.sin(x) / x, -15, 15);
  const [, [, hi]] = rangeOf(plotBox(sinc));
  expect(hi!).toBeGreaterThanOrEqual(1);
});

test("a pole with a gap in its samples is dropped on either side, on every sampled series", () => {
  const inverse = adaptiveSample((x) => 1 / x, -1, 1);
  const [, [lo, hi]] = rangeOf(plotBox(inverse));
  expect(hi!).toBeLessThan(30);
  expect(lo!).toBeGreaterThan(-30);
});

test("windowValues keeps every value of data, and of a curve with no pole", () => {
  const data = [{ values: [1, 1, 2, 3, 5, 8, 13, 21, 34, 55], whole: true }];
  expect(windowValues(data).toSorted((a, b) => a - b)).toEqual([1, 1, 2, 3, 5, 8, 13, 21, 34, 55]);
  const smooth = Array.from({ length: 50 }, (_, i) => Math.sin(i / 5));
  expect(windowValues([{ values: smooth, whole: false }])).toHaveLength(50);
});

test("a list's range holds every point and leaves room around them on both axes", () => {
  const fibonacci: PlotPoint[] = [1, 1, 2, 3, 5, 8, 13, 21, 34, 55].map((y, i) => ({ x: i + 1, y }));
  const [[x0, x1], [y0, y1]] = rangeOf(plotBox([{ points: fibonacci, style: "points", given: true }]));
  expect(y1!).toBeGreaterThan(55);
  expect(y0!).toBeLessThan(1);
  // A marker at either end is whole: past its center by more than its radius at 292 px for the range.
  expect(x0!).toBeLessThan(1);
  expect(x1!).toBeGreaterThan(10);
  const pxPerUnit = 292 / (x1! - x0!);
  expect((10 - x0!) * pxPerUnit).toBeGreaterThan(3);
  expect((x1! - 10) * pxPerUnit).toBeGreaterThan(3);
});

test("a single value or a flat window widens by one each way", () => {
  expect(paddedWindow(2, 2, 0)).toEqual([1, 3]);
});

// ── The left margin ──────────────────────────────────────────────────────────────────────

const growth: { points: PlotPoint[] }[] = [2, 3].map((base) => ({
  points: Array.from({ length: 81 }, (_, i) => ({ x: i / 10, y: base ** (i / 10) })),
}));

test("a log plot's left margin holds its widest tick label", () => {
  const drawing = drawPlot(plotBox(growth, { yScale: "log" }) as BoxNode);
  const left = drawing.frame!.box[0];
  const labels = texts(drawing.list).filter((t) => t.anchor === "end" && t.x === left - 4);
  expect(labels.length).toBeGreaterThan(2);
  for (const t of labels) expect(t.x - widthOf(t.text)).toBeGreaterThanOrEqual(0);
});

test("a long label on a linear axis widens the margin too", () => {
  const big = [{ points: [0, 1, 2].map((x) => ({ x, y: x * 123456.789 })) }];
  const drawing = drawPlot(plotBox(big, { frame: true }) as BoxNode);
  const left = drawing.frame!.box[0];
  const labels = texts(drawing.list).filter((t) => t.anchor === "end" && t.x === left - 4);
  expect(labels.length).toBeGreaterThan(0);
  for (const t of labels) expect(t.x - widthOf(t.text)).toBeGreaterThanOrEqual(0);
});

test("a bar chart's left margin holds the Catalan numbers' labels", () => {
  const drawing = drawChart(barChartBox([1, 1, 2, 5, 14, 42, 132, 429, 1430]) as BoxNode);
  const labels = texts(drawing.list).filter((t) => t.anchor === "end");
  expect(labels.length).toBeGreaterThan(2);
  const widest = Math.max(...labels.map((t) => widthOf(t.text, 9)));
  // Every label's right end is 4 px off the plot area; its left end must be on the figure.
  for (const t of labels) expect(t.x - widthOf(t.text, 9)).toBeGreaterThanOrEqual(0);
  expect(widest).toBeGreaterThan(30);
});

// ── Log ticks ────────────────────────────────────────────────────────────────────────────

test("the log plot's ticks are round values, and more than its two ends", () => {
  const drawing = drawPlot(plotBox(growth, { yScale: "log" }) as BoxNode);
  const left = drawing.frame!.box[0];
  const labels = texts(drawing.list)
    .filter((t) => t.anchor === "end" && t.x === left - 4)
    .map((t) => t.text);
  expect(labels).toEqual(expect.arrayContaining(["1", "10", "100", "1000"]));
  for (const text of labels) expect(text).toMatch(/^(1|2|5)0*$/);
});

test("log ticks: powers of ten across decades, 1-2-5 within a decade or two, minor between", () => {
  expect(logTicks(0.5, 9000).major).toEqual([1, 10, 100, 1000]);
  expect(logTicks(0.5, 9000).minor).toContain(300);
  expect(logTicks(3, 40).major).toEqual([5, 10, 20]);
  expect(logTicks(1e-6, 1e9).major.length).toBeLessThanOrEqual(8);
  expect(logTicks(-1, 10)).toEqual({ major: [], minor: [] });
});
