import { expect, test } from "vite-plus/test";
import { DYCK_STATISTICS } from "../src/statistics.ts";
import { COMPILED } from "../src/statistics.compiled.generated.js";

// The definitions the JavaScript compiler does not lower, which run in the interpreter. A new
// definition that lands here is slower than the rest, so it should be a deliberate addition;
// one that starts compiling should leave the list. A bound value read by `At`, `Count`, `Sum` or
// `Min` needs a `list<…>` type on its `bind`: the default `collection` is not indexable to the compiler.
//
// At compute-engine 0.204.5 eleven do not compile: a list of rows given to an `Apply` parameter typed as a list of
// integers (census bucket U2d, lattice-paths 11; `dxbump204-census`). They leave the list when the compiler takes the
// shape (a fix on compute-engine's main, after 0.204.5).
const INTERPRETED: string[] = [
  "LargestNonProjectiveReflexiveModule",
  "MaximalSimpleTorsionfreeIndex",
  "MaximalTorsionfreeIndex",
  "NonInjectiveProjectivesWithNonReflexiveSequences",
  "NonInjectiveProjectivesWithReflexiveSequences",
  "NonProjectiveReflexiveModuleTops",
  "NonProjectiveReflexiveModules",
  "NonProjectiveTorsionlessModules",
  "SimpleReflexiveModules",
  "SimplesWithReflexiveSequences",
  "ThreeTorsionfreeSimpleModules",
];

// The compiled file is built, and empty until the package's build has run.
test.skipIf(Object.keys(COMPILED).length === 0)(
  "exactly these Dyck-path definitions fall back to the interpreter",
  () => {
    const interpreted = DYCK_STATISTICS.filter((d) => d.exact !== true && !(`${d.head}@${d.on}` in COMPILED)).map(
      (d) => d.head,
    );
    expect(interpreted.toSorted()).toEqual(INTERPRETED);
  },
);
