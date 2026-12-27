// A figure's text that does not parse says why, so its element does not clear without a word.

import { expect, test } from "vite-plus/test";
import { graphics3dOfText, plotOfText, syntaxIssuesOf } from "../src/symbols.ts";

test("a text that does not parse yields the parser's diagnostic", () => {
  const text = "Plot(x |-> x^2, (x, 0, 1))";
  expect(plotOfText(text)).toBeUndefined();
  expect(syntaxIssuesOf(text)[0]).toBe("mapsto-arrow-legacy: Use `=>` for a function literal (at 8)");
  expect(syntaxIssuesOf("Plot3D(x y +, (x, 0, 1), (y, 0, 1)")).not.toEqual([]);
});

test("a text that parses has no diagnostic and draws", () => {
  const text = "Plot(x^2, (x, 0, 1))";
  expect(syntaxIssuesOf(text)).toEqual([]);
  expect(plotOfText(text)).toBeDefined();
  expect(graphics3dOfText("Plot3D(x*y, (x, 0, 1), (y, 0, 1))")).toBeDefined();
});
