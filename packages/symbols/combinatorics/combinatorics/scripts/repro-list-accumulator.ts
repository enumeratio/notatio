// A reproduction for compute-engine: a Fold whose accumulator is a list (the shape of every family's `tables`, a
// dynamic-programming table) is declined by the compiler, so the definition runs in the interpreter, thousands of
// times slower. p(n), the partitions of n, by w[c] += w[c - k] for each part k, in two nested Folds over a list:
//
//   node scripts/repro-list-accumulator.ts
//
// Prints the interpreter's seconds for p(n) at growing n and whether the compiler takes the same expression.
// 0.194.3 and 0.194.0 both decline it (the message is "a list where a scalar is required": run the expression through
// `compile(expr, { fallback: false })` of `@cortex-js/compute-engine/compile` to read it); the compiled code, a loop over
// an array, would answer in microseconds. SemistandardTableaux(19, 19) is the same kind of table: 293 s interpreted.

import { compileTyped } from "@notatio/engine/compiled";
import { bareEngine } from "@notatio/engine/testing";

type Json = string | number | Json[];

/** p(n): the table w starts at [1, 0, …, 0] and each part k adds w[c - k] into w[c] for c = k … n. */
const partitions = (n: number): Json => [
  "At",
  [
    "Fold",
    [
      "Function",
      [
        "Fold",
        [
          "Function",
          [
            "ReplaceAt",
            "w",
            ["Add", "c", 1],
            ["Add", ["At", "w", ["Add", "c", 1]], ["At", "w", ["Add", ["Subtract", "c", "k"], 1]]],
          ],
          "w",
          "c",
        ],
        "t",
        ["Range", "k", n, 1],
      ],
      "t",
      "k",
    ],
    ["ReplaceAt", ["Map", ["Function", 0, "z"], ["Range", 0, n, 1]], 1, 1],
    ["Range", 1, n, 1],
  ],
  n + 1,
];

for (const n of [20, 40, 80, 160]) {
  const ce = bareEngine();
  const started = performance.now();
  const value = ce.box(partitions(n) as never).evaluate();
  console.log(
    `interpreted p(${n}) = ${JSON.stringify(value.json)}: ${((performance.now() - started) / 1000).toFixed(2)} s`,
  );
}

console.log(
  `compiled: ${compileTyped(bareEngine(), partitions(40), {}) === undefined ? "declined" : "the compiler takes it"}`,
);
