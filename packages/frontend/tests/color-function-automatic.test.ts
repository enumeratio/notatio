// `ColorFunction -> Automatic` and `-> None` are the head's own coloring on every head that reads a function-valued
// `ColorFunction`: nothing in the settings, not a function whose body is the word.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { graphics3dSettingsOf, optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: (plotSettingsOf(plain) ?? graphics3dSettingsOf(plain))!, issues: optionIssuesOf(plain) };
};

/** Each head whose `ColorFunction` takes a function, open for an option. */
const CALLS = [
  "ContourPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2)",
  "DensityPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2)",
  "ComplexContourPlot(Abs(Sin(z)), (z, -3 - 1.5i, 3 + 1.5i)",
  "Plot3D(x^2 - y^2, (x, -2, 2), (y, -2, 2)",
  "ParametricPlot3D([Cos(u), Sin(u), v], (u, 0, 6), (v, 0, 1)",
  "RevolutionPlot3D(t^2, (t, 0, 1)",
  "SphericalPlot3D(1, (t, 0, 3), (p, 0, 6)",
  "ContourPlot3D(x^2 + y^2 + z^2 == 1, (x, -1, 1), (y, -1, 1), (z, -1, 1)",
  "ComplexPlot3D(z^2, (z, -2 - 2*I, 2 + 2*I)",
  "ListPlot3D([[1, 2], [3, 4]]",
];

test.each(CALLS)("%s: Automatic and None are the plot with no ColorFunction", (call) => {
  const plain = read(`${call})`);
  expect(plain.issues).toEqual([]);
  for (const word of ["Automatic", "None"]) {
    const { settings, issues } = read(`${call}, ColorFunction -> ${word})`);
    expect(issues, word).toEqual([]);
    expect(settings, word).toEqual(plain.settings);
  }
});

test.each(CALLS)("%s: a gradient's name is still read beside them", (call) => {
  expect(read(`${call}, ColorFunction -> "Viridis")`).settings["gradient"]).toBe("viridis");
});

test("a function of the value is still a function", () => {
  const { settings } = read("ContourPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2), ColorFunction -> Function(Hue(c), c))");
  expect(settings["color-function"]).toBe("[c]");
  expect(settings["color-function-kind"]).toBe("hue");
  expect(settings["color-function-vars"]).toBe("c");
});
