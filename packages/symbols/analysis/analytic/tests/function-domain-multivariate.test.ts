// unstable: a test constructs its own engine
import { ComputeEngine } from "@notatio/engine/unstable";
import type { Json } from "@notatio/engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// FunctionDomain over several variables is the conjunction of what each division, root and Ln in the expression
// needs, on its argument as written, in Wolfram's shape (`!= 0` per factor, `>= 0`, `> 0`).

const ce = new ComputeEngine();
declareAnalytic(ce);

const xy = ["List", "x", "y"] as Json;
const domain = (f: Json, vars: Json = xy): Json => ["FunctionDomain", f, vars];
const nonzero = (g: Json): Json => ["NotEqual", g, 0];
const x_y = ["Multiply", "x", "y"] as Json;
const xPlusY = ["Add", "x", "y"] as Json;

const cases: readonly [string, Json, Json][] = [
  ["1/(x y) needs each factor nonzero", domain(["Divide", 1, x_y]), ["And", nonzero("x"), nonzero("y")]],
  [
    "1/(x^2 y) needs x and y nonzero",
    domain(["Divide", 1, ["Multiply", ["Power", "x", 2], "y"]]),
    ["And", nonzero("x"), nonzero("y")],
  ],
  ["1/(x + y) needs x + y nonzero", domain(["Divide", 1, xPlusY]), nonzero(xPlusY)],
  [
    "Sqrt(x - y) needs x - y >= 0",
    domain(["Sqrt", ["Subtract", "x", "y"]]),
    ["LessEqual", 0, ["Add", "x", ["Negate", "y"]]],
  ],
  ["Ln(x + y) needs x + y > 0", domain(["Ln", xPlusY]), ["Less", 0, xPlusY]],
  ["Sqrt(x)/y is a conjunction", domain(["Divide", ["Sqrt", "x"], "y"]), ["And", ["LessEqual", 0, "x"], nonzero("y")]],
  ["(x + y)^(-1/2) needs x + y > 0", domain(["Power", xPlusY, ["Rational", -1, 2]]), ["Less", 0, xPlusY]],
  ["(x + y)^(-2) needs x + y nonzero", domain(["Power", xPlusY, -2]), nonzero(xPlusY)],
  [
    "the same requirement twice is stated once",
    domain(["Add", ["Divide", 1, x_y], ["Divide", "x", x_y]]),
    ["And", nonzero("x"), nonzero("y")],
  ],
  ["Exp and a polynomial add nothing", domain(["Multiply", ["Exp", xPlusY], "x"]), "True"],
  ["a nonzero constant denominator adds nothing", domain(["Divide", xPlusY, 2]), "True"],
  // A parameter is generic: the condition is the argument as written, and a factor without a variable drops out.
  [
    "a parameter under a root is kept",
    domain(["Sqrt", ["Subtract", ["Multiply", "a", "x"], "y"]]),
    ["LessEqual", 0, ["Subtract", ["Multiply", "a", "x"], "y"]],
  ],
  [
    "a parameter in a denominator is kept",
    domain(["Divide", 1, ["Subtract", ["Multiply", "a", "x"], "y"]]),
    nonzero(["Subtract", ["Multiply", "a", "x"], "y"]),
  ],
  ["a parameter factor is dropped", domain(["Divide", 1, ["Multiply", "a", "x"]]), nonzero("x")],
  ["a parameter in a log is kept", domain(["Ln", ["Add", "a", "x"]]), ["Less", 0, ["Add", "a", "x"]]],
  [
    "a shared factor is stated once",
    domain(["Divide", 1, ["Multiply", "x", xPlusY]]),
    ["And", nonzero("x"), nonzero(xPlusY)],
  ],
  // An argument with a parameter and no variable declines.
  ["a parameter-only radicand declines", domain(["Sqrt", "a"]), domain(["Sqrt", "a"])],
  // A constant radicand that is violated declines rather than answer False.
  ["a negative constant radicand declines", domain(["Sqrt", -1]), domain(["Sqrt", -1])],
  ["a head not read here declines", domain(["Gamma", xPlusY]), domain(["Gamma", xPlusY])],
  // The single-variable path is unchanged.
  ["one variable keeps its solved form", domain(["Divide", 1, "x"], "x"), ["Or", ["Less", "x", 0], ["Less", 0, "x"]]],
];

test.each(cases)("%s", (_name, call, expected) => {
  const boxed = ce.box(call);
  // evaluate() and N() agree.
  for (const got of [boxed.evaluate().json as Json, boxed.N().json as Json]) {
    expect(got).toEqual(ce.box(expected).json);
  }
});
