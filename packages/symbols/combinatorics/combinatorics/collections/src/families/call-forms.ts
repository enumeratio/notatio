// Wolfram call forms that widen the ARG SHAPE of a few already-declared heads:
//
//   IntegerPartitions(n, k)          -- at most k parts
//   IntegerPartitions(n, {k})        -- exactly k parts
//   IntegerPartitions(n, All, parts) -- parts drawn only from the given list
//   IntegerPartitions(n, {kmin, kmax[, step]}) -- a part count in kmin, kmin+step, … ≤ kmax
//   IntegerPartitions(n, k, parts)   -- at most k parts, drawn from the list (any exact rationals)
//   SetPartitions(n, k)             -- exactly k blocks (Stirling numbers of the 2nd kind)
//   Subsets(n, k)                    -- at most k elements
//   Subsets(n, {k})                  -- exactly k elements
//   Subsets(n, {kmin, kmax})         -- size in [kmin, kmax]
//   Subsets(n, {kmin, kmax, step})   -- size in the arithmetic range kmin, kmin+step, …
//
// (GroupOrder(SymmetricGroup(n)) -> n! is a sibling of these but lives in
// packages/symbols/algebras/groupalgebra/src/declare.ts instead -- GroupOrder is GroupAlgebra's head, and
// wrapping it there sidesteps a declare-order dependency between the two packages; see the
// comment on that wrapOperator call for why.)
//
// declareFamilies() (./declare.ts) gives every family ONE fixed paramCount and a
// collection built from ITS kernel alone -- there is no per-call branching on arg shape.
// Rather than teach `FamilyKernel`/declare.ts a variable-arity contract every other family
// would have to opt out of, this module widens the signature of the few heads that need
// it (`widenSignature`, same as any other library extending a call form) and replaces
// their `collection` handlers in place with a small dispatcher that reads the actual call
// and routes to the SAME rank/unrank/valid kernels the fixed-arity heads already use --
// never a reimplementation. This is the "small extension" the sibling families don't pay
// for, confined to the one file that needs it.
import {
  bigRationalAt,
  type Engine,
  type Expr,
  extendHead,
  type HeadPatch,
  integerAt,
  isNumber,
  operandsOf,
  partsOf,
  stringAt,
  symbolNameOf,
  widenSignature,
  wrapOperator,
} from "@notatio/engine";
import { carrierTypeForName } from "@notatio/structures";
import {
  BellB,
  IsSetPartitionOf,
  KPartPartitionCount,
  IntegerPartitionKUnrank,
  IntegerPartitionUnrank,
  IsPartitionOf,
  PartitionsP,
  RgsToBlocks,
  RgsUnrank,
  SetPartitionsIntoKBlocksUnrank,
  StirlingS2,
} from "./kernels-combinatorics.ts";
import { partsInSet } from "../../../partitions/src/families/partitions.ts";
import { subsetsOfSizeAtMost } from "./closed-forms.ts";
import { kSubsetsFamily, subsetsFamily } from "./core.ts";
import { kernelOn } from "./epsil.ts";
import { asBlockList, asIntList, type Boxed, blocksMJ, type FamilyKernel, listMJ } from "./types.ts";

type CollectionHandlers = NonNullable<HeadPatch["collection"]>;

type BoxInput = Parameters<Engine["box"]>[0];
const asBoxed = (c: Expr): Boxed => c as unknown as Boxed;

/** A fully-resolved call: closed over its params, ready to count/unrank/validate.
 *  `encode`, when present, overrides the family-wide MathJSON encoder for this one
 *  resolution -- used by the explicit-list call forms (`Subsets(list)`,
 *  `SetPartitions(list)`), where the family's integer kernel still unranks POSITIONS
 *  1..n, but each position has to print as the list's own element at that position
 *  rather than as the bare integer. */
interface Resolved<E> {
  readonly count: number;
  /** The count as an exact integer, when `count` (a double) is past 2^53 and rounds it. */
  readonly exact?: bigint;
  unrank(r: number): E;
  valid(e: unknown): boolean;
  encode?: (e: E) => unknown;
  /** Likewise for reading a member back, for `valid`. */
  decode?: (b: Boxed) => unknown;
}

