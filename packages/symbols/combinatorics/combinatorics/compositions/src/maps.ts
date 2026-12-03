// The one combinatorial map whose `from` carrier is `composition` (step 6c). Its inverse,
// IntegerComposition (from `binary_word`), lives in `../../words/src/maps.ts` instead — a map's area
// is decided by its SOURCE carrier.

import {
  at,
  bind,
  descending,
  forEach,
  graphWhere,
  type CombinatorialMap,
  type MathJSON,
  reversedWord,
  rotatedLeft,
  rotatedRight,
  runLengths,
} from "../../src/map-helpers.ts";
import { conjugateComposition } from "@notatio/structures";
import { foataInversionsToMajorBody, foataMajorToInversionsBody } from "../../permutations/src/foata-bijection.ts";

const upTo = (k: MathJSON): MathJSON => ["Range", 1, k, 1];

/** A composition's partial sums, folded into a list. */
const partialSums = (parts: MathJSON): MathJSON => [
  "Fold",
  [
    "Function",
    ["Join", "acc", ["List", ["Add", ["If", ["Equal", ["Length", "acc"], 0], 0, ["Last", "acc"]], ["At", parts, "i"]]]],
    "acc",
    "i",
  ],
  ["List"],
  ["Range", 1, ["Length", parts], 1],
];

/** `body` with `sums`, the partial sums of `parts`, bound as a typed list: an untyped fold leaves the list's elements
 *  unknown, so `Element(x, sums)` declines to compile. */
const withPartialSums = (parts: MathJSON, body: MathJSON): MathJSON =>
  bind("sums", partialSums(parts), body, "list<integer>");

/** A composition's size, n: the sum of its parts. */
const sizeOf = (parts: MathJSON): MathJSON => [
  "Fold",
  ["Function", ["Add", "acc", ["At", parts, "i"]], "acc", "i"],
  0,
  ["Range", 1, ["Length", parts], 1],
];

/** A composition of n as its cut word of length n - 1: letter j is 1 when j is a partial sum, the indicator
 *  of the composition's descent set (Stanley, EC1 section 1.2; Sage's `Composition.to_subset`). `BinaryWords(n - 1)`
 *  through `IntegerComposition(word)` lists compositions in the order of these words, which is not
 *  `IntegerCompositions`' lex order. */
const cutWordOf = (parts: MathJSON): MathJSON =>
  bind("cn", sizeOf(parts), [
    "If",
    // n = 1: the empty word, and no range to walk.
    ["Less", "cn", 2],
    ["List"],
    withPartialSums(
      parts,
      forEach(["Range", 1, ["Subtract", "cn", 1], 1], ["If", ["Element", "j", "sums"], 1, 0], "j"),
    ),
  ]);

/** The composition whose cuts are exactly the positions 1 .. n - 1 `parts` leaves uncut. Below
 *  size 2 there is no position to flip, so the composition is its own complement. */
const complementOf = (parts: MathJSON): MathJSON =>
  bind("cn", sizeOf(parts), [
    "If",
    ["Less", "cn", 2],
    parts,
    bind(
      "bounds",
      withPartialSums(parts, [
        "Join",
        ["List", 0],
        ["Filter", ["Range", 1, ["Subtract", "cn", 1], 1], ["Function", ["Not", ["Element", "k", "sums"]], "k"]],
        ["List", "cn"],
      ]),
      forEach(
        ["Range", 1, ["Subtract", ["Length", "bounds"], 1], 1],
        ["Subtract", at(["Add", "q", 1], "bounds"), at("q", "bounds")],
        "q",
      ),
      "list<integer>",
    ),
  ]);

