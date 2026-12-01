// A polar curve whose every sample is non-finite says so, like a Cartesian one: never an empty frame without a word.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { compilePlot } from "../src/plot-compile.ts";
import { CURVE_SPEC, interpretedSampler, loadCompiled, polarBoxOfCurves, polarCurvesOf } from "../src/plot-sample.ts";
import { polarBoxOfSettings } from "../src/plot-lowering.ts";
import { samplePolarIn } from "../src/polarplot.ts";
import { plotOfText } from "../src/symbols.ts";

const ce = new ComputeEngine();

const notesOf = (text: string): string[] => {
  const parsed = plotOfText(text)!;
  const body: unknown = (parsed.json as unknown as unknown[])[1];
  const loaded = loadCompiled(compilePlot(ce, body, CURVE_SPEC), { evaluate: interpretedSampler(ce as never) });
  const curves = polarCurvesOf(parsed.settings, loaded);
  if ("unbound" in curves || "failed" in curves) throw new Error(JSON.stringify(curves));
  return (optionsOfBox(polarBoxOfCurves(parsed.settings, curves) as BoxNode).Notes ?? []) as string[];
};

test("an undeclared head samples to nothing and the figure says so, in the series' own words", () => {
  expect(notesOf("PolarPlot(Foo(t), (t, 0, 6))").join(" ")).toMatch(/no real value at any sample/);
});

test("of several curves, only the bad one is noted, by number", () => {
  const notes = notesOf("PolarPlot([1, Foo(t)], (t, 0, 6))").join(" ");
  expect(notes).toMatch(/^Curve 2: This has no real value at any sample/);
  expect(notes).not.toMatch(/Curve 1/);
});

test("a zoom that misses a good curve is not told it has no real value", () => {
  const sampled = samplePolarIn(() => 1, 0, 6, { center: [10, 10], half: 1 }, 300);
  expect(sampled.length).toBe(0);
  const box = polarBoxOfSettings({}, [sampled]);
  expect(optionsOfBox(box as BoxNode).Notes).toBeUndefined();
});

test("a curve that is finite somewhere draws and says nothing", () => {
  expect(notesOf("PolarPlot(Sqrt(t - 3), (t, 0, 6))")).toEqual([]);
});
