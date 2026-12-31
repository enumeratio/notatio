// The 2-D field heads read only the options they declare: another name is said (`optionIssuesOf`), not lowered to an
// attribute nothing reads, and an option read as written under its own attribute (`Contours`, `PlotPoints`) still is.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: plotSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};

/** A head's call, open for options, and options it reads with the settings each is read as. */
const HEADS: Readonly<Record<string, { call: string; reads: Readonly<Record<string, readonly [string, string]>> }>> = {
  ContourPlot: {
    call: "ContourPlot(x * y, (x, 0, 1), (y, 0, 1)",
    reads: {
      "Contours -> 5": ["contours", "5"],
      "PlotPoints -> 30": ["plot-points", "30"],
      "PlotLegends -> True": ["legend", "true"],
      'PlotLabel -> "f"': ["label", "f"],
      'Axes -> "false"': ["axes", "false"],
    },
  },
  DensityPlot: {
    call: "DensityPlot(x * y, (x, 0, 1), (y, 0, 1)",
    reads: {
      "PlotPoints -> 30": ["plot-points", "30"],
      "PlotRange -> (0, 2)": ["zrange", "0,2"],
      "PlotLegends -> True": ["legend", "true"],
    },
  },
  RegionPlot: {
    call: "RegionPlot(x^2 + y^2 < 1, (x, -1, 1), (y, -1, 1)",
    reads: { "PlotPoints -> 30": ["plot-points", "30"], "ColorMixing -> Screen": ["color-mixing", "Screen"] },
  },
  ListContourPlot: {
    call: "ListContourPlot([[1, 2], [3, 4]]",
    reads: { "Contours -> 5": ["contours", "5"], "ContourShading -> False": ["contour-shading", "false"] },
  },
  ListDensityPlot: {
    call: "ListDensityPlot([[1, 2], [3, 4]]",
    reads: { "PlotRange -> (0, 2)": ["zrange", "0,2"], "PlotLegends -> True": ["legend", "true"] },
  },
  ComplexContourPlot: {
    call: "ComplexContourPlot(Abs(z), (z, -1 - I, 1 + I)",
    reads: {
      "Contours -> 5": ["contours", "5"],
      "PlotPoints -> 30": ["plot-points", "30"],
      "ContourLines -> False": ["contour-lines", "false"],
      "RegionFunction -> Abs(z) < 1": ["region-function", "1 - abs(z)"],
    },
  },
  VectorPlot: {
    call: "VectorPlot((x, -y), (x, -2, 2), (y, -2, 2)",
    reads: { "VectorPoints -> 5": ["n", "5"], 'PlotLabel -> "F"': ["label", "F"] },
  },
  StreamPlot: {
    call: "StreamPlot((x, -y), (x, -2, 2), (y, -2, 2)",
    reads: { "StreamPoints -> 5": ["n", "5"], "Steps -> 80": ["steps", "80"] },
  },
  ListVectorPlot: {
    call: "ListVectorPlot([[(1, 0), (0, 1)], [(0, 1), (1, 0)]]",
    reads: { "VectorPoints -> 5": ["n", "5"], "PlotLegends -> True": ["legend", "true"] },
  },
  ListStreamPlot: {
    call: "ListStreamPlot([[(1, 0), (0, 1)], [(0, 1), (1, 0)]]",
    reads: { "StreamPoints -> 5": ["n", "5"], "Steps -> 80": ["steps", "80"] },
  },
};

for (const [head, { call, reads }] of Object.entries(HEADS)) {
  test(`${head} says an option it does not declare, and lowers it to no setting`, () => {
    const plain = read(`${call})`);
    expect(plain.issues).toEqual([]);
    const { settings, issues } = read(`${call}, Bogus -> 1)`);
    expect(issues).toEqual([`Bogus -> 1: ${head} has no option of that name`]);
    expect(settings["bogus"]).toBeUndefined();
    const { "option-issues": _said, ...rest } = settings;
    expect(rest).toEqual(plain.settings);
  });

  test(`${head} reads the options it declares`, () => {
    for (const [option, [key, value]] of Object.entries(reads)) {
      const { settings, issues } = read(`${call}, ${option})`);
      expect(issues, option).toEqual([]);
      expect(settings[key], option).toBe(value);
    }
  });
}

test("a setting's own key is no option: the plot's ranges, its expression and its kind are its arguments'", () => {
  const call = "ContourPlot(x * y, (x, 0, 1), (y, 0, 1)";
  const plain = read(`${call})`).settings;
  for (const option of ['XRange -> "5,6"', 'Expr -> "x"', 'Field -> "curves"', 'Declined -> "ContourPlot"']) {
    const { settings, issues } = read(`${call}, ${option})`);
    expect(issues, option).toHaveLength(1);
    expect({ ...settings, "option-issues": undefined }, option).toEqual({ ...plain, "option-issues": undefined });
  }
  expect(read('VectorPlot((x, -y), (x, -2, 2), (y, -2, 2), Type -> "stream")').settings["type"]).toBeUndefined();
});

test("an option of another field head is said here: a grid of data has no PlotPoints, a region no Contours", () => {
  expect(read("ListContourPlot([[1, 2], [3, 4]], PlotPoints -> 30)").issues).toEqual([
    "PlotPoints -> 30: ListContourPlot has no option of that name",
  ]);
  expect(read("RegionPlot(x < y, (x, 0, 1), (y, 0, 1), Contours -> 3)").issues).toEqual([
    "Contours -> 3: RegionPlot has no option of that name",
  ]);
  expect(read("VectorPlot((x, -y), (x, -2, 2), (y, -2, 2), Steps -> 80)").issues).toEqual([
    "Steps -> 80: VectorPlot has no option of that name",
  ]);
});

// Wolfram's `FrameLabel` is the one name for the axis captions: `(bottom, left)`, one label for the bottom, `None`
// for a side with none. Our own `XLabel` and `YLabel` are no options; a label for each of four sides is said.
test.each(Object.entries(HEADS))("%s reads FrameLabel's bottom and left, and says the rest", (head, { call }) => {
  const labels = (option: string): readonly [string | undefined, string | undefined] => {
    const { settings, issues } = read(`${call}, ${option})`);
    expect(issues, option).toEqual([]);
    return [settings["x-label"], settings["y-label"]];
  };
  expect(labels('FrameLabel -> ("a", "b")')).toEqual(["a", "b"]);
  expect(labels('FrameLabel -> ["a", "b"]')).toEqual(["a", "b"]);
  expect(labels('FrameLabel -> "a"')).toEqual(["a", undefined]);
  expect(labels('FrameLabel -> ("a", None)')).toEqual(["a", undefined]);
  expect(labels('FrameLabel -> (None, "b")')).toEqual([undefined, "b"]);
  expect(labels("FrameLabel -> None")).toEqual([undefined, undefined]);

  const plain = read(`${call})`).settings;
  for (const option of ['FrameLabel -> (("l", "r"), ("b", "t"))', 'FrameLabel -> ("b", "l", "t", "r")']) {
    const { settings, issues } = read(`${call}, ${option})`);
    expect(issues, option).toHaveLength(1);
    expect(issues[0], option).toMatch(/^FrameLabel -> /);
    expect({ ...settings, "option-issues": undefined }, option).toEqual({ ...plain, "option-issues": undefined });
  }
  for (const option of ['XLabel -> "a"', 'YLabel -> "b"']) {
    expect(read(`${call}, ${option})`).issues, option).toEqual([`${option}: ${head} has no option of that name`]);
  }
});
