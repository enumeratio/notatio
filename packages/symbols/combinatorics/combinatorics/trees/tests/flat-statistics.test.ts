// The tree statistics' hand-written `flat` forms (a binary tree's parent array, an ordered tree's
// Dyck word) are fast paths: the nested `expr` is the meaning and wins a disagreement. One table
// over every such row holds each to it, on every tree up to a size, through the catalogue's own
// conversion: stat(t) = flatStat(Map(t)), with Map evaluated as the map the record declares
// (BinaryTreeParentArray; DyckPath, FindStat's Mp00051), not the TypeScript codec. The codec is
// held to the same maps. A row that disagrees is triaged against FindStat, never dropped.

import { compileTyped } from "@notatio/engine/compiled";
import { bareEngine } from "@notatio/engine/testing";
import { declareStructures } from "@notatio/structures";
import { expect, test } from "vite-plus/test";
import { CARRIERS, declareCombinatorics, declareMaps } from "../../src/index.ts";
import { interpretDefinition } from "../../src/statistics/declare.ts";
import { SUBJECT, signatureOf } from "../../src/statistics/types.ts";
import { dyckWordOf } from "../src/flat-ordered.ts";
import { parentArrayOf } from "../src/flat.ts";
import { TREE_STATISTICS } from "../src/statistics.ts";

// The maps run on an engine with the catalogue declared; the definitions on a bare one, as the build reads them.
const maps = bareEngine();
declareStructures(maps);
declareCombinatorics(maps);
declareMaps(maps, Object.fromEntries(CARRIERS.map((c) => [c.type, c.name])));
const value = (json: unknown): unknown => maps.box(json as never).evaluate().json;
const ce = bareEngine();

// Per carrier: its collection, the catalogue map that is its flat reading, the codec's encoding,
// and the size each run goes to. The interpreter takes about 20 ms an ordered tree (about 1 ms a
// binary one): the standard run is the sizes below, DEEP_TESTS=1 two sizes further.
const DEEP = process.env.DEEP_TESTS === "1";
const CARRIER = {
  BinaryTree: { collection: "BinaryTrees", map: "BinaryTreeParentArray", encode: parentArrayOf, size: DEEP ? 7 : 5 },
  OrderedTree: { collection: "OrderedTrees", map: "DyckPath", encode: dyckWordOf, size: DEEP ? 6 : 4 },
} as const;
type On = keyof typeof CARRIER;

// Independent TypeScript readings of the binary rows, so a flat form is held to more than the interpreter.
type Bin = 0 | readonly [Bin, Bin];
const binaryNodes = (t: Bin): Exclude<Bin, 0>[] => (t === 0 ? [] : [t, ...binaryNodes(t[0]), ...binaryNodes(t[1])]);
const childCount = (t: Exclude<Bin, 0>): number => (t[0] === 0 ? 0 : 1) + (t[1] === 0 ? 0 : 1);
const height = (t: Bin): number => (t === 0 ? 0 : 1 + Math.max(height(t[0]), height(t[1])));
const BINARY_READINGS: Record<string, (t: Bin) => number> = {
  Height: height,
  Leaves: (t) => binaryNodes(t).filter((n) => childCount(n) === 0).length,
  UnaryNodes: (t) => binaryNodes(t).filter((n) => childCount(n) === 1).length,
  BinaryNodes: (t) => binaryNodes(t).filter((n) => childCount(n) === 2).length,
  RightChildCount: (t) => binaryNodes(t).filter((n) => n[1] !== 0).length,
};

const ROWS = TREE_STATISTICS.filter((d) => d.flat !== undefined);

test("the hand-written flat forms are exactly these fourteen", () => {
  expect(ROWS.map(signatureOf).toSorted()).toEqual(
    [
      ...["Height", "Leaves", "UnaryNodes", "BinaryNodes", "RightChildCount"].map((h) => `${h}@BinaryTree`),
      ...[
        "Height",
        "LongestPathVertexCount",
        "Leaves",
        "NonRootInternalNodes",
        "PathLength",
        "BoundaryLength",
        "ProtectionNumber",
        "TrunkLength",
        "BoundaryLengthBeyondTrunk",
      ].map((h) => `${h}@OrderedTree`),
    ].toSorted(),
  );
});

/** A tree's MathJSON (`0` or nested `List`s) as plain nested arrays, which is what the codecs read. */
const plain = (json: unknown): unknown => (Array.isArray(json) ? json.slice(1).map(plain) : json);

/** Every tree of the carrier up to its size: the subject as MathJSON, its plain nested form, and the
 *  catalogue map's image (the flat array inside the map's constructed value). */
function trees(on: On) {
  const { collection, map, size } = CARRIER[on];
  const out: { subject: unknown; nested: unknown; image: unknown[] }[] = [];
  for (let n = 0; n <= size; n++)
    for (let k = 1, count = value(["Count", [collection, n]]) as number; k <= count; k++) {
      const tree = value(["At", [collection, n], k]);
      const image = value(["CombinatorialMap", tree, `'${map}'`]) as [string, unknown[]];
      const subject = (tree as unknown[])[1];
      out.push({ subject, nested: plain(subject), image: image[1].slice(1) });
    }
  return out;
}

for (const on of Object.keys(CARRIER) as On[]) {
  const { map, encode, size } = CARRIER[on];
  const all = trees(on);

  test(`${on}: the codec encodes as the catalogue map ${map}, on every tree of up to ${size}`, () => {
    for (const { nested, image } of all) expect(encode(nested), JSON.stringify(nested)).toEqual(image);
  });

  for (const definition of ROWS.filter((d) => d.on === on))
    test(`${signatureOf(definition)}: the flat form on ${map}'s image is the nested definition's answer`, () => {
      const run = compileTyped(ce, definition.flat as never, { [SUBJECT]: "list<integer>" })!;
      const reading = on === "BinaryTree" ? BINARY_READINGS[definition.head] : undefined;
      for (const { subject, nested, image } of all) {
        const answer = run.run({ [SUBJECT]: image });
        expect(answer, JSON.stringify(subject)).toBe(
          interpretDefinition(ce, definition, ce.box(subject as never)).json,
        );
        if (reading) expect(answer, JSON.stringify(subject)).toBe(reading(nested as Bin));
      }
    });
}
