// What compile-families.ts does to each Epsil family: compile its definitions (count, unrank,
// rank, valid) to JavaScript with compute-engine's own compiler, and keep the operations whose
// compiled code agrees with the interpreter on a sample. Split from the script so that only the
// processes doing the work load the families.

import type { Engine } from "@notatio/engine";
import { bareEngine } from "@notatio/engine/testing";
import { compileTyped } from "@notatio/engine/compiled";
import { compileBigint, fromBigint, toBigint } from "@notatio/engine/compiled-bigint";
import { evaluateEpsil } from "@notatio/structures";
import {
  elementJson,
  elementOf,
  type EpsilFamily,
  evaluateTables,
  familyHash,
  integerOf,
  isEpsilFamily,
  OPERATIONS,
  type Operation,
  operationsOf,
  operationTypes,
} from "../collections/src/families/epsil.ts";
import { allFamilies } from "../collections/src/families/index.ts";
import { familySourceHash } from "./verdicts.ts";
import { noVerdicts, type Verdicts } from "../src/statistics/generate-compiled.ts";

export interface Entry {
  readonly head: string;
  readonly hash: string;
  readonly code: Partial<Record<Operation, string>>;
  readonly interpreted: readonly Operation[];
  /** The BigInt-compiled code of the operations that compile, for a family with `bigSamples`. */
  readonly big: Partial<Record<Operation, string>>;
  /** Operations whose BigInt code disagreed with the interpreter. */
  readonly bigInterpreted: readonly Operation[];
}

type Run = (vars: Record<string, unknown>) => unknown;

/** Params each in 0..4 and summing to at most 6: the small fibers compiled code is checked on. */
function sampleParams(count: number): number[][] {
  if (count === 0) return [[]];
  return sampleParams(count - 1).flatMap((p) =>
    [0, 1, 2, 3, 4].filter((x) => p.reduce((a, b) => a + b, x) <= 6).map((x) => [...p, x]),
  );
}

/**
 * Fibers of the sample that the interpreter takes tens of seconds over (cold, on one core), checked
 * only in the nightly sweep (tests/compiled-families.test.ts, DEEP_TESTS), not at every build: head
 * to fibers. List one here when a definition's interpreter cost warrants it; the smaller fibers of
 * the same head stay in the build.
 */
const DEEP_FIBERS: Readonly<Record<string, readonly (readonly number[])[]>> = {
  SeparablePermutations: [[4]],
  SkewStandardTableaux: [[4]],
  NonCrossingCycleSupportPermutations: [[4]],
};

/** The heads that have fibers in the nightly sweep. */
export const deepHeads = Object.keys(DEEP_FIBERS);

const isDeep = (head: string, p: readonly number[]): boolean =>
  DEEP_FIBERS[head]?.some((q) => q.length === p.length && q.every((x, i) => x === p[i])) ?? false;

/** The fibers a build checks, and those left to the nightly sweep. */
export const fibersOf = (family: EpsilFamily, deep: boolean): number[][] =>
  sampleParams(family.paramCount).filter((p) => isDeep(family.head, p) === deep);

/** The ranks sampled in a fiber with no end: the first few, some between, and the last ones whose term a double
 *  holds exactly. The last is found by doubling the rank until its term is out of reach (a fold over the
 *  ranks costs what the rank does), then bisecting, with the interpreter; a rank the family declines isn't tried. */
