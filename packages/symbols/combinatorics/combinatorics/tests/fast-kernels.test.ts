// A family's `fast` path is a hand-written reading that answers ahead of its Epsil definitions
// while the fiber's count is a safe integer. The definitions are the meaning, so every fast
// family is held to them here: over a sampled grid of params, the fast kernel and the kernel
// built from Epsil alone agree on count, unrank, rank and valid (members and near misses).
// Compiled Epsil made most of those paths unnecessary at runtime (BL-225): the readings of the
// retired ones live in tests/readings and are put back as `fast` here, so they are held to the
// definitions all the same.

import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { gesselAv1234 } from "../collections/tests/av1234.ts";
import { COMPILED_FAMILIES } from "../collections/src/families/compiled-families.generated.js";
import {
  type EpsilFamily,
  type FastKernel,
  epsilKernelOn,
  FAST_LIMIT,
  familyHash,
  isEpsilFamily,
  kernelOn,
} from "../collections/src/families/epsil.ts";
import { allFamilies } from "../collections/src/families/index.ts";
import { definitions as scanDefinitions } from "../collections/src/families/scan-definitions.ts";
import {
  Binomial,
  CompositionCount,
  CompositionFromMask,
  CompositionRank,
} from "../collections/src/families/kernels-combinatorics.ts";
import {
  CatalanNumber,
  CyclicPermutationCount,
  CyclicPermutationRank,
  CyclicPermutationUnrank,
  DerangementCount,
  DerangementRank,
  DerangementUnrank,
  InvolutionCount,
  InvolutionRank,
  InvolutionUnrank,
  KSubsetCount,
  KSubsetRank,
  KSubsetUnrank,
} from "../collections/src/families/kernels-extra.ts";
import { floorDiv, modRank, PermutationRank, PermutationUnrank } from "../collections/src/families/kernels.ts";
import type { Element, NumberKernel } from "../collections/src/families/types.ts";
import { PhylogeneticTreeUnrank } from "../trees/src/families/unlabeled-trees.ts";
import { RETIRED_FAST, withRetiredFast } from "./readings/index.ts";
import {
  GrayCodeSubsetRank,
  GrayCodeSubsetUnrank,
  SubsetCount,
  SubsetRank,
  SubsetUnrank,
  TupleRank,
  TupleUnrank,
} from "./readings/kernels/collections-kernels-extra.ts";
import { ipow } from "./readings/kernels/collections-kernels.ts";

const DEEP = process.env.DEEP_TESTS === "1";
const ce = bareEngine();
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
// How far each axis is scanned for the edge of the fast path.
const SCAN = 90;

/** Whether the family's fibers have no end: the terms of a sequence, held to Epsil in their own section below. */
const unbounded = (family: EpsilFamily): boolean => {
  try {
    return family.fast?.count(Array<number>(family.paramCount).fill(3)) === Number.POSITIVE_INFINITY;
  } catch {
    return false;
  }
};

const families = allFamilies.filter(isEpsilFamily).map(withRetiredFast);
const withFast = families.filter((family) => family.fast !== undefined);
const fastFamilies = withFast.filter((family) => !unbounded(family));
// The predicate scans have a TS kernel that scans without end, which the doubling below would never leave.
const sequenceFamilies = withFast.filter(unbounded).filter((family) => !scanDefinitions.has(family.head));
const scanFamilies = withFast.filter((family) => scanDefinitions.has(family.head));

/** The fiber the family's fast kernel counts at `p`, when that is a safe integer. */
function countOf(family: EpsilFamily, p: number[]): bigint | undefined {
  try {
    const total = family.fast!.count(p);
    if (typeof total === "bigint") return total <= MAX_SAFE ? total : undefined;
    return typeof total === "number" && Number.isSafeInteger(total) ? BigInt(total) : undefined;
  } catch {
    return undefined;
  }
}

/** Walking `at(x)` for x = 0, 1, …: the last x whose fiber is a safe integer, and the first one
 *  after it whose fiber is not (past 2^53). None when the walk ends before the fiber passes 2^32,
 *  as along an axis where the other param keeps it small. */
function edgeAlong(
  family: EpsilFamily,
  at: (x: number) => number[],
): { below: number[]; above?: number[] } | undefined {
  let below: number[] | undefined;
  for (let x = 0; x <= SCAN; x++) {
    const p = at(x);
    if (countOf(family, p) !== undefined) below = p;
    else if (below !== undefined) return { below, above: p };
  }
  return below !== undefined && countOf(family, below)! > 2n ** 32n ? { below } : undefined;
}

// Nested elements have no compiled type, so these families' definitions are interpreted, a few
// hundred milliseconds an operation (rank and membership never compile: no type for a nested element).
// The standard run takes small params and a few ranks of each, and DEEP_TESTS a bounded sample a little
// wider: the full grid is hours. Their own tests (trees/tests, collections/tests) check more.
const INTERPRETED = new Set([
  "BinaryTrees",
  "FullKAryTrees",
  "OrderedTrees",
  "IncreasingBinaryTrees",
  "StandardTableauPairs",
]);
const interpreted = (family: EpsilFamily): boolean => INTERPRETED.has(family.head);

const compiledOf = (family: EpsilFamily): Record<string, unknown> =>
  (COMPILED_FAMILIES as unknown as Record<string, Record<string, unknown>>)[family.head] ?? {};
const hasCompiled = (family: EpsilFamily, operation: string): boolean =>
  typeof compiledOf(family)[operation] === "function";
/** Whether an operation of the family reads its table (`_tables`), which then has to compile for the operation to run. */
const readsTable = (family: EpsilFamily, operation: string): boolean =>
  JSON.stringify((family.epsil as unknown as Record<string, unknown>)[operation] ?? null).includes('"_tables"');
const runsCompiled = (family: EpsilFamily, operation: string): boolean =>
  hasCompiled(family, operation) && (!readsTable(family, operation) || hasCompiled(family, "tables"));

/**
 * Whether the build compiled the family's count: past 2^53 compiled code gives out and the family declines at once;
 * with none the interpreter answers, exactly and in minutes (SemistandardTableaux(19, 19): five).
 */
const countCompiled = (family: EpsilFamily): boolean => runsCompiled(family, "count");

/**
 * A family some of whose count, unrank or rank the build left to the interpreter, a few tenths of a second to seconds
 * a call (a table is a fold that builds a list, which compute-engine 0.194.3's compiler declines). The standard run
 * takes it at the small params and ranks of the nested families above; DEEP_TESTS takes the standard run's budget
 * for a compiled family, not the wide one.
 */
const uncompiled = (family: EpsilFamily): boolean =>
  !countCompiled(family) || !runsCompiled(family, "unrank") || !runsCompiled(family, "rank");
/** Whether the standard run's smallest budget applies. */
const tiny = (family: EpsilFamily): boolean => interpreted(family) || (!DEEP && uncompiled(family));

// Epsil takes a few tenths of a second an operation near this family's edge (n = 18: some 25 seconds there alone), so
// DEEP_TESTS gives it the standard run's ranks and near misses, at its wider params.
const THIN_SAMPLE = new Set(["NonCrossingCycleSupportPermutations"]);
/** Whether DEEP_TESTS takes the wide sample of ranks and near misses at each param. */
const wide = (family: EpsilFamily): boolean =>
  DEEP && !interpreted(family) && !uncompiled(family) && !THIN_SAMPLE.has(family.head);

// Families whose fast path stops at a table limit, a size or two past what Epsil does quickly, not at
// 2^53: the edge scan would find the limit, and Epsil takes seconds a call there (minutes, past it).
const NO_EDGE = new Set([
  "SkewStandardTableaux",
  // Vexillary's table is 2^n states: Epsil takes minutes at the first size past 2^53 (held to it up to n = 14
  // in permutations/tests/vexillary-count.test.ts). Separable's compiled table leaves the safe integers
  // a size before its count does, and Epsil declines there.
  "VexillaryPermutations",
  "SeparablePermutations",
  // UnlabeledGraphs' fast path stops at 8 vertices by choice, not at 2^53 (see LARGEST_PARAM).
  "UnlabeledGraphs",
  // Posets' definitions scan every code below 2^C(n, 2) against every permutation: the fast path lists to n = 9, and
  // compiled Epsil is held to it where it takes about a second a call (SMALL_PARAMS).
  "Posets",
]);

