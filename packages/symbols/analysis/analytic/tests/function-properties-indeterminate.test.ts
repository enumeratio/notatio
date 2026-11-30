// unstable: a test constructs its own engine
import { ComputeEngine } from "@notatio/engine/unstable";
import type { Json } from "@notatio/engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// FunctionSign, FunctionMonotonicity and FunctionConvexity answer Indeterminate where the property
// provably fails over the whole line (or the function is not defined on all of it), and stay
// unevaluated where neither the property nor its failure is provable.

const ce = new ComputeEngine();
declareAnalytic(ce);

const x2 = ["Power", "x", 2] as Json;
const x3 = ["Power", "x", 3] as Json;
const x4 = ["Power", "x", 4] as Json;

/** The routes that answer: `evaluate` and `N`. `simplify` leaves these heads' calls as written for every answer, a value or not. */
function routes(head: string, f: Json): Json[] {
  const call = ce.box([head, f, "x"] as Json);
  return [call.evaluate().json as Json, call.N().json as Json];
}

const cases: readonly [string, string, Json, Json][] = [
  ["FunctionSign", "a cubic changes sign", x3, "NaN"],
  ["FunctionSign", "x^2 - 1 changes sign", ["Subtract", x2, 1], "NaN"],
  ["FunctionSign", "x/(x^2+1) changes sign", ["Divide", "x", ["Add", x2, 1]], "NaN"],
  ["FunctionSign", "1/x is not defined at 0", ["Divide", 1, "x"], "NaN"],
  ["FunctionSign", "Sqrt(x) is not defined for x < 0", ["Sqrt", "x"], "NaN"],
  ["FunctionSign", "Sin takes both signs", ["Sin", "x"], "NaN"],
  ["FunctionSign", "x^2 + 1 is positive", ["Add", x2, 1], 1],
  ["FunctionMonotonicity", "a parabola turns around", x2, "NaN"],
  ["FunctionMonotonicity", "Sqrt(x) is not defined on all of R", ["Sqrt", "x"], "NaN"],
  ["FunctionMonotonicity", "a quartic's derivative is an odd cubic", ["Add", x4, "x"], "NaN"],
  ["FunctionMonotonicity", "x^4 + 2x^3: the derivative is an odd cubic", ["Add", x4, ["Multiply", 2, x3]], "NaN"],
  ["FunctionMonotonicity", "1/(x^2+1) rises then falls", ["Divide", 1, ["Add", x2, 1]], "NaN"],
  ["FunctionMonotonicity", "a cubic is increasing", x3, 1],
  ["FunctionConvexity", "a cubic has an inflection point", x3, "NaN"],
  ["FunctionConvexity", "1/x is not defined at 0", ["Divide", 1, "x"], "NaN"],
  ["FunctionConvexity", "Sin is concave and convex in turn", ["Sin", "x"], "NaN"],
  ["FunctionConvexity", "a parabola is convex", x2, 1],
];

test.each(cases)("%s: %s", (head, _name, f, expected) => {
  for (const r of routes(head, f)) expect(r).toEqual(expected);
});

// Neither the property nor its failure is provable here, so the call stays unevaluated.
const declined: readonly [string, Json][] = [
  // Increasing everywhere, but the derivative's numerator x^4 + 3x^2 is an even quartic with several terms.
  ["FunctionMonotonicity", ["Divide", x3, ["Add", x2, 1]]],
  ["FunctionSign", ["Add", x4, ["Multiply", 2, x2], 1]], // quartic of several terms: no root count here
  ["FunctionConvexity", ["Divide", 1, ["Add", x2, 1]]], // a rational with no real pole: convexity not analysed
  ["FunctionConvexity", ["Sqrt", ["Add", x2, 1]]], // convex, but not proven here
  ["FunctionMonotonicity", ["Sqrt", ["Add", x2, 1]]], // a hyperbola branch: not analysed
  ["FunctionSign", ["Add", ["Multiply", 0.1, x2], ["Multiply", ["Sqrt", 2], "x"], 1]], // irrational coefficient
];

test("a call neither provable nor refutable stays unevaluated on every route", () => {
  for (const [head, f] of declined) {
    for (const r of routes(head, f)) expect((r as unknown as unknown[])[0]).toBe(head);
  }
});

test.each(cases)("%s: %s: simplify never invents an answer", (head, _name, f, expected) => {
  const call = ce.box([head, f, "x"] as Json);
  expect([expected, call.json]).toContainEqual(call.simplify().json);
});

test("an Indeterminate answer is the symbol, not an integer sign", () => {
  const r = ce.box(["FunctionSign", x3, "x"] as Json).evaluate();
  expect(r.json).toBe("NaN");
  expect(r.isNaN).toBe(true);
  expect(r.type.matches("integer")).toBe(false);
});