function unboundedRanks(ce: Engine, family: EpsilFamily, bind: Record<string, unknown>): bigint[] {
  const safe = (r: bigint): boolean => {
    const term = elementOf(evaluateEpsil(ce, family.epsil.unrank, { ...bind, _r: Number(r) }));
    return typeof term === "number" && Number.isSafeInteger(term);
  };
  const params = family.params.map((name) => Number(bind[name]));
  const reached = (r: bigint): boolean => family.early?.unrank?.(r, params) !== "decline";
  const ranks = new Set<bigint>([0n, 1n, 2n, 3n, 5n, 8n, 12n, 15n]);
  const top = 2n ** 53n - 1n;
  // The farthest rank tried: the top, or the last one the family answers.
  let limit = top;
  if (!reached(limit)) {
    let [near, far] = [0n, top];
    while (near + 1n < far) {
      const mid = (near + far) / 2n;
      if (reached(mid)) near = mid;
      else far = mid;
    }
    limit = near;
  }
  let [low, high] = [0n, 16n];
  while (high <= limit && safe(high)) [low, high] = [high, high * 2n];
  if (high > limit) {
    if (safe(limit)) {
      // Every rank tried has a term a double holds: a constant or slow sequence, or one that is reached no farther.
      for (const r of [limit / 3n, limit]) ranks.add(r);
      return [...ranks];
    }
    high = limit;
  }
  while (low + 1n < high) {
    const mid = (low + high) / 2n;
    if (safe(mid)) low = mid;
    else high = mid;
  }
  for (const r of [low - 2n, low - 1n, low, low / 2n, low / 7n, low / 1000n, 12345n])
    if (r >= 0n && r <= low) ranks.add(r);
  // The first few ranks are only sampled where their terms are safe.
  return [...ranks].filter((r) => r <= low);
}

/** A member one entry away from itself, which the family may or may not contain. It has the element's type, since
 *  compiled code is handed only elements of it: the empty element's neighbour is one entry, or one row of one entry
 *  for a family of blocks. */
const nearMiss = (element: unknown, blocks = false): unknown =>
  Array.isArray(element)
    ? element.length > 0
      ? [nearMiss(element[0]), ...element.slice(1)]
      : blocks
        ? [[1]]
        : [1]
    : typeof element === "bigint"
      ? element + 1n
      : Number(element) + 1;

/**
 * Whether each operation's compiled code gives the interpreter's answers over the sample: the
 * count, the element at the first, middle and last ranks, their ranks, and membership of each
 * and of a near miss, and the table the others read, where there is one. Compiled code is
 * otherwise trusted below 2^53, so a miscompile would answer wrong silently.
 */
export function disagreements(
  ce: Engine,
  family: EpsilFamily,
  runs: Partial<Record<Operation, Run>>,
  fibers: readonly (readonly number[])[] = fibersOf(family, false),
): Operation[] {
  const wrong = new Set<Operation>();
  const attempt = (run: Run, vars: Record<string, unknown>): unknown => {
    try {
      return run(vars);
    } catch {
      return undefined;
    }
  };
  for (const p of fibers) {
    const params = Object.fromEntries(family.params.map((name, i) => [name, p[i]]));
    // The table the other definitions read: the interpreter's to the interpreter, as plain numbers to compiled code.
    const table = family.epsil.tables === undefined ? undefined : evaluateTables(ce, family.epsil.tables, params);
    const entries = Array.isArray(table) ? table.slice(1).map((entry) => Number(integerOf(entry))) : undefined;
    if (table !== undefined && runs.tables !== undefined) {
      if (JSON.stringify(attempt(runs.tables, params)) !== JSON.stringify(entries)) wrong.add("tables");
    }
    const bind = table === undefined ? params : { ...params, _tables: table };
    const compiledBind = entries === undefined ? params : { ...params, _tables: entries };
    const counted = evaluateEpsil(ce, family.epsil.count, bind);
    // A fiber with no end is sampled by its first ranks, where a sequence's terms are small.
    const unbounded = counted === "PositiveInfinity";
    const total = unbounded ? 0n : integerOf(counted);
    if (total === undefined || total > BigInt(Number.MAX_SAFE_INTEGER)) continue;
    if (runs.count !== undefined && attempt(runs.count, compiledBind) !== (unbounded ? Infinity : Number(total)))
      wrong.add("count");
    if (total === 0n && !unbounded) continue;
    for (const r of unbounded ? unboundedRanks(ce, family, bind) : new Set([0n, total / 2n, total - 1n])) {
      const element = elementOf(evaluateEpsil(ce, family.epsil.unrank, { ...bind, _r: Number(r) }));
      if (
        runs.unrank !== undefined &&
        JSON.stringify(attempt(runs.unrank, { ...compiledBind, _r: Number(r) })) !== JSON.stringify(element)
      )
        wrong.add("unrank");
      // A sequence may repeat a term (a constant one), so its rank is the first place the term is found, as
      // the interpreter reads it; elsewhere a member's rank is the rank it came from.
      // A rank the family declines (a search too long to run) is not checked.
      if (!(unbounded && family.early?.rank?.(element as never, p) === "decline")) {
        const place = unbounded ? integerOf(evaluateEpsil(ce, family.epsil.rank, { ...bind, _x: element })) : BigInt(r);
        if (runs.rank !== undefined && attempt(runs.rank, { ...compiledBind, _x: element }) !== Number(place))
          wrong.add("rank");
      }
      if (runs.valid !== undefined)
        for (const candidate of [element, nearMiss(element, family.kind === "blocks")]) {
          // The kernel hands compiled code only safe integers (a neighbour of the last term may not be one).
          if (typeof candidate === "number" && !Number.isSafeInteger(candidate)) continue;
          const expected = validAnswer(
            family,
            evaluateEpsil(ce, family.epsil.valid, { ...bind, _x: elementJson(candidate) }),
          );
          if (attempt(runs.valid, { ...compiledBind, _x: candidate }) !== expected) wrong.add("valid");
        }
    }
  }
  return OPERATIONS.filter((operation) => wrong.has(operation));
}