/** Build `CollectionHandlers` that re-resolve the kernel from the call's actual operands
 *  on every access -- `resolve` returns `undefined` for a shape none of the call forms
 *  recognise, which reads as the empty collection rather than throwing. */
function polyCollection<E>(
  ce: Engine,
  encode: (e: E) => unknown,
  decode: (b: Boxed) => unknown,
  resolve: (ops: readonly Expr[]) => Resolved<E> | undefined,
  own?: CollectionHandlers,
  declines: (ops: readonly Expr[]) => boolean = () => false,
): CollectionHandlers {
  const opsOf = (c: Expr) => operandsOf(c);
  const element = (res: Resolved<E>, i: number): Expr => ce.box((res.encode ?? encode)(res.unrank(i)) as BoxInput);
  return {
    // A double past 2^53 is rounded: unknown to the engine, never a wrong count.
    count: (c) => {
      if (declines(opsOf(c))) return undefined;
      const total = resolve(opsOf(c))?.count ?? 0;
      return total > Number.MAX_SAFE_INTEGER ? undefined : total;
    },
    // A call whose parts are not sound yet has no known size: it is neither empty nor finite.
    isFinite: (c) => !declines(opsOf(c)),
    isLazy: () => true,
    isEnumerable: (c) => !declines(opsOf(c)),
    isEmpty: (c) => !declines(opsOf(c)) && (resolve(opsOf(c))?.count ?? 0) === 0,
    iterator: (c) => {
      const res = declines(opsOf(c)) ? undefined : resolve(opsOf(c));
      const total = res?.count ?? 0;
      let i = 0;
      return {
        next: () =>
          res !== undefined && i < total ? { value: element(res, i++), done: false } : { value: undefined, done: true },
      };
    },
    at: (c, index) => {
      // A row past 2^53 arrives as digits: the family's own `at` takes them for its plain call, `Head(n)`.
      if (typeof index !== "number") {
        const ops = opsOf(c);
        return ops.length === 1 && integerAt(ops[0]) !== undefined ? own?.at?.(c, index) : undefined;
      }
      const res = resolve(opsOf(c));
      if (res === undefined) return undefined;
      const total = res.count;
      const i = index < 0 ? total + index + 1 : index;
      return i < 1 || i > total ? undefined : element(res, i - 1);
    },
    contains: (c, target) => {
      const res = resolve(opsOf(c));
      return res === undefined ? false : res.valid((res.decode ?? decode)(asBoxed(target)));
    },
  };
}

// ─── IntegerPartitions(n) / (n, k) / (n, {k}) / (n, All, parts) ────────────────────────

function isValidAtMostKParts(e: unknown, n: number, k: number): boolean {
  if (!Array.isArray(e) || e.length > k) return false;
  let sum = 0;
  let prev = Number.POSITIVE_INFINITY;
  for (const x of e) {
    if (typeof x !== "number" || !Number.isInteger(x) || x < 1 || x > prev) return false;
    sum += x;
    prev = x;
  }
  return sum === n;
}

