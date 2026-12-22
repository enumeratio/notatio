// Set-partition statistics, over `_x` = the list of blocks, each block a list of elements.
//
// Almost everything here is a statement about the BLOCK SIZES, read over the blocks themselves.
// Crossings and nestings are not: they read the standard ARC REPRESENTATION instead — within
// each block (already ascending), link consecutive elements — and compare arcs pairwise. See
// `ArcRepresentation` in @notatio/combinatorics for the same construction as a typed map.

import { fold as typedFold } from "../../collections/src/families/tables.ts";
import type { Definition, MathJSON } from "../../src/statistics/types.ts";
import {
  add,
  and,
  at,
  atLeastValue,
  atMostValue,
  bind,
  bindList,
  count,
  equals,
  floored,
  fold,
  forEach,
  visiting,
  greater,
  length,
  less,
  max,
  min,
  nonEmpty,
  or,
  positions,
  subtract,
  sumOver,
  where,
} from "../../src/statistics/vocabulary.ts";

const on = "SetPartition";
const stat = (head: string, summary: string, expr: Definition["expr"], note?: string): Definition => ({
  head,
  on,
  summary,
  expr,
  ...(note ? { note } : {}),
});

/** The size of each block. Read over the blocks themselves rather than by position, so the
 *  compiler can see each one is a list. */
const sizes: MathJSON = ["Map", ["Function", ["Length", "b"], "b"], "_x"];
/** How many blocks' sizes satisfy `predicate`. */
const blocksWhere = (predicate: (size: MathJSON) => MathJSON): MathJSON => [
  "Count",
  ["Filter", "_x", ["Function", predicate(["Length", "b"]), "b"]],
];

// ── the standard arc representation ──────────────────────────────────────────────────────
//
// Within one block (already ascending), link consecutive elements. The arcs are kept as two
// parallel lists of integers, their left ends and their right ends: a block's left ends are all
// but its last element, its right ends all but its first. Plain integer lists index cheaply,
// compiled or not, where a list of pairs would need its type proved at every `At`.

const lefts: MathJSON = ["Flatten", ["Map", ["Function", ["Most", "b"], "b"], "_x"]];
const rights: MathJSON = ["Flatten", ["Map", ["Function", ["Rest", "b"], "b"], "_x"]];
const arcCount: MathJSON = ["Length", lefts];

/** [isCrossing, isNesting] for arc i against arc j, computed together so the shared terms —
 *  which arc starts first, and its partner's endpoints — are each stated once. Relabel the two
 *  arcs a < b by left endpoint (distinct: a position starts at most one arc); c is the right
 *  endpoint of whichever starts at a, d the other's. Crossing is then exactly a < b < c < d and
 *  nesting a < b < d < c — Kasraoui–Zeng's definitions, read off without knowing beforehand
 *  which arc is which. */
const pairFlags = (i: MathJSON, j: MathJSON): MathJSON => {
  const p1 = at(i, lefts);
  const q1 = at(i, rights);
  const p2 = at(j, lefts);
  const q2 = at(j, rights);
  const iStartsFirst = less(p1, p2);
  const laterLeft: MathJSON = ["Max", p1, p2];
  const c: MathJSON = ["If", iStartsFirst, q1, q2];
  const d: MathJSON = ["If", iStartsFirst, q2, q1];
  const overlap = less(laterLeft, c);
  return ["List", and(overlap, less(c, d)), and(overlap, less(d, c))];
};
const isCrossing = (i: MathJSON, j: MathJSON): MathJSON => at(1, pairFlags(i, j));
const isNesting = (i: MathJSON, j: MathJSON): MathJSON => at(2, pairFlags(i, j));

/** Guard for a definition that reads a PAIR of arcs — needs at least two. */
const hasArcPair = (body: MathJSON): MathJSON => ["If", less(arcCount, 2), 0, body];
const laterArcs: MathJSON = ["Range", add("i", 1), arcCount, 1];
const allArcs: MathJSON = ["Range", 1, arcCount, 1];

const crossings: MathJSON = hasArcPair(sumOver(allArcs, count(laterArcs, isCrossing("i", "j"), "j"), "i"));
const nestings: MathJSON = hasArcPair(sumOver(allArcs, count(laterArcs, isNesting("i", "j"), "j"), "i"));
// Crossing and nesting are mutually exclusive per pair, so the total is how many pairs are
// either.
const crossingsAndNestings: MathJSON = hasArcPair(
  sumOver(allArcs, count(laterArcs, or(isCrossing("i", "j"), isNesting("i", "j")), "j"), "i"),
);

// ── block extremes and cyclic adjacency ──────────────────────────────────────────────────
//
// Blocks are ascending and ordered by least element, so a block's first and last entries are its
// minimum and maximum (its "opener" and "closer"), and `At(_x, 1)` is the block holding 1.

const firsts: MathJSON = ["Map", ["Function", ["At", "b", 1], "b"], "_x"];
const lasts: MathJSON = ["Map", ["Function", ["Last", "b"], "b"], "_x"];
/** The ground set's size n. */
const groundSize: MathJSON = ["Sum", sizes];
const sumOverBlocks = (term: (block: MathJSON) => MathJSON): MathJSON =>
  nonEmpty(["Sum", ["Map", ["Function", term("b"), "b"], "_x"]]);
const blockSpan = (b: MathJSON): MathJSON => subtract(["Last", b], ["At", b, 1]);

/** Guard for a definition that reads arcs — needs at least one. */
const hasArc = (body: MathJSON): MathJSON => ["If", less(arcCount, 1), 0, body];
/** i and i+1 in one block: an arc of length 1. */
const successions: MathJSON = hasArc(count(allArcs, equals(subtract(at("i", rights), at("i", lefts)), 1)));
/** i and i+1 in one block, cyclically: also n with 1, i.e. the block holding 1 reaches n. */
const antisingletons: MathJSON = nonEmpty(add(successions, ["If", equals(["Last", at(1)], groundSize), 1, 0]));
/** n choose 2 and n choose 3. */
const pairsIn = (n: MathJSON): MathJSON => ["Divide", ["Multiply", n, subtract(n, 1)], 2];
const triplesIn = (n: MathJSON): MathJSON => ["Divide", ["Multiply", n, subtract(n, 1), subtract(n, 2)], 6];
const singletonBlocks: MathJSON = blocksWhere((size) => equals(size, 1));

/** Element e's block opener, for e = 1 .. n. */
const openerOfEach: MathJSON = [
  "Map",
  ["Function", ["At", ["At", ["Filter", "_x", ["Function", ["Contains", "b", "e"], "b"]], 1], 1], "e"],
  ["Range", 1, groundSize],
];
/** Elements e with an earlier and a later element whose blocks open after e's block does. */
const internalPoints: MathJSON = [
  "If",
  less(groundSize, 3),
  0,
  count(
    ["Range", 2, subtract(groundSize, 1)],
    and(
      greater(max(forEach(["Range", 1, subtract("e", 1)], at("j", openerOfEach), "j")), at("e", openerOfEach)),
      greater(max(forEach(["Range", add("e", 1), groundSize], at("j", openerOfEach), "j")), at("e", openerOfEach)),
    ),
    "e",
  ),
];

// ── chains and components of arcs, for FindStat's crossing number, nesting number and components ──

const groundSet: MathJSON = ["Range", 1, groundSize, 1];
const blockIndices: MathJSON = ["Range", 1, ["Length", "_x"], 1];
/** For each element e, the right end of the arc leaving it, or 0 if none does. */
const arcEndFrom: MathJSON = forEach(
  groundSet,
  ["If", ["Contains", "arcLefts", "e"], at(["IndexOf", "arcLefts", "e"], "arcRights"), 0],
  "e",
);
/** `body` with the arcs' ends bound as lists of integers, as `arcEndFrom` reads them. */
const withArcLists = (body: MathJSON): MathJSON => bindList("arcLefts", lefts, bindList("arcRights", rights, body));
/**
 * The longest chain of arcs under `follows`, where `valid` says which arcs may take part. Arcs
 * are taken by their left end e in turn; the carried list holds, at entry e + 1, the longest
 * chain ending in the arc leaving e (entry 1 is a zero for the empty chain).
 */
