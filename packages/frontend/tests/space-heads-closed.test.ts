// The figures in space read only the options they declare: another name is said (`optionIssuesOf`), not lowered to an
// attribute nothing declared, and an option read as written under its own attribute (`Zoom`, `Spin`, `Wireframe`)
// still is.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { GRAPHICS_3D_HEADS } from "../src/graphics-3d-lowering.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { GRAPHICS_3D_SETTINGS, graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: graphics3dSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};

const withoutIssues = (settings: Record<string, string>) => ({ ...settings, "option-issues": undefined });

/** What every one of these heads reads: the title and the box's axes, and ours, the view's scale, its turning and a caption. */
const SPACE_VIEW: Readonly<Record<string, readonly [string, string]>> = {
  "Zoom -> 0.8": ["zoom", "0.8"],
  "Spin -> True": ["spin", "true"],
  'Caption -> "a figure"': ["caption", "a figure"],
};

const SHARED: Readonly<Record<string, readonly [string, string]>> = {
  'PlotLabel -> "f"': ["label", "f"],
  "Axes -> False": ["axes", "false"],
  ...SPACE_VIEW,
};

/** The heads closed before these, open for options: they read the view's scale, its turning and a caption too. */
const CLOSED_BEFORE: Readonly<Record<string, string>> = {
  ContourPlot3D: "ContourPlot3D(x^2 + y^2 + z^2 - 1, (x, -1, 1), (y, -1, 1), (z, -1, 1)",
  RegionPlot3D: "RegionPlot3D(x^2 + y^2 + z^2 <= 1, (x, -1, 1), (y, -1, 1), (z, -1, 1)",
  ListLinePlot3D: "ListLinePlot3D([[1, 1, 1], [2, 2, 2], [3, 1, 2]]",
  DiscretePlot3D: "DiscretePlot3D(m + n, (m, 1, 3), (n, 1, 3)",
  BarChart3D: "BarChart3D([[1, 2], [3, 4]]",
  Histogram3D: "Histogram3D([[1, 1], [2, 2], [2, 3]]",
};

/** What the heads that take `ViewPoint` read of the box. */
const BOXED: Readonly<Record<string, readonly [string, string]>> = {
  "ViewPoint -> Top": ["elevation", "90"],
  "Boxed -> False": ["boxed", "false"],
  "Lighting -> None": ["lighting", "None"],
};

const SURFACE: Readonly<Record<string, readonly [string, string]>> = {
  ...BOXED,
  "PlotStyle -> Red": ["plot-style", '"Red"'],
  "Mesh -> None": ["mesh", "None"],
  "BoxRatios -> (1, 1, 2)": ["box-ratios", "1,1,2"],
};

/** A head's call, open for options, and options it reads with the setting each is read as. */
const HEADS: Readonly<Record<string, { call: string; reads: Readonly<Record<string, readonly [string, string]>> }>> = {
  Plot3D: {
    call: "Plot3D(x * y, (x, 0, 1), (y, 0, 1)",
    reads: { ...SURFACE, "PlotLegends -> True": ["color-legend", "true"], "Filling -> Bottom": ["filling", "Bottom"] },
  },
  ListPlot3D: {
    call: "ListPlot3D([[0, 1], [1, 2]]",
    reads: { ...SURFACE, "PlotLegends -> True": ["color-legend", "true"], "Wireframe -> True": ["wireframe", "true"] },
  },
  ListPointPlot3D: {
    call: "ListPointPlot3D([[1, 1, 1], [2, 2, 2], [3, 1, 2]]",
    reads: {
      ...BOXED,
      "PlotStyle -> Red": ["plot-style", '"Red"'],
      "Size -> 5": ["size", "5"],
      "DepthCue -> 0": ["depth-cue", "0"],
    },
  },
  ParametricPlot3D: { call: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 6), (v, 0, 1)", reads: SURFACE },
  RevolutionPlot3D: { call: "RevolutionPlot3D(t^2, (t, 0, 1)", reads: SURFACE },
  SphericalPlot3D: { call: "SphericalPlot3D(1, (t, 0, Pi), (p, 0, 2 * Pi)", reads: SURFACE },
  ComplexPlot3D: {
    call: "ComplexPlot3D(1 / z, (z, -2 - 2 * I, 2 + 2 * I)",
    reads: {
      "Samples -> 60": ["samples", "60"],
      "MaxHeight -> 3": ["max-height", "3"],
      "Azimuth -> 30": ["azimuth", "30"],
      "Elevation -> 30": ["elevation", "30"],
      "Gpu -> False": ["gpu", "false"],
      "Filling -> Bottom": ["filling", "Bottom"],
    },
  },
  Graphics3D: {
    call: "Graphics3D(Line(KnotCurve(TorusKnot(2, 3)))",
    reads: {
      ...BOXED,
      "Closed -> True": ["closed", "true"],
      "Clock -> True": ["clock", "true"],
      "Torus -> (2, 1)": ["torus", "2,1"],
      "Phase -> 0.3": ["phase", "0.3"],
    },
  },
};

