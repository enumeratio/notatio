// What compute-engine 0.224's compiler takes, for the workarounds the definitions keep or retired. A test
// that pins "does not compile" fails the day compute-engine takes the form: then the workaround it guards can go.
// A Boolean arm against a number arm joins on 0.224 (the `valid` of the unlabeled tree families uses it).
// See also ce-empty-arm-repro.test.ts (an empty list of lists against a list of lists).

import { compileTyped } from "@notatio/engine/compiled";
import { compileBigint, toBigint } from "@notatio/engine/compiled-bigint";
import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { permutationsAsCycles } from "../../permutations/src/families/cycles.ts";
import { posets } from "../../posets/src/families/posets.ts";
import { skewPartitions } from "../../partitions/src/families/skew-partitions.ts";
import { skewStandardTableaux } from "../../tableaux/src/families/skew-standard-tableaux.ts";
import { rootedUnlabeledTrees, unlabeledFreeTrees } from "../../trees/src/families/unlabeled-tree-classes.ts";
import { operationTypes } from "../src/families/epsil.ts";

const ce = bareEngine();

// The definitions that keep a workaround compile with it (the plain forms below do not, or were retired).
for (const [family, operation] of [
  [skewPartitions, "unrank"],
  [skewStandardTableaux, "unrank"],
  [posets, "unrank"],
  [permutationsAsCycles, "unrank"],
  [rootedUnlabeledTrees, "valid"],
  [unlabeledFreeTrees, "valid"],
] as const)
  test(`${family.head}.${operation} compiles`, () => {
    expect(compileTyped(ce, family.epsil[operation], operationTypes(family, operation)!)).toBeDefined();
  });

/** What `expression` compiled over bigints gives for `vars`, or "declined". */
const bigintOf = (types: Record<string, string>, expression: unknown, vars: Record<string, unknown>): string => {
  type Vars = Record<string, unknown>;
  const compiled = compileBigint(ce, expression, types);
  return compiled === undefined ? "declined" : String(compiled.run(toBigint(vars) as Vars));
};

test("bigint mode takes the quotient of a sum written out (radixDigit)", () => {
  const sum = ["Add", "x", 1];
  const quotient = ["Divide", ["Subtract", sum, ["Mod", sum, "b"]], "b"];
  expect(bigintOf({ x: "integer", b: "integer" }, quotient, { x: 7, b: 3 })).toBe("2");
});

test("bigint mode still declines a list of lists as a parameter (flat tables in statistics.ts)", () => {
  expect(bigintOf({ m: "list<list<integer>>" }, ["At", ["At", "m", 2], 1], { m: [[1, 2], [3]] })).toBe("declined");
});