const longestArcChain = (
  valid: (e: MathJSON) => MathJSON,
  follows: (earlier: MathJSON, e: MathJSON) => MathJSON,
): MathJSON => [
  "Max",
  fold(
    groundSet,
    forEach(["Range", 1, add(groundSize, 1), 1], 0, "w"),
    forEach(
      ["Range", 1, add(groundSize, 1), 1],
      [
        "If",
        equals("w", add(visiting, 1)),
        [
          "If",
          valid(visiting),
          add(
            1,
            max(
              forEach(
                ["Range", 0, subtract(visiting, 1), 1],
                ["If", equals("u", 0), 0, ["If", and(valid("u"), follows("u", visiting)), at(add("u", 1), "a"), 0]],
                "u",
              ),
            ),
          ),
          0,
        ],
        at("w", "a"),
      ],
      "w",
    ),
  ),
];
const arcEnd = (e: MathJSON): MathJSON => at(e, "ends");
/** Arcs that nest: the earlier one starts first and ends last. */
const nestingNumber: MathJSON = hasArc(
  withArcLists(
    bindList(
      "ends",
      arcEndFrom,
      longestArcChain(
        (e) => greater(arcEnd(e), 0),
        (earlier, e) => greater(arcEnd(earlier), arcEnd(e)),
      ),
    ),
  ),
);
/** Arcs that cross all at once: some point m has them all start at or before m and end after it. */
const crossingNumber: MathJSON = hasArc(
  withArcLists(
    bindList(
      "ends",
      arcEndFrom,
      max(
        forEach(
          ["Range", 1, subtract(groundSize, 1), 1],
          longestArcChain(
            (e) => and(atMostValue(e, "m"), greater(arcEnd(e), "m")),
            (earlier, e) => less(arcEnd(earlier), arcEnd(e)),
          ),
          "m",
        ),
      ),
    ),
  ),
);
/**
 * The components of the blocks under crossing: two blocks join when an arc of one crosses an arc
 * of the other. Each block carries the least block index it can reach, and a pass pulls in the
 * labels across every crossing; the components are the blocks that keep their own index.
 */
const arcComponents: MathJSON = [
  "If",
  less(arcCount, 1),
  ["Length", "_x"],
  bindList(
    "owner",
    forEach(groundSet, ["Min", ["Filter", blockIndices, ["Function", ["Contains", at("k", "_x"), "e"], "k"]]], "e"),
    bindList(
      "arcOwner",
      forEach(allArcs, at(at("i", lefts), "owner"), "i"),
      bind(
        "crossing",
        forEach(allArcs, forEach(allArcs, ["If", isCrossing("i", "j"), 1, 0], "j"), "i"),
        bindList(
          "labels",
          // The fold's accumulator is typed, so its start and each pass's result are bound as lists of integers.
          bindList("start", blockIndices, [
            "Fold",
            [
              "Function",
              bindList(
                "pass",
                bindList(
                  "reach",
                  forEach(
                    allArcs,
                    min(
                      forEach(
                        ["Range", 0, arcCount, 1],
                        [
                          "If",
                          equals("j", 0),
                          add(["Length", "_x"], 1),
                          [
                            "If",
                            equals(at("j", at("i", "crossing")), 1),
                            at(at("j", "arcOwner"), "a"),
                            add(["Length", "_x"], 1),
                          ],
                        ],
                        "j",
                      ),
                    ),
                    "i",
                  ),
                  forEach(
                    blockIndices,
                    min(
                      forEach(
                        ["Range", 0, arcCount, 1],
                        [
                          "If",
                          equals("i", 0),
                          at("c", "a"),
                          ["If", equals(at("i", "arcOwner"), "c"), at("i", "reach"), add(["Length", "_x"], 1)],
                        ],
                        "i",
                      ),
                    ),
                    "c",
                  ),
                ),
                "pass",
              ),
              "a",
              "b",
            ],
            "start",
            blockIndices,
          ]),
          count(blockIndices, equals(at("c", "labels"), "c"), "c"),
        ),
        "list<list<integer>>",
      ),
    ),
  ),
];

const closerCountAbove = (closer: MathJSON): MathJSON => [
  "Count",
  ["Filter", lasts, ["Function", greater("c", closer), "c"]],
];
/** Closers e with every larger element a closer: exactly n - e closers lie above e. */
const terminalClosers: MathJSON = nonEmpty([
  "Count",
  ["Filter", lasts, ["Function", equals(closerCountAbove("e"), subtract(max(lasts), "e")), "e"]],
]);

/** Pairs of blocks A, B (A opening first) with min B < max A < max B. */
const overlappingBlockPairs: MathJSON = [
  "If",
  less(["Length", "_x"], 2),
  0,
  sumOver(
    ["Range", 1, ["Length", "_x"]],
    count(
      ["Range", add("i", 1), ["Length", "_x"], 1],
      and(less(at("j", firsts), at("i", lasts)), less(at("i", lasts), at("j", lasts))),
      "j",
    ),
    "i",
  ),
];

// ── elements read through the block each lies in ─────────────────────────────────────────
//
// Block-pair and pattern statistics compare elements by their blocks. Everything below is a
// scalar expression in the elements, written inline rather than bound: the JavaScript compiler
// lowers it, and recomputing a small list per iteration is cheap there.

const blockCount: MathJSON = ["Length", "_x"];
/** The ground set's size, with no function literal inside, for use in nested loops. */
const n: MathJSON = ["Length", ["Flatten", "_x"]];
/** The number (from 1, by least element) of the block holding element e. */
const blockOf = (e: MathJSON): MathJSON =>
  sumOver(["Range", 1, blockCount], ["If", ["Contains", at("q"), e], "q", 0], "q");
const sameBlock = (a: MathJSON, b: MathJSON): MathJSON => equals(blockOf(a), blockOf(b));
const differentBlocks = (a: MathJSON, b: MathJSON): MathJSON => greater(["Abs", subtract(blockOf(a), blockOf(b))], 0);
const isOpener = (e: MathJSON): MathJSON => ["Contains", firsts, e];
const isCloser = (e: MathJSON): MathJSON => ["Contains", lasts, e];
const isSingleton = (e: MathJSON): MathJSON => and(isOpener(e), isCloser(e));

/** Pairs of elements a < b satisfying `condition`. */
const pairsWhere = (condition: (a: MathJSON, b: MathJSON) => MathJSON): MathJSON => [
  "If",
  less(n, 2),
  0,
  sumOver(["Range", 1, subtract(n, 1)], count(["Range", add("a", 1), n], condition("a", "b"), "b"), "a"),
];
/** Triples of elements a < b < c satisfying `condition`. */
const triplesWhere = (condition: (a: MathJSON, b: MathJSON, c: MathJSON) => MathJSON): MathJSON => [
  "If",
  less(n, 3),
  0,
  sumOver(
    ["Range", 1, subtract(n, 2)],
    sumOver(
      ["Range", add("a", 1), subtract(n, 1)],
      count(["Range", add("b", 1), n], condition("a", "b", "c"), "c"),
      "b",
    ),
    "a",
  ),
];
/** Quadruples of elements a < b < c < d satisfying `condition`. */
const quadruplesWhere = (condition: (a: MathJSON, b: MathJSON, c: MathJSON, d: MathJSON) => MathJSON): MathJSON => [
  "If",
  less(n, 4),
  0,
  sumOver(
    ["Range", 1, subtract(n, 3)],
    sumOver(
      ["Range", add("a", 1), subtract(n, 2)],
      sumOver(
        ["Range", add("b", 1), subtract(n, 1)],
        count(["Range", add("c", 1), n], condition("a", "b", "c", "d"), "d"),
        "c",
      ),
      "b",
    ),
    "a",
  ),
];

/** The shapes of three blocks' worth of pattern: elements a < b < c, by which of them share a block. */
const tripleShapes = {
  "1Over23": (a: MathJSON, b: MathJSON, c: MathJSON): MathJSON => and(sameBlock(b, c), differentBlocks(a, b)),
  "13Over2": (a: MathJSON, b: MathJSON, c: MathJSON): MathJSON => and(sameBlock(a, c), differentBlocks(a, b)),
  "1Over2Over3": (a: MathJSON, b: MathJSON, c: MathJSON): MathJSON =>
    and(differentBlocks(a, b), and(differentBlocks(a, c), differentBlocks(b, c))),
};
/** a < b lie in one block with none of its elements between them: an arc. */
const consecutiveInBlock = (a: MathJSON, b: MathJSON): MathJSON =>
  and(
    sameBlock(a, b),
    equals(count(["Range", 1, n], and(and(greater("e", a), less("e", b)), sameBlock("e", a)), "e"), 0),
  );
