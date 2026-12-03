import { ComputeEngine } from "@cortex-js/compute-engine";
import { declareLibrary, type Patch } from "../patch.ts";
import { algebraicNumbersLibrary } from "../compute-engine/library/algebraic-numbers.ts";

// Wolfram's AlgebraicIntegerQ, which compute-engine doesn't have. Its other algebraic-number heads
// (PolynomialRoot, MinimalPolynomial, AlgebraicNumberNorm and AlgebraicNumberTrace, NumberFieldDiscriminant,
// NumberFieldIntegralBasis and NumberFieldSignature) are native since 0.200. The number-field kernel
// stays for @notatio/number-theory's orders, which read the field a number generates.
export const algebraicNumbers: Patch = {
  id: "algebraic-numbers",
  lands: "AlgebraicIntegerQ: whether a number is a root of a monic polynomial over the integers",
  files: [
    "src/compute-engine/numerics/number-field.ts",
    "src/compute-engine/numerics/polynomial-roots.ts",
    "src/compute-engine/library/algebraic-numbers.ts",
  ],
  library: algebraicNumbersLibrary,

  fixed: () => {
    const ce = new ComputeEngine();
    return ce.lookupDefinition("AlgebraicIntegerQ") !== undefined;
  },

  apply: (ce) => declareLibrary(ce, algebraicNumbersLibrary),
};

export { deadlineTick, readAlgebraic } from "../compute-engine/library/algebraic-numbers.ts";
export * as numberField from "../compute-engine/numerics/number-field.ts";
