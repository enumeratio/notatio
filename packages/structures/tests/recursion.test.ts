import { bareEngine } from "@notatio/engine/testing";
import { expect, test } from "vite-plus/test";
import { recurse, self } from "../src/recursion.ts";

// An untyped parameter takes a list argument whole (compute-engine 0.209), so a recursion's accumulator needs no type.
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

test("an untyped accumulator carries its list whole through a recursion", () => {
  expect(run("r")).toBe(JSON.stringify(["List", 3, 2, 1, 0]));
});