/** The params 0 to this one are tried where Epsil reaches no further in a few seconds: UnlabeledGraphs(n) tries every
 *  relabeling of all 2^C(n, 2) graphs (n = 4: 64 graphs of 24 relabelings; n = 5 takes minutes interpreted, so only
 *  DEEP_TESTS takes it). */
const LARGEST_PARAM: Readonly<Record<string, number>> = { UnlabeledGraphs: DEEP ? 5 : 4 };

/** Params tried in place of the default small ones, for a family whose Epsil is out of reach past them. */
const SMALL_PARAMS: Readonly<Record<string, readonly number[]>> = {
  Posets: DEEP ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4],
};

const grids = new Map<string, { grid: number[][]; above: number[][] }>();

/** The params to try: small ones, and the edges where the fast path stops answering: params whose
 *  fiber is the last at most 2^53 along an axis (`grid`), and the first past it (`above`). Epsil
 *  is slow on long elements, so the standard run takes the edge with the smallest params. */
function paramGrid(family: EpsilFamily): { grid: number[][]; above: number[][] } {
  const cached = grids.get(family.head);
  if (cached !== undefined) return cached;
  const small = SMALL_PARAMS[family.head]
    ? [...SMALL_PARAMS[family.head]]
    : interpreted(family)
      ? DEEP
        ? family.paramCount === 1
          ? [0, 1, 2, 3, 4, 5]
          : [0, 1, 2, 3]
        : [0, 1, 2]
      : uncompiled(family)
        ? DEEP
          ? [0, 1, 2, 3, 5, 8]
          : [0, 1, 2, 3]
        : DEEP
          ? [0, 1, 2, 3, 4, 5, 6, 8, 10, 13]
          : [0, 1, 2, 3, 5, 8];
  const walks: ((x: number) => number[])[] = [];
  if (family.paramCount === 1) walks.push((n) => [n]);
  else
    for (const fixed of [1, 2, 3, 5, 8, 16, 32])
      walks.push(
        (n) => [fixed, n],
        (n) => [n, fixed],
      );
  const size = (p: number[]): number => p.reduce((sum, x) => sum + x, 0);
  const edges = (NO_EDGE.has(family.head) ? [] : walks)
    .map((at) => edgeAlong(family, at))
    .filter((edge) => edge !== undefined)
    .toSorted((a, b) => size(a.below) - size(b.below))
    .slice(0, DEEP ? (interpreted(family) || uncompiled(family) ? 1 : 4) : interpreted(family) ? 0 : 1);
  // The relabelings of every graph take the interpreter minutes at 4 vertices where nothing is compiled.
  const limit = LARGEST_PARAM[family.head];
  const largest = limit === undefined || !uncompiled(family) ? limit : Math.min(limit, DEEP ? 4 : 3);
  const reach = largest === undefined ? small : Array.from({ length: largest + 1 }, (_, n) => n);
  const grid: number[][] =
    family.paramCount === 1 ? reach.map((n) => [n]) : reach.flatMap((a) => reach.map((b) => [a, b]));
  const above: number[][] = [];
  for (const edge of edges) {
    // An interpreted family's edge is only for the fiber past 2^53: Epsil can't unrank or rank at its last one.
    if (!interpreted(family) && !uncompiled(family)) grid.push(edge.below);
    if (edge.above !== undefined) above.push(edge.above);
  }
  const unique = (list: number[][]): number[][] => [...new Map(list.map((p) => [p.join(","), p])).values()];
  const found = { grid: unique(grid).filter((p) => countOf(family, p) !== undefined), above: unique(above) };
  grids.set(family.head, found);
  return found;
}

// A fixed pseudo-random stream, so a failure repeats.
let seed = 0x2545f4914f6cdd1dn;
function random(below: bigint): bigint {
  seed = (seed * 6364136223846793005n + 1442695040888963407n) % 2n ** 64n;
  return (seed >> 11n) % below;
}

/** Ranks of a fiber of `total`: all when small, else both ends, the middle and pseudo-random ones.
 *  An interpreted family takes the standard run's ranks in DEEP, and three in the standard run. */
function ranksOf(total: bigint, family: EpsilFamily): bigint[] {
  const full = wide(family);
  if (!DEEP && tiny(family) && total > 6n) return [...new Set([0n, total / 2n, total - 1n])];
  if (total <= (full ? 120n : 24n)) return Array.from({ length: Number(total) }, (_, i) => BigInt(i));
  const ranks = new Set<bigint>([0n, 1n, total - 2n, total - 1n, total / 2n]);
  for (let i = 0; i < (full ? 24 : 3); i++) ranks.add(random(total));
  if (full) {
    for (const r of [2n, total - 3n, total / 3n]) ranks.add(r);
    for (let i = 1n; i < 12n; i++) ranks.add((i * (total - 1n)) / 12n);
  }
  return [...ranks].toSorted((a, b) => (a < b ? -1 : 1));
}

const clone = (e: Element): Element => (Array.isArray(e) ? (e.map(clone) as Element) : e);

/** Elements a step from `member`: a leaf moved either way, an entry dropped, repeated or swapped. */
function mutations(member: Element): Element[] {
  if (!Array.isArray(member)) return [member + 1, member - 1];
  const out: Element[] = [];
  const leaves: (number | string)[][] = [];
  const walk = (node: Element, path: (number | string)[]): void => {
    if (Array.isArray(node)) node.forEach((child, i) => walk(child as Element, [...path, i]));
    else leaves.push(path);
  };
  walk(member, []);
  const step = Math.max(1, Math.floor(leaves.length / 8));
  for (let i = 0; i < leaves.length; i += step)
    for (const delta of [1, -1]) {
      const copy = clone(member) as unknown[];
      const path = leaves[i] as number[];
      let parent = copy;
      for (const index of path.slice(0, -1)) parent = parent[index] as unknown[];
      (parent[path.at(-1)!] as number) += delta;
      out.push(copy as Element);
    }
  const list = member as unknown[];
  out.push(list.slice(0, -1) as Element, [...list, list[0]] as Element, list.toReversed() as Element);
  if (list.length > 1) out.push([list[1], list[0], ...list.slice(2)] as Element);
  return out;
}

const labelled = (family: EpsilFamily, p: number[]): string => `${family.head}(${p.join(", ")})`;

test("some families carry a fast path, and a kernel says so", () => {
  expect(fastFamilies.length).toBeGreaterThan(20);
  const [family] = fastFamilies;
  expect(kernelOn(ce, family).fast).toBe(true);
  expect(epsilKernelOn(ce, family).fast).toBeUndefined();
  expect(kernelOn(ce, family, COMPILED_FAMILIES, { fast: false }).fast).toBeUndefined();
});

test("a fast path is not part of the definitions' hash", () => {
  for (const family of fastFamilies) {
    const { fast: _, ...bare } = family;
    expect(familyHash(family)).toBe(familyHash(bare as EpsilFamily));
  }
});

// What a retired family still ships: a count alone (`fastCount`), or for Tournaments a membership test alone,
// since Epsil's walks the edge list quadratically (seconds a call at n = 100). Nothing else of a reading runs.
const VALID_ONLY = new Set(["Tournaments"]);

test("a retired reading is no runtime path: its family carries no fast kernel but a membership test", () => {
  const heads = new Set(allFamilies.filter(isEpsilFamily).map((family) => family.head));
  for (const head of Object.keys(RETIRED_FAST)) expect([head, heads.has(head)]).toEqual([head, true]);
  for (const family of allFamilies.filter(isEpsilFamily).filter((f) => RETIRED_FAST[f.head] !== undefined)) {
    if (!VALID_ONLY.has(family.head)) expect([family.head, family.fast]).toEqual([family.head, undefined]);
    else {
      expect(family.fast!.count([3])).toBeUndefined();
      expect(family.fast!.unrank([3], 0)).toBeUndefined();
      expect(family.fast!.rank([], [3])).toBeUndefined();
    }
  }
});

// `withRetiredFast` puts the whole reading in `fast`, which shadows what the family ships: so what it ships is
// held to Epsil here too, as shipped. A shipped `fastCount` agrees with Epsil's count on the grid, and with the
// reading's exact count at the edge and just past 2^53 (the reading's count is held to Epsil there, below); a
// shipped membership test agrees with Epsil's on members and near misses.
const shipped = allFamilies
  .filter(isEpsilFamily)
  .filter((family) => RETIRED_FAST[family.head] !== undefined)
  .filter((family) => family.fastCount !== undefined || family.fast !== undefined);