function resolveIntegerPartitions(ops: readonly Expr[]): Resolved<number[]> | undefined {
  const n = integerAt(ops[0]);
  if (n === undefined) return undefined;

  if (ops.length <= 1) {
    return {
      count: PartitionsP(n),
      unrank: (r) => IntegerPartitionUnrank(n, r),
      valid: (e) => IsPartitionOf(e as number[], n),
    };
  }

  const second = ops[1];
  if (second === undefined) return undefined;

  if (ops.length === 2) {
    if (second.operator === "List") {
      const kOps = operandsOf(second);
      if (kOps.length === 2 || kOps.length === 3) return resolvePartCountRange(n, kOps);
      // Exactly k parts: PartitionsIntoKParts' own kernel, unchanged.
      if (kOps.length !== 1) return undefined;
      const k = integerAt(kOps[0]);
      if (k === undefined || k < 0) return undefined;
      return {
        count: KPartPartitionCount(n, k),
        unrank: (r) => IntegerPartitionKUnrank(n, k, r),
        valid: (e) => IsPartitionOf(e as number[], n, k),
      };
    }
    // At most k parts: partitions of n into ≤ k parts ↔ partitions of n+k into EXACTLY k
    // positive parts, by adding 1 to each of the k parts (padding shorter ones with 0
    // first) -- a classic bijection that also preserves the largest-part-first order
    // IntegerPartitions(n) itself enumerates in, once the added 1s are stripped back off
    // and any resulting 0 parts dropped. Reuses PartitionsIntoKParts' kernel verbatim.
    const k = integerAt(second);
    if (k === undefined || k < 0) return undefined;
    return {
      count: KPartPartitionCount(n + k, k),
      unrank: (r) =>
        IntegerPartitionKUnrank(n + k, k, r)
          .map((part) => part - 1)
          .filter((part) => part > 0),
      valid: (e) => isValidAtMostKParts(e, n, k),
    };
  }

  if (ops.length === 3) {
    // IntegerPartitions(n, All, parts): parts drawn only from the given list -- the same
    // partsInSet(inSet) DP that OddPartitions/PrimePartitions/… already use (partitions.ts),
    // instantiated on `parts.includes` instead of a fixed predicate.
    const listArg = ops[2];
    if (listArg === undefined || listArg.operator !== "List") return undefined;
    if (symbolNameOf(second) !== "All") {
      const k = integerAt(second);
      return k === undefined ? undefined : resolveBoundedParts(n, k, listArg);
    }
    const allowedOps = operandsOf(listArg).map((op) => integerAt(op));
    // Without a positive integer every time, there are infinitely many ways (or the DP never ends).
    if (allowedOps.some((v) => v === undefined || v < 1)) return undefined;
    const allowed = new Set(allowedOps as number[]);
    const kernel = partsInSet((s) => allowed.has(s));
    return {
      count: kernel.count(n),
      unrank: (r) => kernel.unrank(n, r),
      valid: (e) => kernel.valid(e, n),
    };
  }

  return undefined;
}

// ─── IntegerPartitions(n, {kmin, kmax[, step]}) and (n, k, parts) ───────────────────────
// No counting kernel behind these two, so the answers are listed up front (and remembered:
// `resolve` runs on every access) and the call is held when there would be too many.

const LISTED_CAP = 50_000;
const listed = new Map<string, number[][] | undefined>();
function remembered(key: string, build: () => number[][] | undefined): number[][] | undefined {
  if (!listed.has(key)) {
    if (listed.size >= 32) listed.delete(listed.keys().next().value!);
    listed.set(key, build());
  }
  return listed.get(key);
}

const sameList = (a: readonly unknown[], b: readonly unknown[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i]);

const isInfinity = (e: Expr | undefined): boolean =>
  e !== undefined && (symbolNameOf(e) === "PositiveInfinity" || e.re === Number.POSITIVE_INFINITY);

/** Partitions of `n` into a number of parts in `kmin, kmin+step, …` up to `kmax`, largest first. */
function resolvePartCountRange(n: number, kOps: readonly Expr[]): Resolved<number[]> | undefined {
  const kmin = integerAt(kOps[0]);
  const kmax = isInfinity(kOps[1]) ? n : integerAt(kOps[1]);
  const step = kOps.length === 3 ? integerAt(kOps[2]) : 1;
  if (kmin === undefined || kmax === undefined || step === undefined || kmin < 0 || step < 1) return undefined;
  const ks: number[] = [];
  for (let k = kmin; k <= Math.min(kmax, n); k += step) ks.push(k);
  const all = remembered(`range:${n}:${ks.join(",")}`, () => {
    if (ks.reduce((total, k) => total + KPartPartitionCount(n, k), 0) > LISTED_CAP) return undefined;
    return ks
      .flatMap((k) => Array.from({ length: KPartPartitionCount(n, k) }, (_, r) => IntegerPartitionKUnrank(n, k, r)))
      .toSorted((a, b) => {
        for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return b[i]! - a[i]!;
        return b.length - a.length;
      });
  });
  if (all === undefined) return undefined;
  return {
    count: all.length,
    unrank: (r) => all[r]!,
    valid: (e) => IsPartitionOf(e as number[], n) && ks.includes((e as number[]).length),
  };
}

/** Partitions of `n` into at most `k` parts, each one of `partsList`'s (exact rationals, negatives
 *  included), ordered the way Wolfram does: the list's last entry ranks first. */
