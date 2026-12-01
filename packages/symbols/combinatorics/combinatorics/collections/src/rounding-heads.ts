import { type Engine, widenSignatureKeepingNative, wrapOperator } from "@notatio/engine";

// #113 rounding and clamping widenings: Clamp with Clip's replacement values.
// Kept apart from list-heads.ts, which packages/symbols/combinatorics/collections' other #113 lane (list items)
// is editing at the same time.

/** Declare the clamping widening on `ce`. */
export function declareRoundingHeads(ce: Engine): void {
  // Chop(x, tolerance) is compute-engine's own since 0.204 (a float operand gives a float zero), and its evaluator is kept. Native
  // types the operand as a number, which makes `Chop(Dot(u, Transpose(u)))` an error before the matrix is known: the signature
  // admits any operand and hands a number to native's handler.
  widenSignatureKeepingNative(ce, "Chop", "(any, number?) -> any");

  // Clamp(x, lower, upper, vLower, vUpper): Wolfram's Clip[x, {lower, upper}, {vLower,
  // vUpper}] -- replacement values outside the range, rather than the nearer bound.
  widenSignatureKeepingNative(ce, "Clamp", "(any, any?, any?, any?, any?) -> any");
  // compile builtin up to 3 operands: the replacement values are operands past the native call
  wrapOperator(
    ce,
    ["Clamp", 5, 0, 3, -1, 10],
    () => true,
    () => (ops) => {
      const [x, lower, upper, vLower, vUpper] = ops;
      if (x.isLess(lower) === true) return vLower;
      if (x.isGreater(upper) === true) return vUpper;
      return x;
    },
    { arity: 5, compile: { upTo: 3 } },
  );
}
