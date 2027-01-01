// The curve heads of the plane read only the options they declare: another name is said (`optionIssuesOf`), not
// lowered to an attribute nothing declared, and an option read as written under its own attribute (`Epilog`, `Mode`,
// `Discrete`) still is.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { optionIssuesOf, PLOT_SETTINGS, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: plotSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};

const withoutIssues = (settings: Record<string, string>) => ({ ...settings, "option-issues": undefined });

/** What every curve head reads: the marks, as written, and the scheme its series are colored from. */
const SHARED: Readonly<Record<string, readonly [string, string]>> = {
  "Epilog -> Point((1, 1))": ["epilog", "Point((1, 1))"],
  "Prolog -> Line([(0, 0), (1, 1)])": ["prolog", "Line([(0, 0), (1, 1)])"],
  'Discrete -> "set1"': ["discrete", "set1"],
  'PlotLabel -> "f"': ["label", "f"],
  "PlotRange -> (0, 2)": ["plot-range", "0,2"],
};

/** A sampled head's own: the sample count, and the samples as dots. */
const SAMPLED: Readonly<Record<string, readonly [string, string]>> = {
  "PlotPoints -> 30": ["samples", "30"],
  'Mode -> "points"': ["mode", "points"],
};

const LISTED: Readonly<Record<string, readonly [string, string]>> = {
  "PlotLegends -> True": ["legend", "true"],
  "Filling -> Axis": ["fill", "axis"],
};

/** A head's call, open for options, and options it reads with the setting each is read as. */
const HEADS: Readonly<Record<string, { call: string; reads: Readonly<Record<string, readonly [string, string]>> }>> = {
  Plot: {
    call: "Plot(Sin(x), (x, 0, 1)",
    reads: { ...SAMPLED, ...LISTED, "MaxRecursion -> 2": ["max-recursion", "2"] },
  },
  LogPlot: { call: "LogPlot(Exp(x), (x, 0, 1)", reads: { ...SAMPLED, ...LISTED } },
  LogLinearPlot: { call: "LogLinearPlot(Log(x), (x, 1, 10)", reads: { ...SAMPLED, ...LISTED } },
  LogLogPlot: { call: "LogLogPlot(x^2, (x, 1, 10)", reads: { ...SAMPLED, ...LISTED } },
  ParametricPlot: { call: "ParametricPlot((Cos(t), Sin(t)), (t, 0, 6)", reads: SAMPLED },
  ReImPlot: {
    call: "ReImPlot(Exp(I * x), (x, 0, 6)",
    reads: { "PlotPoints -> 30": ["samples", "30"], "PlotLegends -> False": ["legend", "false"] },
  },
  AbsArgPlot: { call: "AbsArgPlot(Exp(I * x), (x, 0, 6)", reads: { "PlotPoints -> 30": ["samples", "30"] } },
  ListPlot: { call: "ListPlot([1, 3, 2]", reads: LISTED },
  ListLinePlot: { call: "ListLinePlot([1, 3, 2]", reads: LISTED },
  ListLogPlot: { call: "ListLogPlot([1, 3, 2]", reads: LISTED },
  ListLogLogPlot: { call: "ListLogLogPlot([1, 3, 2]", reads: LISTED },
  DiscretePlot: { call: "DiscretePlot(n^2, (n, 1, 5)", reads: LISTED },
};

test("every curve head of the plane is closed, and held here", () => {
  for (const head of Object.keys(HEADS)) expect(PLOT_SETTINGS.find((s) => s.head === head)?.closed, head).toBe(true);
});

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
    for (const [option, [key, value]] of Object.entries({ ...SHARED, ...reads })) {
      const { settings, issues } = read(`${call}, ${option})`);
      expect(issues, option).toEqual([]);
      expect(settings[key], option).toBe(value);
    }
  });

  // Our own names that Wolfram's replaced, and the attributes' own keys, lowered to a setting while the head was open.
  test(`${head} says the names its settings go by, and reads none`, () => {
    const plain = read(`${call})`).settings;
    for (const option of [
      'Label -> "f"',
      "Legend -> True",
      "Samples -> 30",
      'XLabel -> "a"',
      'YLabel -> "b"',
      "Grid -> True",
      "Fill -> True",
      'Adaptive -> "false"',
      'Gradient -> "magma"',
      'ColorBy -> "y"',
      'XScale -> "log"',
      'Domain -> "5,6"',
      'Value -> "x"',
      'Type -> "listline"',
      'Parametric -> "true"',
    ]) {
      const { settings, issues } = read(`${call}, ${option})`);
      expect(issues, option).toEqual([`${option}: ${head} has no option of that name`]);
      expect(withoutIssues(settings), option).toEqual(withoutIssues(plain));
    }
  });
}

test("an option of another curve head is said here: data has no samples, and neither it nor a complex function's parts a mode", () => {
  expect(read("ListPlot([1, 3, 2], PlotPoints -> 30)").issues).toEqual([
    "PlotPoints -> 30: ListPlot has no option of that name",
  ]);
  for (const call of ["ListLinePlot([1, 3, 2]", "DiscretePlot(n^2, (n, 1, 5)", "ReImPlot(Exp(I * x), (x, 0, 6)"]) {
    const head = call.slice(0, call.indexOf("("));
    expect(read(`${call}, Mode -> "points")`).issues, head).toEqual([
      `Mode -> "points": ${head} has no option of that name`,
    ]);
  }
  expect(read("ParametricPlot((Cos(t), Sin(t)), (t, 0, 6), Filling -> Axis)").issues).toEqual([
    "Filling -> Axis: ParametricPlot has no option of that name",
  ]);
});

test("a Manipulate's inferred points are a Plot whose Mode is read", () => {
  const { settings, issues } = read('Plot(_a * x ^ 2, (x, 0, 20), PlotPoints -> 21, Mode -> "points")');
  expect(issues).toEqual([]);
  expect(settings).toMatchObject({ samples: "21", mode: "points" });
});

test("an option written as a tuple row is read as the rule is", () => {
  const rule = read("Plot(Sin(x), (x, 0, 1), PlotPoints -> 30)");
  expect(read("Plot(Sin(x), (x, 0, 1), (PlotPoints, 30))")).toEqual(rule);
  expect(read("Plot(Sin(x), (x, 0, 1), (Bogus, 30))").issues).toEqual(["Bogus -> 30: Plot has no option of that name"]);
});
