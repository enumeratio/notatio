// A curve whose every sample is non-finite says so, on every route; a plot never draws an empty frame silently.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { compilePlot } from "../src/plot-compile.ts";
import {
  CURVE_SPEC,
  curvesOf,
  figurePlanOf,
  interpretedSampler,
  lonePlotOf,
  loadCompiled,
} from "../src/plot-sample.ts";
import { plotOfText } from "../src/symbols.ts";

const ce = new ComputeEngine();

const curvesOfText = (text: string) => {
  const parsed = plotOfText(text)!;
  const body: unknown = (parsed.json as unknown as unknown[])[1];
  const loaded = loadCompiled(compilePlot(ce, body, CURVE_SPEC), { evaluate: interpretedSampler(ce as never) });
  const curves = curvesOf(parsed.settings, loaded);
  if (!("series" in curves)) throw new Error(`no series: ${JSON.stringify(curves)}`);
  return curves;
};

const finite = (s: { points: readonly { y: number }[] }) => s.points.filter((p) => Number.isFinite(p.y)).length;

test("an undeclared head samples to nothing and the series says so", () => {
  const [s] = curvesOfText("Plot(Foo(x), (x, 0, 1))").series;
  expect(finite(s!)).toBe(0);
  expect(s!.notes?.[0]).toMatch(/no real value/);
});

test("the windowed route says so as well", () => {
  const zoomed = curvesOfText("Plot(Foo(x), (x, 0, 1))").inWindow!({ x: [0, 1], y: [0, 1] }, 300);
  expect(zoomed.length).toBeGreaterThan(0);
  expect(zoomed.every((s) => finite(s) === 0 && s.notes !== undefined)).toBe(true);
});

test("a curve with only some non-finite samples draws its finite part and does not say so", () => {
  for (const text of ["Plot(Sqrt(x), (x, -1, 1))", "Plot(Log(x), (x, -1, 1))"]) {
    const [s] = curvesOfText(text).series;
    expect(finite(s!)).toBeGreaterThan(20);
    expect(s!.notes).toBeUndefined();
  }
});

test("of several curves, the bad one is reported and the others draw", () => {
  const [good, bad] = curvesOfText("Plot([Sin(x), Foo(x)], (x, 0, 1))").series;
  expect(finite(good!)).toBeGreaterThan(20);
  expect(good!.notes).toBeUndefined();
  expect(finite(bad!)).toBe(0);
  expect(bad!.notes).toBeDefined();
});

test("the figure's box carries the note, where every host reads it", () => {
  const parsed = plotOfText("Plot(Foo(x), (x, 0, 1))")!;
  const plan = figurePlanOf(lonePlotOf("Plot", parsed.settings)!);
  const loaded = plan.sources.map(() =>
    loadCompiled(compilePlot(ce, (parsed.json as unknown as unknown[])[1], CURVE_SPEC), {
      evaluate: interpretedSampler(ce as never),
    }),
  );
  const notes = optionsOfBox(plan.draw(loaded) as BoxNode).Notes as string[];
  expect(notes.join(" ")).toMatch(/no real value/);
});