function resolveBoundedParts(n: number, k: number, partsList: Expr): Resolved<number[]> | undefined {
  if (k < 0) return undefined;
  const given = operandsOf(partsList);
  const rationals = given.map((part) => bigRationalAt(part));
  if (rationals.some((r) => r === undefined || r[0] === 0n)) return undefined;
  const ranked = rationals.map((r, i) => ({ r: r!, json: given[i]!.json })).toReversed();
  if (new Set(ranked.map(({ r }) => `${r[0]}/${r[1]}`)).size !== ranked.length) return undefined;
  const denominator = ranked.reduce((d, { r }) => (d * r[1]) / gcd(d, r[1]), 1n);
  const sizes = ranked.map(({ r }) => (r[0] * denominator) / r[1]);
  const key = `parts:${n}:${k}:${ranked.map(({ r }) => `${r[0]}/${r[1]}`).join(",")}`;
  const all = remembered(key, () => {
    const found: number[][] = [];
    const counts = ranked.map(() => 0);
    let visited = 0;
    const place = (i: number, slots: number, remaining: bigint): boolean => {
      if (++visited > LISTED_CAP * 8) return false;
      if (i === sizes.length) {
        if (remaining !== 0n) return true;
        if (found.length >= LISTED_CAP) return false;
        found.push(counts.flatMap((count, part) => Array.from({ length: count }, () => part)));
        return true;
      }
      for (let count = slots; count >= 0; count--) {
        counts[i] = count;
        if (!place(i + 1, slots - count, remaining - BigInt(count) * sizes[i]!)) return false;
      }
      counts[i] = 0;
      return true;
    };
    return place(0, k, BigInt(n) * denominator) ? found : undefined;
  });
  if (all === undefined) return undefined;
  const whole = ranked.every(({ r }) => r[1] === 1n && r[0] > 0n);
  const keys = ranked.map(({ json }) => JSON.stringify(json));
  // Positive integers are partitions in the family's own sense, so they answer as its members;
  // anything else answers as a plain list, read back through the part's position in the ranking.
  return whole
    ? {
        count: all.length,
        unrank: (r) => all[r]!.map((part) => Number(ranked[part]!.r[0])),
        valid: (e) =>
          all.some((a) =>
            sameList(
              a.map((part) => Number(ranked[part]!.r[0])),
              e as number[],
            ),
          ),
      }
    : {
        count: all.length,
        unrank: (r) => all[r]!,
        valid: (e) => all.some((a) => sameList(a, e as number[])),
        encode: (e) => ["List", ...e.map((part) => ranked[part]!.json)],
        decode: (b) => operandsOf(b as unknown as Expr).map((part) => keys.indexOf(JSON.stringify(part.json))),
      };
}

/** The most tuples `Tuples(list, k)` builds eagerly. */
const MAX_LIST_TUPLES = 100_000;

const gcd = (a: bigint, b: bigint): bigint => (b === 0n ? a : gcd(b, a % b));

// ─── SetPartitions(n) / (n, k) ──────────────────────────────────────────────────────────

/** The elements of any finite collection ops[0] denotes -- a `List`, but also `Range(...)`
 *  or any other lazy indexed collection -- materialized via `.each()`. `undefined` for
 *  anything that isn't a finite collection at all (an integer n, a free symbol, …), which
 *  is what lets the caller fall through to the plain integer-n family form. `.isCollection`
 *  is false for a bare number, so this never mistakes `Subsets(4)` for a 1-collection call. */
function elementsOf(expr: Expr | undefined): readonly Expr[] | undefined {
  if (expr === undefined || expr.isCollection !== true) return undefined;
  if (expr.isFiniteCollection === false) return undefined;
  return [...expr.each()];
}

/** `SetPartitions(list)`: the same RGS unranking as `SetPartitions(n)` over the list's
 *  positions 1..n, with each position printed as the list's own element there instead of
 *  the bare position -- `encode` overrides `blocksMJ` for this one resolution. */
