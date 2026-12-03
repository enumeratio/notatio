import type { ComputeEngine } from "@cortex-js/compute-engine";
import { declareCompile } from "@notatio/engine";
import { compileMatrixRank } from "../compilation/matrix-rank.ts";

/** Give `MatrixRank` a lowering (compute-engine's has none): a handler that answers with the expression
 *  the compiler lowers in place of the call, see `compilation/matrix-rank.ts`. */
export function compileMatrixRankToJavaScript(ce: ComputeEngine): void {
  if (ce.lookupDefinition("MatrixRank") === undefined) return;
  declareCompile(ce, "MatrixRank", compileMatrixRank);
}
