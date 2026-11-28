import { compile } from "@cortex-js/compute-engine/compile";
import type { Patch } from "../patch.ts";
import { compileMatrixRankToJavaScript } from "../compute-engine/library/linear-algebra.ts";

// `MatrixRank` evaluates (exactly for integers and rationals, with a tolerance for floats) but the
// compiler has no lowering for it, so an expression holding one cannot be compiled. The handler answers with an
// expression, as compute-engine's own do: fraction-free elimination over a matrix of integers read by row and
// column (see compilation/matrix-rank.ts). A rational or float matrix stays with the evaluator, and an entry past
// 2^26 stops the compiled code with a RangeError, which a caller reads as a decline.
export const matrixRankCompiles: Patch = {
  id: "matrix-rank-compiles",
  lands: "MatrixRank compiles for a matrix of integers, by fraction-free elimination",
  files: ["src/compute-engine/compilation/matrix-rank.ts", "src/compute-engine/numerics/matrix-rank.ts"],
  heads: ["MatrixRank"],

  fixed: (ce) => {
    try {
      return compile(ce.box(["MatrixRank", "m"] as never), { fallback: false }).success === true;
    } catch {
      return false;
    }
  },

  apply: (ce) => compileMatrixRankToJavaScript(ce),
};

export { compileMatrixRank } from "../compute-engine/compilation/matrix-rank.ts";
export { matrixRank } from "../compute-engine/numerics/matrix-rank.ts";