/** Occurrences of a pattern with side conditions on its positions (1 to 3), as in the family of
 *  Chern, Diaconis, Kane and Rhoades: some positions the least (`openers`) or greatest (`closers`)
 *  element of their block, some pairs consecutive in a block (`arcs`). */
const constrainedOccurrences = (
  shape: keyof typeof tripleShapes,
  { openers = [], closers = [], arcs = [] }: { openers?: number[]; closers?: number[]; arcs?: [number, number][] },
): MathJSON =>
  triplesWhere((a, b, c) => {
    const elements = [a, b, c];
    const conditions = [
      ...openers.map((p) => isOpener(elements[p - 1]!)),
      ...closers.map((p) => isCloser(elements[p - 1]!)),
      ...arcs.map(([p, q]) => consecutiveInBlock(elements[p - 1]!, elements[q - 1]!)),
    ];
    return conditions.reduce(and, tripleShapes[shape](a, b, c));
  });

/** Pairs a < b in different blocks with no element of either block strictly between them. */
const intertwiningNumber: MathJSON = pairsWhere((a, b) =>
  and(
    differentBlocks(a, b),
    equals(
      count(["Range", 1, n], and(and(greater("e", a), less("e", b)), or(sameBlock("e", a), sameBlock("e", b))), "e"),
      0,
    ),
  ),
);

/** Guard for a definition that pairs elements of different blocks — needs at least two. */
const hasTwoBlocks = (body: MathJSON): MathJSON => ["If", less(blockCount, 2), 0, body];

/** The lengths of the arcs of block `b`: gaps between consecutive elements. Empty for a singleton. */
const gaps = (b: MathJSON): MathJSON =>
  forEach(["Range", 1, subtract(["Length", b], 1), 1], subtract(at(add("j", 1), b), at("j", b)), "j");
/** The extreme (`Max` or `Min`) arc length over the blocks that have an arc, else `otherwise`. */
const arcLengthExtreme = (extreme: "Max" | "Min", otherwise: MathJSON): MathJSON => [
  "If",
  less(arcCount, 1),
  otherwise,
  [extreme, forEach(["Filter", "_x", ["Function", greater(["Length", "b"], 1), "b"]], [extreme, gaps("b")], "b")],
];

/** The least element of block `k` above `m`, or n + 1 when the block ends by then. */
const firstAbove = (k: MathJSON, m: MathJSON): MathJSON => [
  "If",
  greater(["Last", at(k)], m),
  at(
    add(floored(sumOver(["Range", 1, ["Length", at(k)]], ["If", atMostValue(at("j", at(k)), m), 1, 0], "j")), 1),
    at(k),
  ),
  add(n, 1),
];
/**
 * The split product glues block i of the left factor to block i of the right one, so a set
 * partition splits after m exactly when its blocks, in order of least element, reach above m in
 * that same order (blocks that don't reach last). It factors into one more than that many parts.
 */
const unsplittableFactors: MathJSON = nonEmpty([
  "If",
  less(n, 2),
  1,
  add(
    1,
    sumOver(
      ["Range", 1, subtract(n, 1), 1],
      [
        "If",
        less(blockCount, 2),
        1,
        [
          "If",
          equals(
            floored(
              sumOver(
                ["Range", 1, subtract(blockCount, 1), 1],
                ["If", greater(firstAbove("k", "m"), firstAbove(add("k", 1), "m")), 1, 0],
                "k",
              ),
            ),
            0,
          ),
          1,
          0,
        ],
      ],
      "m",
    ),
  ),
]);

const openerOf = (k: MathJSON): MathJSON => ["At", at(k), 1];
const closerOf = (k: MathJSON): MathJSON => ["Last", at(k)];

/** Pairs (j, i) with j the opener or closer of block k and i an
 *  element of an earlier (`before`) or later block, counted where `compare(i, j)` holds. */
const endpointPairs = (
  ends: (block: MathJSON) => MathJSON,
  before: boolean,
  compare: (i: MathJSON, j: MathJSON) => MathJSON,
): MathJSON =>
  sumOver(
    ["Range", 1, blockCount],
    count(["Range", 1, n], and((before ? less : greater)(blockOf("i"), "k"), compare("i", ends("k"))), "i"),
    "k",
  );

/** The sum of the positions i of the list `word` with word[i] > word[i + 1]. */
const majorIndexOf = (word: MathJSON): MathJSON => [
  "If",
  less(["Length", word], 2),
  0,
  sumOver(["Range", 1, subtract(["Length", word], 1)], ["If", greater(at("i", word), at(add("i", 1), word)), "i", 0]),
];
const blockMajorIndex: MathJSON = [
  "If",
  less(blockCount, 2),
  0,
  sumOver(
    ["Range", 1, subtract(blockCount, 1)],
    ["Multiply", "i", count(at("i"), greater("e", ["At", at(add("i", 1)), 1]), "e")],
  ),
];
const flattened: MathJSON = ["Flatten", "_x"];
/** Plus, for each block ending before the next begins, the elements beyond the first in the blocks so far. */
const flattenedMajorIndexVariant: MathJSON = add(majorIndexOf(flattened), [
  "If",
  less(blockCount, 2),
  0,
  sumOver(
    ["Range", 1, subtract(blockCount, 1)],
    [
      "If",
      less(["Last", at("i")], ["At", at(add("i", 1)), 1]),
      sumOver(["Range", 1, blockCount], ["If", atMostValue("t", "i"), subtract(["Length", at("t")], 1), 0], "t"),
      0,
    ],
  ),
]);

/** The least l for which the first l blocks hold exactly 1 .. m: their greatest element is their size. */
const firstAtomicBlocks: MathJSON = [
  "Min",
  where(
    ["Range", 1, blockCount],
    equals(max(forEach(["Range", 1, blockCount], ["If", atMostValue("t", "l"), ["Last", at("t")], 0], "t")), [
      "Sum",
      forEach(["Range", 1, blockCount], ["If", atMostValue("t", "l"), ["Length", at("t")], 0], "t"),
    ]),
    "l",
  ),
];

/** n - i summed over the arcs i = 1 .. A, less the arcs strictly over each element, plus the arcs strictly over each arc. */
const depthIndex: MathJSON = [
  "If",
  equals(arcCount, 0),
  0,
  subtract(
    add(
      subtract(["Multiply", arcCount, n], ["Divide", ["Multiply", arcCount, add(arcCount, 1)], 2]),
      sumOver(
        allArcs,
        count(allArcs, and(less(at("m", lefts), at("k", lefts)), less(at("k", rights), at("m", rights))), "m"),
        "k",
      ),
    ),
    // The arcs over each element, summed over elements, is the elements under each arc, summed over arcs: a block's
    // arcs together span its last element less its first, and each arc has one element that is an end.
    subtract(["Sum", ["Map", ["Function", blockSpan("b"), "b"], "_x"]], arcCount),
  ),
];

const ascentTopsAfterSmaller: MathJSON = [
  "If",
  less(n, 2),
  0,
  count(
    ["Range", 1, subtract(n, 1)],
    and(
      less(at("i", flattened), at(add("i", 1), flattened)),
      // Every smaller element lies before: exactly top - 1 earlier entries are smaller.
      equals(
        count(["Range", 1, "i"], less(at("j", flattened), at(add("i", 1), flattened)), "j"),
        subtract(at(add("i", 1), flattened), 1),
      ),
    ),
  ),
];