function resolveSetPartitionsOfList(elements: readonly Expr[]): Resolved<number[][]> {
  const n = elements.length;
  return {
    count: BellB(n),
    unrank: (r) => RgsToBlocks(RgsUnrank(n, r)),
    valid: (e) => Array.isArray(e) && IsSetPartitionOf(e as number[][], n),
    encode: (blocks) => ["List", ...blocks.map((block) => ["List", ...block.map((i) => elements[i - 1]!.json)])],
  };
}

function resolveSetPartitions(ops: readonly Expr[]): Resolved<number[][]> | undefined {
  if (ops.length === 1) {
    const elements = elementsOf(ops[0]);
    if (elements !== undefined) return resolveSetPartitionsOfList(elements);
  }

  const n = integerAt(ops[0]);
  if (n === undefined) return undefined;

  if (ops.length <= 1) {
    return {
      count: BellB(n),
      unrank: (r) => RgsToBlocks(RgsUnrank(n, r)),
      valid: (e) => IsSetPartitionOf(e as number[][], n),
    };
  }

  // Exactly k blocks -- Stirling numbers of the second kind, SetPartitionsIntoKBlocks' own kernel.
  const k = integerAt(ops[1]);
  if (k === undefined || k < 0) return undefined;
  return {
    count: StirlingS2(n, k),
    unrank: (r) => RgsToBlocks(SetPartitionsIntoKBlocksUnrank(n, k, r)),
    valid: (e) => IsSetPartitionOf(e as number[][], n, k),
  };
}

// ─── Subsets(n) / (n, k) / (n, {k}) / (n, {kmin, kmax}) / (n, {kmin, kmax, step}) ──────
// Graded by size, lex within a size: the Epsil families' own kernels (./closed-forms.ts), so
// every call form lists subsets in the order `Subsets(n)` does.

/** The subset kernels on one engine. */
interface SubsetKernels {
  readonly all: FamilyKernel;
  readonly ofSize: FamilyKernel;
  readonly atMost: FamilyKernel;
}

// The declared families themselves: generated code is keyed by the definition's hash, and a copy
// that differs (the `bigSamples`) misses it and compiles or interprets on every row.
const subsetKernels = (ce: Engine): SubsetKernels => ({
  all: kernelOn(ce, subsetsFamily),
  ofSize: kernelOn(ce, kSubsetsFamily),
  atMost: kernelOn(ce, subsetsOfSizeAtMost({ head: "SubsetsOfSizeAtMost", params: ["_n", "_k"] })),
});

/** A kernel count as `Resolved.exact`: a bigint is exact, a plain number only below 2^53. */
const exactOf = (total: bigint | number): { exact?: bigint } =>
  typeof total === "bigint" ? { exact: total } : Number.isSafeInteger(total) ? { exact: BigInt(total) } : {};

/** A kernel at `p` as a call form's resolution. */
const resolvedFrom = (kernel: FamilyKernel, p: number[], encode?: (e: number[]) => unknown): Resolved<number[]> => ({
  count: Number(kernel.count(p)),
  ...exactOf(kernel.count(p)),
  unrank: (r) => kernel.unrank(p, BigInt(r)) as number[],
  valid: (e) => kernel.valid(e, p),
  ...(encode === undefined ? {} : { encode }),
});

/** Subsets of {1,…,n} whose size lands in `sizes`: the size blocks in turn, each lex. */
function subsetsInSizes(kernels: SubsetKernels, n: number, sizes: readonly number[]): Resolved<number[]> {
  const blocks = sizes.map((k) => [k, Number(kernels.ofSize.count([n, k]))] as const);
  const exacts = sizes.map((k) => kernels.ofSize.count([n, k]));
  return {
    count: blocks.reduce((total, [, c]) => total + c, 0),
    ...(exacts.every((c) => typeof c === "bigint" || Number.isSafeInteger(c))
      ? { exact: exacts.reduce<bigint>((total, c) => total + BigInt(c), 0n) }
      : {}),
    unrank: (r) => {
      let left = r;
      for (const [k, c] of blocks) {
        if (left < c) return kernels.ofSize.unrank([n, k], BigInt(left)) as number[];
        left -= c;
      }
      return [];
    },
    valid: (e) => Array.isArray(e) && sizes.includes(e.length) && kernels.ofSize.valid(e, [n, e.length]),
  };
}
/** sizes kmin, kmin+step, … not exceeding kmax (Wolfram's Subsets(list, {kmin,kmax,dn})). */
function sizesInRange(kmin: number, kmax: number, step: number): number[] {
  const sizes: number[] = [];
  if (step <= 0) return sizes;
  for (let k = kmin; k <= kmax; k += step) sizes.push(k);
  return sizes;
}

