import { ComputeEngine } from "@cortex-js/compute-engine";
import type { Patch } from "../patch.ts";
import { declareLibrary } from "../patch.ts";
import { notSameLibrary } from "../compute-engine/library/not-same.ts";

// Wolfram's UnsameQ, the pairwise-distinct counterpart of Same (SameQ), which compute-engine
// doesn't have.
export const notSame: Patch = {
  id: "not-same",
  lands: "NotSame: True when no two operands are identical, as Wolfram's UnsameQ",
  files: ["src/compute-engine/library/not-same.ts"],
  library: notSameLibrary,
  heads: ["NotSame"],

  fixed: () => new ComputeEngine().lookupDefinition("NotSame") !== undefined,

  apply: (ce) => declareLibrary(ce, notSameLibrary(ce)),
};
