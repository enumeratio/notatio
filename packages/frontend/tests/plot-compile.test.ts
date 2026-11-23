// A plot's expression compiled to source a page runs with no engine: the code reads its
// variables and wildcards from the scope `_`, and compute-engine's helpers from `_SYS`.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { createJavaScriptRuntime } from "@cortex-js/compute-engine/runtime";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "@notatio/analytic";
import { compilePlot } from "../src/plot-compile.ts";

const ce = new ComputeEngine();
const SYS = createJavaScriptRuntime();
const run = (code: string | undefined, scope: Record<string, unknown>): unknown =>
  // oxlint-disable-next-line no-implied-eval -- the compiled code under test
  new Function("_SYS", "_", `return (${code});`)(SYS, scope);

test("a curve compiles to code over its variable, and a wildcard is read from the scope", () => {
  const plot = compilePlot(ce, ["Add", ["Power", "x", 3], ["Multiply", "_a", ["Sin", "x"]]], { target: "javascript" });
  expect(plot.unknowns).toEqual(["_a", "x"]);
  expect(plot.list).toBe(false);
  const [item] = plot.items;
  expect(run(item!.code, { x: 2, _a: 0 })).toBe(8);
  expect(run(item!.code, { x: Math.PI / 2, _a: 3 })).toBeCloseTo(Math.PI ** 3 / 8 + 3);
});

test("each element of a list compiles on its own, and a pair of numbers is a point", () => {
  const curves = compilePlot(ce, ["List", ["Sin", "x"], ["Cos", "x"]], { target: "javascript", each: true });
  expect(curves.list).toBe(true);
  expect(curves.items.map((i) => run(i.code, { x: 0 }))).toEqual([0, 1]);
  const data = compilePlot(ce, ["List", ["List", 1, 2], ["List", 3, ["Sqrt", 4]]], {
    target: "javascript",
    each: true,
  });
  expect(data.items.map((i) => i.point)).toEqual([
    [1, 2],
    [3, 2],
  ]);
});

test("a surface compiles to a GLSL plotFn over its two variables, its wildcards compiled in", () => {
  const plot = compilePlot(ce, ["Multiply", "_k", "x", "y"], { target: "glsl", vars: ["x", "y"], bindings: { _k: 2 } });
  expect(plot.unknowns).toEqual(["x", "y"]);
  expect(plot.items[0]!.code).toMatch(/float plotFn\(float x, float y\) \{ return .*2.*; \}/);
});

test("a plot of Sin(x) compiles to Math.sin on an engine with analytic declared", () => {
  const withAnalytic = new ComputeEngine();
  declareAnalytic(withAnalytic);
  const plot = compilePlot(withAnalytic, ["Sin", "x"], { target: "javascript" });
  expect(plot.items[0]?.code).toContain("Math.sin(_.x)");
});

