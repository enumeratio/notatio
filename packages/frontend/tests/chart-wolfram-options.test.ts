// `BarChart3D` and `PieChart` read their labels, spacing, height range and scheme under Wolfram's option names, as
// the settings their lowerings read; the old names and a value a rule does not read are said (`optionIssuesOf`).

import { parseExpression } from "@notatio/formats/expression";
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

test.each<[string, string, Record<string, string>]>([
  [BARS, 'ChartLabels -> ["a", "b", "c"]', { "col-labels": '["a","b","c"]' }],
  [BARS, 'ChartLabels -> [["x", "y"], ["a", "b", "c"]]', { "row-labels": '["x","y"]', "col-labels": '["a","b","c"]' }],
  [BARS, 'ChartLabels -> [["x", "y"], None]', { "row-labels": '["x","y"]' }],
  [BARS, 'ChartLabels -> [None, ["a", "b", "c"]]', { "col-labels": '["a","b","c"]' }],
  [BARS, "BarSpacing -> 1", { gap: "0.5" }],
  [BARS, "BarSpacing -> None", { gap: "0" }],
  [BARS, "PlotRange -> (0, 10)", { "z-range": "0,10" }],
  [BARS, "PlotRange -> (All, All, (0, 10))", { "z-range": "0,10" }],
  [PIE, 'ChartStyle -> "Dark2"', { discrete: "dark2" }],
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
  [PIE, 'ChartStyle -> "Pastel"'],
  [PIE, "ChartStyle -> Red"],
  [PIE, 'Discrete -> "dark2"'],
])("%s, %s) is said, and sets nothing", (call, option) => {
  const { settings, issues } = read(`${call}, ${option})`);
  expect(issues).toHaveLength(1);
  expect(issues[0]).toMatch(new RegExp(`^${option.split(" ")[0]} ->`));
  const { "option-issues": _said, ...rest } = settings;
  const { "option-issues": _none, ...base } = read(`${call})`).settings;
  expect(rest).toEqual(base);
});