/** Blocks s < t whose i-th arcs interlace, each block's arcs closed off by an arc to n + 1. */
const interlacingNumber: MathJSON = (() => {
  // The blocks are bound where they are read: a loop variable used inside a nested lambda loses its type.
  /** The j-th element of `block`, with n + 1 appended. */
  const elementOf = (block: MathJSON, j: MathJSON): MathJSON => [
    "If",
    greater(j, ["Length", block]),
    add("il_n", 1),
    ["At", block, j],
  ];
  const [sa, sb, ta, tb] = [
    elementOf("il_s", "i"),
    elementOf("il_s", add("i", 1)),
    elementOf("il_t", "i"),
    elementOf("il_t", add("i", 1)),
  ];
  return [
    "If",
    less(blockCount, 2),
    0,
    bind(
      "il_n",
      n,
      sumOver(
        ["Range", 1, subtract(blockCount, 1)],
        bind(
          "il_s",
          at("s"),
          sumOver(
            ["Range", add("s", 1), blockCount],
            bind(
              "il_t",
              at("t"),
              count(
                ["Range", 1, ["Min", ["Length", "il_s"], ["Length", "il_t"]]],
                or(
                  and(less(sa, ta), and(less(ta, sb), less(sb, tb))),
                  and(less(ta, sa), and(less(sa, tb), less(tb, sb))),
                ),
              ),
              "list<integer>",
            ),
            "t",
          ),
          "list<integer>",
        ),
        "s",
      ),
      "integer",
    ),
  ];
})();

const firstBlockSecondElementOrSmallestCloser: MathJSON = [
  "If",
  equals(["Length", at(1)], 1),
  1,
  min(["List", ["At", at(1), 2], min(forEach(where("_x", greater(["Length", "b"], 1), "b"), ["Last", "b"], "b"))]),
];

// ── the word of block numbers, blocks ordered by greatest element (FindStat's Mahonian word) ──

/** The number (from 0, by greatest element) of the block holding element e: the Mahonian word's letter at e. */
const letterAt = (e: MathJSON): MathJSON => {
  const greatest = sumOver(["Range", 1, blockCount], ["If", ["Contains", at("q"), e], ["Last", at("q")], 0], "q");
  return count(lasts, less("c", greatest), "c");
};
const mahonianDescents: MathJSON = [
  "If",
  less(n, 2),
  0,
  count(["Range", 1, subtract(n, 1)], greater(letterAt("i"), letterAt(add("i", 1)))),
];
const mahonianInversions: MathJSON = [
  "If",
  less(n, 2),
  0,
  sumOver(["Range", 1, subtract(n, 1)], count(["Range", add("i", 1), n], greater(letterAt("i"), letterAt("j")), "j")),
];
const mahonianMajorIndex: MathJSON = [
  "If",
  less(n, 2),
  0,
  sumOver(["Range", 1, subtract(n, 1)], ["If", greater(letterAt("i"), letterAt(add("i", 1))), "i", 0]),
];
/** Excedances: positions where the word exceeds its nondecreasing rearrangement, whose i-th entry is
 *  the number of blocks whose letters, with every earlier block's, all lie before position i. */
const mahonianExcedances: MathJSON = count(
  ["Range", 1, n],
  greater(
    letterAt("i"),
    count(
      ["Range", 1, blockCount],
      less(
        sumOver(
          ["Range", 1, blockCount],
          ["If", atMostValue(at("c", lasts), at("k", lasts)), ["Length", at("c")], 0],
          "c",
        ),
        "i",
      ),
      "k",
    ),
  ),
);
/** The major index of the word restricted to each pair of letters r < s, summed. */
const zIndex: MathJSON = [
  "If",
  less(blockCount, 2),
  0,
  sumOver(
    ["Range", 0, subtract(blockCount, 2)],
    sumOver(
      ["Range", add("r", 1), subtract(blockCount, 1)],
      majorIndexOf(where(forEach(["Range", 1, n], letterAt("e"), "e"), or(equals("v", "r"), equals("v", "s")), "v")),
      "s",
    ),
    "r",
  ),
];

/** i moved k places on, wrapping from n round to 1. */
const rotated = (i: MathJSON, k: MathJSON): MathJSON => add(["Mod", subtract(add(i, k), 1), n], 1);
/** The least k for which rotating by k keeps the same elements together. */
const rotationOrbitSize: MathJSON = [
  "Min",
  where(
    ["Range", 1, n],
    equals(
      sumOver(
        ["Range", 1, n],
        count(
          ["Range", 1, n],
          greater(
            [
              "Abs",
              subtract(
                ["If", sameBlock("i", "j"), 1, 0],
                ["If", sameBlock(rotated("i", "k"), rotated("j", "k")), 1, 0],
              ),
            ],
            0,
          ),
          "j",
        ),
        "i",
      ),
      0,
    ),
    "k",
  ),
];

// ── perfect matchings ───────────────────────────────────────────────────────────────────
//
// A perfect matching is its pairs, each ascending and ordered by least element: the set partition
// into 2-element blocks. `_x` is the list of pairs, so n = Length(_x) is the number of pairs and 2n
// the number of points.

const matched = (head: string, summary: string, expr: Definition["expr"], note?: string): Definition => ({
  head,
  on: "PerfectMatching",
  summary,
  expr,
  ...(note ? { note } : {}),
});
/** How many pairs satisfy `predicate`, which reads a pair as `b`. */
const matchedPairsWhere = (predicate: MathJSON): MathJSON => ["Count", ["Filter", "_x", ["Function", predicate, "b"]]];

/** The sum over pairs i < j of `term(i, j)`, which reads the openers and closers of the matching's pairs as `openers` and `closers`. */
const pairsOfPairs = (term: (earlier: MathJSON, later: MathJSON) => MathJSON): MathJSON =>
  nonEmpty(
    bindList(
      "openers",
      firsts,
      bindList(
        "closers",
        lasts,
        floored(sumOver(positions, sumOver(where(positions, greater("j", "i"), "j"), term("i", "j"), "j"))),
      ),
    ),
  );

const FINDSTAT_PERFECT_MATCHING_STATISTICS: readonly Definition[] = [
  matched(
    "PropagatingNumber",
    "Pairs with one point among the first n and the other among the last n, for a matching of 2n points.",
    matchedPairsWhere(and(atMostValue(["At", "b", 1], length()), less(length(), ["Last", "b"]))),
  ),
  matched(
    "EarlyCloserPairCount",
    "Pairs whose larger point is at most n + 1, for a matching of 2n points.",
    matchedPairsWhere(atMostValue(["Last", "b"], add(length(), 1))),
  ),
  matched(
    "MaximalNestingCount",
    "The most pairs that nest one pair: the largest number of pairs (a, b) with a < c and d < b, over the pairs (c, d).",
    nonEmpty(
      bindList(
        "openers",
        firsts,
        bindList(
          "closers",
          lasts,
          max(
            forEach(
              positions,
              count(
                positions,
                and(less(at("j", "openers"), at("i", "openers")), greater(at("j", "closers"), at("i", "closers"))),
                "j",
              ),
              "i",
            ),
          ),
        ),
      ),
    ),
    "FindStat's St001046.",
  ),
  matched(
    "ClosersBelowLargestOpener",
    "The pairs whose larger point is below the largest opener, the larger point of the pair opening last.",
    nonEmpty(subtract(max(firsts), length())),
    "FindStat's St000840. Every other opener is below the largest, so the closers below it number the largest opener less the pairs.",
  ),
  matched(
    "IdentityMatchingEdgeCount",
    "Pairs {2k - 1, 2k}: the edges shared with the matching 12, 34, 56, ....",
    matchedPairsWhere(and(equals(["Mod", ["At", "b", 1], 2], 1), equals(subtract(["Last", "b"], ["At", "b", 1]), 1))),
    "FindStat's St001997. The identity matching is 12, 34, 56, ....",
  ),
  matched(
    "MaximalRightCrossingCount",
    "The most pairs (c, d) with a < c < b < d, over the pairs (a, b): arcs that cross a given arc at its right end.",
    nonEmpty(
      bindList(
        "openers",
        firsts,
        bindList(
          "closers",
          lasts,
          max(
            forEach(
              positions,
              count(
                positions,
                and(
                  and(less(at("i", "openers"), at("j", "openers")), less(at("j", "openers"), at("i", "closers"))),
                  less(at("i", "closers"), at("j", "closers")),
                ),
                "j",
              ),
              "i",
            ),
          ),
        ),
      ),
    ),
    "FindStat's St001047 counts these, though its title says arcs crossing a given arc: its code sweeps the closers and counts the arcs opened inside and still open, which leaves out the arcs crossing at the left end.",
  ),
  matched(
    "AlignedPairCount",
    "Pairs of pairs (a, b), (c, d) with a < b < c < d.",
    pairsOfPairs((earlier, later) => ["If", less(at(earlier, "closers"), at(later, "openers")), 1, 0]),
    "FindStat's St000719, its alignments. Any two pairs cross, nest or align, so the three counts sum to n choose 2.",
  ),
  matched(
    "CrossingsPlusTwiceNestings",
    "The crossings plus twice the nestings.",
    pairsOfPairs((earlier, later) =>
      add(
        ["If", less(at(later, "openers"), at(earlier, "closers")), 1, 0],
        ["If", less(at(later, "closers"), at(earlier, "closers")), 1, 0],
      ),
    ),
    "FindStat's St000043. For a pair opening before another, the other opens inside it when it crosses or nests, and closes inside it when it nests, so 1 for the first and 2 for both.",
  ),
];

