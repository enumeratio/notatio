// Repro for ~/jobs/gwork2-ce-empty-arm.md: on compute-engine 0.218 an `If` of an empty list of lists and a
// list-of-lists variable has "arms of two types" and does not compile (a bare `List()` arm does). The pins
// fail the day compute-engine joins the arms: then `rowsEmptiedIf` can go.
import { compileTyped } from "@notatio/engine/compiled";
import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";

const ce = bareEngine();
const T = { n: "integer", m: "list<list<integer>>" };

test("an empty list of lists against a list of lists does not compile", () => {
  expect(compileTyped(ce, ["If", ["Less", "n", 1], ["List", ["List"], ["List"]], "m"], T)).toBeUndefined();
});

test("a bare empty list against a list of lists compiles", () => {
  expect(compileTyped(ce, ["If", ["Less", "n", 1], ["List"], "m"], T)).toBeDefined();
});

test("Boolean and number arms join at an If", () => {
  const shape = ["If", ["Less", ["At", "z", 1], 1], "False", ["If", ["Less", ["At", "z", 2], 1], 2, "True"]];
  expect(compileTyped(ce, shape, { z: "list<integer>" })).toBeDefined();
});