/** Elements over 1..n go through `wrapElement` -- Finset when the carrier is declared, the bare
 *  list otherwise. A list's own subsets are over its positions 1..n, printed as the list's
 *  elements, and stay unwrapped: they are the original list's values, not a Finset's 1..n. */
function resolveSubsets(
  ce: Engine,
  kernels: SubsetKernels,
  ops: readonly Expr[],
  wrapElement: (n: number, idxs: number[]) => unknown,
): Resolved<number[]> | undefined {
  // `Subsets(f(a, b, c))` for any other head: its operands are the elements, and each subset
  // is rebuilt under `f` (`Add()` for the empty one), as Wolfram's `Subsets[f[a, b, c]]` does.
  const listed = elementsOf(ops[0]);
  const call = ops[0];
  const operands =
    listed === undefined && call !== undefined && !isNumber(call) && stringAt(call) === undefined
      ? partsOf(ce, call)
      : undefined;
  const elements = listed ?? (operands !== undefined && operands.length > 0 ? operands : undefined);
  const n = elements !== undefined ? elements.length : integerAt(ops[0]);
  if (n === undefined) return undefined;
  const subsetHead = listed === undefined ? call?.operator : "List";
  const encode =
    elements !== undefined
      ? (idxs: number[]) => [subsetHead, ...idxs.map((i) => elements[i - 1]!.json)]
      : (idxs: number[]) => wrapElement(n, idxs);

  if (ops.length <= 1) return resolvedFrom(kernels.all, [n], encode);

  const second = ops[1];
  if (second === undefined) return undefined;

  if (second.operator === "List") {
    const listOps = operandsOf(second).map((op) => integerAt(op));
    if (listOps.some((v) => v === undefined) || listOps.length === 0 || listOps.length > 3) {
      return undefined;
    }
    const vals = listOps as number[];
    // Exactly k -- KSubsets' own kernel.
    if (vals.length === 1) return resolvedFrom(kernels.ofSize, [n, vals[0]!], encode);
    const [kmin, kmax, step = 1] = vals;
    return { ...subsetsInSizes(kernels, n, sizesInRange(kmin!, kmax!, step!)), encode };
  }

  // At most k -- SubsetsOfSizeAtMost' own kernel.
  const k = integerAt(second);
  if (k === undefined || k < 0) return undefined;
  return resolvedFrom(kernels.atMost, [n, k], encode);
}

// ─── wiring ─────────────────────────────────────────────────────────────────────────────

/** Replace `head`'s `collection` handlers -- a no-op if `head` isn't declared on `ce`
 *  (e.g. a test engine that only runs declareFamilies, or GroupOrder's owning package
 *  not being loaded), matching widenSignature's own quiet no-op in that case. */
function setCollection(ce: Engine, head: string, handlers: (own?: CollectionHandlers) => CollectionHandlers): void {
  const definition = ce.lookupDefinition(head) as { operator?: { collection?: CollectionHandlers } } | undefined;
  extendHead(ce, head, { collection: handlers(definition?.operator?.collection) });
}

/** Declare the widened call forms. Call AFTER declareFamilies (IntegerPartitions,
 *  SetPartitions and Subsets must already be declared) -- declareCollections does. Each
 *  widened head's carrier type, when it has one, is read back from `ce`'s own registry
 *  (`carrierTypeForName`) rather than passed in -- self-contained per head, since
 *  IntegerPartitions/SetPartitions/Subsets are each declared, and typed, before this runs. */