test("the retired families still shipping something are known", () => {
  expect(shipped.filter((family) => family.fastCount === undefined).map((f) => f.head)).toEqual([...VALID_ONLY]);
  expect(shipped.length).toBeGreaterThan(20);
});

for (const family of shipped) {
  test(`${family.head}: what it ships agrees with Epsil, as shipped`, () => {
    const reading = RETIRED_FAST[family.head];
    const asShipped = kernelOn(ce, family);
    const epsil = epsilKernelOn(ce, family);
    expect(asShipped.fast).toBe(true);
    const { grid, above } = paramGrid(withRetiredFast(family));
    let rejected = 0;
    for (const p of grid) {
      const where = labelled(family, p);
      if (family.fastCount !== undefined) {
        expect([where, asShipped.count(p)]).toEqual([where, epsil.count(p)]);
        expect([where, family.fastCount(p)]).toEqual([where, reading.count(p)]);
      }
      if (family.fast === undefined) continue;
      const total = epsil.count(p);
      if (typeof total !== "bigint" || total > MAX_SAFE) continue;
      for (const r of ranksOf(total, family)) {
        const member = epsil.unrank(p, r);
        expect([where, member, asShipped.valid(member, p)]).toEqual([where, member, true]);
        for (const near of mutations(member).slice(0, 8)) {
          const expected = epsil.valid(near, p);
          if (!expected) rejected++;
          expect([where, near, asShipped.valid(near, p)]).toEqual([where, near, expected]);
        }
      }
    }
    if (family.fast !== undefined) expect(rejected).toBeGreaterThan(0);
    // Just past 2^53 the shipped count is the reading's exact bigint (which is held to Epsil's above).
    for (const p of above) {
      const where = labelled(family, p);
      const total = reading.count(p);
      if (family.fastCount !== undefined && typeof total === "bigint")
        expect([where, family.fastCount(p)]).toEqual([where, total]);
    }
  });
}

// A family may carry a fast count alone, leaving unrank, rank and membership to Epsil.
const countFamilies = allFamilies
  .filter(isEpsilFamily)
  .filter((family) => family.fastCount !== undefined && RETIRED_FAST[family.head] === undefined);

test("some families carry a fast count alone, and a kernel says so", () => {
  expect(countFamilies.length).toBeGreaterThan(0);
  for (const family of countFamilies) {
    expect(family.fast).toBeUndefined();
    expect(kernelOn(ce, family).fast).toBe(true);
    expect(epsilKernelOn(ce, family).fast).toBeUndefined();
    const { fastCount: _, ...bare } = family;
    expect(familyHash(family)).toBe(familyHash(bare as EpsilFamily));
  }
});

const EXTRA_PAST: Record<string, number[][]> = {
  BoxedPlanePartitions: [
    [2, 30, 30],
    [30, 2, 30],
    [30, 30, 2],
  ],
  SytTwoRow: [[58]],
  SytTwoColumn: [[58]],
  AlternatingSignMatrices: [[14]],
  NonDecreasingParkingFunctions: [[32]],
  PermutationsAvoiding123: [[36]],
  PermutationsAvoiding132: [[37]],
  PermutationsAvoiding213: [[38]],
  PermutationsAvoiding231: [[40]],
  PermutationsAvoiding312: [[41]],
  PermutationsAvoiding321: [[36]],
};

/** The partitions of n, parts descending. */
const partitionsOf = (n: number, most = n): number[][] =>
  n === 0
    ? [[]]
    : Array.from({ length: Math.min(n, most) }, (_, i) => i + 1).flatMap((part) =>
        partitionsOf(n - part, part).map((rest) => [part, ...rest]),
      );

/** The semistandard tableaux of n cells with entries 1 … k: Σ over shapes of Π (k + content)/hook, each exact. */
function semistandardByShapes([n, k]: number[]): bigint {
  let total = 0n;
  for (const shape of partitionsOf(n)) {
    if (shape.length > k) continue;
    let [up, down] = [1n, 1n];
    shape.forEach((length, r) => {
      for (let c = 0; c < length; c++) {
        const legs = shape.filter((l) => l > c).length - r - 1;
        up *= BigInt(k + c - r);
        down *= BigInt(length - c + legs);
      }
    });
    total += up / down;
  }
  return total;
}

const choose = (n: number, k: number): bigint => {
  let result = 1n;
  for (let i = 1; i <= k; i++) result = (result * BigInt(n - k + i)) / BigInt(i);
  return result;
};

/** Multisets of rooted trees, total n nodes, each at most `most` nodes, from the counts `rooted` of one tree: the
 *  coefficient of x^n in Π_{k ≤ most} (1 − x^k)^−rooted[k]. */
function forests(n: number, most: number, rooted: readonly bigint[]): bigint {
  let series = [1n, ...Array<bigint>(n).fill(0n)];
  for (let k = 1; k <= Math.min(most, n); k++) {
    const next = Array<bigint>(n + 1).fill(0n);
    for (let j = 0; j * k <= n; j++) {
      const ways = j === 0 ? 1n : choose(Number(rooted[k]) + j - 1, j);
      for (let t = 0; t + j * k <= n; t++) next[t + j * k] += ways * series[t];
    }
    series = next;
  }
  return series[n];
}

/** Rooted trees by the Euler transform: a(m) is the forests of m − 1 nodes of smaller trees. */
function rootedTrees(top: number): bigint[] {
  const a = [0n, 1n];
  for (let m = 2; m <= top; m++) a.push(forests(m - 1, m - 1, a));
  return a;
}

/** Free trees by their centroid: a forest of subtrees under half, plus for even n the pairs joined by an edge. */
function freeTrees(n: number): bigint {
  if (n === 1) return 1n;
  const rooted = rootedTrees(n);
  const half = Math.floor(n / 2);
  return n % 2 === 1
    ? forests(n - 1, half, rooted)
    : forests(n - 1, half - 1, rooted) + (rooted[half] * (rooted[half] + 1n)) / 2n;
}

/** Families whose Epsil count declines past 2^53, each with a count computed another way. */
const INDEPENDENT_COUNTS: Record<string, (p: number[]) => bigint> = {
  SemistandardTableaux: semistandardByShapes,
  RootedUnlabeledTrees: ([n]) => (n < 1 ? 0n : rootedTrees(n)[n]),
  UnlabeledFreeTrees: ([n]) => (n < 1 ? 0n : freeTrees(n)),
};

for (const family of countFamilies) {
  // The interpreter's count at the first params past 2^53 takes minutes where no count is compiled: a deep test's own budget.
  const budget = DEEP && !countCompiled(family) ? { timeout: 1_800_000 } : {};
  test(`${family.head}: the fast count agrees with Epsil, past 2^53 too`, budget, () => {
    const fast = kernelOn(ce, family);
    const epsil = epsilKernelOn(ce, family);
    const side = Array.from({ length: 6 }, (_, i) => i);
    const grid = Array.from({ length: family.paramCount }, () => side).reduce<number[][]>(
      (rest, axis) => rest.flatMap((p) => axis.map((x) => [...p, x])),
      [[]],
    );
    // The smallest box of equal sides whose fast count passes 2^53, where only the interpreter can say.
    // More points past 2^53: unequal sides, even and odd n.
    for (const p of EXTRA_PAST[family.head] ?? []) grid.push(p);
    let past = false;
    for (let s = 1; s <= 60 && !past; s++) {
      const p = Array<number>(family.paramCount).fill(s);
      const total = family.fastCount!(p);
      past = typeof total === "bigint" && total > MAX_SAFE;
      if (past) grid.push(p);
    }
    expect(past).toBe(true);
    for (const p of grid) {
      const where = labelled(family, p);
      const total = family.fastCount!(p);
      const beyond = typeof total === "bigint" && total > MAX_SAFE;
      // Past 2^53 with no compiled count the interpreter answers, exactly and in minutes: DEEP_TESTS holds it.
      if (beyond && !countCompiled(family) && !DEEP) continue;
      if (family.declinePastDoubles === "count" && beyond) {
        // Epsil's compiled count declines there (its interpreter, with none compiled, answers exactly): the kernel's
        // answer is held to a sum computed here instead.
        if (countCompiled(family)) expect(() => epsil.count(p)).toThrow(RangeError);
        else expect([where, epsil.count(p)]).toEqual([where, INDEPENDENT_COUNTS[family.head]!(p)]);
        expect([where, fast.count(p)]).toEqual([where, INDEPENDENT_COUNTS[family.head]!(p)]);
      } else expect([where, fast.count(p)]).toEqual([where, epsil.count(p)]);
    }
  });
}

