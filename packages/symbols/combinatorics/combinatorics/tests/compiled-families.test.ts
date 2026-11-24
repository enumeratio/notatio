// Families compiled at build from their Epsil (collections/src/families/
// compiled-families.generated.js); operations whose compiled code disagrees with the
// interpreter are left interpreted.

import { fromBigint, toBigint } from "@notatio/engine/compiled-bigint";
import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { COMPILED_FAMILIES } from "../collections/src/families/compiled-families.generated.js";
import { type EpsilFamily, evaluateTables, integerOf, isEpsilFamily } from "../collections/src/families/epsil.ts";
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

for (const [family] of bigFamilies)
  test(`the build's BigInt-compiled ${family.head} agrees with the interpreter past 2^53`, () => {
    const ce = bareEngine();
    const verdicts = bigVerdicts(ce, family, compileFamily(ce, family).bigRuns);
    expect(verdicts.filter((v) => v.kind === "disagree")).toEqual([]);
    expect(verdicts.filter((v) => v.kind === "decline")).toEqual([]);
  });

// Opted in from walks and stack-walk definitions whose interpreter takes seconds to minutes a call past 2^53:
// the build's cross-check was their standard run (the generated module records its verdict), the sweep below
// repeats it here.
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
 * The operations the build keeps BigInt code for, by family (compute-engine 0.200.1's `bigint` mode). The rest are
 * left to the interpreter, which the compiler declines: the tables and unrank of every one of them ("Reduce of a
 * list of a run-time length (JavaScript only)": a Fold whose accumulator is a growing list); NonCrossingPartitions,
 * NonNestingPartitions and ShiftedStandardTableaux rank take an input "of type list<list<integer>>"; the count of
 * NonCrossingPartitions and NonNestingPartitions: "1/2: a number that is not an integer (the bigint mode)"; the
 * count of ParkingFunctions: "Power of an exponent that is not proved nonnegative, whose value can be a rational".
 */
const BIG_CODE: Readonly<Record<string, readonly string[]>> = {
  NonCrossingTrees: ["count"],
  BinaryTreeParentArrays: ["count"],
  NonCrossingPartitions: [],
  NonNestingPartitions: [],
  PartCountBoundedCompositions: ["count", "rank"],
  CarlitzCompositions: ["count", "rank"],
  ZigzagCompositions: ["count", "rank"],
  ParkingFunctions: [],
  ShiftedStandardTableaux: ["count"],
  SchroederPaths: ["count", "rank"],
  IntegerPartitions: ["count", "rank"],
  RestrictedGrowthStrings: ["count", "rank"],
};

test.each(Object.entries(BIG_CODE))("the build keeps BigInt-compiled code for %s: %j", (head, operations) => {
  const entry = (COMPILED_FAMILIES as unknown as Record<string, { big?: object; bigInterpreted?: string[] }>)[head];
  // A build that stubbed the generated module has nothing to check.
  if (entry === undefined) return;
  expect(Object.keys(entry.big ?? {}).toSorted()).toEqual([...operations].toSorted());
  expect(entry.bigInterpreted ?? []).toEqual([]);
});

// BL-553: the rank of these six compiles over BigInts (the table the family check hands the compiled code is the
// interpreter's entries as bigints), and the snapshot holds its agreement with the interpreter (verdicts.tsv: each
// family's "(BigInt)" row; IntegerPartitions' takes minutes). The rank of a restricted growth string of length 23 is
// 22076002927542173, past 2^53.
test.each([
  "CarlitzCompositions",
  "IntegerPartitions",
  "PartCountBoundedCompositions",
  "RestrictedGrowthStrings",
  "SchroederPaths",
  "ZigzagCompositions",
])("the build compiles the rank of %s over BigInts", (head) => {
  const ce = bareEngine();
  const family = familyOf(head);
  const { bigRuns } = compileFamily(ce, family);
  expect(Object.keys(bigRuns)).toContain("rank");
});

test("the BigInt-compiled rank of a restricted growth string of length 23 is 22076002927542173", () => {
  const ce = bareEngine();
  const family = familyOf("RestrictedGrowthStrings");
  const element = [0, 1, 2, 2, 3, 4, 5, 6, 7, 4, 8, 9, 6, 3, 0, 5, 8, 1, 3, 8, 7, 4, 2];
  const tables = evaluateTables(ce, family.epsil.tables!, { _n: 23 });
  const entries = Array.isArray(tables) ? tables.slice(1).map((entry) => integerOf(entry)) : undefined;
  const rank = compileFamily(ce, family).bigRuns.rank!;
  expect(fromBigint(rank(toBigint({ _n: 23, _x: element, _tables: entries }) as Record<string, unknown>))).toBe(
    22076002927542173n,
  );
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
