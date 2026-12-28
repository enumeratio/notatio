// A figure's text that does not parse, or parses to no figure, says why, so its element does not clear without a word.

import { expect, test } from "vite-plus/test";
import { GRAPHICS_3D_HEADS } from "../src/graphics-3d-lowering.ts";
import {
  figureIssuesOf,
  graphics3dOfText,
  graphics3dSettingsOf,
  plotOfText,
  plotSettingsOf,
  syntaxIssuesOf,
} from "../src/symbols.ts";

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

test("a text that parses but is no plot says so, and which heads are", () => {
  const [said, heads] = figureIssuesOf("Plott(Sin(x), (x, 0, 1))", "plane");
  expect(said).toBe("Plott(…) is not a plot");
  expect(heads).toMatch(/^a plot is one of Graphics, Plot, .*\bBarChart\b.*, Show$/);
  expect(figureIssuesOf("Sin(x)", "plane")[0]).toBe("Sin(…) is not a plot");
  expect(figureIssuesOf("Sin(x) + 1", "plane")[0]).toBe("Sin(x) + 1 is not a plot");
  expect(figureIssuesOf("Plot(x^2, (x, 0, 1))", "space")).toEqual([
    "Plot(…) is not a figure in space",
    `a figure in space is one of ${GRAPHICS_3D_HEADS.join(", ")}`,
  ]);
});

test("a figure in space is no plot: the plane's element says so, and space's draws it", () => {
  for (const head of GRAPHICS_3D_HEADS) {
    const text = `${head}(x*y, (x, 0, 1), (y, 0, 1))`;
    expect(plotOfText(text), head).toBeUndefined();
    expect(figureIssuesOf(text, "plane")[0], head).toBe(`${head}(…) is not a plot`);
  }
  expect(figureIssuesOf("Plot3D(x*y, (x, 0, 1), (y, 0, 1))", "plane")[1]).toMatch(/^a plot is one of Graphics, Plot, /);
  // Its settings are still read, by the element that draws it and by what reports its options.
  expect(plotSettingsOf(["Plot3D", ["Multiply", "x", "y"]])).toBeDefined();
  expect(graphics3dOfText("Plot3D(x*y, (x, 0, 1), (y, 0, 1))")).toBeDefined();
});

test("a Show names the layer that is not of the plane", () => {
  expect(figureIssuesOf("Show(Plot(x, (x, 0, 1)), LatticeTiles(GaussianIntegers))", "plane")[0]).toBe(
    "LatticeTiles(…) is not a layer of a Show",
  );
});

test("a figure its element draws has no issue, and a text that does not parse keeps its diagnostic", () => {
  expect(figureIssuesOf("Plot(x^2, (x, 0, 1))", "plane")).toEqual([]);
  expect(figureIssuesOf("Show(Plot(x, (x, 0, 1)), Graphics(Circle()))", "plane")).toEqual([]);
  expect(figureIssuesOf("Plot3D(x*y, (x, 0, 1), (y, 0, 1))", "space")).toEqual([]);
  expect(figureIssuesOf("Plot(x |-> x^2, (x, 0, 1))", "plane")).toEqual(syntaxIssuesOf("Plot(x |-> x^2, (x, 0, 1))"));
});

test("every head named as a plot or a figure in space is one its element reads", () => {
  for (const kind of ["plane", "space"] as const) {
    const heads = figureIssuesOf("x", kind)[1]!
      .replace(/^.* is one of /, "")
      .split(", ");
    for (const head of heads.filter((h) => h !== "Show")) {
      expect((kind === "plane" ? plotSettingsOf : graphics3dSettingsOf)([head]), head).toBeDefined();
    }
  }
});
