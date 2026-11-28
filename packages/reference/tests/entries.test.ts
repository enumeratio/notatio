// Buildless src subpath: the reference tests must run without a prior `vp pack` of
// @notatio/analytic (CI runs tests before builds).
import { runCases } from "@notatio/evaluation/node";
import { assembleDeclarers, packagesNeeded } from "@notatio/manifest";
import { expect, test } from "vite-plus/test";
import { LIBRARIES } from "../scripts/engines.ts";
import { OWN_ENGINE, referenceData } from "../src/node.ts";

// Every head the reference engine declares, from every package's YAML, and every OWN_ENGINE
// package's heads (statistics), each run in its own engine (`scripts/own-engines.ts`) as a second
// batch through the same runner. A head two packages document runs once per copy, named
// `<package>: <Head>`. The heads that read the carriers' tables, which need the carriers, are in
// neither batch.
const ON_CARRIERS = new Set(["CombinatorialStat", "CombinatorialMap"]);
const { heads } = referenceData();
type Head = (typeof heads)[number];
const named = (group: readonly Head[]) => {
  const copies = new Map<string, number>();
  for (const h of group) copies.set(h.head, (copies.get(h.head) ?? 0) + 1);
  return group.map((h) => ({ ...h.entry, name: copies.get(h.head)! > 1 ? `${h.package}: ${h.head}` : h.head }));
};
const entries = named(heads.filter((h) => !OWN_ENGINE.has(h.package) && !ON_CARRIERS.has(h.head)));
const ownEntries = named(heads.filter((h) => OWN_ENGINE.has(h.package)));

/** A `{num}` literal's digit string, or `undefined` for anything else. */
const numOf = (x: unknown): string | undefined =>
  typeof x === "object" && x !== null && typeof (x as { num?: unknown }).num === "string"
    ? (x as { num: string }).num
    : undefined;

/** A number's decimal digits, whether it came as a `{num}` literal or a plain double. */
const decimalOf = (x: unknown): string | undefined => (typeof x === "number" ? String(x) : numOf(x));

/** A decimal string reduced to sign, significant digits and exponent, so that `"0.50"`,
 * `"5e-1"` and `".5"` compare equal while any difference in a significant digit does not. */
const canonicalDecimal = (num: string): string => {
  const [mantissa = "", exponent = "0"] = num.toLowerCase().split("e");
  const negative = mantissa.startsWith("-");
  const [whole = "", fraction = ""] = mantissa.replace(/^[-+]/, "").split(".");
  const digits = `${whole}${fraction}`;
  const leading = digits.length - digits.replace(/^0+/, "").length;
  const significant = digits.replace(/^0+/, "").replace(/0+$/, "");
  if (significant === "") return "0";
  const power = Number(exponent) + whole.length - leading;
  return `${negative ? "-" : ""}0.${significant}e${power}`;
};

/** An example that asks for digits: `N(x, d)`. Its answer is a promise about every digit it
 * shows, so it is compared digit for digit (see `settled`). */
const asksForDigits = (expr: unknown): boolean => Array.isArray(expr) && expr[0] === "N" && expr.length === 3;

/**
 * `output` with each number that matches `expected`'s replaced by it.
 *
 * - `exact`, for an `N(x, d)` example: every significant digit must match, the last one
 *   included, and a double where `d` digits were asked for fails. Those digits come from
 *   compute-engine's decimal arithmetic, which is the same on every platform.
 * - Otherwise a float within 1e-12 (relative) matches: the last digits of a double differ
 *   between platforms (ARM against x86), and that is not a change in behaviour.
 *
 * Integers and every structure have to match exactly either way.
 */
const settled = (output: unknown, expected: unknown, exact: boolean): unknown => {
  if (exact) {
    const [a, b] = [decimalOf(output), decimalOf(expected)];
    if (a !== undefined && b !== undefined) {
      return canonicalDecimal(a) === canonicalDecimal(b) ? expected : output;
    }
  } else {
    const float = (x: unknown): number | undefined =>
      typeof x === "number" && !Number.isInteger(x) ? x : numOf(x) === undefined ? undefined : Number(numOf(x));
    const [a, b] = [float(output), float(expected)];
    if (a !== undefined && b !== undefined && Number.isFinite(a) && Number.isFinite(b)) {
      return Math.abs(a - b) <= 1e-12 * Math.max(1, Math.abs(a), Math.abs(b)) ? expected : output;
    }
  }
  if (Array.isArray(output) && Array.isArray(expected) && output.length === expected.length) {
    return output.map((item, i) => settled(item, expected[i], exact));
  }
  return output;
};

