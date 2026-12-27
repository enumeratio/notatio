import { ComputeEngine } from "@cortex-js/compute-engine";
import { operandsOf } from "@notatio/engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// NMinimize/NMaximize -- numeric univariate optimization on a BOUNDED interval, via dense
// sampling plus golden-section refinement. Not a golden file -- see nminmax.ts.

const ce = new ComputeEngine();
declareAnalytic(ce);
const evalJson = (expr: unknown) => ce.box(expr as never).evaluate().json;

const TOL = 1e-8;
const closeTo = (actual: number, expected: number) => expect(Math.abs(actual - expected)).toBeLessThan(TOL);

test("a quartic with two symmetric minima on a bounded interval (wolframscript: {-0.25, {x -> -0.707...}})", () => {
  const cons = ["And", ["GreaterEqual", "x", -2], ["LessEqual", "x", 2]];
  const result = ce
    .box(["NMinimize", ["List", ["Subtract", ["Power", "x", 4], ["Power", "x", 2]], cons], "x"] as never)
    .evaluate();
  const [value, rules] = operandsOf(result);
  closeTo(value!.re, -0.25);
  closeTo(operandsOf(operandsOf(rules)[0])[1]!.re, -1 / Math.sqrt(2));
});

test("two trig terms on a bounded interval (wolframscript value: 1.125)", () => {
  const cons = ["And", ["GreaterEqual", "x", 0], ["LessEqual", "x", 6]];
  const result = ce
    .box(["NMaximize", ["List", ["Add", ["Sin", "x"], ["Cos", ["Multiply", 2, "x"]]], cons], "x"] as never)
    .evaluate();
  const [value] = operandsOf(result);
  closeTo(value!.re, 1.125);
});

test("answers from the exact optimizer without a bounded constraint", () => {
  expect(evalJson(["NMinimize", ["Power", "x", 2], "x"])).toEqual(["List", 0, ["List", ["Rule", "x", 0]]]);
});

test("answers from the exact optimizer on an unbounded-side constraint", () => {
  const expr = ["NMaximize", ["List", ["Negate", ["Power", "x", 2]], ["GreaterEqual", "x", 0]], "x"];
  expect(evalJson(expr)).toEqual(["List", 0, ["List", ["Rule", "x", 0]]]);
});

test("an unbounded objective is infinite at an Indeterminate point, spelled NaN (wolframscript)", () => {
  for (const [head, infinity] of [
    ["NMinimize", "NegativeInfinity"],
    ["NMaximize", "PositiveInfinity"],
  ] as const) {
    const expr = ce.box([head, "x", "x"] as never);
    const expected = ["List", infinity, ["List", ["Rule", "x", "NaN"]]];
    expect(expr.evaluate().json).toEqual(expected);
    expect(expr.N().json).toEqual(expected);
  }
});

test("declines a non-attained finite infimum", () => {
  const infimum = ["NMinimize", ["Exp", "x"], "x"];
  expect(evalJson(infimum)).toEqual(infimum);
  expect(ce.box(infimum as never).N().json).toEqual(infimum);
});

test("declines more than one variable", () => {
  const cons = ["And", ["GreaterEqual", "x", 0], ["LessEqual", "x", 1]];
  const expr = ["NMaximize", ["List", ["Add", "x", "y"], cons], ["List", "x", "y"]];
  expect(evalJson(expr)).toEqual(expr);
});