for (const family of fastFamilies) {
  test(`${family.head}: the fast path agrees with Epsil`, () => {
    const fast = kernelOn(ce, family);
    const epsil = epsilKernelOn(ce, family);
    let rejected = 0;
    for (const p of paramGrid(family).grid) {
      const where = labelled(family, p);
      const total = epsil.count(p);
      expect([where, fast.count(p)]).toEqual([where, total]);
      if (typeof total !== "bigint" || total > MAX_SAFE) continue;
      const members: Element[] = [];
      for (const r of ranksOf(total, family)) {
        const element = fast.unrank(p, r);
        expect([where, r, element]).toEqual([where, r, epsil.unrank(p, r)]);
        expect([where, r, fast.rank(element, p)]).toEqual([where, r, r]);
        expect([where, r, epsil.rank(element, p)]).toEqual([where, r, r]);
        expect([where, element, fast.valid(element, p)]).toEqual([where, element, true]);
        members.push(element);
      }
      for (const member of members.filter((_, i) => i % Math.ceil(members.length / 3) === 0)) {
        for (const near of mutations(member).slice(0, wide(family) ? 60 : !DEEP && tiny(family) ? 2 : 14)) {
          const expected = epsil.valid(near, p);
          if (!expected) rejected++;
          expect([where, near, fast.valid(near, p)]).toEqual([where, near, expected]);
          expect([where, near, fast.rank(near, p)]).toEqual([where, near, epsil.rank(near, p)]);
        }
      }
    }
    // The near misses must include some the family rejects, or membership went unchecked.
    expect(rejected).toBeGreaterThan(0);
  });
}

// A sequence has no fiber to run out: its fast path answers the terms a double holds exactly, and declines
// the first one past 2^53, which Epsil answers with an exact integer (a bigint where a number would round).
/** Each sequence's params: PolygonalNumbers(k) for a few sides' worth. */
const SEQUENCE_PARAMS: Record<string, number[][]> = { PolygonalNumbers: [[3], [5], [8], [30]] };
const sequenceParams = (family: EpsilFamily): number[][] => SEQUENCE_PARAMS[family.head] ?? [[]];

for (const family of sequenceFamilies) {
  test(`${family.head}: the fast path agrees with Epsil, and stops at the last term a double holds`, () => {
    const fast = kernelOn(ce, family);
    const epsil = epsilKernelOn(ce, family);
    for (const p of sequenceParams(family)) {
      const where = labelled(family, p);
      expect([where, fast.count(p)]).toEqual([where, Number.POSITIVE_INFINITY]);
      expect([where, epsil.count(p)]).toEqual([where, Number.POSITIVE_INFINITY]);
      // The first rank whose term the fast path gives as a bigint or declines (a constant sequence has none).
      const holds = (r: number): boolean => {
        try {
          return typeof family.fast!.unrank(p, r) === "number";
        } catch {
          return false; // a term too large for the kernel at all
        }
      };
      // Doubling from a few thousand ranks: a kernel that caches its terms builds them all up to the rank asked.
      let [low, high] = [0, 4096];
      while (holds(high) && high < 2 ** 52) [low, high] = [high, high * 2];
      if (holds(high)) low = high;
      else
        while (low + 1 < high) {
          const mid = Math.floor((low + high) / 2);
          if (holds(mid)) low = mid;
          else high = mid;
        }
      const ranks = new Set<number>();
      // Where unrank and rank are not compiled Epsil is the interpreter, a few tenths of a second a call.
      for (let r = 0; r < (!DEEP && uncompiled(family) ? 16 : 60); r++) ranks.add(r);
      for (let r = Math.max(0, low - 3); r <= low + 3; r++) ranks.add(r);
      for (const r of [1234, 98765, 2 ** 30 + 1]) if (r <= low && holds(r)) ranks.add(r);
      // A definition may stop short of the fast path's ranks (`early.unrank`): past them it declines, and the
      // fast path alone answers (tests/sequence-epsil.test.ts holds its exact terms against references).
      const reached = (r: bigint): boolean => family.early?.unrank?.(r, p) !== "decline";
      const members: Element[] = [];
      for (const r of [...ranks].toSorted((a, b) => a - b)) {
        const element = fast.unrank(p, BigInt(r));
        if (!reached(BigInt(r))) continue;
        // The terms past the last a double holds are bigints the interpreter answers, each at some cost: the
        // first few past it and every twentieth rank are compared (tests/sequence-epsil.test.ts goes farther).
        if (typeof element === "bigint" && r > low + 6 && r % 30 !== 0) continue;
        expect([where, r, element]).toEqual([where, r, epsil.unrank(p, BigInt(r))]);
        expect([where, r, fast.rank(element, p)]).toEqual([where, r, epsil.rank(element, p)]);
        expect([where, element, fast.valid(element, p)]).toEqual([where, element, true]);
        members.push(element);
      }
      // Near misses: a number is a member of the sequence or it is not, and both read it the same.
      let rejected = 0;
      for (const member of members.filter((m) => typeof m === "number")) {
        for (const near of [member - 2, member - 1, member + 1, member + 2]) {
          const expected = epsil.valid(near, p);
          if (!expected) rejected++;
          expect([where, near, fast.valid(near, p)]).toEqual([where, near, expected]);
          expect([where, near, fast.rank(near, p)]).toEqual([where, near, epsil.rank(near, p)]);
        }
      }
      expect(rejected).toBeGreaterThan(0);
      // Where the fast path declines (a term past a double, a rank past its reach), the answer is Epsil's own.
      if (!holds(high) && reached(BigInt(high))) {
        const r = BigInt(high);
        const answer = fast.unrank(p, r);
        expect([where, answer]).toEqual([where, epsil.unrank(p, r)]);
        // A term past a double is the exact bigint, never a rounded number.
        if (typeof epsil.unrank(p, r) !== "number") expect(typeof answer).toBe("bigint");
      }
    }
  });
}

// A predicate scan's definition is a fold over the integers up to a proven bound: the interpreter reaches ranks of
// tens to hundreds, so the fast path (a sieve or a cache) is compared there, and answers past it where Epsil declines.
const SCAN_PARAMS: Record<string, number[][]> = {
  KAlmostPrimes: [[0], [1], [2], [3]],
  RoughNumbers: [[0], [2], [3], [6]],
  KFreeIntegers: [[1], [2], [3]],
  SmoothNumbers: [[1], [2], [3]],
};

for (const family of scanFamilies) {
  test(`${family.head}: the fast path agrees with Epsil as far as Epsil reaches, and answers past it`, () => {
    const fast = kernelOn(ce, family);
    const epsil = epsilKernelOn(ce, family);
    for (const p of SCAN_PARAMS[family.head] ?? [[]]) {
      const where = labelled(family, p);
      expect([where, fast.count(p)]).toEqual([where, epsil.count(p)]);
      if (epsil.count(p) !== Number.POSITIVE_INFINITY) continue;
      const declines = (r: number): boolean => family.early!.unrank!(BigInt(r), p) === "decline";
      let reach = 0;
      while (reach < 3000 && !declines(reach + 1)) reach++;
      const members: number[] = [];
      // Every rank to a hundred, then a sample up to the last the definition reaches.
      // Where unrank and rank are not compiled Epsil is the interpreter, a few tenths of a second a call.
      const lean = !DEEP && uncompiled(family);
      for (let r = 0; r <= reach; r += r < (lean ? 24 : 100) ? 1 : lean ? 151 : 37) {
        const element = fast.unrank(p, BigInt(r)) as number;
        expect([where, r, element]).toEqual([where, r, epsil.unrank(p, BigInt(r))]);
        members.push(element);
      }
      const reaches = (x: number): boolean => family.early!.rank!(x, p) !== "decline";
      for (const member of members) {
        for (const near of [member - 2, member - 1, member, member + 1, member + 2]) {
          const expected = epsil.valid(near, p);
          expect([where, near, fast.valid(near, p)]).toEqual([where, near, expected]);
          // The definition declines the rank of a member past its reach; a non-member's is -1 anywhere.
          if (!expected || reaches(near))
            expect([where, near, fast.rank(near, p)]).toEqual([where, near, epsil.rank(near, p)]);
        }
      }
      // One rank past the reach, Epsil alone declines and the fast path gives the next member.
      if (reach < 3000) {
        expect(() => epsil.unrank(p, BigInt(reach + 1)), where).toThrow(RangeError);
        expect([where, (fast.unrank(p, BigInt(reach + 1)) as number) > members.at(-1)!]).toEqual([where, true]);
      }
    }
  });
}