/** Blank the values of rules keyed by one of `keys`, wherever they sit in the tree (and, for `t_n`, fresh parameters). */
const masked = (node: unknown, keys: ReadonlySet<string>): unknown => {
  // `t_n`: the fresh parameter of an underdetermined solution, `t` or `t_1`… by what ran before on the worker.
  if (typeof node === "string") return keys.has("t_n") && /^t(_\d+)?$/.test(node) ? "…" : node;
  if (!Array.isArray(node)) return node;
  const key = typeof node[1] === "string" ? node[1].replace(/^'|'$/g, "") : undefined;
  if ((node[0] === "Tuple" || node[0] === "KeyValuePair") && key !== undefined && keys.has(key)) {
    return [node[0], node[1], "…"];
  }
  return node.map((child) => masked(child, keys));
};

// `@notatio/evaluation/node`'s `runCases` `setup` modules: the reference engine's lazy setup
// (scripts/lazy-engines.ts: only the packages a group of heads needs, so a worker imports and
// declares those and not every library), and the own engines' (scripts/own-engines.ts).
const TABLES = assembleDeclarers(LIBRARIES);
// `hypercomplex` and `numerals` overload `Add`, `Multiply` and `Power`, which numeric kernels
// reach: without them an `N` answer can differ from the full engine's in its last digits. No
// example names them, so every group declares them.
const ARITHMETIC = ["hypercomplex", "numerals"];
const lazySetup = (packages: string): string =>
  new URL(`../scripts/lazy-engines.ts?packages=${packages}`, import.meta.url).href;

/**
 * `group`'s heads by the packages their examples need, as `lazySetup`'s query names them. A
 * head whose packages are among another head's goes with it: each set costs a worker its
 * engine, and a cold worker is most of what a small head's examples take.
 */
