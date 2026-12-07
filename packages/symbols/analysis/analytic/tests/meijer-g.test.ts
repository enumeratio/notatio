import { ComputeEngine } from "@cortex-js/compute-engine";
import { expect, test } from "vite-plus/test";
import { declareAnalytic } from "../src/declare.ts";

// MeijerG (numeric, via the DLMF 16.17.2 reduction to pFq series) and MeijerGReduce
// (elementary/special functions rewritten into MeijerG form) — see meijer-g.ts and
// meijer-g-reduce.ts. Oracle coverage (mpmath, ~30 parameter sets spanning several m/p/q
// shapes, near-cancellation, |z| near 1 at p = q, and larger z, checked to a few ulps —
// the arithmetic itself runs in BigDecimal (meijer-g-big.ts), so a double's ~1e-16 is the
// expected floor, not a compromise) now lives as `known` values on the reference examples
// (packages/reference/tests/known.test.ts), not here.

const ce = new ComputeEngine();
declareAnalytic(ce);

const g = (upper: [number[], number[]], lower: [number[], number[]], z: number) =>
  ce
    .box([
      "MeijerG",
      ["List", ["List", ...upper[0]], ["List", ...upper[1]]],
      ["List", ["List", ...lower[0]], ["List", ...lower[1]]],
      z,
    ] as never)
    .N().re;

test("MeijerG: the plain-exponential case G^{1,0}_{0,1}(z | ; 0) = e^{-z}", () => {
  const got = g([[], []], [[0], []], 0.6);
  expect(got).toBeCloseTo(Math.exp(-0.6), 12);
});

test("MeijerG: two b-terms summed (m=2)", () => {
  // wolframscript: N[MeijerG[{{},{}},{{0,1/2},{}},1.3]] = 0.18123044018823328
  const got = g([[], []], [[0, 0.5], []], 1.3);
  expect(got).toBeCloseTo(0.18123044018823328, 8);
});

test("MeijerG: both an a- and a b-parameter (m=1,n=1,p=1,q=1)", () => {
  // wolframscript: N[MeijerG[{{0.7},{}},{{0.3},{}},0.4]] = 0.9244681281245816
  const got = g([[0.7], []], [[0.3], []], 0.4);
  expect(got).toBeCloseTo(0.9244681281245816, 8);
});

test("MeijerG: a case with two upper and two lower parameters (m=1,n=1,p=1,q=2)", () => {
  // wolframscript: N[MeijerG[{{0.5},{}},{{0.2,0.9},{}},0.6]] = 0.7605889011282422
  const got = g([[0.5], []], [[0.2, 0.9], []], 0.6);
  expect(got).toBeCloseTo(0.7605889011282422, 8);
});

test("MeijerG declines: p > q, a contour pinch, symbolic operands", () => {
  const pGtQ = ce.box(["MeijerG", ["List", ["List", 1, 2], ["List"]], ["List", ["List", 0], ["List"]], 0.5]).N();
  expect(pGtQ.operator).toBe("MeijerG");
  // a_1 − b_1 = 1 with the upper parameter in the first block: the poles of Γ(b − s) and Γ(1 − a + s) meet.
  const pinch = ce.box(["MeijerG", ["List", ["List", 1.3], ["List"]], ["List", ["List", 0.3, 1.3], ["List"]], 0.1]).N();
  expect(pinch.operator).toBe("MeijerG");
  const symbolic = ce.box(["MeijerG", ["List", ["List"], ["List"]], ["List", ["List", 0], ["List"]], "z"]).evaluate();
  expect(symbolic.operator).toBe("MeijerG");
});

