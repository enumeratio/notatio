// ExtendedGCD answers Wolfram's nested shape, (g, (x₁, …, xₙ)), on every route: evaluate(), .N(),
// simplification, the compiled function, and a list threaded over. Never the flat (g, x₁, …, xₙ).
import type { Json } from "@notatio/engine";
import { compileExpression } from "@notatio/engine/compiled";
import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareNumerals } from "@notatio/numerals";
import { declareResidues } from "@notatio/residues";
// eslint-disable-next-line no-restricted-imports -- the facade has no GLSL target; the test holds that the target declines
import { GLSLTarget } from "@cortex-js/compute-engine/compile";
import { declareNumberTheory } from "../src/declare.ts";

const ce = createEngine(declareResidues, declareNumerals, declareNumberTheory);
const box = (expr: unknown) => ce.box(expr as Json);
const glsl = (expr: ReturnType<typeof box>): unknown => new GLSLTarget().compile(expr as never);

const tuple = (...items: unknown[]) => ["Tuple", ...items];
const CASES: readonly (readonly [string, unknown, unknown])[] = [
  ["two integers", ["ExtendedGCD", 2, 3], tuple(1, tuple(-1, 1))],
  ["one argument is its own gcd", ["ExtendedGCD", 12], tuple(12, tuple(1))],
  ["a negative argument", ["ExtendedGCD", -4, 6], tuple(2, tuple(1, 1))],
  ["a zero argument", ["ExtendedGCD", 0, 5], tuple(5, tuple(0, 1))],
  ["all zeros", ["ExtendedGCD", 0, 0], tuple(0, tuple(0, 0))],
  ["three integers", ["ExtendedGCD", 6, 9, 15], tuple(3, tuple(-1, 1, 0))],
  [
    "Gaussian integers",
    ["ExtendedGCD", ["Complex", 3, 1], ["Complex", 1, 3]],
    tuple(["Complex", 1, 1], tuple(-1, ["Complex", 1, -1])),
  ],
];

test.each(CASES)("ExtendedGCD of %s is nested under evaluate()", (_name, call, expected) => {
  expect(box(call).evaluate().json).toEqual(expected);
});

test.each(CASES.filter(([name]) => name !== "Gaussian integers"))(
  "ExtendedGCD of %s is nested under .N() and simplify()",
  (_name, call, expected) => {
    expect(box(call).N().json).toEqual(expected);
    // Simplification leaves the call or computes it; it never answers the flat shape.
    const simplified = box(call).simplify();
    expect(["ExtendedGCD", "Tuple"]).toContain(simplified.operator);
    expect(simplified.evaluate().json).toEqual(expected);
  },
);

test("ExtendedGCD compiles to the nested array for integer literals and declines the rest", () => {
  for (const [name, call, expected] of CASES.filter(([name]) => name !== "Gaussian integers")) {
    const run = compileExpression(box(call));
    expect(run, name).toBeDefined();
    const toArray = (json: unknown): unknown => (Array.isArray(json) ? json.slice(1).map(toArray) : json);
    expect(run!({}), name).toEqual(toArray(expected));
  }
  expect(compileExpression(box(["ExtendedGCD", "x", "y"]))).toBeUndefined();
});

test("a GLSL compile of ExtendedGCD declines with a message rather than printing code", () => {
  for (const call of [
    ["ExtendedGCD", 2, 3],
    ["ExtendedGCD", 6, 9, 15],
    ["ExtendedGCD", "x", "y"],
  ])
    expect(() => glsl(box(call))).toThrow(/ExtendedGCD/);
});

test("ExtendedGCD threads over a list, each element nested", () => {
  const expected = ["List", tuple(1, tuple(-1, 1)), tuple(1, tuple(1, -1))];
  expect(box(["ExtendedGCD", ["List", 2, 4], 3]).evaluate().json).toEqual(expected);
  expect(box(["ExtendedGCD", ["List", 2, 4], 3]).N().json).toEqual(expected);
});

test("ExtendedGCD's type is the nested tuple, not compute-engine's flat triple", () => {
  expect(String(box(["ExtendedGCD", 2, 3]).type)).toBe("tuple<number, tuple>");
});

test("a coefficient is read with Part and At as in Wolfram's {g, {s, t}}", () => {
  expect(box(["At", ["ExtendedGCD", 12, 18], 1]).evaluate().json).toBe(6);
  expect(box(["At", ["At", ["ExtendedGCD", 12, 18], 2], 1]).evaluate().json).toBe(-1);
});
