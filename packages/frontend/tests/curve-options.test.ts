// `Filling` beyond `True`, `FillingStyle`, `PlotLegends` and `PlotLabels` with names, and `Callout`:
// what each writes into the plot box, and what the drawing does with it.

import { optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { drawPlot, plotBox, type PlotSeries } from "../src/plot-box.ts";
import { plotOptionsOf } from "../src/plot-lowering.ts";

const line = (f: (x: number) => number, extra: Partial<PlotSeries> = {}): PlotSeries => ({
  points: Array.from({ length: 21 }, (_, i) => ({ x: i / 10, y: f(i / 10) })),
  style: "line",
  ...extra,
});
const two = [line((x) => x + 1, { label: "up", name: "up" }), line((x) => 3 - x, { label: "down", name: "down" })];

/** The roles of a box's marks (`TagBox(mark, role)`), in order. */
const roles = (box: unknown): string[] =>
  Array.isArray(box)
    ? [...(box[0] === "TagBox" && typeof box[2] === "string" ? [box[2]] : []), ...box.flatMap(roles)]
    : [];

test("the settings of each Filling form read as its target", () => {
  expect(plotOptionsOf({ fill: "true" }).fill).toBe("axis");
  expect(plotOptionsOf({ fill: "bottom" }).fill).toBe("bottom");
  expect(plotOptionsOf({ fill: "0.5" }).fill).toBe(0.5);
  expect(plotOptionsOf({ fill: "1:#2,3:top" }).fill).toEqual([{ curve: 1 }, undefined, "top"]);
  expect(plotOptionsOf({}).fill).toBeUndefined();
});

test("a fill to a height holds the height in the window", () => {
  const range = optionsOfBox(plotBox([line((x) => x + 1)], { fill: 5 }) as never).PlotRange as number[][];
  expect(range[1]![1]).toBeGreaterThanOrEqual(5);
});

test("a fill between two curves is one band over the x they share; the other curve has none", () => {
  const box = plotBox(two, { fill: [{ curve: 1 }] });
  expect(roles(box).filter((r) => r === "Fill")).toHaveLength(1);
});

test("a fill by curve leaves an unnamed curve unfilled", () => {
  expect(roles(plotBox(two, { fill: [undefined, "axis"] })).filter((r) => r === "Fill")).toHaveLength(1);
  expect(roles(plotBox(two, { fill: "axis" })).filter((r) => r === "Fill")).toHaveLength(2);
});

test("FillingStyle is the fill's color", () => {
  const box = JSON.stringify(plotBox(two, { fill: "axis", fillStyle: { color: "#ff0000" } }));
  expect(box).toContain('"FaceForm":"#ff0000"');
});

test("legend names stand for the series' own, and a single curve is named by a list", () => {
  const named = optionsOfBox(plotBox(two, { legend: true, legendNames: ["a", "b"] }) as never);
  expect((named.PlotLegends as string[][]).map((e) => e[0])).toEqual(["a", "b"]);
  const one = optionsOfBox(plotBox([line((x) => x)], { legend: true, legendNames: ["only"] }) as never);
  expect((one.PlotLegends as string[][]).map((e) => e[0])).toEqual(["only"]);
});

test("a legend or labels outside the plot widen the figure and leave the plot area its size", () => {
  const plain = drawPlot(plotBox(two, { legend: true }) as never);
  const right = drawPlot(plotBox(two, { legend: true, legendAt: "right" }) as never);
  const below = drawPlot(plotBox(two, { legend: true, legendAt: "below" }) as never);
  const labeled = drawPlot(plotBox(two, { curveLabels: true }) as never);
  const area = (d: typeof plain): number[] => {
    const [x0, y0, x1, y1] = d.frame!.box;
    return [x1 - x0, y1 - y0];
  };
  expect(right.size[0]).toBeGreaterThan(plain.size[0]);
  expect(below.size[1]).toBeGreaterThan(plain.size[1]);
  expect(labeled.size[0]).toBeGreaterThan(plain.size[0]);
  for (const drawing of [right, below, labeled]) expect(area(drawing)).toEqual(area(plain));
});

test("curve labels are drawn, each once, by name", () => {
  const texts = JSON.stringify(drawPlot(plotBox(two, { curveLabels: true }) as never).list);
  expect(texts).toContain('"text":"up"');
  expect(texts).toContain('"text":"down"');
  const listed = JSON.stringify(
    drawPlot(plotBox(two, { curveLabels: true, curveLabelNames: ["p", "q"] }) as never).list,
  );
  expect(listed).toContain('"text":"p"');
});

test("a callout points at its curve's sample nearest the x it names", () => {
  const called = [line((x) => x + 1, { callout: { text: "here", at: 1.5 } })];
  const [entry] = optionsOfBox(plotBox(called, {}) as never).Callouts as [string, string, number, number, number][];
  expect(entry![0]).toBe("here");
  expect(entry![2]).toBeCloseTo(1.5);
  expect(entry![3]).toBeCloseTo(2.5);
  expect(JSON.stringify(drawPlot(plotBox(called, {}) as never).list)).toContain('"text":"here"');
});

test("a callout with no x stands where its curve is farthest from the others, its label on the far side", () => {
  // The curves cross at x = 1; the called one is below after it, so its room is at the right end, downward.
  const crossing = [line((x) => 2 - x, { callout: { text: "falls" } }), line((x) => x)];
  const [entry] = optionsOfBox(plotBox(crossing, {}) as never).Callouts as [string, string, number, number, number][];
  expect(Math.abs(entry![2] - 1)).toBeGreaterThan(0.3);
  const above = entry![2] < 1;
  expect(entry![4]).toBe(above ? 1 : -1);
});
