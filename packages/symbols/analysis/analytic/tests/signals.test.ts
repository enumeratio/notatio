import { ComputeEngine } from "@cortex-js/compute-engine";
import type { Expression } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// The Wolfram signal / piecewise-waveform family (signals.ts). Every case here is exact
// (rational in, rational out) -- unlike elementary.test.ts's Gudermannian/Hyperfactorial
// cases, there is no oracle drift to budget for, and each head's exact cases are pinned
// as examples on its own record. `Clip` is not tested here: it is answered by
// compute-engine's native `Clamp`, exercised in packages/symbols/combinatorics/combinatorics/collections/tests
// instead.

const ce = new ComputeEngine();
declareAnalytic(ce);

test("HeavisideTheta(0), HeavisidePi(±1/2) and DiracDelta(0) stay unevaluated", () => {
  expect(ce.box(["HeavisideTheta", 0]).evaluate().operator).toBe("HeavisideTheta");
  expect(ce.box(["HeavisidePi", ["Rational", 1, 2]]).evaluate().operator).toBe("HeavisidePi");
  expect(ce.box(["HeavisidePi", ["Rational", -1, 2]]).evaluate().operator).toBe("HeavisidePi");
  expect(ce.box(["DiracDelta", 0]).evaluate().operator).toBe("DiracDelta");
});

test("UnitStep(0) = 1, unlike HeavisideTheta(0)", () => {
  expect(ce.box(["UnitStep", 0]).evaluate().isSame(1)).toBe(true);
  expect(ce.box(["HeavisideTheta", 0]).evaluate().operator).toBe("HeavisideTheta");
});

test("symbolic arguments stay unevaluated", () => {
  const heads = [
    "UnitBox",
    "UnitTriangle",
    "HeavisideTheta",
    "HeavisideLambda",
    "HeavisidePi",
    "Ramp",
    "SawtoothWave",
    "TriangleWave",
    "SquareWave",
    "DiracDelta",
    "DiscreteDelta",
  ];
  for (const head of heads) {
    const r = ce.box([head, "z"] as never).evaluate();
    expect(r.operator, head).toBe(head);
  }
});

// --- Cross-checks -------------------------------------------------------------------------

test("cross-check: UnitBox(x) = HeavisidePi(x) away from the shared boundary", () => {
  for (const x of [0, ["Rational", 1, 3], -0.2, 2]) {
    const a = ce.box(["UnitBox", x] as never).evaluate();
    const b = ce.box(["HeavisidePi", x] as never).evaluate();
    expect(a.isSame(b), JSON.stringify(x)).toBe(true);
  }
});

test("cross-check: Ramp(x) = x * UnitStep(x)", () => {
  for (const x of [-3, 0, 4, ["Rational", 1, 2]]) {
    const ramp = ce.box(["Ramp", x] as never).evaluate();
    const viaStep = ce.box(["Multiply", x, ["UnitStep", x]] as never).evaluate();
    expect(ramp.isSame(viaStep), JSON.stringify(x)).toBe(true);
  }
});

test("cross-check: SawtoothWave, TriangleWave, SquareWave all have period 1", () => {
  for (const head of ["SawtoothWave", "TriangleWave", "SquareWave"]) {
    for (const x of [0, ["Rational", 1, 4], ["Rational", 3, 4], ["Rational", -3, 10]]) {
      const shifted = ce.function("Add", [ce.box(x as never), ce.number(7)]);
      const a = ce.box([head, x] as never).evaluate();
      const b = ce.function(head, [shifted]).evaluate();
      expect(a.isSame(b), `${head}(${JSON.stringify(x)})`).toBe(true);
    }
  }
});

test("cross-check: Rescale is its own inverse between {min,max} and {0,1}", () => {
  const lo = ce.number(2);
  const hi = ce.number(12);
  for (const x of [2, 5, 12, ["Rational", 15, 2]]) {
    const t = ce.box(["Rescale", x, ["List", lo, hi]] as never).evaluate();
    const back = ce.box(["Rescale", t.json, ["List", 0, 1], ["List", lo.json, hi.json]] as never).evaluate();
    const original = ce.box(x as never).evaluate();
    expect(back.isSame(original), JSON.stringify(x)).toBe(true);
  }
});

test("cross-check: Clip (compute-engine's Clamp) is idempotent", () => {
  const once = ce.box(["Clamp", 5, 0, 3] as never).evaluate();
  const twice = ce.box(["Clamp", once.json, 0, 3] as never).evaluate();
  expect(twice.isSame(once)).toBe(true);
});

test("DiscreteShift: the {n, 2} step form equals shifting twice by one step", () => {
  const twoStep = ce.box(["DiscreteShift", ["a", "n"], ["List", "n", 2]] as never).evaluate();
  const twice = ce.box(["DiscreteShift", ["DiscreteShift", ["a", "n"], "n"], "n"] as never).evaluate();
  expect(twoStep.isSame(twice)).toBe(true);
});

test("D(HeavisideTheta(x)) = DiracDelta(x)", () => {
  const d = ce.box(["D", ["HeavisideTheta", "x"], "x"] as never).evaluate();
  expect(d.json).toEqual(["DiracDelta", "x"]);
});

// Ramp and UnitBox's derivatives are Piecewise forms whose conditions only resolve once a
// concrete point is substituted in for x -- `D(...)` itself stays symbolic (matching Wolfram,
// which also leaves these as literal Piecewise for a generic x), so these are checked by
// substituting a value rather than comparing the symbolic form structurally.
test("D(Ramp(x)) is 0 below 0, 1 above 0, undefined at 0", () => {
  const d = ce.box(["D", ["Ramp", "x"], "x"] as never).evaluate() as Expression;
  expect(d.subs({ x: 3 }).evaluate().isSame(1)).toBe(true);
  expect(d.subs({ x: -3 }).evaluate().isSame(0)).toBe(true);
  expect(d.subs({ x: 0 }).evaluate().isNaN).toBe(true);
});

test("D(UnitBox(x)) is 0 away from the boundary, undefined exactly at x = ±1/2", () => {
  const d = ce.box(["D", ["UnitBox", "x"], "x"] as never).evaluate() as Expression;
  expect(d.subs({ x: 3 }).evaluate().isSame(0)).toBe(true);
  expect(d.subs({ x: ce.box(["Rational", 1, 2]) }).evaluate().isNaN).toBe(true);
  expect(d.subs({ x: ce.box(["Rational", -1, 2]) }).evaluate().isNaN).toBe(true);
});

test("HeavisideTheta is orderless and merges repeated arguments, on every route", () => {
  const want = ce.box(["HeavisideTheta", "a", "b"]);
  for (const form of [
    ["HeavisideTheta", "b", "b", "a"],
    ["HeavisideTheta", "b", "a"],
    ["HeavisideTheta", "a", "b", "a", "b"],
  ]) {
    const boxed = ce.box(form as never);
    expect(boxed.isSame(want), JSON.stringify(form)).toBe(true);
    expect(boxed.evaluate().isSame(want), JSON.stringify(form)).toBe(true);
  }
  // A merged call still evaluates: θ(2, 2, -1) = θ(-1, 2) = 0, θ(2, 2, 3) = θ(2, 3) = 1.
  expect(ce.box(["HeavisideTheta", 2, 2, -1]).evaluate().isSame(0)).toBe(true);
  expect(ce.box(["HeavisideTheta", 2, 2, 3]).evaluate().isSame(1)).toBe(true);
  expect(ce.box(["HeavisideTheta", 2, 2, 3]).N().isSame(1)).toBe(true);
});
