// A curve on a log x axis is sampled evenly in `Log(x)` and refined where it bends in the plane the axis
// draws, so every decade gets its share of samples; a linear plot samples the points it always did. The
// two log-x heads are `Plot` with the scales set, and a window the reader wrote stands as written.

import { parseExpression } from "@notatio/formats/expression";
import type { BoxNode } from "@notatio/boxes";
import { graphicsOf, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { adaptiveParam, adaptiveSample, plotSeries, scaledGrid, type PlotPoint } from "../src/plot.ts";
import { plotBox } from "../src/plot-box.ts";

const ce = declaredEngine();

type Pair = readonly [number, number];

/** The pieces of a lowered plot's curves: each `LineBox`'s points, split where its pen lifts. */
function curvesOf(text: string): Pair[][] {
  const { json } = parseExpression(text, { ce });
  const curves: Pair[][] = [];
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    const [head, body] = node as [unknown, { Points?: Pair[]; Breaks?: number[] }];
    if (head === "LineBox" && body?.Points !== undefined) {
      const cuts = [0, ...(body.Breaks ?? []), body.Points.length];
      for (let k = 0; k + 1 < cuts.length; k++) curves.push(body.Points.slice(cuts[k], cuts[k + 1]));
    } else node.forEach(walk);
  };
  walk(boxOfExample(ce, json as never));
  return curves;
}

const lower = (text: string): BoxNode => {
  const { json } = parseExpression(text, { ce });
  const box = boxOfExample(ce, json as never);
  return (graphicsOf(box)?.box ?? box) as BoxNode;
};

/** The share of `xs` in `[lo, hi)`. */
const share = (xs: readonly number[], lo: number, hi: number): number =>
  xs.filter((x) => x >= lo && x < hi).length / xs.length;

// ── the sampler ──────────────────────────────────────────────────────────────────────────

test("a log x axis puts a fair share of the samples in each decade", () => {
  const xs = adaptiveSample((x) => x, 1, 1000, { xScale: "log" }).map((p) => p.x);
  for (const [lo, hi] of [
    [1, 10],
    [10, 100],
    [100, 1000.0001],
  ] as const)
    expect(share(xs, lo, hi), `[${lo}, ${hi})`).toBeGreaterThanOrEqual(0.25);
  expect(xs[0]).toBe(1);
  expect(xs.at(-1)).toBe(1000);
});

test("the same holds through Plot, whose samples the page draws", () => {
  const [curve] = curvesOf('Plot(x, (x, 1, 1000), ScalingFunctions -> ("Log", "Linear"))');
  const xs = curve!.map((p) => p[0]);
  expect(share(xs, 1, 10)).toBeGreaterThanOrEqual(0.15);
  expect(share(xs, 10, 100)).toBeGreaterThanOrEqual(0.15);
  const [flat] = curvesOf("Plot(x, (x, 1, 1000))");
  expect(
    share(
      flat!.map((p) => p[0]),
      1,
      10,
    ),
  ).toBeLessThan(0.05);
});

test("a wave a decade on a log x axis reaches +1 and -1 in every decade", () => {
  // `Log` is compute-engine's base-10 logarithm: Sin(2*Pi*Log(x)) has a period of one decade.
  const points = adaptiveSample((x) => Math.sin(2 * Math.PI * Math.log10(x)), 1, 1e4, { xScale: "log" });
  for (let k = 0; k < 4; k++) {
    const decade = points.filter((p) => p.x >= 10 ** k && p.x <= 10 ** (k + 1)).map((p) => p.y);
    expect(Math.max(...decade), `decade ${k}`).toBeGreaterThan(0.999);
    expect(Math.min(...decade), `decade ${k}`).toBeLessThan(-0.999);
  }
});