/** The operations compiled over BigInts, for a family that opted in. */
/** What `valid` answers as compiled code does: a boolean, or the number a `verdict` family gives. */
const validAnswer = (family: { readonly verdict?: true }, answer: unknown): unknown =>
  family.verdict === true ? answer : answer === "True";

export const BIG_OPERATIONS = ["count", "unrank", "rank", "valid", "tables"] as const satisfies readonly Operation[];

/** Whether the family's operation is compiled over BigInts: membership only for a family of scalars (whose elements
 *  can be past 2^53), and no count for those, which have none. */
export const bigOperation = (family: EpsilFamily, operation: Operation): boolean =>
  family.bigSamples !== undefined &&
  (BIG_OPERATIONS as readonly Operation[]).includes(operation) &&
  (operation !== "valid" || family.kind === "scalar") &&
  (operation !== "count" || family.kind !== "scalar");

/** A deterministic spread of ranks of a fiber of `total` members: the ends, the middle, and `extra` between. */
const spreadRanks = (total: bigint, extra: number): bigint[] => {
  const ranks = new Set<bigint>([0n, 1n, total / 2n, total - 2n, total - 1n]);
  for (let k = 1; k <= extra; k++) ranks.add((total * BigInt(2 * k + 1)) / BigInt(2 * extra + 3));
  return [...ranks].filter((r) => r >= 0n && r < total);
};

const stringified = (value: unknown): string =>
  JSON.stringify(value, (_key, x) => (typeof x === "bigint" ? `${x}n` : x));

/**
 * Whether each operation's BigInt-compiled code gives the interpreter's answers on the family's fibers
 * past 2^53 (`bigSamples`, or `fibers`): the count, the table the others read, the element at each of
 * `spreadRanks`, and the rank of that element (which is also the rank it came from). A fiber with no
 * end (a sequence) is sampled by ranks instead, `[rank]`, whose term is past 2^53; its elements are
 * checked for membership too, with a near miss. The interpreter takes tenths of a second a call here,
 * so the build checks few ranks and the nightly sweep many.
 */
export function bigDisagreements(
  ce: Engine,
  family: EpsilFamily,
  runs: Partial<Record<Operation, Run>>,
  fibers: readonly (readonly number[])[] = family.bigSamples ?? [],
  extra = 1,
): Operation[] {
  const verdicts = bigVerdicts(ce, family, runs, fibers, extra);
  for (const { operation, kind } of verdicts)
    if (kind === "decline") console.warn(`${family.head}: BigInt-compiled ${operation} declines on a sampled fiber`);
  return verdicts.map(({ operation }) => operation);
}

/** Where BigInt-compiled code gives a wrong answer (`disagree`) or declines (`decline`, a throw the runtime
 *  reads as handing over to the interpreter) on a sampled fiber; either keeps the operation off the BigInt path. */
