// A polar plot is the ordinary 2-D curve plot of its Cartesian points: Cartesian axes and ticks, the
// data's own extent as `PlotRange`, equal scales. The polar grid (rings, spokes, the outer radius) is
// drawn only where `PolarAxes` or `PolarGridLines` ask. Wolfram 15 for `PolarPlot[1 + Cos[t], {t, 0, 2 Pi}]`:
// `Axes -> True`, `PlotRange -> {{-0.2499994, 2.}, {-1.299037, 1.299037}}`, `PolarAxes -> False`.

import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { polarBoxOfSettings } from "../src/plot-lowering.ts";
import { plotItems, renderPlot } from "../src/plot-box.ts";
import { polarPlotBox, samplePolar } from "../src/polarplot.ts";

const cardioid = samplePolar((t) => 1 + Math.cos(t), 0, 2 * Math.PI, 240);
const box = (settings: Record<string, string> = {}, extra = {}): BoxNode =>
  polarBoxOfSettings(settings, [cardioid], extra) as BoxNode;
const roles = (b: BoxNode, role: string): string[] =>
  plotItems(b)
    .filter((item) => item.role === role)
    .map((item) => item.prim[0] as string);

test("a polar plot has Cartesian axes and ticks, and no polar grid, by default", () => {
  const o = optionsOfBox(box());
  expect(o.Axes).toBe(true);
  expect(o.PolarAxes).toBeUndefined();
  // Major ticks every 0.5 on both axes, as the kernel's.
  expect(JSON.parse(JSON.stringify(o.Ticks))).toEqual([
    [[0], [0.5], [1], [1.5], [2]],
    [[-1], [-0.5], [0], [0.5], [1]],
  ]);
  expect(roles(box(), "Prolog")).toEqual([]);
  expect(roles(box(), "Series")).toEqual(["LineBox"]);
});

test("the window is the data's own extent, not a square of the largest radius", () => {
  const [[x0, x1], [y0, y1]] = optionsOfBox(box()).PlotRange as [[number, number], [number, number]];
  expect(x0).toBeCloseTo(-0.25, 3);
  expect(x1).toBeCloseTo(2, 9);
  expect(y0).toBeCloseTo(-1.299, 3);
  expect(y1).toBeCloseTo(1.299, 3);
});

test("the scales are equal: a circle's window is square and its figure is as tall as it is wide", () => {
  const circle = polarBoxOfSettings({}, [samplePolar(() => 1, 0, 2 * Math.PI, 361)]) as BoxNode;
  const [[x0, x1], [y0, y1]] = optionsOfBox(circle).PlotRange as [[number, number], [number, number]];
  expect(x1 - x0).toBeCloseTo(y1 - y0, 6);
  expect(renderPlot(circle).svg).toBeTruthy();
  // A number says the shape instead.
  const [w, h] = optionsOfBox(box({ aspect: "0.5" })).ImageSize as [number, number];
  expect(h / w).toBeLessThan(0.9);
});

test("PolarAxes -> True draws rings, spokes and the outer radius", () => {
  const b = box({ "polar-axes": "true" });
  expect(optionsOfBox(b).PolarAxes).toBe(true);
  const under = roles(b, "Prolog");
  // Twelve 30-degree spokes and the rings inside the window, each a line.
  expect(under.filter((head) => head === "LineBox").length).toBeGreaterThanOrEqual(12 + 2);
  expect(under).toContain("InsetBox");
});

test("PolarGridLines -> Automatic draws the grid without the radius, and a list sets the rings", () => {
  const auto = box({ "polar-grid": "auto" });
  expect(optionsOfBox(auto).PolarAxes).toBeUndefined();
  expect(roles(auto, "Prolog")).not.toContain("InsetBox");
  const one = roles(box({ "polar-grid": "0.5" }), "Prolog").length;
  expect(one).toBeLessThan(roles(auto, "Prolog").length);
  expect(one).toBeGreaterThanOrEqual(13);
});

test("the grid is cut to the window", () => {
  const b = box({ "polar-grid": "50" });
  const [[x0, x1], [y0, y1]] = optionsOfBox(b).PlotRange as [[number, number], [number, number]];
  for (const { role, prim } of plotItems(b)) {
    if (role !== "Prolog") continue;
    const points = optionsOfBox(prim).Points as number[][];
    for (const [x, y] of points) {
      expect(x!).toBeGreaterThanOrEqual(x0 - 1e-9);
      expect(x!).toBeLessThanOrEqual(x1 + 1e-9);
      expect(y!).toBeGreaterThanOrEqual(y0 - 1e-9);
      expect(y!).toBeLessThanOrEqual(y1 + 1e-9);
    }
  }
});

test("Axes -> False and an explicit PlotRange are the ordinary plot's", () => {
  expect(optionsOfBox(box({ axes: "false" })).Axes).toBe(false);
  const ranged = optionsOfBox(box({ "plot-range": "-3,3" })).PlotRange as number[][];
  expect(ranged[1]).toEqual([-3, 3]);
});

test("a radius with no value cuts the path", () => {
  const points = [
    { theta: 0, r: 1 },
    { theta: 0.5, r: 1 },
    { theta: 1, r: Number.NaN },
    { theta: 2, r: 1 },
    { theta: 3, r: 1 },
  ];
  const b = polarPlotBox(points) as BoxNode;
  const [line] = plotItems(b);
  expect(optionsOfBox(line!.prim).Breaks).toEqual([2]);
});

test("markers add a dot per finite sample, and the curve keeps its color", () => {
  const b = polarBoxOfSettings({ markers: "true" }, [cardioid.slice(0, 8)], { listed: true }) as BoxNode;
  const items = plotItems(b);
  expect(items.map((item) => item.prim[0])).toEqual(["LineBox", "PointBox"]);
  expect(items[1]!.look.FaceForm).toBe((items[0]!.look.EdgeForm as string[][])[0]![0]);
  expect((optionsOfBox(items[1]!.prim).Points as unknown[]).length).toBe(8);
});

test("filled shades the curve's inside, and closed joins its ends", () => {
  expect(roles(box({ filled: "true" }), "Fill")).toEqual(["PolygonBox"]);
  const closed = polarBoxOfSettings({ closed: "true" }, [cardioid.slice(0, 5)]) as BoxNode;
  const points = optionsOfBox(plotItems(closed)[0]!.prim).Points as number[][];
  expect(points.at(-1)).toEqual(points[0]);
});

test("a title and a style are the ordinary plot's", () => {
  const b = box({ label: "Cardioid", "plot-style": "Red" });
  expect(optionsOfBox(b).PlotLabel).toBe("Cardioid");
  expect(renderPlot(b).svg).toContain(">Cardioid<");
});

test("no finite samples draw a bare box, and the same samples draw the same box twice", () => {
  expect(plotItems(polarPlotBox([{ theta: 0, r: Number.NaN }]) as BoxNode)).toEqual([]);
  const pts = samplePolar((t) => 1 + Math.cos(t), 0, 2 * Math.PI, 120);
  const options = { filled: true, polarAxes: true };
  expect(JSON.stringify(polarPlotBox(pts, options))).toBe(JSON.stringify(polarPlotBox(pts, options)));
});

test("a zoomed view's window is the plot's window", () => {
  const b = box({}, { window: { x: [1.5, 2], y: [-0.2, 0.2] } });
  expect(optionsOfBox(b).PlotRange).toEqual([
    [1.5, 2],
    [-0.2, 0.2],
  ]);
});
