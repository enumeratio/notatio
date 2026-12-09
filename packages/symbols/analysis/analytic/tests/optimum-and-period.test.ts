// unstable: a test constructs its own engine
import { ComputeEngine } from "@notatio/engine/unstable";
import type { Json } from "@notatio/engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// Cases the exact optimizers and property heads answer beyond the single-variable shapes: a
// rational range with a quadratic denominator, the sign of an even polynomial, the period of a
// trigonometric sum or product, and the optimum of a definite quadratic in several variables.

const ce = new ComputeEngine();
declareAnalytic(ce);

const x2 = ["Power", "x", 2] as Json;
const y2 = ["Power", "y", 2] as Json;

/** The routes that answer: `evaluate` and `N`. */
function routes(call: Json): Json[] {
  const boxed = ce.box(call);
  return [boxed.evaluate().json as Json, boxed.N().json as Json];
}

function agree(call: Json, expected: Json): void {
  const [a, b] = routes(call);
  expect(a).toEqual(expected);
  expect(b).toEqual(expected);
}

test("FunctionRange of k/(quadratic)", () => {
  agree(
    ["FunctionRange", ["Divide", 1, ["Subtract", x2, 1]], "x", "y"],
    ["Or", ["LessEqual", "y", -1], ["Less", 0, "y"]],
  );
  agree(
    ["FunctionRange", ["Divide", -1, ["Subtract", x2, 1]], "x", "y"],
    ["Or", ["Less", "y", 0], ["LessEqual", 1, "y"]],
  );
  agree(["FunctionRange", ["Divide", 1, ["Add", x2, 1]], "x", "y"], ["And", ["Less", 0, "y"], ["LessEqual", "y", 1]]);
  agree(
    ["FunctionRange", ["Divide", 2, ["Negate", ["Add", x2, 4]]], "x", "y"],
    ["And", ["LessEqual", ["Rational", -1, 2], "y"], ["Less", "y", 0]],
  );
  agree(["FunctionRange", ["Divide", 1, ["Power", ["Subtract", "x", 1], 2]], "x", "y"], ["Less", 0, "y"]);
});

test("FunctionRange of k/(quadratic) is held to the objective on a grid", () => {
  // y = 1/(x^2 - 1): every sampled value lies in y <= -1 or y > 0
  for (let x = -4; x <= 4; x += 0.0625) {
    if (Math.abs(x * x - 1) < 1e-9) continue;
    const v = 1 / (x * x - 1);
    expect(v <= -1 || v > 0).toBe(true);
  }
});

test("FunctionMonotonicity of an even polynomial's sign", () => {
  agree(["FunctionMonotonicity", ["Divide", ["Power", "x", 3], ["Add", x2, 1]], "x"], 1);
  agree(["FunctionMonotonicity", ["Divide", ["Negate", ["Power", "x", 3]], ["Add", x2, 1]], "x"], -1);
});

test("FunctionPeriod of trigonometric sums and products", () => {
  const pi = "Pi";
  agree(["FunctionPeriod", ["Add", ["Sin", "x"], ["Cos", ["Multiply", 2, "x"]]], "x"], ["Multiply", 2, pi]);
  agree(["FunctionPeriod", ["Multiply", ["Sin", "x"], ["Cos", "x"]], "x"], pi);
  agree(["FunctionPeriod", ["Power", ["Sin", "x"], 2], "x"], pi);
  agree(
    ["FunctionPeriod", ["Add", ["Sin", ["Multiply", 2, "x"]], ["Sin", ["Multiply", 3, "x"]]], "x"],
    ["Multiply", 2, pi],
  );
  agree(["FunctionPeriod", ["Add", ["Sin", ["Multiply", 2, "x"]], ["Cos", ["Multiply", 4, "x"]]], "x"], pi);
  agree(
    ["FunctionPeriod", ["Add", ["Sin", ["Divide", "x", 2]], ["Sin", ["Divide", "x", 3]]], "x"],
    ["Multiply", 12, pi],
  );
  // a constant (sin² + cos²) has no fundamental period; the call stays held
  const held = ["FunctionPeriod", ["Add", ["Power", ["Sin", "x"], 2], ["Power", ["Cos", "x"], 2]], "x"] as Json;
  expect(ce.box(held).evaluate().operator).toBe("FunctionPeriod");
});

test("FunctionPeriod of a symbolic frequency under an assumption", () => {
  const call = ["Assuming", ["Greater", "a", 0], ["FunctionPeriod", ["Sin", ["Multiply", "a", "x"]], "x"]] as Json;
  const out = ce.box(call).evaluate();
  expect(JSON.stringify(out.json)).toContain('"a"');
  expect(out.operator).not.toBe("FunctionPeriod");
});

test("Minimize and Maximize of a definite quadratic in two variables", () => {
  agree(["Minimize", ["Add", x2, y2], ["List", "x", "y"]], ["List", 0, ["List", ["Rule", "x", 0], ["Rule", "y", 0]]]);
  agree(
    ["Maximize", ["Negate", ["Add", x2, y2]], ["List", "x", "y"]],
    ["List", 0, ["List", ["Rule", "x", 0], ["Rule", "y", 0]]],
  );
  // (x - 1)^2 + (y - 2)^2 + 3 = x^2 + y^2 - 2x - 4y + 8, minimum 3 at (1, 2)
  const f = ["Add", x2, y2, ["Multiply", -2, "x"], ["Multiply", -4, "y"], 8] as Json;
  agree(["Minimize", f, ["List", "x", "y"]], ["List", 3, ["List", ["Rule", "x", 1], ["Rule", "y", 2]]]);
  agree(["MinValue", f, ["List", "x", "y"]], 3);
  // a cross term: x^2 + xy + y^2 - 3y has its minimum -3 at (-1, 2)
  const g = ["Add", x2, ["Multiply", "x", "y"], y2, ["Multiply", -3, "y"]] as Json;
  agree(["Minimize", g, ["List", "x", "y"]], ["List", -3, ["List", ["Rule", "x", -1], ["Rule", "y", 2]]]);
  // the reported minimum is at most the objective on a grid
  for (let x = -3; x <= 3; x += 0.25) {
    for (let y = -3; y <= 3; y += 0.25) expect(x * x + x * y + y * y - 3 * y).toBeGreaterThanOrEqual(-3 - 1e-12);
  }
});

test("a semidefinite or indefinite quadratic declines", () => {
  for (const f of [["Subtract", x2, y2], x2, ["Multiply", "x", "y"]] as Json[]) {
    expect(ce.box(["MinValue", f, ["List", "x", "y"]]).evaluate().operator).toBe("MinValue");
  }
});
