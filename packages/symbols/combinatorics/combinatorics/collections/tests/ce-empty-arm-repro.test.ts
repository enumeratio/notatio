// An `If` with an arm of empty rows against a list of lists (the `unrank` of the skew families): compute-engine
// declined it on 0.224 ("arms of two types") and joins the arms from 0.232.
import { compileTyped } from "@notatio/engine/compiled";
import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";

const ce = bareEngine();
const T = { n: "integer", m: "list<list<integer>>" };

test("an empty list of lists against a list of lists compiles", () => {
  const compiled = compileTyped(ce, ["If", ["Less", "n", 1], ["List", ["List"], ["List"]], "m"], T)!;
  expect(compiled.run({ n: 0, m: [[1], [2]] } as never)).toEqual([[], []]);
  expect(compiled.run({ n: 1, m: [[1], [2]] } as never)).toEqual([[1], [2]]);
});

test("a bare empty list against a list of lists compiles", () => {
  expect(compileTyped(ce, ["If", ["Less", "n", 1], ["List"], "m"], T)).toBeDefined();
});

test("Boolean and number arms join at an If", () => {
  const shape = ["If", ["Less", ["At", "z", 1], 1], "False", ["If", ["Less", ["At", "z", 2], 1], 2, "True"]];
  expect(compileTyped(ce, shape, { z: "list<integer>" })).toBeDefined();
});