// ── more perfect matchings ───────────────────────────────────────────────────────────────
//
// The points are 1 .. 2n; `m` lists the partner of each, and `openers` the smaller point of each pair.

const times = (a: MathJSON, b: MathJSON): MathJSON => ["Multiply", a, b];
const ifThen = (condition: MathJSON): MathJSON => ["If", condition, 1, 0];

/** 1 when pair i starts first and crosses pair j: a < c < b < d for i = (a, b), j = (c, d), reading `openers` and `closers`. */
const crossesForward = (i: MathJSON, j: MathJSON): MathJSON =>
  ifThen(
    and(
      and(less(at(i, "openers"), at(j, "openers")), less(at(j, "openers"), at(i, "closers"))),
      less(at(i, "closers"), at(j, "closers")),
    ),
  );
const points: MathJSON = ["Range", 1, times(2, length())];
const pointCount: MathJSON = times(2, length());
/** Entry p of `m` is the point matched with p. */
const partners: MathJSON = bindList(
  "openers",
  firsts,
  bindList(
    "closers",
    lasts,
    forEach(
      points,
      max([
        "Join",
        ["List", 0],
        forEach(
          positions,
          [
            "If",
            equals(at("i", "openers"), "p"),
            at("i", "closers"),
            ["If", equals(at("i", "closers"), "p"), at("i", "openers"), 0],
          ],
          "i",
        ),
      ]),
      "p",
    ),
  ),
);
/** `body` for a matching with at least one pair, with `m` bound to the partners and `openers` to the smaller points. */
const withPartners = (body: MathJSON, empty: MathJSON = 0): MathJSON =>
  nonEmpty(bindList("openers", firsts, bindList("m", partners, body)), empty);
const partnerOf = (p: MathJSON): MathJSON => at(p, "m");

/** Where p is after one step: its partner, then one on, from 2n round to 1. */
const stepAfterMatching = (p: MathJSON): MathJSON => add(["Mod", partnerOf(p), pointCount], 1);
/** Where p is after k such steps. */
const stepsFrom = (p: MathJSON, k: MathJSON): MathJSON => [
  "Fold",
  ["Function", stepAfterMatching("w"), "w", "t"],
  p,
  ["Range", 1, k],
];
/** p is the least point of its cycle: no later step reaches a smaller point. */
const leadsCycle = (p: MathJSON): MathJSON => equals(count(points, less(stepsFrom(p, "k"), p), "k"), 0);

/** The letter of each point in the restricted growth word: the pairs opening no later than its own pair. */
const growthWord: MathJSON = forEach(
  points,
  count(positions, atMostValue(at("i", "openers"), ["Min", ["List", "p", partnerOf("p")]]), "i"),
  "p",
);
/** The triples i < j < k of points whose letters in the growth word `w` satisfy `pattern`. */
const growthPatternCount = (pattern: (a: MathJSON, b: MathJSON, c: MathJSON) => MathJSON): MathJSON =>
  withPartners(
    bindList(
      "w",
      growthWord,
      floored(
        sumOver(
          points,
          floored(
            sumOver(
              points,
              count(
                points,
                and(and(greater("j", "i"), greater("k", "j")), pattern(at("i", "w"), at("j", "w"), at("k", "w"))),
                "k",
              ),
              "j",
            ),
          ),
          "i",
        ),
      ),
    ),
  );

/** The point p after k points on, from 2n round to 1. */
const rotatedPoint = (p: MathJSON, k: MathJSON): MathJSON => add(["Mod", add(p, subtract(k, 1)), pointCount], 1);
/** The point p reflected: k - p, from 2n round to 1. */
const reflectedPoint = (p: MathJSON, k: MathJSON): MathJSON =>
  add(["Mod", subtract(add(k, pointCount), p), pointCount], 1);
/** The symmetry `image` keeps the matching: it takes the partner of every point to the partner of the image. */
const keepsMatching = (image: (p: MathJSON) => MathJSON): MathJSON =>
  equals(count(points, ["NotEqual", partnerOf(image("p")), image(partnerOf("p"))], "p"), 0);

const FINDSTAT_PERFECT_MATCHING_STATISTICS_2: readonly Definition[] = [
  matched(
    "ArcDiagramComponentCount",
    "The points i such that the points 1 .. i are matched among themselves.",
    nonEmpty(
      count(points, equals(matchedPairsWhere(and(atMostValue(["At", "b", 1], "i"), less("i", ["Last", "b"]))), 0)),
    ),
    "FindStat's St000843, the decomposition number: the components of the arc diagram, cut at each point no pair spans.",
  ),
  matched(
    "UnicellularMapVertexCount",
    "The cycles of the matching, as a fixed-point-free involution, followed by the long cycle 1 -> 2 -> ... -> 2n -> 1.",
    withPartners(count(points, leadsCycle("i"))),
    "FindStat's St000044, the vertices of the unicellular map the matching gives.",
  ),
  matched(
    "RestrictedGrowthTwoThreeOneCount",
    "The triples i < j < k of points whose letters in the restricted growth word are in the order 2 3 1.",
    growthPatternCount((a, b, c) => and(less(c, a), less(a, b))),
    "FindStat's St001835. The restricted growth word has for each point the number of its pair among the pairs by smaller point.",
  ),
  matched(
    "RestrictedGrowthTwoOneThreeCount",
    "The triples i < j < k of points whose letters in the restricted growth word are in the order 2 1 3.",
    growthPatternCount((a, b, c) => and(less(b, a), less(a, c))),
    "FindStat's St001836.",
  ),
  matched(
    "RestrictedGrowthThreeOneTwoCount",
    "The triples i < j < k of points whose letters in the restricted growth word are in the order 3 1 2.",
    growthPatternCount((a, b, c) => and(less(b, c), less(c, a))),
    "FindStat's St001837.",
  ),
  matched(
    "DihedralOrbitSize",
    "The matchings the rotations and reflections of the 2n points take this one to.",
    withPartners(
      [
        "Divide",
        times(4, length()),
        floored(
          sumOver(
            ["Range", 0, subtract(pointCount, 1)],
            add(
              ifThen(keepsMatching((p) => rotatedPoint(p, "g"))),
              ifThen(keepsMatching((p) => reflectedPoint(p, "g"))),
            ),
            "g",
          ),
        ),
      ],
      1,
    ),
    "FindStat's St000945. By the orbit-stabilizer theorem the orbit has the 4n symmetries divided by those that keep the matching. The empty matching is its own orbit.",
  ),
  matched(
    "CrossingFormHalfRank",
    "Half the rank of the skew-symmetric matrix on the pairs that is 1 where a pair (a, b) crosses a pair (c, d) with a < c < b < d, and -1 where it is crossed the other way.",
    nonEmpty(
      bindList(
        "openers",
        firsts,
        bindList(
          "closers",
          lasts,
          bindList(
            "form",
            // Built a row at a time: `MatrixRank` takes a literal matrix, not a lazy `Map`.
            typedFold(
              [
                "Join",
                "rows",
                ["List", forEach(positions, subtract(crossesForward("k", "j"), crossesForward("j", "k")), "j")],
              ],
              "rows",
              "k",
              ["List"],
              positions,
              "list<list<integer>>",
            ) as MathJSON,
            ["Divide", ["MatrixRank", "form"], 2],
            "list<list<integer>>",
          ),
        ),
      ),
    ),
    "FindStat's St001444. The rank of a skew-symmetric matrix is even, so the half is exact.",
  ),
];

