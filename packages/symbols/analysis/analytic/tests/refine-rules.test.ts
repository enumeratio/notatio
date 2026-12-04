import { createEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

const ce = createEngine(declareAnalytic);
const run = (expr: unknown) => ce.box(expr as never).evaluate().json;

/** The same claim through each way of asking: Refine with the condition, and Assuming around Refine, Simplify and FullSimplify. */
const routes = (expr: unknown, cond: unknown) => [
  run(["Refine", expr, cond]),
  run(["Assuming", cond, ["Refine", expr]]),
  run(["Assuming", cond, ["Simplify", expr]]),
  run(["Assuming", cond, ["FullSimplify", expr]]),
];

/** Every route gives `answer`. */
const allGive = (expr: unknown, cond: unknown, answer: unknown) =>
  expect(routes(expr, cond)).toEqual([answer, answer, answer, answer]);

/** Every route returns what Refine alone returns without the fact, which is the expression as written. */
const staysWithout = (expr: unknown, cond: unknown) => {
  const written = run(["Refine", expr]);
  expect(routes(expr, cond)).toEqual([written, written, written, written]);
};

const integer = ["Element", "m", "Integers"];
const halfShifted = ["Multiply", "Pi", ["Add", "m", ["Rational", 1, 2]]];

test("a circular function at an integer multiple of pi, the integer known by assumption", () => {
  allGive(["Sin", ["Multiply", "Pi", "m"]], integer, 0);
  allGive(["Tan", ["Multiply", "Pi", "m"]], integer, 0);
  allGive(["Csc", ["Multiply", "Pi", "m"]], integer, "ComplexInfinity");
  allGive(["Cos", halfShifted], integer, 0);
  allGive(["Cot", halfShifted], integer, 0);
  allGive(["Sec", halfShifted], integer, "ComplexInfinity");
  allGive(["Sin", halfShifted], integer, ["Power", -1, "m"]);
  allGive(["Cos", ["Add", "x", ["Multiply", "m", "Pi"]]], integer, ["Multiply", ["Cos", "x"], ["Power", -1, "m"]]);
  allGive(["Tan", ["Add", "x", ["Multiply", "m", "Pi"]]], integer, ["Tan", "x"]);
});

test("a circular function stays when the multiple is not known an integer", () => {
  staysWithout(["Sin", ["Multiply", "Pi", "m"]], ["Element", "m", "RealNumbers"]);
  staysWithout(["Cos", halfShifted], ["Greater", "m", 0]);
  staysWithout(["Cos", ["Add", "x", ["Multiply", "m", "Pi"]]], ["Greater", "m", 0]);
});

test("an exponential at an integer multiple of i pi", () => {
  const n = ["Element", "n", "Integers"];
  allGive(["Exp", ["Multiply", 2, "Pi", "ImaginaryUnit", "n"]], n, 1);
  allGive(["Exp", ["Multiply", 2, "Pi", "ImaginaryUnit", ["Add", "n", ["Rational", 1, 2]]]], n, -1);
  staysWithout(["Exp", ["Multiply", 2, "Pi", "ImaginaryUnit", "n"]], ["Greater", "n", 0]);
});

test("a power of minus one by a parity fact", () => {
  const cond = ["And", ["Equal", ["Mod", "m", 2], 0], ["Element", "k", "Integers"]];
  allGive(["Power", ["Cos", ["Multiply", "k", "Pi"]], "m"], cond, 1);
  // Odd exponent keeps the sign of the base.
  allGive(
    ["Power", ["Power", -1, "k"], "m"],
    ["And", ["Equal", ["Mod", "m", 2], 1], ["Element", "k", "Integers"]],
    ["Power", -1, "k"],
  );
  // An integer exponent of unknown parity decides nothing.
  expect(
    run([
      "Refine",
      ["Power", ["Cos", ["Multiply", "k", "Pi"]], "m"],
      ["And", ["Element", "m", "Integers"], ["Element", "k", "Integers"]],
    ]),
  ).not.toBe(1);
});

test("rounding under an interval or integrality fact", () => {
  allGive(["Ceil", "x"], ["Inequality", 2, "Less", "x", "LessEqual", 3], 3);
  allGive(["Floor", ["Add", ["Multiply", 2, "a"], 1]], ["Element", "a", "Integers"], ["Add", ["Multiply", 2, "a"], 1]);
  allGive(["Mod", "a", 4], ["Element", ["Multiply", ["Add", "a", 3], ["Power", 4, -1]], "Integers"], 1);
  allGive(
    ["FractionalPart", "a"],
    ["And", ["Less", "a", 0], ["Equal", ["Mod", "a", 1], ["Rational", 1, 3]]],
    ["Rational", -2, 3],
  );
  allGive(
    ["FractionalPart", "a"],
    ["And", ["Greater", "a", 0], ["Equal", ["Mod", "a", 1], ["Rational", 1, 3]]],
    ["Rational", 1, 3],
  );
});

test("rounding stays when the facts do not pin the value", () => {
  staysWithout(["Ceil", "x"], ["Inequality", 2, "Less", "x", "LessEqual", 4]);
  staysWithout(["Floor", ["Add", ["Multiply", 2, "a"], 1]], ["Element", "a", "RealNumbers"]);
  // A quarter-integer fixes a only modulo 4; a half-integer only modulo 2.
  staysWithout(["Mod", "a", 4], ["Element", ["Multiply", ["Add", "a", 3], ["Power", 2, -1]], "Integers"]);
  // Without the sign, the fractional part could be 1/3 or -2/3.
  staysWithout(["FractionalPart", "a"], ["Equal", ["Mod", "a", 1], ["Rational", 1, 3]]);
});

test("power rules under the assumption that licenses them", () => {
  allGive(["Power", ["Power", "a", "b"], "c"], ["Less", -1, "b", 1], ["Power", "a", ["Multiply", "b", "c"]]);
  allGive(
    ["Multiply", ["Power", "a", "p"], ["Power", "b", "p"]],
    ["And", ["Greater", "a", 0], ["Greater", "b", 0]],
    ["Power", ["Multiply", "a", "b"], "p"],
  );
  allGive(["Ln", "x"], ["Less", "x", 0], ["Add", ["Ln", ["Negate", "x"]], ["Multiply", ["Complex", 0, 1], "Pi"]]);
});

test("power rules stay when the assumption is not enough", () => {
  staysWithout(["Power", ["Power", "a", "b"], "c"], ["Less", -1, "b", 2]);
  staysWithout(["Multiply", ["Power", "a", "p"], ["Power", "b", "p"]], ["Greater", "a", 0]);
  staysWithout(["Ln", "x"], ["LessEqual", "x", 0]);
});

test("Arctan of Tan on the principal interval", () => {
  const within = ["Less", ["Divide", ["Negate", "Pi"], 2], ["Re", "x"], ["Divide", "Pi", 2]];
  allGive(["Arctan", ["Tan", "x"]], within, "x");
  staysWithout(["Arctan", ["Tan", "x"]], ["Less", ["Divide", ["Negate", "Pi"], 2], ["Re", "x"], "Pi"]);
});

test("step functions with a sign fact", () => {
  allGive(["HeavisideTheta", "a", "a", "a", "a"], ["Greater", "a", 0], 1);
  allGive(["HeavisideTheta", "a", "a", "a", "a"], ["Less", "a", 0], 0);
  allGive(["HeavisideTheta", "b", "b", "a"], ["And", ["Less", "a", 0], ["Greater", "b", 0]], 0);
  allGive(["DiscreteDelta", "x", "x", "y"], ["And", ["Less", "x", 0], ["Greater", "y", 0]], 0);
  staysWithout(["HeavisideTheta", "b", "b", "a"], ["Greater", "b", 0]);
  staysWithout(["DiscreteDelta", "x", "y"], ["GreaterEqual", "x", 0]);
});

test("a relation the assumption decides", () => {
  allGive(["Less", -1, "x", 1], ["Less", ["Power", "x", 2], 1], "True");
  allGive(
    ["Equal", ["Add", ["Power", "a", 2], ["Negate", ["Power", "b", 2]], 1], 0],
    ["Equal", ["Add", "a", "b"], 0],
    "False",
  );
  staysWithout(["Less", -1, "x", 1], ["Less", ["Power", "x", 2], 4]);
  staysWithout(["Equal", ["Add", ["Power", "a", 2], ["Negate", ["Power", "b", 2]], 1], 0], ["Greater", "a", 0]);
});