test("the fast path answers up to 2^53 members, and not a member more", () => {
  expect(FAST_LIMIT).toBe(MAX_SAFE);
});

// Just past 2^53 members the fast path is asked its count and nothing else: the kernel answers
// from Epsil, as it does with the fast path turned off.
// Past 2^53 Epsil is the interpreter, seconds a call on some families: the standard run asks the
// ones where it is quick.
const QUICK_PAST_LIMIT = new Set([
  "SymmetricGroup",
  "KPermutations",
  "Arrangements",
  "EvenPermutations",
  "LehmerCodes",
  "SubexcedantSeqs",
  "SignedPermutations",
  "ColoredPermutations",
  "GrayCodeSubsets",
  "Tuples",
  "Words",
  "Endofunctions",
  "BinaryStrings",
  "BinaryWords",
  "GrayCodes",
  "BinaryTreeParentArrays",
]);
// A family whose count declines past 2^53 has no answer there to compare.
for (const family of fastFamilies.filter(
  (f) => f.declinePastDoubles !== "count" && (DEEP || (QUICK_PAST_LIMIT.has(f.head) && countCompiled(f))),
)) {
  // Where no count is compiled the interpreter's takes minutes: a deep test's own budget.
  const budget = DEEP && !countCompiled(family) ? { timeout: 1_800_000 } : {};
  test(`${family.head}: a fiber past 2^53 is answered by Epsil`, budget, () => {
    const above = paramGrid(family).above;
    // Some families (a fixed small axis) never reach 2^53 within the scan.
    if (above.length === 0) return;
    const p = above[0];
    const { family: spy, calls } = spied(family, family.fast!);
    const kernel = kernelOn(ce, spy);
    const epsil = epsilKernelOn(ce, family);
    const where = labelled(family, p);
    const total = epsil.count(p);
    expect([where, kernel.count(p)]).toEqual([where, total]);
    expect(typeof total === "bigint" && total > MAX_SAFE).toBe(true);
    const outcome = (run: () => unknown): unknown => {
      try {
        return run();
      } catch (error) {
        return String(error);
      }
    };
    for (const r of [0n, (total as bigint) - 1n]) {
      const element = outcome(() => epsil.unrank(p, r));
      expect([where, r, outcome(() => kernel.unrank(p, r))]).toEqual([where, r, element]);
      if (typeof element !== "string") expect([where, r, kernel.rank(element as Element, p)]).toEqual([where, r, r]);
    }
    // Membership never reads the count, so the fast path answers it; unrank and rank are Epsil's.
    expect(new Set(calls.filter((call) => call !== "valid"))).toEqual(new Set(["count"]));
  });
}

// A fast count may be a bigint past 2^53, trusted as exact: Epsil, a fraction of a second at the first
// params past it, must say the same.
const BIGINT_COUNTS: [string, number[]][] = [
  ["BinaryTrees", [31]],
  ["BinaryTrees", [32]],
  ["BinaryTreeParentArrays", [31]],
  ["BinaryTreeParentArrays", [33]],
  ["FullKAryTrees", [23, 3]],
  ["FullKAryTrees", [18, 5]],
  ["NonCrossingTrees", [23]],
  ["NonCrossingTrees", [25]],
  // The table families, whose Epsil count the interpreter takes seconds over just past 2^53.
  ["KCyclePermutations", [19, 5]],
  ["KCyclePermutations", [20, 5]],
  ["AlternatingPermutations", [22]],
  ["Involutions", [28]],
  ["Involutions", [29]],
  ["ConnectedPermutations", [19]],
  ["ConnectedPermutations", [20]],
  ["SeparablePermutations", [25]],
  // The recurrence families, at the first params past 2^53.
  ["MotzkinPaths", [39]],
  ["SchroederPaths", [24]],
  ["RiordanPaths", [40]],
  ["FinePaths", [32]],
  ["DyckPathsByHeight", [33, 6]],
  ["FibonacciWords", [77]],
  ["FibonacciCompositions", [78]],
  ["TriCompositions", [62]],
  ["PartSizeBoundedCompositions", [56, 5]],
  ["TetraCompositions", [57]],
  ["TriStrings", [61]],
  ["OddCompositions", [79]],
  ["ProperCompositions", [80]],
  ["DyadicCompositions", [66]],
  ["SetPartitions", [23]],
  ["RestrictedGrowthStrings", [23]],
  ["SetPartitionsIntoKBlocks", [26, 5]],
  ["SetCompositions", [17]],
  ["Surjections", [23, 5]],
  // The Mahonian count, at the first n past 2^53.
  ["KInversionPermutations", [20, 95]],
  // Epsil takes seconds at these. The Eulerian and Motzkin-by-peaks counts are out of Epsil's reach past 2^53
  // (many minutes at the first params), and so are the non-crossing supports' (about a minute at n = 19, and the
  // family declines past doubles, so the shipped answer there is its exact count's): tests/exact-triangles.test.ts
  // holds those to a second route instead, at n = 19 and beyond.
  ...(DEEP
    ? ([
        ["TriangularCompositions", [86]],
        ["PrimeCompositions", [98]],
      ] as [string, number[]][])
    : []),
];
// With no compiled count Epsil's takes minutes at these params (the tables are a fold that builds a list, which
// compute-engine 0.194.3 declines to compile): DEEP_TESTS holds those, each with a budget of its own.
for (const [head, p] of BIGINT_COUNTS.filter(([h]) => DEEP || countCompiled(fastFamilies.find((f) => f.head === h)!))) {
  const budget = DEEP && !countCompiled(fastFamilies.find((f) => f.head === head)!) ? { timeout: 1_800_000 } : {};
  test(`${head}(${p.join(", ")}): the fast count past 2^53 is Epsil's`, budget, () => {
    const family = fastFamilies.find((f) => f.head === head)!;
    // A family that declines an Epsil count past 2^53 is interpreted for the reference.
    const { declinePastDoubles: _, ...interpreted } = family;
    const total = epsilKernelOn(ce, interpreted as EpsilFamily).count(p);
    expect(typeof total === "bigint" && total > MAX_SAFE).toBe(true);
    expect(family.fast!.count(p)).toBe(total);
    expect(kernelOn(ce, family).count(p)).toBe(total);
  });
}

// StandardTableauPairs(18) is the one nested fiber with a fast count whose ranks pass 2^53 − 18!: a rank
// r ≥ 2^53 − 18! must not wrap in doubles (r + 18! leaves the safe integers). The standard run samples
// nested families at n ≤ 2 only, so the ends of this fiber and the powers of two inside it are checked here.
test("StandardTableauPairs(18): unrank and rank agree with Epsil past 2^53 − 18!", () => {
  const family = fastFamilies.find((f) => f.head === "StandardTableauPairs")!;
  const fast = kernelOn(ce, family);
  const epsil = epsilKernelOn(ce, family);
  const p = [18];
  const total = 6402373705728000n;
  expect(fast.count(p)).toBe(total);
  const wrap = 2n ** 53n - total;
  const ranks = [0n, 1n, 2n ** 51n, 2n ** 51n + 1n, wrap - 1n, wrap, wrap + 1n, wrap + 2n, 2n ** 52n, 2n ** 52n + 1n]
    .concat([total - 2n, total - 1n])
    .filter((r) => r < total);
  for (const r of ranks) {
    const element = fast.unrank(p, r);
    expect([r, element]).toEqual([r, epsil.unrank(p, r)]);
    expect([r, fast.rank(element, p)]).toEqual([r, r]);
    expect([r, epsil.rank(element, p)]).toEqual([r, r]);
  }
});

