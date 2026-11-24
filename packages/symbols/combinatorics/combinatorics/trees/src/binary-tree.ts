// A binary tree three ways: nested (`BinaryTree`: leaf 0, node [left, right], as the
// BinaryTrees collection lists them), as its in-order parent array (`BinaryTreeParentArray`:
// entry k holds the parent of the k-th node in order, 0 at the root, which is what
// `BinarySearchTreeParentArray` builds; see bst.ts), and as a Dyck path. The conversions are
// defined in Epsil, by recursion (recursion.ts); tests/map-definitions.test.ts checks them
// against an independent TypeScript reading.
import { add, at, equal, fold, iff, lets, sub, upTo } from "../../collections/src/families/tables.ts";
import { isLeaf, recurse, self } from "../../src/recursion.ts";

type MathJSON = unknown;

const left = (tree: MathJSON): MathJSON => ["At", tree, 1];
const right = (tree: MathJSON): MathJSON => ["At", tree, 2];

/** Mp00016: every node's subtrees swapped. */
export const mirrorOf = (tree: MathJSON): MathJSON =>
  recurse(["If", isLeaf("t"), 0, ["List", self(right("t")), self(left("t"))]], ["t"], tree);
export const mirrorBody: MathJSON = mirrorOf("_raw");

/** Mp00018: the right subtrees along the left border, in reverse order, each recursively the same.
 *  Walking down the border, each right subtree R is wrapped as [built so far, φ(R)], so the first
 *  (top) one ends deepest. */
export const leftBorderSymmetryBody: MathJSON = recurse(
  ["If", isLeaf("t"), "acc", self(left("t"), ["List", "acc", self(right("t"), 0)])],
  ["t", ["acc", "any"]],
  "_raw",
  0,
);

/** Mp00012: [L, R] as U φ(L) D φ(R). */
export const dyckPathOf = (tree: MathJSON): MathJSON =>
  recurse(
    ["If", isLeaf("t"), ["List"], ["Join", ["List", 1], self(left("t")), ["List", 0], self(right("t"))]],
    ["t"],
    tree,
  );
export const dyckPathBody: MathJSON = dyckPathOf("_raw");

/** Where the Dyck word `_raw`, read from position `from`, first returns to height 0, or 0. */
const firstReturn = (from: MathJSON, to: MathJSON): MathJSON => [
  "At",
  [
    "Fold",
    [
      "Function",
      [
        "If",
        ["Greater", ["At", "acc", 2], 0],
        "acc",
        [
          "List",
          ["Add", ["At", "acc", 1], ["Subtract", ["Multiply", 2, ["At", "_raw", "j"]], 1]],
          [
            "If",
            ["Equal", ["Add", ["At", "acc", 1], ["Subtract", ["Multiply", 2, ["At", "_raw", "j"]], 1]], 0],
            "j",
            0,
          ],
        ],
      ],
      "acc",
      "j",
    ],
    ["List", 0, 0],
    ["Range", from, to, 1],
  ],
  2,
];

/** Mp00012's inverse over positions `a`..`b` of the word: U A D B, cut at its first return r, as
 *  [φ⁻¹(A), φ⁻¹(B)]. Positions, not sub-words, so each step passes integers. */
export const treeOfDyckPathBody: MathJSON = recurse(
  [
    "If",
    ["Greater", "a", "b"],
    0,
    // A word that never returns isn't a Dyck path: a leaf here, which the guard then rejects.
    [
      "If",
      ["Equal", firstReturn("a", "b"), 0],
      0,
      [
        "List",
        self(["Add", "a", 1], ["Subtract", firstReturn("a", "b"), 1]),
        self(["Add", firstReturn("a", "b"), 1], "b"),
      ],
    ],
  ],
  ["a", "b"],
  1,
  ["Length", "_raw"],
);

/** How many nodes a tree has: one fewer than its leaves, which `Flatten` counts at once. */
const sizeOf = (tree: MathJSON): MathJSON => ["Subtract", ["Length", ["Flatten", ["List", tree]]], 1];

/** The number the root of `tree` gets when its nodes are numbered from `offset` + 1. */
const rootOf = (tree: MathJSON, offset: MathJSON): MathJSON => ["Add", offset, sizeOf(left(tree)), 1];

/** A tree's in-order parent array: its nodes numbered from `offset` + 1, the root's parent `parent`. */
const parentArrayExpression = (tree: MathJSON): MathJSON =>
  recurse(
    [
      "If",
      isLeaf("t"),
      ["List"],
      [
        "Join",
        self(left("t"), "offset", rootOf("t", "offset")),
        ["List", "parent"],
        self(right("t"), rootOf("t", "offset"), rootOf("t", "offset")),
      ],
    ],
    ["t", "offset", "parent"],
    tree,
    0,
    0,
  );

export const parentArrayBody: MathJSON = parentArrayExpression("_raw");

const parentCount: MathJSON = ["Length", "_raw"];

/** The root of nodes `lo`..`hi` of the array: the node whose parent lies outside them (0 when none does). */
const rootIn = (lo: MathJSON, hi: MathJSON): MathJSON =>
  fold(
    iff(["Or", ["Less", at("_raw", "pj"), lo], ["Greater", at("_raw", "pj"), hi]], "pj", "pf"),
    "pf",
    "pj",
    0,
    upTo(lo, hi),
  );

/** The tree an in-order parent array describes, over nodes `a`..`b`: the root is the node whose parent lies outside
 *  them, and its subtrees are those of the nodes before and after it, so the interval splits at each root. An array
 *  that is not a tree's has no root to split at, which the guard rejects. */
export const treeOfParentArrayBody: MathJSON = recurse(
  [
    "If",
    ["Greater", "a", "b"],
    0,
    lets(
      [["pr", rootIn("a", "b"), "integer"]],
      ["If", equal("pr", 0), 0, ["List", self("a", sub("pr", 1)), self(add("pr", 1), "b")]],
    ),
  ],
  ["a", "b"],
  1,
  parentCount,
);

/** Only an array that is some tree's in-order parent array converts: the tree built from it must give the array back.
 *  A tree's parent array is one, so an array that is not one (two roots, two left children, a cycle, labels out of
 *  order) differs from the array of whatever the body builds for it. */
export const treeOfParentArrayGuard: MathJSON = ["Equal", parentArrayExpression("_image"), "_raw"];

/** Only a Dyck path converts: the tree must give back the word. */
export const treeOfDyckPathGuard: MathJSON = [
  "Equal",
  recurse(
    ["If", isLeaf("t"), ["List"], ["Join", ["List", 1], self(left("t")), ["List", 0], self(right("t"))]],
    ["t"],
    "_image",
  ),
  "_raw",
];
