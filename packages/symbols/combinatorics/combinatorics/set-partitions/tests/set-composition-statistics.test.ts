import { readFileSync } from "node:fs";
import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { declareCombinatorics } from "../../src/index.ts";
import { applyDefinition } from "../../src/statistics/declare.ts";
import { bySignature } from "../../src/statistics/types.ts";
import { readObject } from "../../findstat/src/objects.ts";
import { SET_PARTITION_STATISTICS } from "../src/statistics.ts";
import { setPartitions } from "./statistics-helpers.ts";

const ce = bareEngine();
declareCombinatorics(ce);
const definition = bySignature(SET_PARTITION_STATISTICS).get("SetCompositionOccurrencesOf132@SetComposition")!;

type Composition = readonly (readonly number[])[];

const orderings = <T>(items: readonly T[]): T[][] =>
  items.length === 0
    ? [[]]
    : items.flatMap((item, i) =>
        orderings([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest]),
      );
const compositions = (n: number): number[][][] => setPartitions(n).flatMap((blocks) => orderings(blocks));

/** FindStat's St001898 as its description reads: elements e1, e2, e3 of blocks j1 < j2 < j3, order-isomorphic to 132. */
function occurrencesOf132(blocks: Composition): number {
  let total = 0;
  blocks.forEach((first, i) =>
    blocks.forEach((second, j) =>
      blocks.forEach((third, k) => {
        if (i < j && j < k)
          for (const a of first) for (const b of second) for (const c of third) if (a < c && c < b) total++;
      }),
    ),
  );
  return total;
}

const boxed = (blocks: Composition) => ce.box(["List", ...blocks.map((block) => ["List", ...block])] as never);

test("the definition agrees with the reading over every set composition of up to 5 elements", () => {
  for (const blocks of [0, 1, 2, 3, 4, 5].flatMap(compositions))
    expect(applyDefinition(ce, definition, boxed(blocks)).re, JSON.stringify(blocks)).toBe(occurrencesOf132(blocks));
});

test("the statistic called through the carrier gives the reading", () => {
  for (const blocks of compositions(4))
    expect(
      ce
        .box(["CombinatorialStat", ["SetComposition", boxed(blocks).json], "'SetCompositionOccurrencesOf132'"] as never)
        .evaluate().re,
      JSON.stringify(blocks),
    ).toBe(occurrencesOf132(blocks));
});

test("the reading agrees with the rows of FindStat's snapshot of St001898", () => {
  const { items } = JSON.parse(
    readFileSync(new URL("../../findstat/data/statistics.json", import.meta.url), "utf8"),
  ) as {
    items: Record<string, { sample: [string, number][] }>;
  };
  const rows = items.St001898!.sample;
  expect(rows.length).toBeGreaterThan(0);
  for (const [text, value] of rows) {
    const [, blocks] = readObject("SetComposition", text) as [string, ["List", ...unknown[]]];
    const plain = blocks.slice(1).map((block) => (block as ["List", ...number[]]).slice(1));
    expect(occurrencesOf132(plain as number[][]), text).toBe(value);
  }
});
