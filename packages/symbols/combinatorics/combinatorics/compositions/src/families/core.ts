// Compositions-area families split out of collections/src/families/core.ts (which mixed every
// area) per https://github.com/enumeratio/notatio/wiki/Speculative-Combinatorics-Layering-and-Plausible
// §4 step 5: IntegerCompositions and its two siblings. The generic kernel math they call stays in
// collections/src/families/kernels*.ts — reused across areas, not compositions-specific machinery.
//
// All three are defined in Epsil (see collections/src/families/epsil.ts, and the permutations
// area's core.ts for the pattern): count, unrank, rank and valid are closed expressions, no list
// built up along the way.
import type { AnyFamily, EpsilFamily } from "../../../collections/src/families/epsil.ts";
import { cell, colexDigits, lets, pascalTable } from "../../../collections/src/families/tables.ts";

type MathJSON = unknown;

// Every Range states its step: compute-engine counts down when the end is below the start.
const upTo = (from: MathJSON, to: MathJSON): MathJSON => ["Range", from, to, 1];
const sub = (a: MathJSON, b: MathJSON): MathJSON => ["Subtract", a, b];
const add = (...xs: MathJSON[]): MathJSON => ["Add", ...xs];
const at = (list: MathJSON, index: MathJSON): MathJSON => ["At", list, index];
const fold = (body: MathJSON, accumulator: string, variable: string, init: MathJSON, over: MathJSON): MathJSON => [
  "Fold",
  ["Function", body, accumulator, variable],
  init,
  over,
];
/** ⌊a / b⌋ for integers, exactly: compute-engine's `Floor` of a big rational rounds through a
 *  double, so ⌊(25! − 1) / 24!⌋ would be 25. */
const quotient = (a: MathJSON, b: MathJSON): MathJSON => ["Divide", sub(a, ["Mod", a, b]), b];
const binom = (n: MathJSON, k: MathJSON): MathJSON => ["Binomial", n, k];
const element = (j: MathJSON): MathJSON => at("_x", j);
const lengthOf = (x: MathJSON): MathJSON => ["Length", x];

// ─── IntegerCompositions(n): lex on the parts ────────────────────────────────────────────────────
// A composition is cut after position i (i = 1..n − 1) or not. Lex on the parts puts earlier cuts
// first (a smaller first part sorts first), so reading the cuts as a binary number with position 1
// most significant, the rank r is 2^(n−1) − 1 minus that number. The cut word is that number written
// with position 1 first; `BinaryWords(n − 1)` through `IntegerComposition(word)` lists it in ascending
// order, the reverse of lex. n = 0 has one (empty) composition.
const cutMask = sub(sub(["Power", 2, sub("_n", 1)], 1), "_r");
const bitSet = (i: MathJSON): MathJSON => [
  "Equal",
  ["Mod", quotient(cutMask, ["Power", 2, sub(sub("_n", 1), i)]), 2],
  1,
];
/** The cut positions in 1.._n − 1, ascending. */
const cutPositions: MathJSON = ["Filter", upTo(1, sub("_n", 1)), ["Function", bitSet("i"), "i"]];
/** 0, every cut, then _n: parts are its consecutive differences. */
const boundaries: MathJSON = ["Join", ["List", 0], cutPositions, ["List", "_n"]];

/** The sum of `_x`'s first `i` entries. */
const prefixSum = (i: MathJSON): MathJSON => fold(add("acc2", element("t")), "acc2", "t", 0, upTo(1, i));

