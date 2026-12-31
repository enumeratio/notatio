// The chart heads read their labels, spacing, height range, scheme and legend under Wolfram's option names, as the
// settings their lowerings read; the old names and a value a rule does not read are said (`optionIssuesOf`).

import { parseExpression } from "@notatio/formats/expression";
import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { graphics3dSettingsOf, optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: (graphics3dSettingsOf(plain) ?? plotSettingsOf(plain))!, issues: optionIssuesOf(plain) };
};

const ce = declaredEngine();
const box = (call: string): string => JSON.stringify(boxOfExample(ce, parseExpression(call, { ce }).json as never));

const BARS = "BarChart3D([[4, 2, 3], [1, 5, 2]]";
const PIE = "PieChart([3, 1, 4]";
const GROUPS = "BarChart([[1, 2], [3, 4]]";
const WHISKERS = "BoxWhiskerChart([[1, 2, 3, 4, 5], [2, 3, 4, 5, 9]]";
const CHOSEN = "Chart([3, 1, 4]";
const CELLS = "Chart([[1, 0, 2], [0, 3, 1], [2, 1, 0]]";

test.each<[string, string, Record<string, string>]>([
  [BARS, 'ChartLabels -> ["a", "b", "c"]', { "col-labels": '["a","b","c"]' }],
  [BARS, 'ChartLabels -> [["x", "y"], ["a", "b", "c"]]', { "row-labels": '["x","y"]', "col-labels": '["a","b","c"]' }],
  [BARS, 'ChartLabels -> [["x", "y"], None]', { "row-labels": '["x","y"]' }],
  [BARS, 'ChartLabels -> [None, ["a", "b", "c"]]', { "col-labels": '["a","b","c"]' }],
  [BARS, "BarSpacing -> 1", { gap: "0.5" }],
  [BARS, "BarSpacing -> None", { gap: "0" }],
  [BARS, "PlotRange -> (0, 10)", { "z-range": "0,10" }],
  [BARS, "PlotRange -> (All, All, (0, 10))", { "z-range": "0,10" }],
  [BARS, "PlotLegends -> True", { "color-legend": "true" }],
  [BARS, "PlotLegends -> Automatic", { "color-legend": "true" }],
  [PIE, 'ChartStyle -> "Dark2"', { discrete: "dark2" }],
  [GROUPS, 'ChartStyle -> "Dark2"', { discrete: "dark2" }],
  [GROUPS, 'ChartStyle -> "set1"', { discrete: "set1" }],
  [WHISKERS, 'ChartStyle -> "Dark2"', { discrete: "dark2" }],
  [CHOSEN, 'ChartStyle -> "Dark2"', { discrete: "dark2", type: "bar" }],
])("%s, %s) is read", (call, option, settings) => {
  const { settings: got, issues } = read(`${call}, ${option})`);
  expect(issues).toEqual([]);
  expect(got).toMatchObject(settings);
  expect(box(`${call}, ${option})`)).not.toBe(box(`${call})`));
});

test.each<[string, string, readonly string[]]>([
  [BARS, "ChartLabels -> None", ["row-labels", "col-labels"]],
  [BARS, "BarSpacing -> Automatic", ["gap"]],
  [BARS, "PlotRange -> All", ["z-range"]],
  [PIE, "ChartStyle -> Automatic", ["discrete"]],
  [GROUPS, "ChartStyle -> Automatic", ["discrete"]],
  [WHISKERS, "ChartStyle -> Automatic", ["discrete"]],
  [CHOSEN, "ChartStyle -> Automatic", ["discrete"]],
])("%s, %s) is the default", (call, option, absent) => {
  const { settings, issues } = read(`${call}, ${option})`);
  expect(issues).toEqual([]);
  for (const name of absent) expect(settings[name]).toBeUndefined();
});

test.each<[string, string]>([
  [BARS, 'ChartLabels -> [["x"], ["a"], ["b"]]'],
  [BARS, "BarSpacing -> -1"],
  [BARS, "BarSpacing -> (0.1, 0.5)"],
  [BARS, "BarSpacing -> Small"],
  [BARS, "PlotRange -> (10, 0)"],
  [BARS, "PlotRange -> ((0, 1), All, (0, 10))"],
  [BARS, 'ColLabels -> "a,b,c"'],
  [BARS, 'RowLabels -> "x,y"'],
  [BARS, "Gap -> 0.05"],
  [BARS, 'ZRange -> "0,10"'],
  [BARS, 'PlotLegends -> ["a", "b"]'],
  [BARS, 'PlotLegends -> Placed(["a", "b"], Below)'],
  [BARS, "PlotLegends -> Placed(Automatic, Below)"],
  [PIE, 'ChartStyle -> "Pastel"'],
  [PIE, "ChartStyle -> Red"],
  [GROUPS, 'ChartStyle -> "Pastel"'],
  [GROUPS, "ChartStyle -> Red"],
  [GROUPS, "ChartStyle -> [Red, Blue]"],
  [WHISKERS, 'ChartStyle -> "DarkRainbow"'],
  [WHISKERS, "ChartStyle -> 56"],
  [CHOSEN, 'ChartStyle -> "Pastel"'],
  [CELLS, 'ChartStyle -> "Dark2"'],
  [PIE, 'Discrete -> "dark2"'],
])("%s, %s) is said, and sets nothing", (call, option) => {
  const { settings, issues } = read(`${call}, ${option})`);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatch(new RegExp(`^${option.split(" ")[0]} ->`));
  const { "option-issues": _said, ...rest } = settings;
  const { "option-issues": _none, ...base } = read(`${call})`).settings;
  expect(rest).toEqual(base);
});

test("BarChart3D's PlotLegends draws the key of the bars' heights, in the colors the bars take", () => {
  const options = (call: string): Record<string, unknown> =>
    optionsOfBox(boxOfExample(ce, parseExpression(call, { ce }).json as never) as BoxNode);
  const [colors, ends] = options(`${BARS}, PlotLegends -> True)`).PlotLegends as [string[], string[]];
  expect(ends).toEqual(["5", "0"]);
  expect(new Set(colors).size).toBe(colors.length);
  const other = options(`${BARS}, PlotLegends -> True, ColorFunction -> "Cividis")`).PlotLegends as [string[]];
  expect(other[0]).not.toEqual(colors);
  for (const none of ["None", "False"]) {
    const { settings, issues } = read(`${BARS}, PlotLegends -> ${none})`);
    expect(issues).toEqual([]);
    expect(settings["color-legend"]).toBe("false");
    expect(options(`${BARS}, PlotLegends -> ${none})`).PlotLegends).toBeUndefined();
  }
});
