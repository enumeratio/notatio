import type { Patch } from "../patch.ts";
import { declareBooleIntegrals } from "../compute-engine/library/boole-integrate.ts";

// `Integrate` of `Boole(condition)` (times a polynomial) over a box: compute-engine leaves it
// unevaluated on evaluate, and `.N()` quadratures the jump. The region is reduced to iterated bounds by a
// cylindrical decomposition (polynomial inequalities of degree at most 2 in the inner variable,
// joined by And, Or, Not) and integrated exactly; anything outside that class stays as
// compute-engine answers it.
export const booleRegionIntegrate: Patch = {
  id: "boole-region-integrate",
  lands: "Integrate reduces Boole(condition) over a box to iterated bounds and integrates exactly",
  files: [
    "src/compute-engine/library/region-algebra.ts",
    "src/compute-engine/library/boole-region.ts",
    "src/compute-engine/library/boole-integrate.ts",
  ],
  heads: ["Integrate"],

  fixed: (ce) => {
    const area = ce
      .box(["Integrate", ["Function", ["Block", ["Boole", ["Less", "x", 2]]], "x"], ["Limits", "x", 0, 5]] as never)
      .evaluate();
    return area.operator !== "Integrate";
  },

  apply: (ce) => declareBooleIntegrals(ce),
};
