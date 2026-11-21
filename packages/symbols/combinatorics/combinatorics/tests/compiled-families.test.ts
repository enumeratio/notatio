// Families compiled at build from their Epsil (collections/src/families/
// compiled-families.generated.js); operations whose compiled code disagrees with the
// interpreter are left interpreted.

import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { COMPILED_FAMILIES } from "../collections/src/families/compiled-families.generated.js";
import { type EpsilFamily, isEpsilFamily } from "../collections/src/families/epsil.ts";
import { allFamilies } from "../collections/src/families/index.ts";
import { definitions } from "../collections/src/families/sequence-definitions.ts";
import { dyckPaths, motzkinPaths, schroederPaths } from "../lattice-paths/src/families/core.ts";
import { epsilEntries } from "../permutations/src/families/core.ts";
import {
  bigDisagreements,
  bigVerdicts,
  compileFamily,
  deepHeads,
  disagreements,
  fibersOf,
} from "../scripts/family-checks.ts";

test("the build compiled families", () => {
  expect(Object.keys(COMPILED_FAMILIES).length).toBeGreaterThan(0);
});

test("compiled code that disagrees with the interpreter is left interpreted", () => {
  const family = epsilEntries.find((f) => f.head === "SymmetricGroup")!;
  const wrong = { count: () => 0, unrank: () => [1], rank: () => 0, valid: () => true };
  expect(disagreements(bareEngine(), family, wrong)).toEqual(["count", "unrank", "rank", "valid"]);
});

// The fibers the build leaves out (scripts/family-checks.ts) take the interpreter minutes, so they
// are checked here, in the nightly sweep.
test.skipIf(process.env.DEEP_TESTS !== "1")(
  "compiled code agrees with the interpreter on the fibers the build skips",
  { timeout: 900_000 },
  () => {
    const ce = bareEngine();
    for (const head of deepHeads) {
      const family = allFamilies.find((f) => f.head === head) as EpsilFamily;
      const fibers = fibersOf(family, true);
      expect(fibers.length, head).toBeGreaterThan(0);
      expect(disagreements(ce, family, compileFamily(ce, family).runs, fibers), head).toEqual([]);
    }
  },
);

test("BigInt-compiled code that disagrees with the interpreter is left interpreted", () => {
  const wrong = { count: () => 0n, unrank: () => [1n], rank: () => 0n };
  expect(bigDisagreements(bareEngine(), dyckPaths, wrong)).toEqual(["count", "unrank", "rank"]);
});

test("a decline is reported apart from a wrong answer", () => {
  const declines = () => {
    throw new RangeError("inexact division");
  };
  expect(bigVerdicts(bareEngine(), dyckPaths, { count: declines, unrank: () => [1n] })).toEqual([
    { operation: "count", kind: "decline" },
    { operation: "unrank", kind: "disagree" },
  ]);
});

// Each opted-in family, and the first param (or rank) past 2^53 its sweep starts from.
const bigFamilies: readonly (readonly [EpsilFamily, number])[] = [
  [dyckPaths, 31],
  [definitions.get("CatalanNumbers")!, 31],
  [motzkinPaths, 39],
  [schroederPaths, 24],
];

/**
 * The operations whose BigInt code hands over to the interpreter on a sampled fiber, by family: the count of
 * SchroederPaths compiles over BigInts but reads the `tables` operation's list, which compute-engine 0.194.3's `bigint` mode
 * declines ("a list where a scalar is required": a Fold whose accumulator is a list), so it throws at run time and the
 * interpreter answers. It never answers wrong.
 */
const BIG_HANDS_OVER: Readonly<Record<string, readonly string[]>> = { SchroederPaths: ["count"] };

