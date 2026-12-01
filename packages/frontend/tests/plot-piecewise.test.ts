// A piecewise function of x draws on both routes (compiled, interpreted); a plot never draws empty.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { compilePlot, lowerPiecewise, systemHelpersOf } from "../src/plot-compile.ts";
import { CURVE_SPEC, curvesOf, interpretedSampler, loadCompiled } from "../src/plot-sample.ts";
import { plotOfText } from "../src/symbols.ts";

const ce = new ComputeEngine();
const parsed = plotOfText("Plot(Piecewise([[-1, x < 0], [x, True]]), (x, -2, 2))")!;
const body: unknown = (parsed.json as unknown as unknown[])[1];

const outcome = (runtime: Parameters<typeof loadCompiled>[1]) => {
  const loaded = loadCompiled(compilePlot(ce, body, CURVE_SPEC), runtime);
  return curvesOf(parsed.settings, loaded);
};

test("the interpreted route samples both pieces", () => {
  const curves = outcome({ evaluate: interpretedSampler(ce as never) });
  if (!("series" in curves)) throw new Error(`no series: ${JSON.stringify(curves)}`);
  const pts = curves.series[0]!.points.filter((p) => Number.isFinite(p.y));
  expect(pts.length).toBeGreaterThan(20);
  for (const p of pts) expect(p.y).toBeCloseTo(p.x < 0 ? -1 : p.x, 9);
});

test("the compiled route agrees with the interpreted one", () => {
  const compiled = compilePlot(ce, body, CURVE_SPEC);
  expect(compiled.items[0]!.code).toBeDefined();
  const fast = outcome({ sys: systemHelpersOf(ce) });
  const slow = outcome({ evaluate: interpretedSampler(ce as never) });
  if (!("series" in fast) || !("series" in slow)) throw new Error("no series");
  expect(fast.series[0]!.points).toEqual(slow.series[0]!.points);
});

test("a default value reads as Wolfram's Piecewise does", () => {
  const plot = compilePlot(ce, ["Piecewise", ["List", ["List", 2, ["Less", "x", 0]]], 5], CURVE_SPEC);
  const f = interpretedSampler(ce as never)(plot.items[0]!)!;
  expect([f({ x: -1 }), f({ x: 1 })]).toEqual([2, 5]);
  expect(lowerPiecewise(["Piecewise", ["List", ["List", 2, "True"]]])).toEqual(["Which", "True", 2, "True", 0]);
});