/** The pairs a cut after point k separates: opening at or before k and closing after it, over the matching's `openers` and `closers`. */
const pairsAcrossCut = (k: MathJSON): MathJSON =>
  count(positions, and(atMostValue(at("i", "openers"), k), less(k, at("i", "closers"))), "i");

const FINDSTAT_PERFECT_MATCHING_STATISTICS_3: readonly Definition[] = [
  matched(
    "OscillatingTableauLargestPartitionSize",
    "The most pairs a cut between two points separates: the largest number of pairs with one point on each side.",
    nonEmpty(
      bindList(
        "openers",
        firsts,
        bindList(
          "closers",
          lasts,
          max(forEach(["Range", 1, subtract(times(2, length()), 1)], pairsAcrossCut("k"), "k")),
        ),
      ),
    ),
    "FindStat's St000720. The oscillating tableau of Sundaram's map has the pairs open after a point as its partition, so its largest partition is the most pairs open at a cut.",
  ),
  matched(
    "OscillatingTableauWeight",
    "The sum over the pairs of the larger point less the smaller: the pairs a cut separates, summed over the cuts.",
    nonEmpty(["Sum", ["Map", ["Function", blockSpan("b"), "b"], "_x"]]),
    "FindStat's St000721, the weight of the matching: the sizes of the oscillating tableau's partitions, the pairs open after each point, summed. A pair is open after each point from its smaller point up to the one before its larger.",
  ),
];

// ── set compositions ─────────────────────────────────────────────────────────────────────
//
// A set composition is its blocks in order, each ascending: `_x` is the list of blocks, as for a set
// partition, but the order of the blocks counts.

/** The elements in order, block by block. */
const compositionValues: MathJSON = ["Flatten", "_x"];
/** For each element of `compositionValues`, the position of its block. */
const compositionOwners: MathJSON = ["Flatten", forEach(["Range", 1, blockCount], forEach(at("k"), "k", "e"), "k")];
/** Elements a < c < b in blocks of increasing position, read as the pattern 132 across blocks. */
const compositionPattern132: MathJSON = nonEmpty(
  bindList(
    "values",
    compositionValues,
    bindList(
      "owners",
      compositionOwners,
      floored(
        sumOver(
          ["Range", 1, ["Length", "values"]],
          sumOver(
            where(["Range", 1, ["Length", "values"]], greater(at("q", "owners"), at("p", "owners")), "q"),
            count(
              ["Range", 1, ["Length", "values"]],
              and(
                greater(at("r", "owners"), at("q", "owners")),
                and(less(at("p", "values"), at("r", "values")), less(at("r", "values"), at("q", "values"))),
              ),
              "r",
            ),
            "q",
          ),
          "p",
        ),
      ),
    ),
  ),
);

const SET_COMPOSITION_STATISTICS: readonly Definition[] = [
  {
    head: "SetCompositionOccurrencesOf132",
    on: "SetComposition",
    summary: "The occurrences of the pattern 132 in a set composition.",
    expr: compositionPattern132,
    note: "FindStat's St001898. An occurrence is elements a < c < b taken from three blocks in this order, the first from the earliest block.",
  },
];