export function bigVerdicts(
  ce: Engine,
  family: EpsilFamily,
  runs: Partial<Record<Operation, Run>>,
  fibers: readonly (readonly number[])[] = family.bigSamples ?? [],
  extra = 1,
): { operation: Operation; kind: "disagree" | "decline" }[] {
  const wrong = new Set<Operation>();
  const declined = new Set<Operation>();
  const declines = Symbol("decline");
  const attempt = (operation: Operation, vars: Record<string, unknown>): unknown => {
    try {
      return fromBigint(runs[operation]!(toBigint(vars) as Record<string, unknown>));
    } catch {
      declined.add(operation);
      return declines;
    }
  };
  // A wrong answer counts only if there is one: a decline is recorded by `attempt`.
  const differs = (operation: Operation, got: unknown, same: (got: unknown) => boolean): void => {
    if (got !== declines && !same(got)) wrong.add(operation);
  };
  for (const sample of fibers) {
    const sequence = family.params.length === 0;
    const params = Object.fromEntries(family.params.map((name, i) => [name, sample[i]]));
    // The table the other definitions read: the interpreter's to the interpreter, as bigints to compiled code.
    const table = family.epsil.tables === undefined ? undefined : evaluateTables(ce, family.epsil.tables, params);
    const entries = Array.isArray(table) ? table.slice(1).map((entry) => integerOf(entry)) : undefined;
    let bigTable: unknown[] | undefined;
    if (entries !== undefined && runs.tables !== undefined) {
      const got = attempt("tables", params);
      bigTable = got === declines ? undefined : (got as unknown[]).map((x) => BigInt(x as bigint));
      differs("tables", got, () => stringified(bigTable) === stringified(entries));
    }
    const bind = table === undefined ? params : { ...params, _tables: table };
    // The table the compiled code reads is its own; a table that does not compile (a decline, or no code) is handed over
    // as the interpreter's entries, as bigints, which the BigInt code takes where it rejects an absent one.
    const compiledBind = table === undefined ? params : { ...params, _tables: bigTable ?? entries };
    // A fiber a double holds is the double path's to check.
    const total = sequence ? undefined : integerOf(evaluateEpsil(ce, family.epsil.count, bind));
    if (!sequence && (total === undefined || total <= BigInt(Number.MAX_SAFE_INTEGER))) continue;
    if (!sequence && runs.count !== undefined)
      differs("count", attempt("count", compiledBind), (got) => got === fromBigint(total));
    for (const r of sequence ? [BigInt(sample[0]!)] : spreadRanks(total!, extra)) {
      const term = evaluateEpsil(ce, family.epsil.unrank, { ...bind, _r: elementJson(r) });
      // A scalar past 2^53 is a big integer in JSON, which `elementOf` doesn't read.
      const element = sequence && integerOf(term) !== undefined ? fromBigint(integerOf(term)) : elementOf(term);
      if (runs.unrank !== undefined)
        differs(
          "unrank",
          attempt("unrank", { ...compiledBind, _r: r }),
          (got) => stringified(got) === stringified(element),
        );
      if (runs.rank !== undefined) {
        const place = integerOf(evaluateEpsil(ce, family.epsil.rank, { ...bind, _x: elementJson(element) }));
        const got = attempt("rank", { ...compiledBind, _x: element });
        if (place !== r) wrong.add("rank");
        differs("rank", got, (g) => (typeof g === "number" ? BigInt(g) : g) === place);
      }
      if (runs.valid !== undefined)
        for (const candidate of [element, nearMiss(element, family.kind === "blocks")]) {
          const expected = validAnswer(
            family,
            evaluateEpsil(ce, family.epsil.valid, { ...bind, _x: elementJson(candidate) }),
          );
          differs("valid", attempt("valid", { ...compiledBind, _x: candidate }), (got) => got === expected);
        }
    }
  }
  return OPERATIONS.filter((operation) => wrong.has(operation) || declined.has(operation)).map((operation) => ({
    operation,
    kind: wrong.has(operation) ? ("disagree" as const) : ("decline" as const),
  }));
}

/** The generated code of the family's operations that compile, and each one's runnable form; `big` likewise
 *  over BigInts, for a family that opted in with `bigSamples`. */