test("a GLSL plotFn defines every _gpu_ helper it calls", () => {
  // Γ has no GLSL builtin: the target's own helper, from its preamble.
  const plot = compilePlot(ce, ["Multiply", ["Gamma", "x"], ["Gamma", "y"]], { target: "glsl", vars: ["x", "y"] });
  const code = plot.items[0]!.code!;
  const called = new Set(code.match(/_gpu_\w+(?=\()/g));
  expect(called.size).toBeGreaterThan(0);
  for (const name of called) expect(code).toMatch(new RegExp(`\\w+ ${name}\\(`));
});

test("a surface compiles to GLSL after it compiled to JavaScript, its variables real", () => {
  const engine = new ComputeEngine();
  declareAnalytic(engine);
  const surface = ["Multiply", ["Gamma", "x"], ["Gamma", "y"]];
  // A page compiles an expression for the CPU, and again for the GPU, on one engine.
  compilePlot(engine, surface, { target: "glsl", vars: ["x", "y"], each: true });
  compilePlot(engine, surface, { target: "javascript", each: true });
  const plot = compilePlot(engine, surface, { target: "glsl", vars: ["x", "y"], each: true });
  expect(plot.items[0]!.code).toMatch(/float plotFn\(float x, float y\)/);
});

// compute-engine lowers AGM to JavaScript only: a surface of it has no shader, and the plot takes its CPU path.
test("a head with no shader lowering has no plotFn, though it compiles to JavaScript", () => {
  const engine = new ComputeEngine();
  declareAnalytic(engine);
  const agm = ["AGM", "x", "y"];
  expect(compilePlot(engine, agm, { target: "glsl", vars: ["x", "y"], each: true }).items[0]!.code).toBeUndefined();
  expect(compilePlot(engine, agm, { target: "javascript", each: true }).items[0]!.code).toBeDefined();
});

test("HurwitzZeta has a shader lowering", () => {
  const engine = new ComputeEngine();
  declareAnalytic(engine);
  const plot = compilePlot(engine, ["HurwitzZeta", "x", "y"], { target: "glsl", vars: ["x", "y"], each: true });
  expect(plot.items[0]!.code).toMatch(/float plotFn\(float x, float y\)/);
});

test("a plot's code reads its variables as reals, whatever type the engine inferred for them before", () => {
  const engine = new ComputeEngine();
  declareAnalytic(engine);
  // An earlier use left the names complex, as a kernel's session does.
  engine.declare("x", "complex");
  engine.declare("y", "complex");
  const [item] = compilePlot(engine, ["HurwitzZeta", "x", "y"], { target: "javascript", each: true }).items;
  // ζ(2, 3) = π²/6 − 1 − 1/4, from numbers in the scope.
  expect(run(item!.code, { x: 2, y: 3 })).toBeCloseTo(Math.PI ** 2 / 6 - 1.25, 12);
});

test("a form outside the GLSL fragment has no plotFn, so the plot takes its CPU path", () => {
  const random = compilePlot(ce, ["Add", "x", ["Random"]], { target: "glsl", vars: ["x", "y"] });
  expect(random.items[0]!.code).toBeUndefined();
});

test("a loop has no plotFn: the shader's 10,000-pass cap would give NaN where the CPU sums on", () => {
  const sum = compilePlot(ce, ["Sum", ["Multiply", "k", "x"], ["Triple", "k", 1, 20000]], {
    target: "glsl",
    vars: ["x", "y"],
  });
  expect(sum.items[0]!.code).toBeUndefined();
});

test("fields compile to one GLSL unit: a function each, a shared helper once, wildcards as arguments", () => {
  const margins = ["List", ["Subtract", ["Sinc", "x"], "y"], ["Subtract", ["Multiply", "_a", ["Sinc", "y"]], "x"]];
  const plot = compilePlot(ce, margins, {
    target: "glsl",
    vars: ["x", "y"],
    each: true,
    fields: true,
    params: ["_a"],
  });
  const unit = plot.unit!;
  expect(unit).toContain("float field0(float x, float y, float _a) {");
  expect(unit).toContain("float field1(float x, float y, float _a) {");
});

test("fields that call one helper define it once, before the functions that call it", () => {
  const margins = ["List", ["Gamma", "x"], ["Multiply", "_a", ["Gamma", "y"]]];
  const unit = compilePlot(ce, margins, {
    target: "glsl",
    vars: ["x", "y"],
    each: true,
    fields: true,
    params: ["_a"],
  }).unit!;
  // Both margins call the target's gamma helper; two definitions of it would not compile.
  expect(unit.split("float _gpu_ir_gamma(float z) {")).toHaveLength(2);
  expect(unit.indexOf("float _gpu_ir_gamma(")).toBeLessThan(unit.indexOf("float field0("));
});

test("fields with one that has no shader have no unit", () => {
  const plot = compilePlot(ce, ["List", "x", ["Add", "x", ["Random"]]], {
    target: "glsl",
    vars: ["x", "y"],
    each: true,
    fields: true,
  });
  expect(plot.unit).toBeUndefined();
});

// compute-engine 0.187.1's compiled code loses the parentheses of `2·Abs(Block(x²+1))` on both targets
// (`ce0187Decline`): the plot has no code, and the page samples the expression itself.
test("an expression with the shape of a wrong compiled answer has no code, on JavaScript and GLSL", () => {
  const shape = ["Multiply", 2, ["Abs", ["Block", ["Add", ["Square", "x"], 1]]]];
  expect(compilePlot(ce, shape, { target: "javascript" }).items[0]!.code).toBeUndefined();
  expect(compilePlot(ce, shape, { target: "glsl", vars: ["x", "y"] }).items[0]!.code).toBeUndefined();
  const sound = compilePlot(ce, ["Multiply", 2, ["Add", ["Square", "x"], 1]], { target: "glsl", vars: ["x", "y"] });
  expect(sound.items[0]!.code).toContain("plotFn");
});
