// A `ContourPlot` of an equation is its curve alone, the one level 0 in a color of its own: the options that set a
// value plot's levels, colors and color bar are said, not dropped, and leave nothing in the settings.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const OVER = "(x, -2, 2), (y, -2, 2)";
const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: plotSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};
const equation = (options: string) => read(`ContourPlot(x^2 + y^2 == 1, ${OVER}, ${options})`);

const NO_VALUES = "an equation's curve has no values to color; ContourStyle sets its color";

test("an equation says the levels, the colors and the color bar it leaves unread", () => {
  const { settings, issues } = equation(
    'Contours -> 5, PlotLegends -> Automatic, ColorFunction -> "magma", ColorFunctionScaling -> False',
  );
  expect(issues).toEqual([
    "Contours -> 5: an equation is drawn as the one curve where it holds",
    "PlotLegends -> Automatic: an equation's curve has no values for a color bar to key",
    `ColorFunction -> "magma": ${NO_VALUES}`,
    `ColorFunctionScaling -> False: ${NO_VALUES}`,
  ]);
  expect(Object.keys(settings).toSorted()).toEqual(
    ["expr", "field", "option-issues", "xrange", "xvar", "yrange", "yvar"].toSorted(),
  );
});

test("a function-valued ColorFunction is said and not compiled, so a name it leaves unbound declines nothing", () => {
  const { settings, issues } = equation("ColorFunction -> Function(Hue(q * z), z)");
  expect(issues).toEqual([`ColorFunction -> Function(Hue(q * z), z): ${NO_VALUES}`]);
  expect(Object.keys(settings).filter((key) => key.startsWith("color-function"))).toEqual([]);
});

test("a list of equations says them as one does, after what the lowering could not read", () => {
  const { issues } = read(`ContourPlot([x == y, x == -y], ${OVER}, ContourLines -> Maybe, Contours -> [0, 1])`);
  expect(issues).toEqual([
    "ContourLines -> Maybe: read are True and False",
    "Contours -> [0, 1]: an equation is drawn as the one curve where it holds",
  ]);
});

test("an option that asks for what an equation draws anyway, and the ones its curves read, are no issue", () => {
  const quiet = equation("Contours -> Automatic, PlotLegends -> None, ColorFunction -> Automatic");
  expect(quiet.issues).toEqual([]);
  expect(quiet.settings["legend"]).toBeUndefined();
  expect(quiet.settings["contours"]).toBeUndefined();
  const styled = equation("ContourStyle -> Red, Gpu -> False, PlotPoints -> 30, ContourLines -> False");
  expect(styled.issues).toEqual([]);
  expect(styled.settings).toMatchObject({ "contour-style": '"Red"', gpu: "false", "plot-points": "30" });
});

test("a function's values read them all", () => {
  const { settings, issues } = read(
    `ContourPlot(x^2 + y^2, ${OVER}, Contours -> 5, PlotLegends -> Automatic, ColorFunction -> "magma")`,
  );
  expect(issues).toEqual([]);
  expect(settings).toMatchObject({ contours: "5", legend: "true", gradient: "magma" });
});
