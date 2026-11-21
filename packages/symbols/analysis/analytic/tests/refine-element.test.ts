import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

const ce = createEngine(declareAnalytic);
const run = (expr: unknown) => ce.box(expr as never).evaluate().json;

test("Refine decides a membership claim from its assumptions", () => {
  const positive = ["And", ["Greater", "x", 0], ["Greater", "y", 0]];
  const real = (e: unknown) => ["Refine", ["Element", e, "RealNumbers"], positive];
  expect(run(real(["Add", ["Power", "x", "y"], ["Ln", ["Add", "x", "y"]]]))).toBe("True");
  expect(run(real("x"))).toBe("True");
  // Nothing says z is real, so the claim stays.
  expect(run(["Refine", ["Element", "z", "RealNumbers"], positive])).toEqual(["Element", "z", "RealNumbers"]);
});

test("Refine reads a known sign as real, where a quotient of positive reals is typed number", () => {
  // Compute-engine 0.194.2 types 1/(x Gamma(x + 2)) as number under x > 0, so the membership alone stays open.
  const positive = ["And", ["Greater", "x", 0], ["Greater", "p", 0]];
  const quotient = [
    "Divide",
    ["Add", ["Multiply", 2, "x"], ["Power", "x", "p"]],
    ["Multiply", "x", ["Gamma", ["Add", "x", 2]]],
  ];
  expect(run(["Refine", ["Element", quotient, "RealNumbers"], positive])).toBe("True");
  // A sign settles reals only: it says nothing of integers, and 1/(x - 5) has none under x > 0.
  const integers = run(["Refine", ["Element", quotient, "Integers"], positive]);
  expect(Array.isArray(integers) && integers[0]).toBe("Element");
  const unsigned = run([
    "Refine",
    ["Element", ["Divide", 1, ["Subtract", "x", 5]], "RealNumbers"],
    ["Greater", "x", 0],
  ]);
  expect(Array.isArray(unsigned) && unsigned[0]).toBe("Element");
});

test("Refine leaves a membership claim the assumptions don't settle", () => {
  // y is free (possibly complex), x is not known an integer, x - 5 may be negative.
  const stays = (claim: unknown, cond: unknown) => {
    const result = run(["Refine", claim, cond]);
    expect(Array.isArray(result) && result[0]).toBe("Element");
    expect(result).not.toBe("False");
  };
  stays(["Element", ["Power", "x", "y"], "RealNumbers"], ["Greater", "x", 0]);
  stays(["Element", "x", "Integers"], ["Greater", "x", 0]);
  stays(["Element", ["Sqrt", ["Subtract", "x", 5]], "RealNumbers"], ["Greater", "x", 0]);
  // The sharper assumption settles the last one.
  expect(run(["Refine", ["Element", ["Sqrt", ["Subtract", "x", 5]], "RealNumbers"], ["Greater", "x", 5]])).toBe("True");
});
