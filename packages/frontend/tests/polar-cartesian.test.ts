// A polar plot is the ordinary 2-D curve plot of its Cartesian points: Cartesian axes and ticks, the
// data's own extent as `PlotRange`, equal scales. The polar grid (rings, spokes, the outer radius) is
// drawn only where `PolarAxes` or `PolarGridLines` ask. Wolfram 15 for `PolarPlot[1 + Cos[t], {t, 0, 2 Pi}]`:
// `Axes -> True`, `PlotRange -> {{-0.2499994, 2.}, {-1.299037, 1.299037}}`, `PolarAxes -> False`.

import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { polarBoxOfSettings } from "../src/plot-lowering.ts";
import { plotItems, renderPlot } from "../src/plot-box.ts";
import { parseExpression } from "@notatio/formats/expression";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf } from "../src/symbols.ts";
import { polarPlotBox, samplePolar, samplePolarAdaptive } from "../src/polarplot.ts";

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

/** The faint lines under a plot, each as its points. */
const gridLines = (b: BoxNode): number[][][] =>
  plotItems(b)
    .filter((item) => item.role === "Prolog" && item.prim[0] === "LineBox")
    .map((item) => optionsOfBox(item.prim).Points as number[][]);
const spokes = (b: BoxNode): number[][][] =>
  gridLines(b).filter((points) => points.length === 2 && points[0]![0] === 0 && points[0]![1] === 0);

test("PolarAxes -> True: no Cartesian axes, a square window to the first ring past the radius, rings, spokes and radii", () => {
  const b = box({ "polar-axes": "true" });
  const o = optionsOfBox(b);
  expect(o.PolarAxes).toBe(true);
  // The kernel: Axes -> False, PlotRange -> {{-2.5, 2.5}, {-2.5, 2.5}} for the cardioid (largest radius 2).
  expect(o.Axes).toBe(false);
  expect(o.PlotRange).toEqual([
    [-2.5, 2.5],
    [-2.5, 2.5],
  ]);
  expect(spokes(b)).toHaveLength(24);
  // Five rings, each whole inside the window: a run each.
  const radii = new Set(
    gridLines(b)
      .filter((points) => points.length > 2)
      .map((run) => Math.round(Math.max(...run.map(([x, y]) => Math.hypot(x!, y!))) * 100) / 100),
  );
  expect([...radii].toSorted((a, b) => a - b)).toEqual([0.5, 1, 1.5, 2, 2.5]);
  expect(roles(b, "Prolog").filter((head) => head === "InsetBox")).toHaveLength(5);
  // An explicit Axes -> True keeps the axes.
  expect(optionsOfBox(box({ "polar-axes": "true", axes: "true" })).Axes).toBe(true);
});

test("PolarGridLines -> Automatic draws 24 spokes and rings to the window, with no radii written", () => {
  const auto = box({ "polar-grid-angles": "auto", "polar-grid-radii": "auto" });
  const o = optionsOfBox(auto);
  expect(o.PolarAxes).toBeUndefined();
  expect(o.Axes).toBe(true);
  expect(spokes(auto)).toHaveLength(24);
  // The rings 0.5, 1, 1.5, 2 cross the window; the fifth, 2.5, lies past its corner.
  const rings = gridLines(auto).filter((points) => points.length > 2);
  expect(rings.length).toBeGreaterThanOrEqual(4);
  expect(Math.max(...rings.flat().map(([x, y]) => Math.hypot(x!, y!)))).toBeCloseTo(2, 3);
  expect(roles(auto, "Prolog")).not.toContain("InsetBox");
});

