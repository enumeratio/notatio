// @vitest-environment happy-dom
// The engine writes a non-ASCII symbol as its node (`{ sym: "_α" }`), not as a bare string.

import { expect, test } from "vite-plus/test";
import { substitute, wildcardsOf } from "../src/notatio-out.ts";
import { bindWildcards } from "../src/plot-kernel.ts";

const expr = ["Add", { sym: "_α" }, "_a"];

test("a Greek wildcard is listed", () => {
  expect(wildcardsOf(expr)).toEqual(["_α", "_a"]);
});

test("a Greek wildcard binds", () => {
  expect(bindWildcards(expr, { _α: 2, _a: 3 })).toEqual(["Add", 2, 3]);
  expect(
    substitute(
      expr,
      new Map([
        ["_α", "x"],
        ["_a", "y"],
      ]),
    ),
  ).toEqual(["Add", "x", "y"]);
});
