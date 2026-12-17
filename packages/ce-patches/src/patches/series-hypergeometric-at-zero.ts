import { ComputeEngine } from "@cortex-js/compute-engine";
import type { Patch } from "../patch.ts";
import { seriesHypergeometricAtZero } from "../compute-engine/library/series-hypergeometric.ts";

// See series-hypergeometric.ts: native `Series` of a regularized hypergeometric head at 0 stays unevaluated.
// The plain heads (0F1, 1F1, 2F1, PFQ) expand natively since compute-engine 0.224 (#597 / #603).
export const seriesHypergeometricAtZeroPatch: Patch = {
  id: "series-hypergeometric-at-zero",
  lands: "Series(Hypergeometric1F1Regularized(a, b, x), x, 0, 3) is the defining sum, not an unevaluated call",
  files: ["src/compute-engine/library/series-hypergeometric.ts"],
  heads: ["Series"],

  fixed: () => {
    const ce = new ComputeEngine();
    const series = ce.box(["Series", ["Hypergeometric1F1Regularized", "a", "b", "x"], "x", 0, 2] as never).evaluate();
    return series.operator !== "Series" && !JSON.stringify(series.json).includes("Derivative");
  },

  apply: (ce) => seriesHypergeometricAtZero(ce),
};

export { seriesHypergeometricAtZero } from "../compute-engine/library/series-hypergeometric.ts";