test("PolarGridLines -> {angles, radii} draws the spokes and rings listed, and a list left out draws none", () => {
  const one = box({ "polar-grid-angles": String(Math.PI / 4), "polar-grid-radii": "1" });
  expect(spokes(one)).toHaveLength(1);
  const [, end] = spokes(one)[0]!;
  expect(end![0]).toBeCloseTo(end![1]!, 9);
  const rings = gridLines(one).filter((points) => points.length > 2);
  expect(rings.length).toBeGreaterThanOrEqual(1);
  for (const [x, y] of rings.flat()) expect(Math.hypot(x!, y!)).toBeCloseTo(1, 3);
  expect(spokes(box({ "polar-grid-radii": "1" }))).toHaveLength(0);
  expect(gridLines(box({ "polar-grid-angles": "auto" })).every((points) => points.length === 2)).toBe(true);
});

test("a bare list for PolarGridLines is reported and draws nothing; a pair is read", () => {
  const ce = declaredEngine();
  const lowered = (text: string): { box: string; issues: string[] } => {
    const { json } = parseExpression(text, { ce });
    return {
      box: JSON.stringify(boxOfExample(ce, json as never)),
      issues: optionIssuesOf(plainJson(json as never) as never),
    };
  };
  const call = "PolarPlot(1 + Cos(t), (t, 0, 6.283)";
  const plain = lowered(`${call})`);
  const bare = lowered(`${call}, PolarGridLines -> [1, 2])`);
  expect(bare.issues.some((issue) => issue.startsWith("PolarGridLines ->"))).toBe(true);
  expect(bare.box).toBe(plain.box);
  const pair = lowered(`${call}, PolarGridLines -> ([Pi/4], [1]))`);
  expect(pair.issues).toEqual([]);
  expect(pair.box).not.toBe(plain.box);
  expect(lowered(`${call}, PolarGridLines -> (Automatic, None))`).box).not.toBe(plain.box);
});

test("the grid is cut to the window", () => {
  const b = box({ "polar-grid-radii": "50", "polar-grid-angles": "auto" });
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

test("a list is plain dots; Joined draws the line, and PlotMarkers keeps the dots of a joined one", () => {
  const list = (settings: Record<string, string>): BoxNode =>
    polarBoxOfSettings(settings, [cardioid.slice(0, 8)], { listed: true }) as BoxNode;
  expect(plotItems(list({})).map((item) => item.prim[0])).toEqual(["PointBox"]);
  expect(plotItems(list({ joined: "true" })).map((item) => item.prim[0])).toEqual(["LineBox"]);
  // A closed list adds the closing line to its dots.
  expect(plotItems(list({ closed: "true" })).map((item) => item.prim[0])).toEqual(["LineBox", "PointBox"]);
  const items = plotItems(list({ joined: "true", markers: "true" }));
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

test("a polar curve is refined where it bends, as Plot's is, and PlotPoints sets the start", () => {
  const rose = (t: number): number => Math.cos(4 * t);
  const coarse = samplePolar(rose, 0, 2 * Math.PI, 20);
  const refined = samplePolarAdaptive(rose, 0, 2 * Math.PI, 20);
  expect(refined.length).toBeGreaterThan(coarse.length);
  expect(samplePolarAdaptive(rose, 0, 2 * Math.PI, 20, { maxRecursion: 0 })).toEqual(coarse);
  expect(samplePolarAdaptive(rose, 0, 2 * Math.PI, 20, { adaptive: false })).toEqual(coarse);
  // A circle bends evenly and needs no more than the start.
  expect(samplePolarAdaptive(() => 1, 0, 2 * Math.PI, 200).length).toBeLessThanOrEqual(400);
});

test("a list of points is padded as ListPlot's window is, so a dot at the edge is whole", () => {
  const points = [
    { theta: 0, r: 1 },
    { theta: Math.PI / 2, r: 2 },
    { theta: Math.PI, r: 3 },
  ];
  const [[x0, x1]] = optionsOfBox(polarBoxOfSettings({}, [points], { listed: true }) as BoxNode)
    .PlotRange as number[][];
  expect(x0).toBeLessThan(-3);
  expect(x1).toBeGreaterThan(1);
  const [[c0]] = optionsOfBox(polarBoxOfSettings({}, [points]) as BoxNode).PlotRange as number[][];
  expect(c0).toBeCloseTo(-3, 6);
});
