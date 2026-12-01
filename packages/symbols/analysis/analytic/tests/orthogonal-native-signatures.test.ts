import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";

// compute-engine types ChebyshevT, ChebyshevU, HermiteH and LaguerreL on a real degree since 0.205 (#669), and gives
// LaguerreL its third operand: our declarations do not widen their signatures, and this holds that they need not. A
// bare engine boxes each call as valid, and leaves a non-integer degree unevaluated.

const ce = bareEngine();

test.each([
  ["ChebyshevT", ["ChebyshevT", 2.5, "x"]],
  ["ChebyshevU", ["ChebyshevU", 2.5, "x"]],
  ["HermiteH", ["HermiteH", 2.5, "x"]],
  ["LaguerreL", ["LaguerreL", 2.5, "x"]],
  ["LaguerreL, three operands", ["LaguerreL", 2, "a", "x"]],
])("%s: a bare engine takes the call", (_name, call) => {
  expect(ce.box(call as never).isValid).toBe(true);
});

test("a non-integer degree stays unevaluated on a bare engine", () => {
  expect(ce.box(["HermiteH", 2.5, "x"]).evaluate().json).toEqual(["HermiteH", 2.5, "x"]);
  expect(ce.box(["LaguerreL", ["Rational", 5, 2], "x"]).evaluate().json).toEqual([
    "LaguerreL",
    ["Rational", 5, 2],
    "x",
  ]);
});