// DyckPathsByHeight(46, 32) once counted 6935662439694336 through compiled Epsil (the true count is
// 6935663070725453): the table cells pass 2^53 and doubles cancelled the walks under h less those under h − 1.
// Compiled Epsil must give the exact count or decline, never another number, on every fiber near the edge. It holds
// compiled code: with none (the table is a fold that builds a list, which compute-engine 0.194.3 declines to compile)
// Epsil is the interpreter, exact by construction and minutes a fiber, so the test runs when the count compiles.
test.runIf(countCompiled(fastFamilies.find((f) => f.head === "DyckPathsByHeight")!))(
  "DyckPathsByHeight: compiled Epsil's count, unrank and rank are exact or decline near 2^53",
  () => {
    const family = fastFamilies.find((f) => f.head === "DyckPathsByHeight")!;
    const epsil = epsilKernelOn(ce, family);
    expect(epsil.count([46, 32])).toBe(6935663070725453n);
    let safe = 0;
    for (let n = 28; n <= 50; n++) {
      for (let h = 0; h <= n; h++) {
        const p = [n, h];
        const total = family.fast!.count(p);
        if (typeof total !== "bigint" || total > MAX_SAFE) continue;
        safe++;
        let compiled: unknown;
        try {
          compiled = epsil.count(p);
        } catch {
          continue; // a decline
        }
        expect([p, compiled]).toEqual([p, total]);
        for (const r of [0n, total / 3n, total - 1n].filter((r) => r >= 0n && r < total)) {
          const element = family.fast!.unrank(p, Number(r));
          expect([p, r, epsil.unrank(p, r)]).toEqual([p, r, element]);
          expect([p, r, epsil.rank(element, p)]).toEqual([p, r, r]);
        }
      }
    }
    expect(safe).toBeGreaterThan(100);
  },
);

// The Schröder table the compiled definitions read once built S(k) from (6k − 3) S(k − 1), k + 1 times the
// result, so compiled Epsil declined SeparablePermutations(23) and (24) with counts still under 2^53 (n = 24 is
// the last safe one). Every cell now sums terms bounded by the count: compiled Epsil answers the whole safe
// range, exactly as the fast kernel does, or declines. As above, it holds compiled code and runs when the count compiles.
test.runIf(countCompiled(fastFamilies.find((f) => f.head === "SeparablePermutations")!))(
  "SeparablePermutations: compiled Epsil answers to the last n whose count is safe, exactly",
  () => {
    const family = fastFamilies.find((f) => f.head === "SeparablePermutations")!;
    const epsil = epsilKernelOn(ce, family);
    let last = 0;
    for (const n of [1, 2, 3, 6, 12, 18, 22, 23, 24, 25, 26]) {
      const p = [n];
      const total = family.fast!.count(p);
      if (typeof total !== "bigint" || total > MAX_SAFE) {
        expect(() => epsil.count(p)).toThrow(RangeError); // past 2^53: declined
        continue;
      }
      last = n;
      expect([p, epsil.count(p)]).toEqual([p, total]);
      // The fast path has no unrank here: members are checked by its membership test, the rank round trip,
      // and the lex order of the sampled ranks (the first is the identity, the last the reversal).
      let before: number[] | undefined;
      for (const r of [0n, 1n, total / 3n, total / 2n, total - 1n].filter(
        (r, i, all) => r < total && all.indexOf(r) === i,
      )) {
        const element = epsil.unrank(p, r) as number[];
        expect([p, r, family.fast!.valid(element, p)]).toEqual([p, r, true]);
        expect([p, r, epsil.rank(element, p)]).toEqual([p, r, r]);
        if (before !== undefined) {
          const i = before.findIndex((x, j) => x !== element[j]);
          expect([p, r, i >= 0 && before[i] < element[i]]).toEqual([p, r, true]);
        }
        before = element;
      }
      expect(before).toEqual(Array.from({ length: n }, (_, i) => n - i));
    }
    expect(last).toBe(24);
  },
);

// Vexillary's Epsil table is 2^n states, out of reach past n = 14 or so: its exact count, past 2^53 too, is
// held to Gessel's Bessel determinant (Av(2143) is Wilf-equivalent to Av(1234)) instead.
test("VexillaryPermutations: the kernel's count past 2^53 is Gessel's", () => {
  const family = fastFamilies.find((f) => f.head === "VexillaryPermutations")!;
  const kernel = kernelOn(ce, family);
  const gessel = gesselAv1234(250);
  const first = gessel.findIndex((count) => count > MAX_SAFE);
  expect(first).toBeGreaterThan(0);
  expect(first).toBeLessThan(30);
  for (const n of [0, 1, 8, first - 1, first, first + 1, 30, 100, 250])
    expect([n, kernel.count([n])]).toEqual([n, gessel[n]]);
});

// A family that declines past 2^53 keeps the fast path's unrank and rank for the ranks a double holds,
// also when its fast count is a bigint there and the count itself is known.
test("ShiftedStandardTableaux past 2^53: the count is exact, and unrank and rank answer small ranks", () => {
  const family = fastFamilies.find((f) => f.head === "ShiftedStandardTableaux")!;
  expect(family.declinePastDoubles).toBe("count");
  const kernel = kernelOn(ce, family);
  const p = [34];
  const total = kernel.count(p);
  expect(typeof total === "bigint" && total > MAX_SAFE).toBe(true);
  for (const r of [0n, 1n, 12345n, 2n ** 40n, 2n ** 52n]) {
    const element = kernel.unrank(p, r);
    expect([r, element]).toEqual([r, family.fast!.unrank(p, Number(r))]);
    expect(kernel.valid(element, p)).toBe(true);
    expect([r, kernel.rank(element, p)]).toEqual([r, r]);
  }
  // A rank no double holds is still declined.
  expect(() => kernel.unrank(p, MAX_SAFE + 1n)).toThrow(RangeError);
});

test("a cold count asks the fast count once, also in a family that declines past 2^53", () => {
  for (const [head, p] of [
    ["SemistandardTableaux", [10, 3]],
    ["SemistandardTableaux", [24, 12]],
  ] as const) {
    const family = countFamilies.find((f) => f.head === head)!;
    let calls = 0;
    const counted = {
      ...family,
      fastCount: (q: number[]) => {
        calls++;
        return family.fastCount!(q);
      },
    };
    kernelOn(ce, counted).count([...p]);
    expect([head, p, calls]).toEqual([head, p, 1]);
  }
});

type Reading = Pick<NumberKernel, "count" | "unrank" | "rank">;

/** TS kernels that list a family's members in another order than its Epsil definition, so they
 *  are not its fast path. */
const OTHER_ORDER: Record<string, { params: number[]; reading: Reading }> = {
  Subsets: {
    params: [4],
    reading: {
      count: ([n]) => SubsetCount(n),
      unrank: ([n], r) => SubsetUnrank(n, r),
      rank: (x) => SubsetRank(x as number[]),
    },
  },
  KSubsets: {
    params: [5, 2],
    reading: {
      count: ([n, k]) => KSubsetCount(n, k),
      unrank: ([n, k], r) => KSubsetUnrank(n, k, r),
      rank: (x) => KSubsetRank(x as number[]),
    },
  },
  IntegerCompositions: {
    params: [4],
    reading: {
      count: ([n]) => CompositionCount(n),
      unrank: ([n], r) => CompositionFromMask(n, r),
      rank: (x) => CompositionRank(x as number[]),
    },
  },
  Involutions: {
    params: [5],
    reading: {
      count: ([n]) => InvolutionCount(n),
      unrank: ([n], r) => InvolutionUnrank(n, r),
      rank: (x) => InvolutionRank(x as number[]),
    },
  },
  Derangements: {
    params: [5],
    reading: {
      count: ([n]) => DerangementCount(n),
      unrank: ([n], r) => DerangementUnrank(n, r),
      rank: (x) => DerangementRank(x as number[]),
    },
  },
  CyclicPermutations: {
    params: [5],
    reading: {
      count: ([n]) => CyclicPermutationCount(n),
      unrank: ([n], r) => CyclicPermutationUnrank(n, r),
      rank: (x) => CyclicPermutationRank(x as number[]),
    },
  },
};

for (const [head, { params, reading }] of Object.entries(OTHER_ORDER)) {
  test(`${head}: its TS kernel lists the members in another order, so it carries no fast path`, () => {
    const family = families.find((f) => f.head === head)!;
    // A count or membership kernel may stand in front of Epsil, but not an order of its own.
    expect(family.fast?.unrank(params, 0)).toBeUndefined();
    expect(family.fast?.rank([], params)).toBeUndefined();
    const epsil = epsilKernelOn(ce, family);
    expect(reading.count(params)).toBe(Number(epsil.count(params)));
    const differs = Array.from({ length: reading.count(params) }, (_, r) => r).some(
      (r) => JSON.stringify(reading.unrank(params, r)) !== JSON.stringify(epsil.unrank(params, BigInt(r))),
    );
    expect(differs).toBe(true);
  });
}