/** The sampler as it was before scales: a uniform pass and linear bisection on the heights. */
function linearSample(f: (x: number) => number, lo: number, hi: number, init = 41, maxDepth = 6): PlotPoint[] {
  const tol = 0.004;
  const ys = new Map<number, number>();
  const at = (x: number): number => {
    let y = ys.get(x);
    if (y === undefined) {
      y = f(x);
      ys.set(x, y);
    }
    return y;
  };
  const x0 = Array.from({ length: init }, (_, i) => lo + ((hi - lo) * i) / (init - 1));
  for (const x of x0) at(x);
  const finite = [...ys.values()].filter(Number.isFinite);
  const [yLo, yHi] = [Math.min(...finite), Math.max(...finite)];
  const span = finite.length > 0 ? yHi - yLo || Math.abs(finite[0]!) || 1 : 1;
  const split = (a: number, m: number, b: number): boolean => {
    const [fa, fm, fb] = [Number.isFinite(a), Number.isFinite(m), Number.isFinite(b)];
    if (fa !== fm || fm !== fb) return true;
    return fm && Math.abs(m - (a + b) / 2) > tol * span;
  };
  const rec = (xa: number, xb: number, ya: number, yb: number, depth: number): void => {
    if (depth >= maxDepth || ys.size >= 4000) return;
    const xm = (xa + xb) / 2;
    if (xm === xa || xm === xb) return;
    const ym = at(xm);
    if (split(ya, ym, yb)) {
      rec(xa, xm, ya, ym, depth + 1);
      rec(xm, xb, ym, yb, depth + 1);
    }
  };
  for (let i = 0; i < x0.length - 1; i++) rec(x0[i]!, x0[i + 1]!, at(x0[i]!), at(x0[i + 1]!), 0);
  return [...ys.entries()].toSorted((p, q) => p[0] - q[0]).map(([x, y]) => ({ x, y }));
}

test("a linear plot samples the points it always did", () => {
  const cases: [string, (x: number) => number, number, number][] = [
    ["sin", Math.sin, -10, 10],
    ["runge", (x) => 1 / (1 + 25 * x * x), -1, 1],
    ["tan", Math.tan, -3, 3],
    ["sqrt", Math.sqrt, -1, 4],
    ["wiggle", (x) => Math.sin(1 / x), 0.01, 1],
  ];
  for (const [name, f, lo, hi] of cases) {
    expect(adaptiveSample(f, lo, hi), name).toEqual(linearSample(f, lo, hi));
    expect(adaptiveSample(f, lo, hi, { xScale: "linear", yScale: "linear", init: 17, maxDepth: 4 }), name).toEqual(
      linearSample(f, lo, hi, 17, 4),
    );
    const series = plotSeries([{ label: name }], () => f, { domain: [lo, hi], samples: 60, adaptive: false });
    expect(
      series[0]!.points.map((p) => p.x),
      name,
    ).toEqual(Array.from({ length: 60 }, (_, i) => lo + ((hi - lo) * i) / 59));
  }
});

test("a domain the scale cannot carry is sampled as a linear one", () => {
  expect(scaledGrid(0, 10, 5, "log")).toEqual([0, 2.5, 5, 7.5, 10]);
  expect(scaledGrid(-1, 10, 3, "log")).toEqual([-1, 4.5, 10]);
  expect(adaptiveSample((x) => x, 0, 10, { xScale: "log" })).toEqual(linearSample((x) => x, 0, 10));
});

test("every loop is capped, on a scale as on none", () => {
  let calls = 0;
  const noisy = (x: number): number => {
    calls++;
    return Math.sin(1e6 * Math.log(x));
  };
  adaptiveSample(noisy, 1, 1e6, { xScale: "log", maxPoints: 500 });
  expect(calls).toBeLessThanOrEqual(500 + 41);
  calls = 0;
  adaptiveSample(noisy, 1, 1e6, { xScale: "log", maxDepth: 3 });
  expect(calls).toBeLessThanOrEqual(41 * 8);
});

test("a log y axis measures the bend in the logged heights: an exponential is straight", () => {
  const exp = adaptiveSample(Math.exp, 0, 10, { yScale: "log" });
  // The first pass and one probe between each pair of samples: nothing bends.
  expect(exp.length).toBe(81);
  expect(adaptiveSample(Math.exp, 0, 10).length).toBeGreaterThan(81);
  const power = adaptiveSample((x) => x ** 3, 1, 100, { xScale: "log", yScale: "log" });
  expect(power.length).toBe(81);
  expect(adaptiveSample((x) => x ** 3, 1, 100, { xScale: "log" }).length).toBeGreaterThan(81);
});

test("a parametric curve bends in the plane the axes draw", () => {
  const line = (t: number): [number, number] => [Math.exp(t), Math.exp(2 * t)];
  expect(adaptiveParam(line, 0, 5, { xScale: "log", yScale: "log" }).length).toBe(81);
  expect(adaptiveParam(line, 0, 5).length).toBeGreaterThan(81);
});

