import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// Arcsch and Arcoth at an exact imaginary argument, Arccsc's oddness, TrigToExp of the inverse
// hyperbolic heads.

const ce = createEngine(declareAnalytic);

const evaluate = (expr: unknown) => ce.box(expr as never).evaluate();
const imaginary = (y: unknown) => ["Multiply", ["Complex", 0, 1], y];
const grid = [-7, -3, -2, -1, ["Rational", -1, 2], ["Rational", 1, 2], 1, 2, 3, 7];

test("Arcsch and Arcoth at i*y agree with N of the float call, on both signs and |y| < 1", () => {
  for (const head of ["Arcsch", "Arcoth"]) {
    for (const y of grid) {
      const exact = evaluate([head, imaginary(y)]).N();
      const float = ce.box([head, ["Complex", 0, ce.box(y as never).N().re]] as never).N();
      expect(exact.re, `${head} ${JSON.stringify(y)}`).toBeCloseTo(float.re, 9);
      expect(exact.im, `${head} ${JSON.stringify(y)}`).toBeCloseTo(float.im, 9);
    }
  }
});

test("exact folds at the special angles", () => {
  expect(evaluate(["Arcoth", ["Complex", 0, 1]]).json).toEqual(["Multiply", ["Complex", 0, ["Rational", -1, 4]], "Pi"]);
  expect(evaluate(["Arcsch", ["Complex", 0, 2]]).json).toEqual(["Multiply", ["Complex", 0, ["Rational", -1, 6]], "Pi"]);
  expect(evaluate(["Arcsch", ["Complex", 0, -1]]).json).toEqual(["Multiply", ["Complex", 0, ["Rational", 1, 2]], "Pi"]);
  expect(evaluate(["Arcsch", 0]).json).toBe("ComplexInfinity");
});

test("a symbolic imaginary argument is left to the native call", () => {
  expect(evaluate(["Arcsch", imaginary("x")]).operator).toBe("Arcsch");
});

test("the same values reach a list and a matrix function", () => {
  const matrix = ["List", ["List", ["Complex", 0, 2], 0], ["List", ["Complex", 0, 1], ["Complex", 0, -2]]];
  expect(evaluate(["Arcsch", matrix]).json).toEqual([
    "List",
    ["List", ["Multiply", ["Complex", 0, ["Rational", -1, 6]], "Pi"], "ComplexInfinity"],
    [
      "List",
      ["Multiply", ["Complex", 0, ["Rational", -1, 2]], "Pi"],
      ["Multiply", ["Complex", 0, ["Rational", 1, 6]], "Pi"],
    ],
  ]);
  const viaMatrixFunction = evaluate(["MatrixFunction", ["Function", ["Block", ["Arcsch", "_1"]], "_1"], matrix]);
  expect(viaMatrixFunction.json).toEqual([
    "List",
    ["List", ["Multiply", ["Complex", 0, ["Rational", -1, 6]], "Pi"], 0],
    [
      "List",
      ["Multiply", ["Complex", 0, ["Rational", -1, 12]], "Pi"],
      ["Multiply", ["Complex", 0, ["Rational", 1, 6]], "Pi"],
    ],
  ]);
});

test("Arccsc is odd for an exact argument that does not fold", () => {
  const x = ["Sqrt", 7];
  expect(evaluate(["Arccsc", ["Negate", x]]).json).toEqual(["Negate", evaluate(["Arccsc", x]).json]);
  // csc(3π/8) = 2/√(2+√2): compute-engine folds the eighths itself, and odd.
  const eighth = ["Divide", 2, ["Sqrt", ["Add", 2, ["Sqrt", 2]]]];
  expect(evaluate(["Arccsc", ["Negate", eighth]]).json).toEqual(["Multiply", ["Rational", -3, 8], "Pi"]);
  expect(evaluate(["Arccsc", -2]).json).toEqual(["Multiply", ["Rational", -1, 6], "Pi"]);
  expect(evaluate(["Arccsc", ["Divide", -1, 2]]).N().re).toBeCloseTo(
    -evaluate(["Arccsc", ["Rational", 1, 2]]).N().re,
    12,
  );
});

test("Arcsch at i*y goes through Arccsc, and its closed form where Arccsc has one", () => {
  const y = ["Subtract", ["Sqrt", 6], ["Sqrt", 2]];
  expect(evaluate(["Arcsch", imaginary(y)]).json).toEqual(["Multiply", ["Complex", 0, ["Rational", -5, 12]], "Pi"]);
});

test("TrigToExp writes the inverse hyperbolic heads as logarithms, matching the head on both sides of its cuts", () => {
  const points: [number, number][] = [
    [0.3, 0],
    [2, 0],
    [-2, 0],
    [-0.4, 0],
    [0, 0.7],
    [0.5, 1.3],
    [-1.2, -0.8],
    [3, -2],
  ];
  for (const head of ["Arsinh", "Arcosh", "Artanh", "Arsech", "Arcsch"]) {
    const form = evaluate(["TrigToExp", [head, "z"]]);
    expect(form.operator, head).not.toBe(head);
    for (const [re, im] of points) {
      const z = im === 0 ? re : ["Complex", re, im];
      const truth = ce.box([head, z] as never).N();
      const viaForm = form.subs({ z: ce.box(z as never) }).N();
      expect(viaForm.re, `${head} ${re}+${im}i`).toBeCloseTo(truth.re, 9);
      expect(viaForm.im, `${head} ${re}+${im}i`).toBeCloseTo(truth.im, 9);
    }
  }
});

test("TrigToExp of Arcoth and the other inverse heads agrees with the head on and off the cuts", () => {
  // Arcoth's cut is [-1, 1]; Arcsch's is i*[-1, 1]; Arsech's is (-inf, 0] and [1, inf); Arccsc's is (-1, 1).
  const points: unknown[] = [
    ["Rational", 1, 2],
    ["Rational", -1, 2],
    0.5,
    2,
    -2,
    3,
    ["Complex", 0, 0.5],
    ["Complex", 0, -0.5],
    ["Complex", 0, 2],
    ["Complex", 0.5, 1.3],
    ["Complex", -1.2, -0.8],
  ];
  for (const head of ["Arcoth", "Arcsch", "Arsech", "Arccsc", "Arcsec", "Arccot"]) {
    const form = evaluate(["TrigToExp", [head, "z"]]);
    for (const z of points) {
      const truth = ce.box([head, z] as never).N();
      const viaForm = form.subs({ z: ce.box(z as never) }).N();
      expect(viaForm.re, `${head} ${JSON.stringify(z)}`).toBeCloseTo(truth.re, 9);
      expect(viaForm.im, `${head} ${JSON.stringify(z)}`).toBeCloseTo(truth.im, 9);
    }
  }
});