for (const [family] of bigFamilies)
  test(`the build's BigInt-compiled ${family.head} agrees with the interpreter past 2^53`, () => {
    const ce = bareEngine();
    const verdicts = bigVerdicts(ce, family, compileFamily(ce, family).bigRuns);
    expect(verdicts.filter((v) => v.kind === "disagree")).toEqual([]);
    expect(verdicts.filter((v) => v.kind === "decline").map((v) => v.operation)).toEqual(
      BIG_HANDS_OVER[family.head] ?? [],
    );
  });

// Opted in from walks and stack-walk definitions whose interpreter takes seconds to minutes a call past 2^53:
// the build's cross-check was their standard run (the generated module records its verdict), the sweep below
// repeats it here. Compute-engine 0.194.3's `bigint` mode declines every one of them, so the build keeps no BigInt
// code for them and the interpreter answers past 2^53 (the cost of which is why they were opted in).
const slowBigFamilies: readonly (readonly [head: string, first: readonly number[]])[] = [
  ["NonCrossingTrees", [23]],
  ["BinaryTreeParentArrays", [31]],
  ["NonCrossingPartitions", [31]],
  ["NonNestingPartitions", [31]],
  ["PartCountBoundedCompositions", [55, 55]],
  ["CarlitzCompositions", [68]],
  ["ZigzagCompositions", [82]],
  ["ParkingFunctions", [15]],
  ["ShiftedStandardTableaux", [34]],
];
const familyOf = (head: string): EpsilFamily => allFamilies.filter(isEpsilFamily).find((f) => f.head === head)!;

/**
 * Why the compiler declines each family's BigInt operations (every decline is compute-engine's; its message in quotes).
 * The tables, unrank and rank of all nine: "a list where a scalar is required" (a Fold carrying a list, a `List` value),
 * or an input "of type list<list<integer>>" (NonCrossingPartitions, NonNestingPartitions and ShiftedStandardTableaux rank).
 * The count: it compiles for NonCrossingTrees, BinaryTreeParentArrays, PartCountBoundedCompositions, CarlitzCompositions,
 * ZigzagCompositions and ShiftedStandardTableaux but reads the declined tables, so it throws and is left interpreted;
 * NonCrossingPartitions and NonNestingPartitions count: "1/2: a number that is not an integer (the bigint mode)";
 * ParkingFunctions count: "Power of an exponent that is not proved nonnegative, whose value can be a rational".
 */
test.each(slowBigFamilies)("the build keeps no BigInt-compiled code for %s: compute-engine declines it", (head) => {
  const entry = (COMPILED_FAMILIES as unknown as Record<string, { big?: object; bigInterpreted?: string[] }>)[head];
  // A build that stubbed the generated module has nothing to check.
  if (entry === undefined) return;
  expect(Object.keys(entry.big ?? {})).toEqual([]);
  // The count may be recorded as left interpreted (it compiled and could not run); nothing else is.
  expect((entry.bigInterpreted ?? []).filter((operation) => operation !== "count")).toEqual([]);
});

// Wider than the build checks: more fibers, more ranks each.
test.skipIf(process.env.DEEP_TESTS !== "1")(
  "BigInt-compiled code agrees with the interpreter on a wide sweep past 2^53",
  { timeout: 3_600_000 },
  () => {
    const ce = bareEngine();
    // The first param climbs from where the fiber first passes 2^53; any others stay put. The slow families
    // are swept over fewer fibers and ranks.
    const sweeps = [
      ...bigFamilies.map(([family, first]) => [family, [first], 8, 8] as const),
      ...slowBigFamilies.map(([head, first]) => [familyOf(head), first, 2, 2] as const),
    ];
    for (const [family, first, count, extra] of sweeps) {
      const fibers = Array.from({ length: count }, (_, i) => [first[0]! + i, ...first.slice(1)]);
      const verdicts = bigVerdicts(ce, family, compileFamily(ce, family).bigRuns, fibers, extra);
      // A decline hands over to the interpreter (the families compute-engine declines are above); only a wrong answer fails.
      expect(
        verdicts.filter((v) => v.kind === "disagree"),
        family.head,
      ).toEqual([]);
    }
  },
);