const integerCompositions: EpsilFamily = {
  head: "IntegerCompositions",
  // 2^(n − 1) first passes 2^53 at n = 55.
  bigSamples: [[55], [70]],
  carrier: "IntegerComposition",
  paramCount: 1,
  kind: "ints",
  params: ["_n"],
  epsil: {
    count: ["If", ["Equal", "_n", 0], 1, ["Power", 2, sub("_n", 1)]],
    unrank: [
      "If",
      ["Equal", "_n", 0],
      ["List"],
      [
        "Map",
        ["Function", sub(at(boundaries, add("j", 1)), at(boundaries, "j")), "j"],
        upTo(1, sub(lengthOf(boundaries), 1)),
      ],
    ],
    rank: [
      "If",
      ["Equal", "_n", 0],
      0,
      sub(
        sub(["Power", 2, sub("_n", 1)], 1),
        fold(
          add("acc", ["Power", 2, sub(sub("_n", 1), prefixSum("i"))]),
          "acc",
          "i",
          0,
          upTo(1, sub(lengthOf("_x"), 1)),
        ),
      ),
    ],
    // A composition of n: positive parts summing to n. Summing to n already forces the n = 0 /
    // empty-list coupling (positive parts can't sum to 0 unless there are none of them).
    valid: [
      "And",
      ["Equal", prefixSum(lengthOf("_x")), "_n"],
      fold(["And", "ok", ["GreaterEqual", element("j"), 1]], "ok", "j", "True", upTo(1, lengthOf("_x"))),
    ],
  },
};

// ─── CompositionsIntoKParts(n,k) / WeakCompositions(n,k): the colex combinatorial-number-system ──
// A composition of `total` into k positive parts: its k − 1 cuts are a colex (k − 1)-subset of
// 1..total − 1 (the TS reading in kernels-extra.ts: KSubsetRank/KSubsetUnrank). Unrank finds the
// digits in one pass (`colexDigits`), the cuts being their values plus one; every Binomial(c, i)
// is a lookup in Pascal's triangle, built once per params as the family's `tables`.
const pascalWidth = add(["Max", sub("_k", 1), 0], 1);
const pascal = cell("_tables", pascalWidth);

/** A composition of `total` into `_k` positive parts, `offset` added to each part (−1 turns it
 *  into a weak composition of `total` − `_k` = `_n`: its parts are ≥ 0, built as a positive
 *  composition of `_n` + `_k` minus 1 per part). */
function kSubsetComposition(head: string, total: MathJSON, offset: number, carrier?: string): EpsilFamily {
  const digits = sub("_k", 1);
  const universe = sub(total, 1);
  /** 0, every cut, then `total`: the positive-part composition's boundaries. */
  const cutValue = (m: MathJSON): MathJSON => [
    "If",
    ["Equal", m, 0],
    0,
    ["If", ["Equal", m, "_k"], total, add(at("cd_digits", add(m, 1)), 1)],
  ];
  const partAt = (pos: MathJSON): MathJSON => add(sub(cutValue(pos), cutValue(sub(pos, 1))), offset);
  /** `_x`'s entry j, read back as a positive part (undoing `offset`). */
  const positivePart = (j: MathJSON): MathJSON => sub(element(j), offset);
  const prefixSumPositive = (i: MathJSON): MathJSON => fold(add("acc2", positivePart("t")), "acc2", "t", 0, upTo(1, i));
  return {
    head,
    ...(carrier === undefined ? {} : { carrier }),
    paramCount: 2,
    kind: "ints",
    params: ["_n", "_k"],
    epsil: {
      count: ["If", ["Equal", total, 0], ["If", ["Equal", "_k", 0], 1, 0], binom(universe, digits)],
      tables: pascalTable("pc", ["Max", total, 1], pascalWidth),
      unrank: lets(
        [["cd_digits", colexDigits("cd", digits, universe, pascal), "list<integer>"]],
        ["Map", ["Function", partAt("pos"), "pos"], upTo(1, "_k")],
      ),
      rank: fold(add("acc3", pascal(sub(prefixSumPositive("i"), 1), "i")), "acc3", "i", 0, upTo(1, digits)),
      valid: [
        "And",
        ["Equal", lengthOf("_x"), "_k"],
        ["Equal", prefixSumPositive(lengthOf("_x")), total],
        fold(["And", "okv", ["GreaterEqual", element("jv"), offset + 1]], "okv", "jv", "True", upTo(1, lengthOf("_x"))),
      ],
    },
  };
}

const compositionsIntoKParts = kSubsetComposition("CompositionsIntoKParts", "_n", 0, "IntegerComposition");
const weakCompositions = kSubsetComposition("WeakCompositions", add("_n", "_k"), -1);

export const epsilEntries: readonly EpsilFamily[] = [integerCompositions, compositionsIntoKParts, weakCompositions];

/** Every family here, in catalogue order. */
export const families: readonly AnyFamily[] = epsilEntries;
