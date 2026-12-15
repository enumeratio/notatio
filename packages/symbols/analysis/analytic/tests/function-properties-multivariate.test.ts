// unstable: a test constructs its own engine
import { ComputeEngine } from "@notatio/engine/unstable";
import type { Json } from "@notatio/engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// The function-property and optimization heads leave these calls unevaluated no longer: a polynomial in several
// symbols is defined everywhere, Tan's domain is the x with 1/2 + x/Pi not an integer, a quadratic over several
// variables has a constant Hessian, a sum of Ramps is piecewise linear, a polynomial constraint splits the line
// into intervals, and FunctionRange takes `{f, cons}`.

const ce = new ComputeEngine();
declareAnalytic(ce);

/** The routes that answer a call: `evaluate` and `N`. */
function routes(call: Json): Json[] {
  const boxed = ce.box(call);
  return [boxed.evaluate().json as Json, boxed.N().json as Json];
}

const x2 = ["Power", "x", 2] as Json;
const xy = ["List", "x", "y"] as Json;
const sumOfSquares = ["Add", x2, ["Power", "y", 2]] as Json;
const ramp = (arg: Json): Json => ["Ramp", arg];

const cases: readonly [string, Json, Json][] = [
  ["a polynomial in two symbols is defined everywhere", ["FunctionDomain", ["Multiply", "x", "y"], "x"], "True"],
  ["a polynomial in both named variables", ["FunctionDomain", ["Multiply", "x", "y"], xy], "True"],
  [
    "Tan excludes the odd multiples of pi/2",
    ["FunctionDomain", ["Tan", "x"], "x"],
    ["NotElement", ["Add", ["Divide", "x", "Pi"], ["Rational", 1, 2]], "Integers"],
  ],
  [
    "Tan(2x) excludes x = pi/4 + k pi/2",
    ["FunctionDomain", ["Tan", ["Multiply", 2, "x"]], "x"],
    ["NotElement", ["Add", ["Divide", ["Multiply", 2, "x"], "Pi"], ["Rational", 1, 2]], "Integers"],
  ],
  ["x^2 is convex over {x, y} (a singular Hessian)", ["FunctionConvexity", x2, xy], 1],
  ["x^2 + y^2 is convex", ["FunctionConvexity", sumOfSquares, xy], 1],
  ["-(x^2 + y^2) is concave", ["FunctionConvexity", ["Negate", sumOfSquares], xy], -1],
  ["x + y is both", ["FunctionConvexity", ["Add", "x", "y"], xy], 0],
  ["x y has an indefinite Hessian", ["FunctionConvexity", ["Multiply", "x", "y"], xy], "NaN"],
  ["x^2 + 2 x y + y^2 is a singular convex form", ["FunctionConvexity", ["Power", ["Add", "x", "y"], 2], xy], 1],
  ["Ramp(x) + 1 never decreases", ["FunctionMonotonicity", ["Add", ramp("x"), 1], "x"], 1],
  ["x + Ramp(x) never decreases", ["FunctionMonotonicity", ["Add", "x", ramp("x")], "x"], 1],
  ["-Ramp(x) never increases", ["FunctionMonotonicity", ["Negate", ramp("x")], "x"], -1],
  [
    "Ramp(x) - 2x has slopes -2 then -1",
    ["FunctionMonotonicity", ["Subtract", ramp("x"), ["Multiply", 2, "x"]], "x"],
    -1,
  ],
  [
    "Ramp(x) - Ramp(x - 1) has slopes 0, 1, 0",
    ["FunctionMonotonicity", ["Subtract", ramp("x"), ramp(["Subtract", "x", 1])], "x"],
    1,
  ],
  [
    "Ramp(x) + Ramp(-x) has slopes -1 then 1",
    ["FunctionMonotonicity", ["Add", ramp("x"), ramp(["Negate", "x"])], "x"],
    "NaN",
  ],
  ["Ramp(x) is convex", ["FunctionConvexity", ramp("x"), "x"], 1],
  ["Ramp(x) is defined everywhere", ["FunctionDomain", ramp("x"), "x"], "True"],
  ["x + Ramp(x) - 3 is convex", ["FunctionConvexity", ["Subtract", ["Add", "x", ramp("x")], 3], "x"], 1],
  ["Ramp(-x) is convex (its slope rises from -1 to 0)", ["FunctionConvexity", ramp(["Negate", "x"]), "x"], 1],
  ["-Ramp(x) is concave", ["FunctionConvexity", ["Negate", ramp("x")], "x"], -1],
  ["Ramp(x) - Ramp(x) has no kink", ["FunctionConvexity", ["Subtract", ramp("x"), ramp("x")], "x"], 0],
  [
    "Ramp(x) - Ramp(2x) has a net kink of -1",
    ["FunctionConvexity", ["Subtract", ramp("x"), ramp(["Multiply", 2, "x"])], "x"],
    -1,
  ],
  [
    "Ramp(x) - Ramp(x - 1) has kinks +1 then -1",
    ["FunctionConvexity", ["Subtract", ramp("x"), ramp(["Subtract", "x", 1])], "x"],
    "NaN",
  ],
  ["Ramp(x) + Ramp(-x) = |x| is convex", ["FunctionConvexity", ["Add", ramp("x"), ramp(["Negate", "x"])], "x"], 1],
  ["Ramp(x) - Ramp(-x) = x is linear", ["FunctionConvexity", ["Subtract", ramp("x"), ramp(["Negate", "x"])], "x"], 0],
  [
    "a Ramp of a foreign symbol declines",
    ["FunctionConvexity", ramp(["Add", "x", "y"]), "x"],
    ["FunctionConvexity", ramp(["Add", "x", "y"]), "x"],
  ],
  ["MinValue over x^3 >= 8", ["MinValue", ["List", x2, ["GreaterEqual", ["Power", "x", 3], 8]], "x"], 4],
  [
    "MinValue over two pieces, the left one wins",
    ["MinValue", ["List", ["Add", x2, 1], ["GreaterEqual", ["Subtract", x2, "x"], 2]], "x"],
    2,
  ],
  [
    "MinValue unbounded below on x^2 >= 4",
    ["MinValue", ["List", "x", ["GreaterEqual", x2, 4]], "x"],
    "NegativeInfinity",
  ],
  ["MaxValue over a strict quadratic bound", ["MaxValue", ["List", x2, ["LessEqual", x2, 9]], "x"], 9],
  [
    "Minimize names the winning piece",
    ["Minimize", ["List", ["Add", x2, "x"], ["GreaterEqual", x2, 4]], "x"],
    ["List", 2, ["List", ["Rule", "x", -2]]],
  ],
  [
    "Minimize declines a point tied between two pieces",
    ["Minimize", ["List", x2, ["GreaterEqual", x2, 4]], "x"],
    ["Minimize", ["List", x2, ["GreaterEqual", x2, 4]], "x"],
  ],
  ["x^2 over x > 1", ["FunctionRange", ["List", x2, ["Greater", "x", 1]], "x", "y"], ["Less", 1, "y"]],
  [
    "x^2 over [-1, 2]",
    ["FunctionRange", ["List", x2, ["And", ["GreaterEqual", "x", -1], ["LessEqual", "x", 2]]], "x", "y"],
    ["LessEqual", 0, "y", 4],
  ],
  [
    "1/x over x >= 1 stops at 1 and never reaches 0",
    ["FunctionRange", ["List", ["Divide", 1, "x"], ["GreaterEqual", "x", 1]], "x", "y"],
    ["And", ["Less", 0, "y"], ["LessEqual", "y", 1]],
  ],
  [
    "a range over two pieces is declined",
    ["FunctionRange", ["List", x2, ["GreaterEqual", x2, 4]], "x", "y"],
    ["FunctionRange", ["List", x2, ["GreaterEqual", x2, 4]], "x", "y"],
  ],
  ["NMinimize without an interval", ["NMinimize", x2, "x"], ["List", 0, ["List", ["Rule", "x", 0]]]],
  ["NMaximize without an interval", ["NMaximize", ["Negate", x2], "x"], ["List", 0, ["List", ["Rule", "x", 0]]]],
  [
    "NMinimize over a polynomial constraint",
    ["NMinimize", ["List", ["Add", x2, ["Multiply", -4, "x"], 3], ["GreaterEqual", x2, 9]], "x"],
    ["List", 0, ["List", ["Rule", "x", 3]]],
  ],
  [
    "NMinimize of an unbounded objective is infinite at an Indeterminate point",
    ["NMinimize", "x", "x"],
    ["List", "NegativeInfinity", ["List", ["Rule", "x", "NaN"]]],
  ],
];

test.each(cases)("%s", (_name, call, expected) => {
  for (const got of routes(call)) expect(got).toEqual(expected);
});