/** The family with `fast` replaced and every call to it recorded. */
function spied(family: EpsilFamily, fast: FastKernel): { family: EpsilFamily; calls: string[] } {
  const calls: string[] = [];
  const watch =
    <A extends unknown[], R>(name: string, run: (...args: A) => R) =>
    (...args: A): R => {
      calls.push(name);
      return run(...args);
    };
  return {
    calls,
    family: {
      ...family,
      fast: {
        count: watch("count", fast.count),
        unrank: watch("unrank", fast.unrank),
        rank: watch("rank", fast.rank),
        valid: watch("valid", fast.valid),
      },
    },
  };
}

test("past 2^53 the fast path is skipped and Epsil answers exactly", () => {
  const tuples = fastFamilies.find((family) => family.head === "Tuples")!;
  const { family, calls } = spied(tuples, tuples.fast!);
  const kernel = kernelOn(ce, family);
  const epsil = epsilKernelOn(ce, tuples);
  const p = [10, 20];
  expect(kernel.count(p)).toBe(10n ** 20n);
  for (const r of [0n, 12345678901234567890n, 10n ** 20n - 1n]) {
    const element = kernel.unrank(p, r);
    expect(element).toEqual(epsil.unrank(p, r));
    expect(kernel.valid(element, p)).toBe(true);
    expect(kernel.rank(element, p)).toBe(r);
  }
  // Only the count and membership are asked of the fast path: the count is not a safe integer, so
  // neither unrank nor rank is.
  expect(new Set(calls.filter((call) => call !== "valid"))).toEqual(new Set(["count"]));
});

test("a fast path that throws or declines leaves the question to Epsil", () => {
  const symmetric = fastFamilies.find((family) => family.head === "SymmetricGroup")!;
  const epsil = epsilKernelOn(ce, symmetric);
  const boom = (): never => {
    throw new RangeError("declined");
  };
  const throwing = kernelOn(ce, {
    ...symmetric,
    fast: { count: boom, unrank: boom, rank: boom, valid: boom },
  });
  const declining = kernelOn(ce, {
    ...symmetric,
    fast: {
      count: () => Number.NaN,
      unrank: () => undefined as unknown as Element,
      rank: () => Number.NaN,
      valid: () => undefined as unknown as boolean,
    },
  });
  for (const kernel of [throwing, declining]) {
    expect(kernel.count([5])).toBe(120n);
    for (const r of [0n, 7n, 119n]) {
      const element = kernel.unrank([5], r);
      expect(element).toEqual(epsil.unrank([5], r));
      expect(kernel.valid(element, [5])).toBe(true);
      expect(kernel.rank(element, [5])).toBe(r);
    }
    expect(kernel.valid([1, 1, 2, 3, 4], [5])).toBe(false);
    expect(kernel.rank([1, 1, 2, 3, 4], [5])).toBe(-1n);
  }
});

test("params the fast kernels don't read as written are left to Epsil", () => {
  const byHead = (head: string) => fastFamilies.find((family) => family.head === head)!;
  const k = byHead("KPermutations");
  const wrongArity = { fast: kernelOn(ce, k), epsil: epsilKernelOn(ce, k) };
  expect(wrongArity.fast.count([4])).toBe(wrongArity.epsil.count([4]));
  // Epsil can't read a membership with a param missing as True or False, so it declines, as does the kernel.
  const verdict = (kernel: typeof wrongArity.fast): unknown => {
    try {
      return kernel.valid([1, 2, 3, 4], [4]);
    } catch (error) {
      return (error as Error).constructor;
    }
  };
  expect(verdict(wrongArity.fast)).toBe(verdict(wrongArity.epsil));
  const s = byHead("SymmetricGroup");
  expect(kernelOn(ce, s).count([-1])).toBe(epsilKernelOn(ce, s).count([-1]));
  expect(kernelOn(ce, s).count([2.5])).toBe(epsilKernelOn(ce, s).count([2.5]));
});

test("a rank outside the fiber is left to Epsil", () => {
  const symmetric = fastFamilies.find((family) => family.head === "SymmetricGroup")!;
  const { family, calls } = spied(symmetric, symmetric.fast!);
  const kernel = kernelOn(ce, family);
  const epsil = epsilKernelOn(ce, symmetric);
  calls.length = 0;
  const outside = (): unknown => {
    try {
      return epsil.unrank([4], 24n);
    } catch (error) {
      return (error as Error).constructor;
    }
  };
  const answer = (): unknown => {
    try {
      return kernel.unrank([4], 24n);
    } catch (error) {
      return (error as Error).constructor;
    }
  };
  expect(answer()).toEqual(outside());
  expect(calls).not.toContain("unrank");
});

// ── Exactness near 2^53, against readings in BigInt ───────────────────────────────────────────
// Each case below was wrong while the fast path answered up to 2^53 on 32-bit or rounding
// arithmetic: a rank plus the count past 2^53, `Math.floor(a / b)` past 2^52, a 32-bit shift.

const byHead = (head: string): EpsilFamily => fastFamilies.find((family) => family.head === head)!;
const kernelFor = (head: string) => kernelOn(ce, byHead(head));

const bigFactorial = (n: number): bigint => (n <= 1 ? 1n : BigInt(n) * bigFactorial(n - 1));

/** The permutation of 1..n at lex rank `r`, by Lehmer decode. */
function lexPermutation(n: number, r: bigint): number[] {
  const available = Array.from({ length: n }, (_, i) => i + 1);
  const out: number[] = [];
  let rest = r;
  for (let k = n - 1; k >= 0; k--) {
    const f = bigFactorial(k);
    out.push(available.splice(Number(rest / f), 1)[0]);
    rest %= f;
  }
  return out;
}

/** The k digits of `r` in base n, the first most significant, each plus `offset`. */
function digitsOf(r: bigint, n: number, k: number, offset: number): number[] {
  const out = Array.from({ length: k }, () => 0);
  let rest = r;
  for (let i = k - 1; i >= 0; i--) {
    out[i] = Number(rest % BigInt(n)) + offset;
    rest /= BigInt(n);
  }
  return out;
}

/** The 1-based positions of the set bits of `m`, ascending. */
const bitPositions = (m: bigint, n: number): number[] =>
  Array.from({ length: n }, (_, i) => i + 1).filter((i) => ((m >> BigInt(i - 1)) & 1n) === 1n);

/** Ranks that straddle the edges of 32 bits, then run to the end of a fiber of `total`. */
const edgeRanks = (total: bigint): bigint[] =>
  [
    ...new Set([
      0n,
      1n,
      2n ** 31n - 1n,
      2n ** 31n,
      2n ** 32n + 5n,
      2n ** 40n + 12345n,
      total / 2n,
      total - 2n,
      total - 1n,
    ]),
  ]
    .filter((r) => r < total)
    .toSorted((a, b) => (a < b ? -1 : 1));

test("SymmetricGroup(18): ranks past 2^53 − 1 − n! no longer wrap", () => {
  const kernel = kernelFor("SymmetricGroup");
  const total = bigFactorial(18);
  expect(kernel.count([18])).toBe(total);
  for (const r of [
    2987774396006399n,
    total - 1n,
    total - 2n,
    total / 2n,
    2n ** 31n,
    ...Array.from({ length: 6 }, () => random(total)),
  ]) {
    const expected = lexPermutation(18, r);
    expect(PermutationUnrank(18, Number(r))).toEqual(expected);
    const element = kernel.unrank([18], r);
    expect([r, element]).toEqual([r, expected]);
    expect(kernel.rank(element, [18])).toBe(r);
    expect(PermutationRank(expected)).toBe(Number(r));
  }
});

test("Tuples(3, 33) and Words(33, 3): the last tuples are not rounded down a place", () => {
  const total = 3n ** 33n;
  for (const [head, p] of [
    ["Tuples", [3, 33]],
    ["Words", [33, 3]],
  ] as const) {
    const kernel = kernelFor(head);
    expect(kernel.count([...p])).toBe(total);
    for (const r of [...edgeRanks(total), ...Array.from({ length: 6 }, () => random(total))]) {
      const expected = digitsOf(r, 3, 33, 1);
      expect(TupleUnrank(3, 33, Number(r))).toEqual(expected);
      const element = kernel.unrank([...p], r);
      expect([head, r, element]).toEqual([head, r, expected]);
      expect(kernel.rank(element, [...p])).toBe(r);
      expect(TupleRank(expected, 3)).toBe(Number(r));
    }
  }
});

