import type { Expression } from "@cortex-js/compute-engine";
import { local } from "../../support/box.ts";

// Lowering of `MatrixRank` as an expression the compiler lowers in place of the call (compute-engine takes no code
// text from a handler): fraction-free (Bareiss) elimination over the matrix read by row and column into one flat
// list of numbers, a `Block` of locals and `Loop`s that the JavaScript target lowers.
//
// Integers only: an operand not typed `list<list<integer>>` (a rational, a float, a symbol) is left to the
// evaluator, which answers exactly for the first two and with a tolerance for floats. The elimination runs in
// doubles, exact while every entry and every product of two entries stays below 2^53, so the program stops when an
// entry (one of the input, or one the elimination writes) passes `MAX_ENTRY`: a loop over more than 2^32 iterations, which the compiled code refuses with a
// RangeError. A caller reads a throw as a decline (a compiled statistic falls back to the interpreter); no wrong
// rank is answered.

/** The largest entry the elimination keeps; its square, the size of a product, is exact in a double. */
const MAX_ENTRY = 2 ** 26;

/** More iterations than a compiled loop runs (2^32): a loop over this many throws. */
const TOO_MANY = 2 ** 33;

/** A loop of `name` over lo..hi, empty when hi < lo (a `Range` counts down there): one pass the body skips. */
const up = (name: string, lo: unknown, hi: unknown, body: unknown): unknown => [
  "Loop",
  ["If", ["LessEqual", name, hi], body],
  ["Element", name, ["Range", lo, ["Max", hi, lo]]],
];

/** `compile` handler of `MatrixRank`: one operand, a matrix of integers. */
export function compileMatrixRank(args: readonly Expression[]): Expression | undefined {
  const matrix = args[0];
  if (args.length !== 1 || matrix === undefined || !matrix.type.matches("list<list<integer>>")) return undefined;
  const ce = matrix.engine;
  const slot = (i: unknown, j: unknown): unknown => ["Add", ["Multiply", ["Subtract", i, 1], "_c"], j];
  const at = (i: unknown, j: unknown): unknown => ["At", "_a", slot(i, j)];
  const set = (i: unknown, j: unknown, value: unknown): unknown => [
    "Assign",
    "_a",
    ["ReplaceAt", "_a", slot(i, j), value],
  ];
  const at1 = (t: unknown): unknown => ["At", "_a", t];
  const top = ["Add", "_k", 1];
  const program = [
    "Block",
    local("_r", ["Length", matrix]),
    local("_c", ["If", ["Equal", "_r", 0], 0, ["Length", ["At", matrix, 1]]]),
    local("_a", [
      "Map",
      [
        "Function",
        ["At", ["At", matrix, ["Ceil", ["Divide", "_t", "_c"]]], ["Add", ["Mod", ["Subtract", "_t", 1], "_c"], 1]],
        "_t",
      ],
      ["Range", 1, ["Max", 1, ["Multiply", "_r", "_c"]]],
    ]),
    local("_k", 0),
    local("_p", 1),
    local("_o", 0),
    // The input counts too: two entries of 10^9 multiply past 2^53 before any entry the elimination writes is read.
    up("_t", 1, ["Multiply", "_r", "_c"], ["Assign", "_o", ["Max", "_o", ["Abs", at1("_t")]]]),
    up("_j", 1, "_c", [
      "Block",
      local("_q", 0),
      up("_i", top, "_r", ["If", ["And", ["Equal", "_q", 0], ["NotEqual", at("_i", "_j"), 0]], ["Assign", "_q", "_i"]]),
      [
        "If",
        ["NotEqual", "_q", 0],
        [
          "Block",
          // Row k + 1 and row q change places.
          up("_u", 1, "_c", [
            "Block",
            local("_s", at(top, "_u")),
            set(top, "_u", at("_q", "_u")),
            set("_q", "_u", "_s"),
          ]),
          local("_v", at(top, "_j")),
          up("_i", ["Add", "_k", 2], "_r", [
            "Block",
            local("_f", at("_i", "_j")),
            up("_x", "_j", "_c", [
              "Block",
              // Exact: the numerator is a multiple of the previous pivot.
              local("_w", [
                "Floor",
                ["Divide", ["Subtract", ["Multiply", "_v", at("_i", "_x")], ["Multiply", "_f", at(top, "_x")]], "_p"],
              ]),
              set("_i", "_x", "_w"),
              ["Assign", "_o", ["Max", "_o", ["Abs", "_w"]]],
            ]),
          ]),
          ["Assign", "_o", ["Max", "_o", ["Abs", "_v"]]],
          ["Assign", "_p", "_v"],
          ["Assign", "_k", top],
        ],
      ],
    ]),
    // An entry past MAX_ENTRY: a sum over too many terms, each 0 (z is below 2^40), which throws. The sum is part
    // of the answer, so the compiler keeps it.
    [
      "Add",
      "_k",
      [
        "Sum",
        ["Floor", ["Divide", "_z", 2 ** 40]],
        ["Limits", "_z", 1, ["If", ["Greater", "_o", MAX_ENTRY], TOO_MANY, 1]],
      ],
    ],
  ];
  return ce.box(program as never);
}