export function compileFamily(
  ce: Engine,
  family: EpsilFamily,
): {
  code: Partial<Record<Operation, string>>;
  runs: Partial<Record<Operation, Run>>;
  big: Partial<Record<Operation, string>>;
  bigRuns: Partial<Record<Operation, Run>>;
} {
  const code: Partial<Record<Operation, string>> = {};
  const runs: Partial<Record<Operation, Run>> = {};
  const big: Partial<Record<Operation, string>> = {};
  const bigRuns: Partial<Record<Operation, Run>> = {};
  for (const operation of operationsOf(family)) {
    const types = operationTypes(family, operation);
    const compiled = types === undefined ? undefined : compileTyped(ce, family.epsil[operation], types);
    if (compiled !== undefined) {
      code[operation] = compiled.code;
      runs[operation] = compiled.run;
    }
    if (types === undefined || !bigOperation(family, operation)) continue;
    const bigCompiled = compileBigint(ce, family.epsil[operation], types);
    if (bigCompiled === undefined) continue;
    big[operation] = bigCompiled.code;
    bigRuns[operation] = bigCompiled.run;
  }
  return { code, runs, big, bigRuns };
}

/** Each Epsil family's head, hash and the generated code of the operations that compile. */
export function compiledFamilies(
  verdicts: Verdicts = noVerdicts,
  only: (head: string) => boolean = () => true,
): Entry[] {
  const ce = bareEngine();
  const out: Entry[] = [];
  for (const family of (allFamilies.filter(isEpsilFamily) as EpsilFamily[]).filter((f) => only(f.head))) {
    // disagreements reads a family only through these fields, and `early.unrank`/`early.rank`,
    // whose closures may reach any family source: a family with either keys on all of it.
    const { early } = family;
    const data = { ...family, early: undefined, fast: undefined, fastCount: undefined };
    const reachesSource = early?.unrank !== undefined || early?.rank !== undefined;
    const source = { data, source: reachesSource ? familySourceHash() : undefined };
    if (verdicts.sourceOnly) {
      verdicts.note(source, family.head);
      if (family.bigSamples !== undefined) verdicts.note(source, `${family.head} (BigInt)`);
      continue;
    }
    const { code, runs, big, bigRuns } = compileFamily(ce, family);
    const interpreted = verdicts.remember(
      {
        data,
        code,
        source: reachesSource ? familySourceHash() : undefined,
      },
      source,
      () => disagreements(ce, family, runs),
      family.head,
      Object.keys(code) as Operation[],
    );
    for (const operation of interpreted) delete code[operation];
    const bigInterpreted =
      family.bigSamples === undefined
        ? []
        : verdicts.remember(
            { data, big, source: reachesSource ? familySourceHash() : undefined },
            source,
            () => bigDisagreements(ce, family, bigRuns),
            `${family.head} (BigInt)`,
            Object.keys(big) as Operation[],
          );
    for (const operation of bigInterpreted) delete big[operation];
    out.push({ head: family.head, hash: familyHash(family), code, interpreted, big, bigInterpreted });
  }
  return out.toSorted((a, b) => (a.head < b.head ? -1 : a.head > b.head ? 1 : 0));
}

/** An entry as the generated module spells it. */
export function renderEntry(e: Entry): string {
  return [
    `  ${e.head}: {`,
    `    hash: ${JSON.stringify(e.hash)},`,
    // Code keys before the `interpreted` marker: tests/compiled-families.test.ts's drift
    // check builds its own key order the same way (code first, the marker last).
    ...OPERATIONS.flatMap((operation) =>
      e.code[operation] === undefined ? [] : [`    ${operation}: (_SYS, _) => ${e.code[operation]},`],
    ),
    ...(Object.keys(e.big).length === 0
      ? []
      : [
          "    big: {",
          ...BIG_OPERATIONS.flatMap((operation) =>
            e.big[operation] === undefined ? [] : [`      ${operation}: (_SYS, _) => ${e.big[operation]},`],
          ),
          "    },",
        ]),
    ...(e.bigInterpreted.length === 0 ? [] : [`    bigInterpreted: ${JSON.stringify(e.bigInterpreted)},`]),
    ...(e.interpreted.length === 0 ? [] : [`    interpreted: ${JSON.stringify(e.interpreted)},`]),
    "  },",
  ].join("\n");
}

/** How many operations the families define, compiled or not. */
export const definedOperations = (): number =>
  (allFamilies.filter(isEpsilFamily) as EpsilFamily[]).reduce((n, f) => n + operationsOf(f).length, 0);

/** The heads compiledFamilies covers. */
export const familyHeads = (): string[] => (allFamilies.filter(isEpsilFamily) as EpsilFamily[]).map((f) => f.head);