test("Tuples(39, 10): a quotient that rounds up at the last rank", () => {
  const kernel = kernelFor("Tuples");
  const total = 39n ** 10n;
  const r = total - 1n;
  expect(kernel.unrank([39, 10], r)).toEqual(Array.from({ length: 10 }, () => 39));
  expect(
    kernel.rank(
      Array.from({ length: 10 }, () => 39),
      [39, 10],
    ),
  ).toBe(r);
});

test("Surjections(53, 2): all but the two constant words, in lex order", () => {
  const kernel = kernelFor("Surjections");
  const total = 2n ** 53n - 2n;
  expect(kernel.count([53, 2])).toBe(total);
  for (const r of [...edgeRanks(total), ...Array.from({ length: 6 }, () => random(total))]) {
    // The word is r + 1 in binary (1 for a 0 bit, 2 for a 1 bit): the two constants are skipped.
    const expected = digitsOf(r + 1n, 2, 53, 1);
    const element = kernel.unrank([53, 2], r);
    expect([r, element]).toEqual([r, expected]);
    expect(kernel.rank(element, [53, 2])).toBe(r);
  }
});

test("GrayCodeSubsets(51): the Gray code of a rank past 2^31", () => {
  const kernel = kernelFor("GrayCodeSubsets");
  const total = 2n ** 51n;
  expect(kernel.count([51])).toBe(total);
  for (const r of [
    ...edgeRanks(total),
    2n ** 32n - 1n,
    2n ** 33n,
    2n ** 50n,
    ...Array.from({ length: 6 }, () => random(total)),
  ]) {
    const expected = bitPositions(r ^ (r >> 1n), 51);
    expect(GrayCodeSubsetUnrank(51, Number(r))).toEqual(expected);
    const element = kernel.unrank([51], r);
    expect([r, element]).toEqual([r, expected]);
    expect(kernel.rank(element, [51])).toBe(r);
    expect(GrayCodeSubsetRank(expected)).toBe(Number(r));
  }
});

test("GrayCodes(40), BinaryStrings(52), BinaryPalindromes(70), BinaryWords(45): bits past the 32nd", () => {
  const cases: [string, number[], bigint, (r: bigint) => number[]][] = [
    ["GrayCodes", [40], 2n ** 40n, (r) => digitsOf(r ^ (r >> 1n), 2, 40, 0)],
    ["BinaryStrings", [52], 2n ** 52n, (r) => digitsOf(r, 2, 52, 0)],
    ["BinaryWords", [45], 2n ** 45n, (r) => digitsOf(r, 2, 45, 0)],
    ["BinaryPalindromes", [70], 2n ** 35n, (r) => [...digitsOf(r, 2, 35, 0), ...digitsOf(r, 2, 35, 0).toReversed()]],
  ];
  for (const [head, p, total, reading] of cases) {
    const kernel = kernelFor(head);
    expect(kernel.count(p)).toBe(total);
    for (const r of [...edgeRanks(total), 2n ** 32n - 1n, ...Array.from({ length: 4 }, () => random(total))].filter(
      (r) => r < total,
    )) {
      const element = kernel.unrank(p, r);
      expect([head, r, element]).toEqual([head, r, reading(r)]);
      expect([head, r, kernel.rank(element, p)]).toEqual([head, r, r]);
    }
  }
});

test("Subsets and LabeledGraphs: a mask past 2^31 is not truncated to 32 bits", () => {
  const total = 2n ** 52n;
  for (const r of [...edgeRanks(total), 2n ** 32n - 1n, 2n ** 51n, ...Array.from({ length: 6 }, () => random(total))]) {
    const expected = bitPositions(r, 52);
    expect(SubsetUnrank(52, Number(r))).toEqual(expected);
    expect(SubsetRank(expected)).toBe(Number(r));
  }
  // LabeledGraphs(9): edge k of K_9 (pairs in lex order) is present when bit k of the rank is set.
  const pairs: number[][] = [];
  for (let u = 1; u < 9; u++) for (let v = u + 1; v <= 9; v++) pairs.push([u, v]);
  const kernel = kernelFor("LabeledGraphs");
  expect(kernel.count([9])).toBe(2n ** 36n);
  for (const r of [...edgeRanks(2n ** 36n), ...Array.from({ length: 6 }, () => random(2n ** 36n))]) {
    const expected = bitPositions(r, 36).map((i) => pairs[i - 1]);
    const element = kernel.unrank([9], r);
    expect([r, element]).toEqual([r, expected]);
    expect(kernel.rank(element, [9])).toBe(r);
  }
});

test("PhylogeneticTreeUnrank(16, 2819674067578180): a digit quotient that rounds up near 2^52", () => {
  // Digits d_3..d_n of radix 2k − 3, k = n least significant.
  const digits = (n: number, r: bigint): number[] => {
    const out = Array.from({ length: n - 2 }, () => 0);
    let rest = r;
    for (let k = n; k >= 3; k--) {
      out[k - 3] = Number(rest % BigInt(2 * k - 3));
      rest /= BigInt(2 * k - 3);
    }
    return out;
  };
  const family = allFamilies.filter(isEpsilFamily).find((f) => f.head === "PhylogeneticTrees")!;
  const epsil = epsilKernelOn(ce, family);
  const total = epsil.count([16]) as bigint;
  let product = 1n;
  for (let k = 3; k <= 16; k++) product *= BigInt(2 * k - 3);
  expect(total).toBe(product);
  for (const r of [2819674067578180n, total - 1n, total / 2n, ...Array.from({ length: 6 }, () => random(total))]) {
    const expected = digits(16, r);
    expect([r, PhylogeneticTreeUnrank(16, Number(r))]).toEqual([r, expected]);
    expect([r, epsil.unrank([16], r)]).toEqual([r, expected]);
  }
});

test("Binomial and CatalanNumber are exact up to 2^53", () => {
  const exact = (n: number, k: number): bigint => {
    let c = 1n;
    for (let i = 0; i < k; i++) c = (c * BigInt(n - i)) / BigInt(i + 1);
    return c;
  };
  const check = (n: number, k: number): void => {
    const want = exact(n, k);
    const got = Binomial(n, k);
    if (want <= MAX_SAFE) expect([n, k, got]).toEqual([n, k, Number(want)]);
    else expect([n, k, got > Number(MAX_SAFE)]).toEqual([n, k, true]);
  };
  for (let n = 0; n <= 100; n++) for (let k = 0; k <= n; k++) check(n, k);
  // Wide rows with a small k: the partial products pass 2^53 before the answer does.
  for (const [n, k] of [
    [1275, 6],
    [3000, 5],
    [100000, 3],
    [50, 25],
    [56, 28],
    [60, 30],
  ])
    check(n, k);
  expect(Binomial(1275, 6)).toBe(Number(exact(1275, 6)));
  for (let n = 0; n <= 40; n++) {
    const want = exact(2 * n, n) / BigInt(n + 1);
    if (want <= MAX_SAFE) expect([n, CatalanNumber(n)]).toEqual([n, Number(want)]);
    else expect([n, CatalanNumber(n) > Number(MAX_SAFE)]).toEqual([n, true]);
  }
});

test("floorDiv, modRank and ipow are exact on safe integers", () => {
  for (let i = 0; i < 400; i++) {
    const a = random(MAX_SAFE + 1n);
    const b = 1n + random(i % 2 === 0 ? 100n : 2n ** 40n);
    expect([a, b, floorDiv(Number(a), Number(b))]).toEqual([a, b, Number(a / b)]);
    expect([a, b, modRank(Number(a), Number(b))]).toEqual([a, b, Number(a % b)]);
    if (a % b !== 0n) expect([a, b, modRank(-Number(a), Number(b))]).toEqual([a, b, Number(b - (a % b))]);
  }
  for (const [base, exp] of [
    [3, 33],
    [5, 22],
    [7, 18],
    [10, 15],
    [39, 10],
    [2, 52],
    [6, 20],
  ])
    expect([base, exp, ipow(base, exp)]).toEqual([base, exp, Number(BigInt(base) ** BigInt(exp))]);
  expect(ipow(2, 1e9)).toBeGreaterThan(Number(MAX_SAFE));
  expect(ipow(1, 1e9)).toBe(1);
});