test("every figure in space is closed, and those that were open are held here", () => {
  for (const head of GRAPHICS_3D_HEADS)
    expect(GRAPHICS_3D_SETTINGS.find((s) => s.head === head)?.closed, head).toBe(true);
  expect([...Object.keys(HEADS), ...Object.keys(CLOSED_BEFORE)].toSorted()).toEqual(GRAPHICS_3D_HEADS.toSorted());
});

test.each(Object.entries(CLOSED_BEFORE))("%s reads the view's scale, its turning and a caption", (head, call) => {
  const plain = read(`${call})`);
  expect(plain.issues).toEqual([]);
  for (const [option, [key, value]] of Object.entries(SPACE_VIEW)) {
    const { settings, issues } = read(`${call}, ${option})`);
    expect(issues, option).toEqual([]);
    expect(settings, option).toEqual({ ...plain.settings, [key]: value });
  }
  expect(read(`${call}, Bogus -> 1)`).issues).toEqual([`Bogus -> 1: ${head} has no option of that name`]);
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
      "ColorLegend -> True",
      'Gradient -> "magma"',
      'Discrete -> "set1"',
      'ZScale -> "log"',
      'ZRange -> "0,2"',
      "N -> 30",
      "PlotPoints3 -> 30",
      'Type -> "points"',
      'Data -> "[[1, 2], [3, 4]]"',
      'Value -> "x"',
      'XDomain -> "5,6"',
      'Primitives -> "x"',
    ]) {
      const { settings, issues } = read(`${call}, ${option})`);
      expect(issues, option).toEqual([`${option}: ${head} has no option of that name`]);
      expect(withoutIssues(settings), option).toEqual(withoutIssues(plain));
    }
  });
}

test("an option of another figure in space is said here", () => {
  const said = (call: string, option: string): void => {
    const head = call.slice(0, call.indexOf("("));
    expect(read(`${call}, ${option})`).issues, `${head}: ${option}`).toEqual([
      `${option}: ${head} has no option of that name`,
    ]);
  };
  // Only a surface of data is drawn as its outlines, only points have a size, only a curve a marker, and only
  // `ComplexPlot3D` a pole to cut and the samples and the angles under our names.
  for (const head of Object.keys(HEADS)) {
    const { call } = HEADS[head]!;
    if (head !== "ListPlot3D") said(call, "Wireframe -> True");
    if (head !== "ListPointPlot3D") for (const option of ["Size -> 5", "DepthCue -> 0"]) said(call, option);
    if (head !== "Graphics3D") said(call, "Phase -> 0.3");
    if (head !== "ComplexPlot3D") for (const option of ["Samples -> 60", "MaxHeight -> 3"]) said(call, option);
  }
  said(HEADS.ListPlot3D!.call, "PlotPoints -> 30");
  said(HEADS.ListPointPlot3D!.call, "PlotRange -> (0, 2)");
  said(HEADS.ComplexPlot3D!.call, "PlotPoints -> 30");
  said(HEADS.ComplexPlot3D!.call, "ViewPoint -> Top");
});

test("the two angles ViewPoint replaced are said with it where a head takes it, and read on ComplexPlot3D", () => {
  for (const head of Object.keys(HEADS).filter((h) => h !== "ComplexPlot3D")) {
    const { settings, issues } = read(`${HEADS[head]!.call}, Elevation -> 30)`);
    expect(issues, head).toEqual(["Elevation -> 30: no option of that name; the view is ViewPoint"]);
    expect(settings["elevation"], head).toBeUndefined();
  }
});

test("an option written as a tuple row is read as the rule is", () => {
  const rule = read("Plot3D(x * y, (x, 0, 1), (y, 0, 1), Zoom -> 0.8)");
  expect(read("Plot3D(x * y, (x, 0, 1), (y, 0, 1), (Zoom, 0.8))")).toEqual(rule);
  expect(read("Plot3D(x * y, (x, 0, 1), (y, 0, 1), (Bogus, 30))").issues).toEqual([
    "Bogus -> 30: Plot3D has no option of that name",
  ]);
});

test("a parametric surface colored by height still draws PlotLegends' height key", () => {
  const sphere = 'SphericalPlot3D(1 + Sin(5 * t) / 5, (t, 0, Pi), (p, 0, 2 * Pi), ColorFunction -> "Magma"';
  const { settings, issues } = read(`${sphere}, PlotLegends -> Automatic)`);
  expect(issues).toEqual([]);
  expect(settings["color-legend"]).toBe("true");
  expect(read(`${sphere}, PlotStyle -> Red, PlotLegends -> True)`).issues).toHaveLength(1);
});
