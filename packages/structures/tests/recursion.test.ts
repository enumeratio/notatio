import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { recurse, self } from "../src/recursion.ts";

// An untyped parameter of a function maps over a list argument in compute-engine (BROADCAST-MODEL.md; still so at
// 0.208: LeftBorderSymmetry@BinaryTree and Rotation@OrderedTree, whose accumulators are typed `any`, fail
// `map-findstat.test.ts` when they are not), so a recursion whose accumulator is a list types it `any`: the list is carried whole.
const ce = bareEngine();

// reverse(s, r) = If(Length(s) = 0, r, reverse(Drop(s, 1), Join([First(s)], r)))
const body = [
  "If",
  ["Equal", ["Length", "s"], 0],
  "r",
  self(["Drop", "s", 1], ["Join", ["List", ["First", "s"]], "r"]),
];
const run = (accumulator: string | readonly [string, string]) =>
  JSON.stringify(
    ce.box(recurse(body as never, ["s", accumulator], ["List", 1, 2, 3], ["List", 0]) as never).evaluate().json,
  );

test("an accumulator typed `any` carries its list whole through a recursion", () => {
  expect(run(["r", "any"])).toBe(JSON.stringify(["List", 3, 2, 1, 0]));
});