export function declareCallForms(ce: Engine): void {
  // Typed by its carrier when it has one: `IntegerPartition([3, 1])`, as the plain family is.
  const partition = carrierTypeForName(ce, "IntegerPartition");
  widenSignature(ce, "IntegerPartitions", `(integer, any?, any?) -> list<${partition ?? "list<integer>"}>`);
  setCollection(ce, "IntegerPartitions", (own) =>
    partition === undefined
      ? polyCollection(ce, listMJ, asIntList, resolveIntegerPartitions, own)
      : polyCollection(
          ce,
          (e: number[]) => ["IntegerPartition", listMJ(e)],
          (b) => asIntList((b as unknown as Expr).operator === "IntegerPartition" ? b.ops![0]! : b),
          resolveIntegerPartitions,
          own,
        ),
  );

  // A shape none of the call forms read holds the call, not the empty collection.
  wrapOperator(
    ce,
    ["IntegerPartitions", 1],
    (ops) => ops.length > 1 && resolveIntegerPartitions(ops) === undefined,
    () => () => undefined,
  );

  // `any` on the first parameter admits `SetPartitions(list)` / `Subsets(list)` -- an
  // explicit list of elements, not just the family's integer index n -- alongside the
  // plain integer form; resolveSetPartitions/resolveSubsets dispatch on which it got.
  // Over 1..n, typed by its carrier when it has one; over an explicit list, blocks of those
  // elements, which no carrier holds.
  const setPartition = carrierTypeForName(ce, "SetPartition");
  widenSignature(
    ce,
    "SetPartitions",
    setPartition === undefined
      ? "(integer | collection<any>, integer?) -> list<list<list<any>>>"
      : `(integer | collection<any>, integer?) -> list<${setPartition} | list<list<any>>>`,
  );
  setCollection(ce, "SetPartitions", (own) =>
    setPartition === undefined
      ? polyCollection(ce, blocksMJ, asBlockList, resolveSetPartitions, own)
      : polyCollection(
          ce,
          (blocks: number[][]) => ["SetPartition", blocksMJ(blocks)],
          (b) => asBlockList((b as unknown as Expr).operator === "SetPartition" ? b.ops![0]! : b),
          resolveSetPartitions,
          own,
        ),
  );

  // Typed by its carrier when it has one, over 1..n; the list form stays untyped (see
  // resolveSubsets's comment) -- same split SetPartitions makes above.
  const finset = carrierTypeForName(ce, "Finset");
  widenSignature(
    ce,
    "Subsets",
    finset === undefined
      ? "(integer | collection<any> | expression, (integer | list<integer>)?) -> list<list<any>>"
      : `(integer | collection<any> | expression, (integer | list<integer>)?) -> list<${finset} | list<any>>`,
  );
  const kernels = subsetKernels(ce);
  const wrapSubset = (n: number, idxs: number[]): unknown =>
    finset === undefined ? listMJ(idxs) : ["Finset", ["Tuple", n, listMJ(idxs)]];
  setCollection(ce, "Subsets", (own) =>
    polyCollection(
      ce,
      listMJ,
      (b) =>
        asIntList(
          (finset !== undefined && (b as unknown as Expr).operator === "Finset"
            ? (b.ops![0]!.ops![b.ops![0]!.ops!.length - 1]! as Boxed)
            : b) as never,
        ),
      (ops) => resolveSubsets(ce, kernels, ops, wrapSubset),
      own,
      // `Subsets(a + b)`: the operands of a sum of untyped symbols are not elements yet.
      (ops) => {
        const call = ops[0];
        return (
          call !== undefined &&
          !isNumber(call) &&
          stringAt(call) === undefined &&
          call.isCollection !== true &&
          Array.isArray((call as { ops?: unknown }).ops) &&
          partsOf(ce, call) === undefined
        );
      },
    ),
  );

  // `Permutations(n)`: the permutations of [n], the family `SymmetricGroup(n)` already is.
  // compute-engine's own `Permutations` takes a collection (the permutations of a given
  // list), so this is one more arm beside it, not a replacement: an integer is never a
  // collection, and the native arms still answer everything else.
  const permutationType = carrierTypeForName(ce, "Permutation");
  extendHead(ce, "Permutations", {
    addSignature: `(integer<0..>) -> indexed_collection<${permutationType ?? "list<integer>"}>`,
  });
  // The joined signature types `Permutations(5)` as native's `list<list<integer>>` (0.204.5), so `At(Permutations(5), 3)`
  // is a `list<integer>` and a statistic over a permutation (`CycleCount`) rejects it. An integer operand is the family
  // it evaluates to, so it is written as that at canonicalization, where its type is the carrier's.
  {
    const operator = (ce.lookupDefinition("Permutations") as { operator?: { canonical?: unknown } } | undefined)
      ?.operator;
    const native = operator?.canonical as
      | ((ops: readonly Expr[], options: unknown) => Expr | null | undefined)
      | undefined;
    extendHead(ce, "Permutations", {
      canonical: (ops: readonly Expr[], options: unknown) =>
        ops.length === 1 && (integerAt(ops[0]!) ?? -1) >= 0
          ? ce.function("SymmetricGroup", [ce.number(integerAt(ops[0]!)!)])
          : native?.(ops, options),
      compile: "builtin",
    } as never);
  }
  wrapOperator(
    ce,
    ["Permutations"],
    (ops) => ops.length === 1 && (integerAt(ops[0]) ?? -1) >= 0,
    () => (ops) => ce.function("SymmetricGroup", [ce.number(integerAt(ops[0])!)]),
  );

  // Count past 2^53 is an exact integer, never a rounded double: the collection handlers
  // above decline there, and these two forms know the exact count.
  const BIG = BigInt(Number.MAX_SAFE_INTEGER);
  const exactSubsets = (call: Expr): bigint | undefined => {
    const exact = resolveSubsets(ce, kernels, operandsOf(call), wrapSubset)?.exact;
    return exact !== undefined && exact > BIG ? exact : undefined;
  };
  // Permutations of a list of distinct elements (or a Range): n!.
  const exactPermutations = (call: Expr): bigint | undefined => {
    const arg = operandsOf(call)[0];
    if (arg === undefined || operandsOf(call).length !== 1) return undefined;
    const items = arg.operator === "List" ? operandsOf(arg) : undefined;
    const n = items?.length ?? (arg.operator === "Range" ? arg.count : undefined);
    if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 19 || n > 10_000) return undefined;
    if (items !== undefined && new Set(items.map((item) => JSON.stringify(item.json))).size !== n) return undefined;
    let total = 1n;
    for (let i = 2n; i <= BigInt(n); i++) total *= i;
    return total;
  };
  wrapOperator(
    ce,
    ["Count", 1],
    (ops) =>
      ops.length === 1 &&
      ((ops[0].operator === "Subsets" && exactSubsets(ops[0]) !== undefined) ||
        (ops[0].operator === "Permutations" && exactPermutations(ops[0]) !== undefined)),
    () => (ops) => ce.number(ops[0].operator === "Subsets" ? exactSubsets(ops[0])! : exactPermutations(ops[0])!),
    1,
  );

  // `Tuples(list, k)`: the k-tuples of the list's own elements, a plain List as in Wolfram
  // (the lazy `Tuples(n, k)` over 1..n is untouched). Past the cap the call holds.
  extendHead(ce, "Tuples", { addSignature: "(list<any>, integer<0..>) -> list<list<any>>" });
  wrapOperator(
    ce,
    ["Tuples"],
    (ops) => ops.length === 2 && ops[0].operator === "List" && (integerAt(ops[1]) ?? -1) >= 0,
    () => (ops) => {
      const items = operandsOf(ops[0]);
      const k = integerAt(ops[1])!;
      const total = items.length ** k;
      if (total > MAX_LIST_TUPLES) return undefined;
      return ce.function(
        "List",
        Array.from({ length: total }, (_, r) =>
          ce.function(
            "List",
            Array.from({ length: k }, (_, i) => items[Math.floor(r / items.length ** (k - 1 - i)) % items.length]!),
          ),
        ),
      );
    },
  );

  // GroupOrder(SymmetricGroup(n)) -> n! is wired from packages/symbols/algebras/groupalgebra/src/declare.ts
  // (the package that declares GroupOrder), not here: this module and groupalgebra declare
  // in different orders depending on which engine composes them (census/engine.ts declares
  // groupalgebra before collections; reference/scripts/engines.ts the other way around),
  // and wrapOperator needs GroupOrder's OWN definition to already exist at the point it
  // attaches. Declaring the wrap next to GroupOrder itself sidesteps the ordering
  // entirely -- SymmetricGroup only needs to exist by the time someone actually calls
  // GroupOrder(SymmetricGroup(n)), long after every library has finished declaring.
}