// Lower parameters that differ by an integer: the log case of DLMF 16.17.2, by the parameter limit in
// meijer-g-big.ts. mpmath 1.3 `meijerg` values (parameters read in decimal, as typed).
test.each([
  ["a repeated b, 2 K_0(2 sqrt z)", [[], []], [[0, 0], []], 0.5, 0.4782844214521623],
  ["b = 0, 1: 2 K_1(2 sqrt z)", [[], []], [[0, 1], []], 2.5, 0.1046412176389675],
  ["b = 0, 1, 2", [[], []], [[0, 1, 2], []], 1.3, 0.3320148874877516],
  ["b = 1/2, 3/2 with an upper parameter", [[], [2]], [[0.5, 1.5], []], 3, 0.04159115987539698],
  ["b = 0.3, 2.3 (2.3 − 0.3 is not a double integer)", [[0.7], []], [[0.3, 2.3], []], 0.4, 0.9602456315784822],
  ["a colliding non-summed b_j", [[], []], [[0.5], [1.5]], 2, -0.8003882706532474],
  [
    "a cluster of two and a third b, with upper parameters (p = q - 1)",
    [[-0.4], [0.25]],
    [[1.2, 2.2, 1.7], []],
    0.5,
    -0.06183676034234141,
  ],
  ["the same at a larger z", [[-0.4], [0.25]], [[1.2, 2.2, 1.7], []], 3, 0.09733978331315594],
] as const)("MeijerG log case: %s", (_name, upper, lower, z, expected) => {
  expect(Math.abs(g(upper as never, lower as never, z) / expected - 1)).toBeLessThan(3e-15);
});

test("MeijerG log case with a complex z", () => {
  const r = ce
    .box([
      "MeijerG",
      ["List", ["List", 0.3], ["List"]],
      ["List", ["List", 0.2, 1.2], ["List"]],
      ["Complex", 0.5, 0.5],
    ] as never)
    .N();
  expect(r.re).toBeCloseTo(0.5199956214403243, 13);
  expect(r.im).toBeCloseTo(-0.07326091763944707, 13);
});

const reduceOf = (mj: unknown) => ce.box(mj as never).evaluate().json;

test("MeijerGReduce: exp, sin, log(1+x), BesselJ — each round-trips through MeijerG", () => {
  expect(reduceOf(["MeijerGReduce", ["Power", "ExponentialE", "x"], "x"])).toEqual([
    "MeijerG",
    ["List", ["List"], ["List"]],
    ["List", ["List", 0], ["List"]],
    ["Negate", "x"],
  ]);
  expect(reduceOf(["MeijerGReduce", ["Ln", ["Add", 1, "x"]], "x"])).toEqual([
    "MeijerG",
    ["List", ["List", 1, 1], ["List"]],
    ["List", ["List", 1], ["List", 0]],
    "x",
  ]);

  // numeric round trip for sin(0.6) via its MeijerGReduce form (substituted after reducing,
  // since MeijerGReduce itself requires the expr to depend on the named variable)
  const sinExpr = ce.box(["MeijerGReduce", ["Sin", "x"], "x"] as never).evaluate();
  const numeric = sinExpr.subs({ x: 0.6 }).N().re;
  expect(numeric).toBeCloseTo(Math.sin(0.6), 10);
});

test("MeijerGReduce declines a bare log(x) and an expr independent of the named variable", () => {
  const bareLog = ce.box(["MeijerGReduce", ["Ln", "x"], "x"]).evaluate();
  expect(bareLog.operator).toBe("MeijerGReduce");
  const independent = ce.box(["MeijerGReduce", ["Sin", "y"], "x"]).evaluate();
  expect(independent.operator).toBe("MeijerGReduce");
});

test("MeijerG: p = q past |z| = 1 by inversion G(z | a; b) = G(1/z | 1-b; 1-a) (DLMF 16.17)", () => {
  const r = ce
    .box(["MeijerG", ["List", ["List", -0.829], ["List"]], ["List", ["List", -0.9], ["List"]], -2.075] as never)
    .N();
  // wolframscript: 0.4357454995009607 + 0.2595503380493144 I
  expect(r.re).toBeCloseTo(0.4357454995009607, 12);
  expect(r.im).toBeCloseTo(0.2595503380493144, 12);
  // Closed form G^{1,1}_{1,1}(z | a; b) = Γ(1+b−a) z^b (1+z)^(a−b−1) at a positive z.
  const z = 3.3;
  const want = Math.pow(z, 0.3) * Math.pow(1 + z, 0.7 - 0.3 - 1); // times Γ(0.6)
  const gamma06 = 1.489192248812817;
  expect(g([[0.7], []], [[0.3], []], z)).toBeCloseTo(want * gamma06, 12);
});
