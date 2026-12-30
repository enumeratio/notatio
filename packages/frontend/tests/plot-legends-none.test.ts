// `PlotLegends -> None` is no legend, as `False` is, on every plot that reads the option.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { fieldBoxOfGrids, plotOptionsOf } from "../src/plot-lowering.ts";
import { plotSettingsOf } from "../src/symbols.ts";

const ce = declaredEngine();

const settingsOf = (text: string): Record<string, string> => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return plotSettingsOf(plainJson(json as never) as never)!;
};

/** Each plot, open for an option, and the attribute its `PlotLegends` switches. */
const PLOTS: readonly (readonly [plot: string, attribute: string])[] = [
  ["ContourPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2)", "legend"],
  ["DensityPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2)", "legend"],
  ["ListContourPlot([[1, 2], [3, 4]]", "legend"],
  ["ListDensityPlot([[1, 2], [3, 4]]", "legend"],
  ["ComplexContourPlot(Abs(Sin(z)), (z, -3 - 1.5i, 3 + 1.5i)", "legend"],
  ["VectorPlot([y, -x], (x, -3, 3), (y, -3, 3)", "legend"],
  ["StreamPlot([y, -x], (x, -3, 3), (y, -3, 3)", "legend"],
  ["Plot([Sin(x), Cos(x)], (x, 0, 6)", "legend"],
  ["ListPlot([1, 2, 3]", "legend"],
  ["ReImPlot(Exp(i*x), (x, 0, 6)", "legend"],
  ["AbsArgPlot(Exp(i*x), (x, 0, 6)", "legend"],
  ["Plot3D(x^2 - y^2, (x, -2, 2), (y, -2, 2)", "color-legend"],
];

test.each(PLOTS)("%s: None and False are off, Automatic and True on", (plot, attribute) => {
  const legendOf = (value: string): string | undefined => settingsOf(`${plot}, PlotLegends -> ${value})`)[attribute];
  expect(legendOf("None")).toBe("false");
  expect(legendOf("False")).toBe("false");
  expect(legendOf("Automatic")).toBe("true");
  expect(legendOf("True")).toBe("true");
});

test("a contour plot under None is drawn as one with no PlotLegends, without the color bar", () => {
  const axis = Array.from({ length: 21 }, (_, k) => -2 + k / 5);
  const saddle = axis.map((y) => axis.map((x) => x * x - y * y));
  const plot = "ContourPlot(x^2 - y^2, (x, -2, 2), (y, -2, 2)";
  const boxOf = (text: string): unknown => fieldBoxOfGrids("ContourPlot", settingsOf(text), [saddle], axis, axis);
  expect(boxOf(`${plot}, PlotLegends -> None)`)).toEqual(boxOf(`${plot})`));
  expect(boxOf(`${plot}, PlotLegends -> Automatic)`)).not.toEqual(boxOf(`${plot})`));
});

test("ReImPlot's legend, on by default, is turned off by None", () => {
  const plot = "ReImPlot(Exp(i*x), (x, 0, 6)";
  expect(plotOptionsOf(settingsOf(`${plot})`)).legend).toBe(true);
  expect(plotOptionsOf(settingsOf(`${plot}, PlotLegends -> None)`)).legend).toBe(false);
});