test("a jump on a log x axis is still cut, with a sample on each side", () => {
  const pieces = curvesOf('Plot(Floor(Log(x)), (x, 1, 1000), ScalingFunctions -> ("Log", "Linear"))');
  // Steps of 0, 1 and 2, level, cut at 10 and 100 where Log(x) crosses an integer.
  expect(pieces.map((p) => p[0]![1])).toEqual([0, 1, 2]);
  for (const piece of pieces) for (const q of piece.slice(1)) expect(q[1]).toBe(piece[0]![1]);
  expect(pieces[0]!.at(-1)![0]).toBeCloseTo(10, 6);
  expect(pieces[1]!.at(-1)![0]).toBeCloseTo(100, 6);
});

test("a log x axis keeps the automatic range of the whole curve", () => {
  const box = lower('Plot(Sin(2*Pi*Log(x)), (x, 1, 10^4), ScalingFunctions -> ("Log", "Linear"))');
  const [, [ylo, yhi]] = optionsOfBox(box).PlotRange as [Pair, Pair];
  expect(ylo).toBeLessThan(-1);
  expect(ylo).toBeGreaterThan(-1.3);
  expect(yhi).toBeGreaterThan(1);
  expect(yhi).toBeLessThan(1.3);
});

// ── the heads ────────────────────────────────────────────────────────────────────────────

const scales = (box: BoxNode): unknown => optionsOfBox(box).ScalingFunctions;

test("LogLinearPlot is Plot with a log x axis", () => {
  const box = lower("LogLinearPlot(Log(x), (x, 1, 1000))");
  expect(box[0]).toBe("GraphicsBox");
  expect(scales(box)).toEqual(["log", "linear"]);
  expect(box).toEqual(lower('Plot(Log(x), (x, 1, 1000), ScalingFunctions -> ("Log", "Linear"))'));
});

test("LogLogPlot is Plot with log x and log y axes, a list a curve each", () => {
  const box = lower("LogLogPlot(x^3, (x, 1, 100))");
  expect(scales(box)).toEqual(["log", "log"]);
  expect(box).toEqual(lower('Plot(x^3, (x, 1, 100), ScalingFunctions -> ("Log", "Log"))'));
  const curves = curvesOf("LogLogPlot([x, x^2, x^3], (x, 1, 100))");
  expect(curves.length).toBe(3);
  expect(lower("LogLogPlot([x, x^2, x^3], (x, 1, 100))")).toEqual(
    lower('Plot([x, x^2, x^3], (x, 1, 100), ScalingFunctions -> ("Log", "Log"))'),
  );
});

test("the options of Plot pass through the log-x heads", () => {
  const written = 'PlotStyle -> Red, PlotLabel -> "decades", PlotRange -> ((1, 1000), (-1, 1))';
  expect(lower(`LogLinearPlot(Sin(2*Pi*Log(x)), (x, 1, 1000), ${written})`)).toEqual(
    lower(`Plot(Sin(2*Pi*Log(x)), (x, 1, 1000), ScalingFunctions -> ("Log", "Linear"), ${written})`),
  );
  expect(JSON.stringify(lower(`LogLogPlot(x, (x, 1, 1000), ${written})`))).toContain("decades");
  // `ScalingFunctions` written on the head stands over its scales, as on the other log heads.
  expect(scales(lower('LogLinearPlot(x, (x, 1, 100), ScalingFunctions -> ("Linear", "Log"))'))).toEqual([
    "linear",
    "log",
  ]);
});

// ── the window ───────────────────────────────────────────────────────────────────────────

test("a log window the reader wrote is stated as written", () => {
  const box = lower('Plot(x, (x, 1, 2000), ScalingFunctions -> ("Log", "Log"), PlotRange -> ((1, 1000), (1, 1000)))');
  expect(optionsOfBox(box).PlotRange).toEqual([
    [1, 1000],
    [1, 1000],
  ]);
  // 1000 is a number whose log does not round-trip.
  expect(Math.exp(Math.log(1000))).not.toBe(1000);
});

test("a log x window is the samples' own ends, not their exp(log())", () => {
  const points: PlotPoint[] = scaledGrid(1, 1000, 30, "log").map((x) => ({ x, y: x }));
  const box = plotBox(points, { xScale: "log", yScale: "log", xRange: [1, 1000], plotRange: [1, 1000] });
  expect(optionsOfBox(box as BoxNode).PlotRange).toEqual([
    [1, 1000],
    [1, 1000],
  ]);
  const curve = plotBox(points, { xScale: "log" });
  expect((optionsOfBox(curve as BoxNode).PlotRange as Pair[])[0]).toEqual([1, 1000]);
});
