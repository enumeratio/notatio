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

// A jump between pieces breaks the line (Wolfram's `Exclusions -> Automatic` at a Piecewise boundary).

const drawn = (text: string, route: "compiled" | "interpreted") => {
  const plot = plotOfText(text)!;
  const item: unknown = (plot.json as unknown as unknown[])[1];
  const runtime = route === "compiled" ? { sys: systemHelpersOf(ce) } : { evaluate: interpretedSampler(ce as never) };
  const curves = curvesOf(plot.settings, loadCompiled(compilePlot(ce, item, CURVE_SPEC), runtime));
  if (!("series" in curves)) throw new Error(`no series: ${JSON.stringify(curves)}`);
  return curves.series[0]!.points;
};

/** The joined steps (no cut between the two points) whose height changes by more than `dy`. */
const joinedSteps = (points: ReturnType<typeof drawn>, dy: number) =>
  points.filter((p, i) => i > 0 && p.cut !== true && Math.abs(p.y - points[i - 1]!.y) > dy);

for (const route of ["compiled", "interpreted"] as const) {
  test(`a jump between pieces is cut, ${route}`, () => {
    for (const text of [
      "Plot(Piecewise([[-1, x < 0], [x, True]]), (x, -2, 2))",
      "Plot(Piecewise([[1, x < 0], [3, True]]), (x, -2.1, 2))",
      // a jump too small beside the slope for the samples alone to show
      "Plot(Piecewise([[10*x, x < 0.01], [10*x + 0.1, True]]), (x, -2, 2))",
    ]) {
      const points = drawn(text, route);
      expect(joinedSteps(points, 0.3), text).toEqual([]);
      const cut = points.findIndex((p) => p.cut === true);
      expect(cut, text).toBeGreaterThan(0);
      expect(Math.abs(points[cut]!.y - points[cut - 1]!.y), text).toBeGreaterThan(0.05);
    }
  });

  test(`a continuous piecewise curve stays one piece, ${route}`, () => {
    const points = drawn("Plot(Piecewise([[x, x < 0], [2*x, True]]), (x, -2, 2))", route);
    expect(points.filter((p) => p.cut === true)).toEqual([]);
  });

  test(`Exclusions -> None keeps the jump joined, ${route}`, () => {
    const points = drawn("Plot(Piecewise([[1, x < 0], [3, True]]), (x, -2, 2), Exclusions -> None)", route);
    expect(points.filter((p) => p.cut === true)).toEqual([]);
    expect(joinedSteps(points, 1.5)).toHaveLength(1);
  });
}

for (const route of ["compiled", "interpreted"] as const) {
  test(`a two-branch If plots both branches, ${route}`, () => {
    const points = drawn("Plot(-1 if x < 0 else x, (x, -2, 2))", route).filter((p) => Number.isFinite(p.y));
    expect(points.some((p) => p.x < -0.1)).toBe(true);
    expect(points.some((p) => p.x > 0.1)).toBe(true);
    for (const p of points) expect(p.y).toBeCloseTo(p.x < 0 ? -1 : p.x, 9);
  });
}