export const SET_PARTITION_STATISTICS: readonly Definition[] = [
  stat("Blocks", "The number of blocks.", ["Length", "_x"]),
  stat("LargestBlock", "The size of the largest block.", nonEmpty(["Max", sizes])),
  stat("SmallestBlock", "The size of the smallest block.", nonEmpty(["Min", sizes])),
  stat("BlockSizeSpan", "Largest block size minus smallest.", nonEmpty(subtract(["Max", sizes], ["Min", sizes]))),
  stat(
    "SingletonBlocks",
    "Blocks containing exactly one element.",
    blocksWhere((size) => equals(size, 1)),
  ),
  stat(
    "BlocksAtLeastTwo",
    "Blocks containing at least two elements.",
    blocksWhere((size) => atLeastValue(size, 2)),
  ),
  stat(
    "BlocksSizeTwo",
    "Blocks containing exactly two elements.",
    blocksWhere((size) => equals(size, 2)),
  ),
  stat("LastBlockSize", "The size of the final block.", nonEmpty(["Last", sizes])),
  stat(
    "Crossings",
    "Pairs of arcs a < b < c < d with a~c and b~d.",
    crossings,
    "Read off the standard arc representation: within each block, consecutive elements are linked, and a crossing is two arcs whose spans interleave rather than nest or sit apart.",
  ),
  stat(
    "Nestings",
    "Pairs of arcs a < b < c < d with a~d and b~c.",
    nestings,
    "The complementary case to Crossings: one arc's span strictly contains the other's. Equidistributed with Crossings over set partitions of [n] (Kasraoui–Zeng), and the noncrossing and nonnesting partitions are each counted by the Catalan numbers.",
  ),
  stat("CrossingNestingTotal", "Crossings plus nestings.", crossingsAndNestings),
  // FindStat statistics, named by their descriptions; each is checked against FindStat's own values.
  stat(
    "SetPartitionRank",
    "The number of elements minus the number of blocks.",
    nonEmpty(subtract(groundSize, ["Length", "_x"])),
  ),
  stat(
    "DimensionIndex",
    "The sum over blocks of largest minus smallest element, plus one.",
    sumOverBlocks((b) => add(blockSpan(b), 1)),
  ),
  stat(
    "SumOfBlockMinima",
    "The sum of the smallest elements of the blocks.",
    sumOverBlocks((b) => ["At", b, 1]),
  ),
  stat(
    "SumOfBlockMaxima",
    "The sum of the largest elements of the blocks.",
    sumOverBlocks((b) => ["Last", b]),
  ),
  stat("Antisingletons", "Elements i with i + 1 in the same block, counting n + 1 as 1.", antisingletons),
  stat(
    "SingletonsAndAntisingletons",
    "Singleton blocks plus antisingletons.",
    nonEmpty(add(singletonBlocks, antisingletons)),
  ),
  stat("BlocksAndAntisingletons", "Blocks plus antisingletons.", nonEmpty(add(["Length", "_x"], antisingletons))),
  stat("Successions", "Elements i with i + 1 in the same block.", nonEmpty(successions)),
  stat(
    "MaximalBlockDifference",
    "The largest difference between two elements of one block.",
    nonEmpty(["Max", ["Map", ["Function", blockSpan("b"), "b"], "_x"]]),
  ),
  stat("FirstBlockCardinality", "The size of the block containing 1.", nonEmpty(["Length", at(1)])),
  stat("LargestElementInFirstBlock", "The largest element of the block containing 1.", nonEmpty(["Last", at(1)])),
  stat(
    "InternalPoints",
    "Elements with an earlier and a later element whose blocks open after theirs does.",
    internalPoints,
    "An element e is internal when some f < e < g have blocks with larger least element than e's block (Mansour, Section 5.5).",
  ),
  stat("OverlappingBlockPairs", "Pairs of blocks A, B with min A < min B < max A < max B.", overlappingBlockPairs),
  stat(
    "SameBlockPairs",
    "Pairs of elements in one block.",
    sumOverBlocks((b) => pairsIn(["Length", b])),
  ),
  stat(
    "SameBlockTriples",
    "Triples of elements in one block.",
    sumOverBlocks((b) => triplesIn(["Length", b])),
  ),
  stat(
    "DistinctBlockPairs",
    "Pairs of elements in different blocks.",
    nonEmpty(
      subtract(
        pairsIn(groundSize),
        sumOverBlocks((b) => pairsIn(["Length", b])),
      ),
    ),
  ),
  stat(
    "DimensionExponent",
    "The sum over blocks of span minus (size - 1).",
    sumOverBlocks((b) => subtract(blockSpan(b), subtract(["Length", b], 1))),
  ),
  stat("LargestOpener", "The largest of the blocks' smallest elements.", nonEmpty(["Max", firsts])),
  stat("SmallestCloser", "The smallest of the blocks' largest elements.", nonEmpty(["Min", lasts])),
  stat("TerminalClosers", "Closers e with every larger element also a closer.", terminalClosers),
  stat(
    "BlocksWithOddMinimum",
    "Blocks whose smallest element is odd.",
    nonEmpty(["Count", ["Filter", firsts, ["Function", equals(["Mod", "f", 2], 1), "f"]]]),
  ),
  stat(
    "BlocksWithEvenMinimum",
    "Blocks whose smallest element is even.",
    nonEmpty(["Count", ["Filter", firsts, ["Function", equals(["Mod", "f", 2], 0), "f"]]]),
  ),
  stat(
    "RotationOrbitSize",
    "The number of distinct partitions rotation i -> i + 1 (mod n) makes of this one.",
    nonEmpty(rotationOrbitSize),
  ),
  stat(
    "IntertwiningNumber",
    "Pairs a < b in different blocks with no element of either block between them.",
    intertwiningNumber,
    "The block intertwiners of Ehrenborg and Readdy (Juggling and applications to q-analogues), counted over all pairs of blocks.",
  ),
  // Steingrímsson's statistics, by which end of block k (opener = least, closer = greatest) is
  // compared with the elements of the blocks before or after it.
  stat(
    "RightOpenerSmaller",
    "Pairs of an opener j and a larger element i of an earlier block.",
    hasTwoBlocks(endpointPairs(openerOf, true, greater)),
    "FindStat's ros (right, opener, smaller): an inversion of the set partition in Steingrímsson's sense.",
  ),
  stat(
    "RightOpenerBigger",
    "Pairs of an opener j and a smaller element i of an earlier block.",
    hasTwoBlocks(endpointPairs(openerOf, true, less)),
    "FindStat's rob (right, opener, bigger).",
  ),
  stat(
    "LeftOpenerSmaller",
    "Pairs of an opener j and a larger element i of a later block.",
    hasTwoBlocks(endpointPairs(openerOf, false, greater)),
    "FindStat's los (left, opener, smaller), the dual major index.",
  ),
  stat(
    "RightCloserSmaller",
    "Pairs of a closer j and a larger element i of an earlier block.",
    hasTwoBlocks(endpointPairs(closerOf, true, greater)),
    "FindStat's rcs (right, closer, smaller).",
  ),
  stat(
    "RightCloserBigger",
    "Pairs of a closer j and a smaller element i of an earlier block.",
    hasTwoBlocks(endpointPairs(closerOf, true, less)),
    "FindStat's rcb (right, closer, bigger).",
  ),
  stat(
    "LeftCloserSmaller",
    "Pairs of a closer j and a larger element i of a later block.",
    hasTwoBlocks(endpointPairs(closerOf, false, greater)),
    "FindStat's lcs (left, closer, smaller).",
  ),
  stat(
    "LeftCloserBigger",
    "Pairs of a closer j and a smaller element i of a later block.",
    hasTwoBlocks(endpointPairs(closerOf, false, less)),
    "FindStat's lcb (left, closer, bigger).",
  ),
  stat(
    "BlockMajorIndex",
    "The sum over blocks i of i times the elements of block i above the least element of block i + 1.",
    blockMajorIndex,
  ),
  stat(
    "FlattenedMajorIndex",
    "The major index of the permutation listing the blocks in order, each ascending.",
    majorIndexOf(flattened),
  ),
  stat(
    "HuangRhoadesMajorIndex",
    "The major index of the flattened permutation, plus for each block ending before the next begins the elements so far beyond each block's first.",
    flattenedMajorIndexVariant,
    "Huang and Rhoades' variant (Ordered set partitions and the 0-Hecke algebra, eq. 2.7).",
  ),
  stat(
    "FirstAtomicComponentBlockCount",
    "The least l for which the first l blocks hold exactly 1 .. m.",
    nonEmpty(firstAtomicBlocks),
  ),
  stat(
    "DepthIndex",
    "The sum of n - i over the arcs i, less the depth of each element, plus the depth of each arc.",
    depthIndex,
    "An element's depth is the arcs strictly over it; an arc's, the arcs strictly over it.",
  ),
  stat(
    "FlattenedAscentTopsAfterSmaller",
    "Ascent tops of the flattened word with every smaller element earlier.",
    ascentTopsAfterSmaller,
    "The binary logarithm of the number of set partitions with the same flattened word.",
  ),
  stat(
    "InterlacingNumber",
    "Pairs of blocks whose i-th arcs interlace, each block closed by an arc to infinity.",
    interlacingNumber,
  ),
  stat(
    "FirstBlockSecondOrSmallestNonsingletonMaximum",
    "The smaller of the second element of the block holding 1 and the smallest closer; 1 when {1} is a block.",
    nonEmpty(firstBlockSecondElementOrSmallestCloser),
    "A closer is the greatest element of a non-singleton block.",
  ),
  // The Mahonian word numbers each element's block, the blocks ordered by greatest element.
  stat("MahonianWordExcedances", "Excedances of the Mahonian word.", nonEmpty(mahonianExcedances)),
  stat("MahonianWordDescents", "Descents of the Mahonian word.", mahonianDescents),
  stat("MahonianWordInversions", "Inversions of the Mahonian word.", mahonianInversions),
  stat("MahonianWordMajorIndex", "The major index of the Mahonian word.", mahonianMajorIndex),
  stat(
    "MahonianWordZIndex",
    "The major indices of the Mahonian word restricted to each pair of letters, summed.",
    zIndex,
  ),
  // Klazar occurrences of a pattern: "/" separates its blocks, so 13/2 is {{1,3},{2}}.
  stat(
    "OccurrencesOf12Over3",
    "Occurrences of the pattern 12/3: a < b in one block and c > b in another.",
    triplesWhere((a, b, c) => and(sameBlock(a, b), differentBlocks(a, c))),
  ),
  stat(
    "OccurrencesOf13Over2",
    "Occurrences of the pattern 13/2: a < c in one block with b between them in another.",
    triplesWhere(tripleShapes["13Over2"]),
  ),
  stat(
    "OccurrencesOf1Over23",
    "Occurrences of the pattern 1/23: b < c in one block and a < b in another.",
    triplesWhere(tripleShapes["1Over23"]),
  ),
  stat(
    "OccurrencesOf1Over2Over3",
    "Occurrences of the pattern 1/2/3: a < b < c in three different blocks.",
    triplesWhere(tripleShapes["1Over2Over3"]),
  ),
  stat(
    "OccurrencesOf13Over24",
    "Occurrences of the pattern 13/24: a < b < c < d with a, c in one block and b, d in another.",
    quadruplesWhere((a, b, c, d) => and(sameBlock(a, c), and(sameBlock(b, d), differentBlocks(a, b)))),
  ),
  stat(
    "OccurrencesOf12Over34",
    "Occurrences of the pattern 12/34: a < b < c < d with a, b in one block and c, d in another.",
    quadruplesWhere((a, b, c, d) => and(sameBlock(a, b), and(sameBlock(c, d), differentBlocks(a, c)))),
  ),
  // Pairs a < b in different blocks (DistinctBlockPairs), restricted at either end.
  stat(
    "SingletonBeforeCloserPairs",
    "Pairs a < b in different blocks with a a singleton block and b the greatest element of its block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), and(isSingleton(a), isCloser(b)))),
  ),
  stat(
    "OpenerBeforeCloserPairs",
    "Pairs a < b in different blocks with a the least and b the greatest element of its block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), and(isOpener(a), isCloser(b)))),
  ),
  stat(
    "CloserBeforeSingletonPairs",
    "Pairs a < b in different blocks with a the greatest element of its block and b a singleton block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), and(isCloser(a), isSingleton(b)))),
  ),
  stat(
    "CloserBeforeOpenerPairs",
    "Pairs a < b in different blocks with a the greatest and b the least element of its block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), and(isCloser(a), isOpener(b)))),
  ),
  stat(
    "SingletonBeforeLargerPairs",
    "Pairs a < b in different blocks with a a singleton block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), isSingleton(a))),
  ),
  stat(
    "SmallerBeforeCloserPairs",
    "Pairs a < b in different blocks with b the greatest element of its block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), isCloser(b))),
  ),
  stat(
    "CloserBeforeLargerPairs",
    "Pairs a < b in different blocks with a the greatest element of its block.",
    pairsWhere((a, b) => and(differentBlocks(a, b), isCloser(a))),
  ),
  // The same patterns with conditions on their positions (Chern-Diaconis-Kane-Rhoades).
  stat(
    "OccurrencesOf1Over2Over3Openers2Closers3",
    "Occurrences of the pattern 1/2/3 with 2 the least element of its block and 3 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [2], closers: [3] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers1Closers2",
    "Occurrences of the pattern 13/2 with 1 the least element of its block and 2 the greatest element of its block.",
    constrainedOccurrences("13Over2", { openers: [1], closers: [2] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers1Closers3Arc13",
    "Occurrences of the pattern 13/2 with 1 the least element of its block, 3 the greatest element of its block and 1 and 3 consecutive in one block.",
    constrainedOccurrences("13Over2", { openers: [1], closers: [3], arcs: [[1, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers3Closers12",
    "Occurrences of the pattern 1/2/3 with 3 the least element of its block and 1 and 2 the greatest elements of their blocks.",
    constrainedOccurrences("1Over2Over3", { openers: [3], closers: [1, 2] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers1Closers3",
    "Occurrences of the pattern 1/2/3 with 1 the least element of its block and 3 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [1], closers: [3] }),
  ),
  stat(
    "OccurrencesOf13Over2Closers2Arc13",
    "Occurrences of the pattern 13/2 with 2 the greatest element of its block and 1 and 3 consecutive in one block.",
    constrainedOccurrences("13Over2", { closers: [2], arcs: [[1, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers2",
    "Occurrences of the pattern 1/23 with 2 the least element of its block.",
    constrainedOccurrences("1Over23", { openers: [2] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers1",
    "Occurrences of the pattern 1/2/3 with 1 the least element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers13Closers2",
    "Occurrences of the pattern 1/2/3 with 1 and 3 the least elements of their blocks and 2 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [1, 3], closers: [2] }),
  ),
  stat(
    "OccurrencesOf1Over23Closers1Arc23",
    "Occurrences of the pattern 1/23 with 1 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { closers: [1], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers2Closers1Arc23",
    "Occurrences of the pattern 1/23 with 2 the least element of its block, 1 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [2], closers: [1], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Closers2",
    "Occurrences of the pattern 1/2/3 with 2 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { closers: [2] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Closers1",
    "Occurrences of the pattern 1/2/3 with 1 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { closers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers12",
    "Occurrences of the pattern 1/2/3 with 1 and 2 the least elements of their blocks.",
    constrainedOccurrences("1Over2Over3", { openers: [1, 2] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers12Arc13",
    "Occurrences of the pattern 13/2 with 1 and 2 the least elements of their blocks and 1 and 3 consecutive in one block.",
    constrainedOccurrences("13Over2", { openers: [1, 2], arcs: [[1, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers1",
    "Occurrences of the pattern 1/23 with 1 the least element of its block.",
    constrainedOccurrences("1Over23", { openers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers3Closers1",
    "Occurrences of the pattern 1/2/3 with 3 the least element of its block and 1 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [3], closers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers2Arc23",
    "Occurrences of the pattern 1/23 with 2 the least element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [2], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers12Closers3Arc23",
    "Occurrences of the pattern 1/23 with 1 and 2 the least elements of their blocks, 3 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [1, 2], closers: [3], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Arc23",
    "Occurrences of the pattern 1/23 with 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers1Arc13",
    "Occurrences of the pattern 13/2 with 1 the least element of its block and 1 and 3 consecutive in one block.",
    constrainedOccurrences("13Over2", { openers: [1], arcs: [[1, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers12Arc23",
    "Occurrences of the pattern 1/23 with 1 and 2 the least elements of their blocks and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [1, 2], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers1",
    "Occurrences of the pattern 13/2 with 1 the least element of its block.",
    constrainedOccurrences("13Over2", { openers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers23",
    "Occurrences of the pattern 1/2/3 with 2 and 3 the least elements of their blocks.",
    constrainedOccurrences("1Over2Over3", { openers: [2, 3] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers3Closers2",
    "Occurrences of the pattern 1/2/3 with 3 the least element of its block and 2 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [3], closers: [2] }),
  ),
  stat(
    "OccurrencesOf1Over23Closers3Arc23",
    "Occurrences of the pattern 1/23 with 3 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { closers: [3], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Closers13Arc23",
    "Occurrences of the pattern 1/23 with 1 and 3 the greatest elements of their blocks and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { closers: [1, 3], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers2Closers3Arc23",
    "Occurrences of the pattern 1/23 with 2 the least element of its block, 3 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [2], closers: [3], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Openers12Closers3",
    "Occurrences of the pattern 1/2/3 with 1 and 2 the least elements of their blocks and 3 the greatest element of its block.",
    constrainedOccurrences("1Over2Over3", { openers: [1, 2], closers: [3] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers12",
    "Occurrences of the pattern 1/23 with 1 and 2 the least elements of their blocks.",
    constrainedOccurrences("1Over23", { openers: [1, 2] }),
  ),
  stat(
    "OccurrencesOf13Over2Closers2",
    "Occurrences of the pattern 13/2 with 2 the greatest element of its block.",
    constrainedOccurrences("13Over2", { closers: [2] }),
  ),
  stat(
    "OccurrencesOf1Over23Closers1",
    "Occurrences of the pattern 1/23 with 1 the greatest element of its block.",
    constrainedOccurrences("1Over23", { closers: [1] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers1Arc23",
    "Occurrences of the pattern 1/23 with 1 the least element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [1], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf13Over2Openers2Closers3Arc13",
    "Occurrences of the pattern 13/2 with 2 the least element of its block, 3 the greatest element of its block and 1 and 3 consecutive in one block.",
    constrainedOccurrences("13Over2", { openers: [2], closers: [3], arcs: [[1, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over23Openers1Closers3Arc23",
    "Occurrences of the pattern 1/23 with 1 the least element of its block, 3 the greatest element of its block and 2 and 3 consecutive in one block.",
    constrainedOccurrences("1Over23", { openers: [1], closers: [3], arcs: [[2, 3]] }),
  ),
  stat(
    "OccurrencesOf1Over2Over3Closers13",
    "Occurrences of the pattern 1/2/3 with 1 and 3 the greatest elements of their blocks.",
    constrainedOccurrences("1Over2Over3", { closers: [1, 3] }),
  ),

  // ── FindStat's chains and components of arcs ───────────────────────────────────────────────

  stat(
    "CrossingNumber",
    "The largest number of arcs that mutually cross.",
    crossingNumber,
    "FindStat's St000253. A set of arcs mutually crosses when all start before any ends; the longest such chain is found at each point between starts and ends.",
  ),
  stat("NestingNumber", "The largest number of arcs that mutually nest.", nestingNumber, "FindStat's St000254."),
  stat(
    "SetPartitionDimension",
    "The sum of the lengths of the arcs, taking for each block its largest element minus its smallest.",
    sumOverBlocks(blockSpan),
    "FindStat's St000728; the arcs join consecutive elements of a block, so the lengths add up to the block's span.",
  ),
  stat(
    "MinimalArcLength",
    "The length of the shortest arc; the number of elements when there is no arc.",
    nonEmpty(arcLengthExtreme("Min", n)),
    "FindStat's St000729.",
  ),
  stat(
    "MaximalArcLength",
    "The length of the longest arc; 0 when there is no arc.",
    nonEmpty(arcLengthExtreme("Max", 0)),
    "FindStat's St000730.",
  ),
  stat(
    "UnsplittableFactorCount",
    "The number of unsplittable factors of the set partition under the split product.",
    unsplittableFactors,
    "FindStat's St000823. The split product of set partitions of m and n glues the i-th block of the first to the i-th block of the second, shifted by m.",
  ),
  stat(
    "TopologicallyConnectedComponents",
    "The topologically connected components of the arc diagram: blocks joined when an arc of one crosses an arc of the other.",
    arcComponents,
    "FindStat's St000925. A singleton, which has no arc, is a component of its own.",
  ),
  ...FINDSTAT_PERFECT_MATCHING_STATISTICS,
  ...FINDSTAT_PERFECT_MATCHING_STATISTICS_2,
  ...FINDSTAT_PERFECT_MATCHING_STATISTICS_3,
  ...SET_COMPOSITION_STATISTICS,
];