export const COMPOSITIONS_MAPS: readonly CombinatorialMap[] = [
  {
    name: "Reverse",
    from: "composition",
    to: "composition",
    body: reversedWord,
    summary: "The parts read backwards.",
  },
  {
    name: "Complement",
    from: "composition",
    to: "composition",
    body: complementOf("_raw"),
    summary: "The composition cut exactly where this one is not: its cut set complemented.",
    note: "Reverse then complement is TransposeComposition, and reversing commutes with complementing.",
  },
  {
    name: "TransposeComposition",
    from: "composition",
    to: "composition",
    composedOf: ["Complement", "Reverse"],
    kernel: conjugateComposition as (raw: never) => unknown,
    summary: "The conjugate composition: its ribbon shape transposed, the complement of the reverse.",
    note: "FindStat's \"conjugate\" on compositions, named for TransposePartition and TransposeTableau: Conjugate is already the complex conjugate. hopf's ConjugateComposition is the same operation on a plain list of parts.",
  },
  {
    name: "CyclicShift",
    from: "composition",
    to: "composition",
    body: rotatedLeft,
    summary: "Rotate the parts one place to the left: the first part moves to the end.",
  },
  {
    name: "InverseCyclicShift",
    from: "composition",
    to: "composition",
    body: rotatedRight,
    summary: "Rotate the parts one place to the right: the last part moves to the front.",
  },
  {
    name: "SortedPartition",
    from: "composition",
    to: "integer_partition",
    body: descending("_raw"),
    summary: "The partition a composition's parts form, sorted largest first.",
    note: "Lossy: the order of the parts is forgotten, so it is not a constructor overload.",
  },
  {
    name: "CutWord",
    from: "composition",
    to: "binary_word",
    body: cutWordOf("_raw"),
    // The composition of 0 has no word: words of length n - 1 start at n = 1.
    guard: ["Greater", ["Length", "_raw"], 0],
    summary: "A composition of n as the binary word of length n - 1 marking where it is cut.",
    note: "Not order-preserving: IntegerCompositions lists compositions lex on their parts, while BinaryWords(n - 1) through IntegerComposition(word) gives them in their cut words' order.",
  },
  {
    name: "CodeWord",
    from: "composition",
    to: "binary_word",
    // Each part i is a one then i - 1 zeros.
    body: [
      "Flatten",
      forEach(
        ["Range", 1, ["Length", "_raw"], 1],
        ["Join", ["List", 1], forEach(["Range", 1, ["Subtract", at("i"), 1], 1], 0, "z")],
      ),
    ],
    summary: "The word that writes each part i as a one followed by i - 1 zeros.",
    note: "FindStat's Mp00094, Sage's to_code. An injection; its image is the words that start with a 1. Not CutWord, which marks the cuts and is one letter shorter than the size.",
  },
  {
    name: "DeltaMorphism",
    from: "composition",
    to: "composition",
    body: runLengths,
    summary: "The lengths of the maximal runs of equal parts, left to right.",
    note: "FindStat's Mp00133. Lossy: the parts' values are forgotten. RunComposition is the same on a binary word.",
  },
  {
    name: "FoataMajorToInversions",
    from: "composition",
    to: "composition",
    body: foataMajorToInversionsBody,
    summary:
      "Foata's bijection on the word of parts: each part is put on the end of the image so far, which is cut into blocks, and every block is rotated one place right.",
    note: "FindStat's Mp00314. An equal part counts as the smaller; it sends the major index to the number of inversions.",
  },
  {
    name: "FoataInversionsToMajor",
    from: "composition",
    to: "composition",
    body: foataInversionsToMajorBody,
    summary:
      "The inverse of Foata's bijection on compositions: peel off the last part, rotate the blocks of the rest back.",
    note: "FindStat's Mp00315.",
  },
  {
    name: "CompositionBouncePath",
    from: "composition",
    to: "dyck_path",
    // Each part a is a run of a ups then a downs.
    body: [
      "Flatten",
      forEach(
        ["Range", 1, ["Length", "_raw"], 1],
        forEach(["Range", 1, ["Multiply", 2, at("i")], 1], ["If", ["LessEqual", "k", at("i")], 1, 0], "k"),
      ),
    ],
    summary:
      "The Dyck path that bounces off the diagonal once for each part: a run of that many ups, then as many downs.",
    note: "FindStat's Mp00231. An injection; the paths it reaches are those made of runs of as many downs as ups.",
  },
  {
    name: "SkewPartition",
    convert: true,
    from: "composition",
    to: "skew_partition",
    // Row r from the top has a_(k+1-r) cells and ends under the first cell of the row above it, so the inner partition
    // is the sum of the parts below it, less one for each of those rows.
    body: bind(
      "rb_inner",
      forEach(
        upTo(["Length", "_raw"]),
        ["Max", ["Sum", forEach(upTo(["Subtract", ["Length", "_raw"], "r"]), ["Subtract", at("s"), 1], "s")], 0],
        "r",
      ),
      [
        "List",
        forEach(
          upTo(["Length", "_raw"]),
          ["Add", at("r", "rb_inner"), at(["Subtract", ["Add", ["Length", "_raw"], 1], "r"])],
          "r",
        ),
        ["Filter", "rb_inner", ["Function", ["Greater", "x", 0], "x"]],
      ],
      "list<integer>",
    ),
    summary:
      "The ribbon whose row r from the bottom has a_r cells, each row starting under the last cell of the one above.",
    note: "FindStat's Mp00180. Injective. The empty composition has no ribbon.",
    findstat: ["Mp00180"],
    guard: ["Greater", ["Length", "_raw"], 0],
  },
  {
    name: "ThresholdGraph",
    findstat: ["Mp00184"],
    from: "composition",
    to: "labeled_graph",
    body: bind(
      "th_first",
      forEach(
        upTo(["Length", "_raw"]),
        ["Add", 1, ["Sum", forEach(upTo(["Length", "_raw"]), ["If", ["Less", "j", "k"], at("j"), 0], "j")]],
        "k",
      ),
      graphWhere(["Sum", "_raw"], (_u, v) => [
        "Greater",
        ["Sum", forEach("th_first", ["If", ["Equal", "f", v], 1, 0], "f")],
        0,
      ]),
      "list<integer>",
    ),
    imageParts: ["", ""],
    summary:
      "The threshold graph of a composition: for each part c a vertex joined to every earlier vertex, then c - 1 isolated vertices.",
    note: "FindStat's Mp00184. A vertex is joined to all earlier vertices exactly when it is the first vertex of a part.",
  },
];