function byPackages(group: ReturnType<typeof named>): Map<string, ReturnType<typeof named>> {
  const needs = group.map((entry) => {
    const needed = new Set(ARITHMETIC);
    for (const example of entry.examples) {
      if (example.role === "triage") continue;
      for (const name of packagesNeeded(example.expr, LIBRARIES, undefined, TABLES)) needed.add(name);
    }
    return { entry, needed };
  });
  const within = (a: Set<string>, b: Set<string>): boolean => [...a].every((name) => b.has(name));
  const maximal = needs.filter(({ needed: a }) => !needs.some(({ needed: b }) => b.size > a.size && within(a, b)));
  const groups = new Map<string, ReturnType<typeof named>>();
  for (const { entry, needed } of needs) {
    const [home] = maximal
      .filter(({ needed: b }) => within(needed, b))
      .map(({ needed: b }) => [...b].toSorted())
      .toSorted((a, b) => a.length - b.length || a.join().localeCompare(b.join()));
    const key = home!.join(",");
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return groups;
}

const ownSetup = new URL("../scripts/own-engines.ts", import.meta.url).href;

/** Per-example caps: generous for a real reference example, tight enough that a runaway
 * one fails fast instead of hanging the suite or eating the machine's memory (this box
 * OOM'd once already — see https://github.com/enumeratio/notatio/wiki/Computation §5.3). */
const TIME_MS = 10_000;
const MEMORY_BYTES = 512 * 1024 * 1024;
// Modest on purpose: several examples can still exceed their own cap independently
// without piling up enough worker memory at once to matter.
const CONCURRENCY = 3;

/** Whether a value is the symbol `Aborted`: what a call cut off by its time limit answers. */
const isAborted = (value: unknown): boolean => value === "Aborted";

const id = (entryName: string, exampleId: string): string => `${entryName}/${exampleId}`;

const deep = process.env.DEEP_TESTS === "1";

/**
 * Rows whose answer is right and slow, keyed `Head/id`, with what makes the collection interpreted at this
 * pin: the compiler's decline, its census bucket and the compute-engine issue. The standard run skips them;
 * `DEEP_TESTS=1` runs them under `DEEP_ROW_MS`. A row leaves the list when its collection compiles.
 */
const INTERPRETED_ROWS: Readonly<Record<string, string>> = {
  "SmirnovWordCount/the-partition-3-3-3-3-3-3-3-2":
    "the head always answers interpreted (#1423), because its intermediate sums pass the doubles; 8 to 10 s on 0.204.3, and no smaller partition passes them in the time of a standard row",
  "AlternatingSignMatrices/every-element-of-alternatingsignmatrices-4":
    "its `tables` declines (`Join of other than lists`; census bucket `N Join of a non-list`, one family operation; no compute-engine issue yet), so each of the 42 elements is interpreted, 10 s on 0.204.3",
};
const DEEP_ROW_MS = 120_000;

// `CASE_ORDER_SEED=<n>` runs the cases in a seeded random order. No case's answer may depend
// on which ran before it on the same worker, so every seed must pass the same tests.
const seed = process.env.CASE_ORDER_SEED;

/** `items` in a random order fixed by `seed` (mulberry32 driving a Fisher-Yates shuffle). */
function shuffled<T>(items: readonly T[], seed: number): T[] {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
// Re-evaluate every documented example, each in its own worker with its own time/memory
// cap, and pin it to `expected`. A change in compute-engine's behaviour (or a bad example)
// fails here instead of shipping a wrong reference page; a runaway example fails as
// "Aborted" instead of hanging the whole suite.
// A row in triage (`role: triage`) holds our current answer, not a claim: it isn't run, and
// shows as a skipped test until a lane settles it.
/** Runs `group`'s rows in `setup`'s engine, then registers a test for each. */
async function runGroup(group: ReturnType<typeof named>, setup: string): Promise<void> {
  const inOrder = group.flatMap((entry) =>
    entry.examples
      .filter((example) => example.role !== "triage")
      .map((example) => ({ id: id(entry.name, example.id), input: example.expr })),
  );
  const interpreted = inOrder.filter((c) => INTERPRETED_ROWS[c.id] !== undefined);
  const ordinary = inOrder.filter((c) => INTERPRETED_ROWS[c.id] === undefined);
  const cases = seed === undefined ? ordinary : shuffled(ordinary, Number(seed));
  const options = {
    setup,
    timeMs: TIME_MS,
    memoryBytes: MEMORY_BYTES,
    // A lazy collection's `expected` is its elements, not the call.
    materialize: true,
  };
  const results = await runCases(cases, { ...options, concurrency: CONCURRENCY });
  const resultById = new Map(results.map((result) => [result.id, result]));

  // The worker stops a call cooperatively at `timeMs` and answers the symbol `Aborted` as an
  // ordinary value, so a case that ran long under load looks like a wrong answer. Such a case
  // runs again alone, one worker, under the same cap: a real runaway trips again and fails as a
  // timeout, a case that was only starved by its neighbors gets its answer.
  const expectedAborted = new Map(
    group.flatMap((e) => e.examples.map((x) => [id(e.name, x.id), isAborted(x.expected)])),
  );
  const starved = cases.filter((c) => {
    const result = resultById.get(c.id);
    return result?.outcome === "Evaluated" && isAborted(result.value) && !expectedAborted.get(c.id);
  });
  for (const retried of await runCases(starved, { ...options, concurrency: 1 })) resultById.set(retried.id, retried);
  // An interpreted row runs in the deep run only, alone, under its own cap.
  if (deep && interpreted.length > 0)
    for (const result of await runCases(interpreted, { ...options, timeMs: DEEP_ROW_MS, concurrency: 1 }))
      resultById.set(result.id, result);

  for (const entry of group) {
    for (const example of entry.examples) {
      if (example.role === "triage") {
        test.skip(`${entry.name} example/${example.id} (triage: ${example.triage ?? "unbucketed"})`, () => {});
        continue;
      }
      const why = INTERPRETED_ROWS[id(entry.name, example.id)];
      if (why !== undefined && !deep) {
        test.skip(`${entry.name} example/${example.id} (interpreted: ${why})`, () => {});
        continue;
      }
      const aspirational = example.role === "aspirational";
      test(`${entry.name} example/${example.id}${aspirational ? " (gap)" : ""}`, () => {
        const result = resultById.get(id(entry.name, example.id));
        if (result === undefined) {
          throw new Error(`runCases: no result for ${entry.name} example/${example.id}`);
        }
        if (result.outcome === "Error") {
          throw new Error(`evaluation raised: ${result.reason}`);
        }
        if (result.outcome === "Aborted" && result.reason !== undefined) {
          throw new Error(`the evaluation worker died: ${result.reason}`);
        }
        if (result.outcome === "Aborted" || (isAborted(result.value) && !isAborted(example.expected))) {
          throw new Error(`exceeded the ${TIME_MS}ms/${MEMORY_BYTES}-byte cap — tighten the example or raise the cap`);
        }

        const volatile = new Set(example.volatile ?? []);
        const output = masked(result.value, volatile);
        const expected = masked(example.expected, volatile);
        // Matching means the same thing either way: equal up to `settled`'s tolerance.
        const matched = settled(output, expected, asksForDigits(example.expr));
        if (aspirational) {
          // A documented capability gap: CE should NOT yet match the borrowed
          // target. If this starts matching, promote it (drop `role: aspirational`).
          expect(matched).not.toEqual(expected);
        } else {
          expect(matched).toEqual(expected);
        }
      });
    }
  }
}

for (const [packages, group] of byPackages(entries)) await runGroup(group, lazySetup(packages));
await runGroup(ownEntries, ownSetup);
