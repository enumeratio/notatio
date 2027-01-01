// A plotting head's declared options (`options:` in its record) each do something: for every one, a
// call that sets it lowers to another box than the call without it, or the head reports the option
// (`optionIssuesOf`) because it does not read it there. A declared option that does neither is a
// promise the head does not keep, and fails here. An option that only picks where the page evaluates, or that the
// element reads for itself (`ROUTED`), draws the same box, so it is held to changing the settings its element reads. `graphics.test.ts` holds the readers of each option;
// `formats/tests/declared-options.test.ts` holds the record's list to what `rulesInCalls` knows.

import { readEntries } from "@notatio/entry/node";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { complexPlotSettingsOf, graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";

/** A head's call without the option, and for each declared option a value that makes a difference. */
interface Probe {
  readonly call: string;
  readonly options: Readonly<Record<string, string>>;
  /** A call that stands in for `call` where an option is measured: the one `call` already sets it, or its default draws nothing. */
  readonly alone?: Readonly<Record<string, string>>;
}

/** What the frame's options of every curve head are set to. */
const FRAME = {
  AspectRatio: "0.5",
  Axes: "False",
  AxesLabel: '("x", "y")',
  AxesOrigin: "(1, 1)",
  Epilog: "Point((1, 1))",
  Frame: "True",
  GridLines: "True",
  PlotLabel: '"title"',
  PlotRange: "(-0.5, 0.5)",
  PlotRangePadding: "0.5",
  PlotStyle: "Red",
  Prolog: "Point((1, 1))",
  Ticks: "None",
};

/** Ours, on every curve head of the plane: the indexed scheme its series are colored from. */
const SERIES = { Discrete: '"set1"' };

/** Ours, on the heads that sample a curve: its samples as dots. */
const SAMPLED = { Mode: '"points"' };

/** What the polar heads read of the frame, besides the polar grid. */
const POLAR_FRAME = {
  AspectRatio: "0.5",
  Axes: "False",
  AxesOrigin: "(1, 1)",
  Frame: "True",
  GridLines: "True",
  PlotLabel: '"title"',
  PlotRange: "(-0.5, 0.5)",
  PlotRangePadding: "0.5",
  PlotStyle: "Red",
  PolarAxes: "True",
  PolarGridLines: "Automatic",
  Ticks: "None",
};

const NAMED = { Filling: "Top", FillingStyle: "Red", PlotLabels: '["a", "b"]', PlotLegends: '["a", "b"]' };

/** An option that only shows beside another: what both calls of its probe are given. */
const BESIDE: Readonly<Record<string, string>> = {
  ColorFunctionScaling: "ColorFunction -> Hue(x)",
  VectorColorFunctionScaling: "VectorColorFunction -> Hue(x)",
  StreamColorFunctionScaling: "StreamColorFunction -> Hue(x)",
  FillingStyle: "Filling -> Axis",
  MeshFunctions: "Mesh -> 3",
  MeshStyle: "Mesh -> All",
  PlotMarkers: "Joined -> True",
  MeshShading: "Mesh -> 3",
  ClippingStyle: "PlotRange -> (0.1, 0.4)",
};

/** What every figure in space reads of its view and chrome. */
const VIEW = { AxesLabel: '("x", "y", "z")', Boxed: "False", Lighting: "None", ViewPoint: "Top" };

/** Ours, on the figures in space that sample or draw their own data: the view's scale, its turning and a caption. */
const SPACE_VIEW = { Caption: '"a caption"', Spin: "True", Zoom: "0.8" };

const LIST_OPTIONS = { ...FRAME, ...NAMED, ...SERIES, ScalingFunctions: '"Log"' };

/** What the three parametric surface heads read: the grid (`Gpu -> n` is a denser one), the lines, the color and the box. */
const SURFACE = {
  ...VIEW,
  ...SPACE_VIEW,
  Axes: "False",
  BoxRatios: "(1, 1, 3)",
  ClippingStyle: "Automatic",
  ColorFunction: '"Magma"',
  ColorFunctionScaling: "False",
  Exclusions: "[x == 0.7]",
  Gpu: "20",
  Mesh: "None",
  MeshFunctions: "[z]",
  MeshShading: "[Red, Blue]",
  MeshStyle: "Red",
  PlotLabel: '"title"',
  PlotLegends: "True",
  PlotPoints: "(5, 6)",
  PlotRange: "(0.1, 0.4)",
  PlotStyle: "Red",
  RegionFunction: "z > 0.3",
};

/** A parametric surface's key is of the heights a gradient colors, so its `PlotLegends` is measured on one. */
const onGradient = (call: string) => ({ PlotLegends: `${call.slice(0, -1)}, ColorFunction -> "Magma")` });

/** What the height fields read: a surface of a function, and of data (here scattered points, triangulated). */
const HEIGHT_FIELD = {
  ...VIEW,
  ...SPACE_VIEW,
  Axes: "False",
  BoxRatios: "(1, 1, 3)",
  ClippingStyle: "Automatic",
  ColorFunction: '"Magma"',
  Filling: "Bottom",
  FillingStyle: "Red",
  MeshShading: "[Red, Blue]",
  MeshStyle: "Red",
  PlotLabel: '"title"',
  PlotLegends: "True",
  PlotRange: "(0.2, 0.6)",
  PlotStyle: "Red",
  ScalingFunctions: '"Log"',
};

const CHART_LABELS = '["a", "b", "c"]';

const PROBES: Readonly<Record<string, Probe>> = {
  ComplexPlot: {
    call: "ComplexPlot(z^3 - 1, (z, -2 - 2i, 2 + 2i))",
    options: { ColorFunction: '"Turbo"', Gpu: "False", RegionFunction: "Abs(z) < 1" },
  },
  Plot: {
    call: "Plot([Sin(x) + 2, Cos(x) + 2], (x, 0, 3))",
    options: {
      ...FRAME,
      ...NAMED,
      ...SERIES,
      ...SAMPLED,
      ColorFunction: '"Magma"',
      Exclusions: "[1]",
      MaxRecursion: "0",
      PlotPoints: "10",
      ScalingFunctions: '"Log"',
    },
  },
  ParametricPlot: {
    call: "ParametricPlot((Cos(t), Sin(t)), (t, 0, 5))",
    options: { ...FRAME, ...SERIES, ...SAMPLED, PlotPoints: "10" },
  },
  PolarPlot: {
    call: "PolarPlot(1 + Sin(t), (t, 0, 6))",
    options: { ...POLAR_FRAME, Filled: "True", MaxRecursion: "0", PlotPoints: "10" },
  },
  VectorPlot: {
    call: "VectorPlot((x, -y), (x, -2, 2), (y, -2, 2))",
    // The axes are drawn where the frame is not.
    alone: { Axes: "VectorPlot((x, -y), (x, -2, 2), (y, -2, 2), Frame -> False)" },
    options: {
      Axes: "True",
      ColorFunction: '"Magma"',
      Frame: "False",
      FrameLabel: '("x", "y")',
      PlotLabel: '"title"',
      PlotLegends: "Automatic",
      VectorColorFunction: "None",
      VectorColorFunctionScaling: "False",
      VectorPoints: "5",
      VectorScaling: "Automatic",
    },
  },
  StreamPlot: {
    call: "StreamPlot((x, -y), (x, -2, 2), (y, -2, 2))",
    // The axes are drawn where the frame is not.
    alone: { Axes: "StreamPlot((x, -y), (x, -2, 2), (y, -2, 2), Frame -> False)" },
    options: {
      Axes: "True",
      ColorFunction: '"Magma"',
      Frame: "False",
      FrameLabel: '("x", "y")',
      PlotLabel: '"title"',
      PlotLegends: "Automatic",
      Steps: "5",
      StreamColorFunction: "None",
      StreamColorFunctionScaling: "False",
      StreamPoints: "5",
    },
  },
  ListPlot: { call: "ListPlot([1, 3, 2, 5])", options: LIST_OPTIONS },
  ListLinePlot: { call: "ListLinePlot([1, 3, 2, 5])", options: LIST_OPTIONS },
  ListPolarPlot: {
    call: "ListPolarPlot([[0, 1], [1, 2], [2, 1]])",
    options: { ...POLAR_FRAME, Closed: "True", Joined: "True", PlotMarkers: "Automatic" },
  },
  BarChart: {
    call: "BarChart([1, 3, 2])",
    options: {
      ChartLabels: CHART_LABELS,
      ChartStyle: '"Dark2"',
      ColorFunction: '"Magma"',
      GridLines: "None",
      PlotLabel: '"title"',
    },
  },
  PieChart: {
    call: "PieChart([1, 3, 2])",
    options: { ChartLabels: CHART_LABELS, ChartStyle: '"Dark2"', PlotLabel: '"title"' },
  },
  BoxWhiskerChart: {
    call: "BoxWhiskerChart([[1, 2, 3, 4, 5], [2, 3, 4, 5, 9], [1, 1, 2, 8, 9]])",
    options: { ChartLabels: CHART_LABELS, ChartStyle: '"Dark2"', PlotLabel: '"title"' },
  },
  Histogram: { call: "Histogram([1, 2, 2, 3, 3, 3, 4])", options: { Bins: "2", PlotLabel: '"title"' } },
  ArrayPlot: {
    call: "ArrayPlot([[1, 2], [3, 4]])",
    // A matrix has no tiles to rule, mix or bound: those three are said, not drawn.
    options: {
      BoundaryStyle: "Red",
      ColorFunction: '"Magma"',
      ColorMixing: '"Additive"',
      ColorRules: "[IsUnit -> Red]",
    },
  },
  DiscretePlot: {
    call: "DiscretePlot(n^2, (n, 1, 5))",
    options: LIST_OPTIONS,
  },
  Chart: {
    call: "Chart([1, 3, 2])",
    options: { ChartLabels: CHART_LABELS, ChartStyle: '"Dark2"', ColorFunction: '"Magma"', PlotLabel: '"title"' },
  },
  BarChart3D: {
    call: "BarChart3D([[1, 2], [3, 4]])",
    options: {
      ...VIEW,
      ...SPACE_VIEW,
      Axes: "False",
      BarSpacing: "1",
      ChartLabels: '["a", "b"]',
      ColorFunction: '"Magma"',
      PlotLabel: '"title"',
      PlotLegends: "True",
      PlotRange: "(0, 10)",
      ScalingFunctions: '"Log"',
    },
  },
  Plot3D: {
    call: "Plot3D(x*y, (x, 0.1, 1), (y, 0.1, 1))",
    options: {
      ...HEIGHT_FIELD,
      ColorFunctionScaling: "False",
      Exclusions: "[x == 0.5]",
      Gpu: "20",
      Mesh: "None",
      MeshFunctions: "[z]",
      PlotPoints: "(5, 6)",
      RegionFunction: "z > 0.3",
    },
  },
  ListPlot3D: {
    // Scattered points join as Delaunay triangles; the corner points leave one that a `PlotRange` cuts.
    call: "ListPlot3D([[0, 0, 1], [1, 0, 2], [2, 0, 1], [0, 1, 2], [1, 1, 4], [2, 1, 2], [0, 2, 1], [1, 2, 2], [2, 2, 1], [0.4, 0.4, 1.5], [1.6, 1.4, 3]])",
    options: { ...HEIGHT_FIELD, ColorFunctionScaling: "False", Mesh: "Full", MeshFunctions: "[z]", Wireframe: "True" },
  },
  ParametricPlot3D: {
    call: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 1), (v, 0, 1))",
    options: SURFACE,
    alone: onGradient("ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 1), (v, 0, 1))"),
  },
  RevolutionPlot3D: {
    call: "RevolutionPlot3D(t^2, (t, 0, 1))",
    options: SURFACE,
    alone: onGradient("RevolutionPlot3D(t^2, (t, 0, 1))"),
  },
  SphericalPlot3D: {
    call: "SphericalPlot3D(1, (t, 0, Pi), (p, 0, 2*Pi))",
    options: SURFACE,
    alone: onGradient("SphericalPlot3D(1, (t, 0, Pi), (p, 0, 2*Pi))"),
  },
  ContourPlot3D: {
    call: "ContourPlot3D(x^2 + y^2 + z^2 - 1, (x, -1.3, 1.3), (y, -1.3, 1.3), (z, -1.3, 1.3))",
    // The grid is not refined and no mesh lines are drawn: `MaxRecursion` and a `Mesh` other than `None` are said.
    options: {
      ...VIEW,
      ...SPACE_VIEW,
      Axes: "False",
      BoxRatios: "(1, 1, 3)",
      ColorFunction: "Hue(z)",
      ColorFunctionScaling: "False",
      ContourStyle: "Red",
      Contours: "(0.5, 1)",
      MaxRecursion: "2",
      Mesh: "5",
      PlotLabel: '"title"',
      PlotPoints: "(5, 6, 7)",
      PlotRange: "(Full, Full, (0, 1.3))",
      RegionFunction: "z < x/2",
    },
  },
  RegionPlot3D: {
    call: "RegionPlot3D(x^2 + y^2 + z^2 <= 1, (x, -1.3, 1.3), (y, -1.3, 1.3), (z, -1.3, 1.3))",
    // The grid is not refined and no mesh lines are drawn: `MaxRecursion` and a `Mesh` other than `None` are said.
    options: {
      ...VIEW,
      ...SPACE_VIEW,
      Axes: "False",
      BoxRatios: "(1, 1, 3)",
      ColorFunction: "Hue(z)",
      ColorFunctionScaling: "False",
      MaxRecursion: "2",
      Mesh: "5",
      PlotLabel: '"title"',
      PlotPoints: "(5, 6, 7)",
      PlotRange: "(Full, Full, (0, 1.3))",
      PlotStyle: "Red",
    },
  },
  ListPointPlot3D: {
    call: "ListPointPlot3D([[1, 1, 1], [2, 2, 2], [3, 1, 2]])",
    options: {
      ...VIEW,
      ...SPACE_VIEW,
      Axes: "False",
      ColorFunction: '"Magma"',
      DepthCue: "0",
      PlotLabel: '"title"',
      PlotStyle: "Red",
      ScalingFunctions: '"Log"',
      Size: "5",
    },
  },
};

/**
 * The options that draw the same box, by head: one that picks the page's evaluation route (the Node box is the CPU's
 * either way), and a figure in space's turning and caption, which its element reads for itself.
 */
const ROUTED: Readonly<Record<string, readonly string[]>> = {
  ComplexPlot: ["Gpu"],
  ...Object.fromEntries(
    [
      "Plot3D",
      "ListPlot3D",
      "ListPointPlot3D",
      "ParametricPlot3D",
      "RevolutionPlot3D",
      "SphericalPlot3D",
      "ContourPlot3D",
      "RegionPlot3D",
      "BarChart3D",
    ].map((head) => [head, ["Caption", "Spin"]]),
  ),
};

const entries = readEntries(new URL("../../formats/reference", import.meta.url));
const declared = (head: string): string[] => [...(entries.find((e) => e.name === head)?.options ?? [])];

const ce = declaredEngine();
const callWith = (call: string, option?: string, value?: string): string =>
  option === undefined ? call : `${call.slice(0, -1)}, ${option} -> ${value})`;
const lowered = (text: string): { box: string; issues: string[]; settings: string | undefined } => {
  const { json } = parseExpression(text, { ce });
  const plain = plainJson(json as never) as never;
  return {
    box: JSON.stringify(boxOfExample(ce, json as never)),
    issues: optionIssuesOf(plain),
    settings: JSON.stringify(complexPlotSettingsOf(plain) ?? graphics3dSettingsOf(plain)),
  };
};

test.each(Object.keys(PROBES))("%s: every declared option has a probe, and every probe is declared", (head) => {
  expect(Object.keys(PROBES[head]!.options).toSorted(), head).toEqual(declared(head).toSorted());
});

test.each(
  Object.entries(PROBES).flatMap(([head, probe]) =>
    Object.entries(probe.options).map(([o, v]) => [head, o, v, probe.alone?.[o] ?? probe.call] as const),
  ),
)("%s: %s changes the box or is reported", (head, option, value, call) => {
  const base = BESIDE[option] === undefined ? call : `${call.slice(0, -1)}, ${BESIDE[option]})`;
  const without = lowered(base);
  const set = lowered(callWith(base, option, value));
  const reported = set.issues.some((issue) => issue.startsWith(`${option} ->`));
  const changed = ROUTED[head]?.includes(option) ? set.settings !== without.settings : set.box !== without.box;
  expect(reported || changed, `${head}: ${option} -> ${value} does nothing`).toBe(true);
});

// A head that claims every Graphics option of a plot of an expression reads each one: none is only said.
test.each(Object.entries(PROBES.DiscretePlot!.options))(
  "DiscretePlot: %s is read, not only reported",
  (option, value) => {
    const set = lowered(callWith(PROBES.DiscretePlot!.call, option, value));
    expect(set.issues.filter((issue) => issue.startsWith(`${option} ->`))).toEqual([]);
  },
);

/** The 2-D field heads, whose own `Label`, `Legend`, `ZRange`, `N`, `XLabel` and `YLabel` gave way to Wolfram's names. */
const FIELD_HEADS = [
  "ContourPlot",
  "DensityPlot",
  "RegionPlot",
  "ListContourPlot",
  "ListDensityPlot",
  "ComplexContourPlot",
  "VectorPlot",
  "StreamPlot",
  "ListVectorPlot",
  "ListStreamPlot",
] as const;

/** The names Wolfram's replaced on the chart, polar and field heads (BL-630): each is reported, and draws nothing. */
const RETIRED: readonly (readonly [string, string, string])[] = [
  ["BarChart", "Labels", CHART_LABELS],
  ["BarChart", "Label", '"title"'],
  ["PieChart", "Labels", CHART_LABELS],
  ["PieChart", "Label", '"title"'],
  ["BoxWhiskerChart", "Labels", CHART_LABELS],
  ["BoxWhiskerChart", "Label", '"title"'],
  ["Histogram", "Labels", CHART_LABELS],
  ["Histogram", "Label", '"title"'],
  ["Chart", "Labels", CHART_LABELS],
  ["Chart", "Label", '"title"'],
  ["PolarPlot", "Filling", "Axis"],
  ["PolarPlot", "Label", '"title"'],
  ["PolarPlot", "Closed", "True"],
  ["ListPolarPlot", "Label", '"title"'],
  ["ListPolarPlot", "Markers", "True"],
  ["BarChart3D", "Label", '"title"'],
  ...FIELD_HEADS.map((head) => [head, "Label", '"title"'] as const),
  ...FIELD_HEADS.filter((head) => head !== "RegionPlot").map((head) => [head, "Legend", "True"] as const),
  ["DensityPlot", "ZRange", '"0,2"'],
  ["ListDensityPlot", "ZRange", '"0,2"'],
  ["VectorPlot", "N", "5"],
  ["ListVectorPlot", "N", "5"],
  ["StreamPlot", "N", "5"],
  ["ListStreamPlot", "N", "5"],
  ...FIELD_HEADS.flatMap((head) => [[head, "XLabel", '"x"'] as const, [head, "YLabel", '"y"'] as const]),
];

const CALLS: Readonly<Record<string, string>> = {
  ...Object.fromEntries(Object.entries(PROBES).map(([head, probe]) => [head, probe.call])),
  ContourPlot: "ContourPlot(x * y, (x, 0, 1), (y, 0, 1))",
  DensityPlot: "DensityPlot(x * y, (x, 0, 1), (y, 0, 1))",
  RegionPlot: "RegionPlot(x^2 + y^2 < 1, (x, -1, 1), (y, -1, 1))",
  ListContourPlot: "ListContourPlot([[1, 2], [3, 4]])",
  ListDensityPlot: "ListDensityPlot([[1, 2], [3, 4]])",
  ComplexContourPlot: "ComplexContourPlot(Abs(z), (z, -1 - I, 1 + I))",
  ListVectorPlot: "ListVectorPlot([[(1, 0), (0, 1)], [(0, 1), (1, 0)]])",
  ListStreamPlot: "ListStreamPlot([[(1, 0), (0, 1)], [(0, 1), (1, 0)]])",
};

test.each(RETIRED)("%s: %s is no option any more, and is reported", (head, option, value) => {
  const call = CALLS[head]!;
  const set = lowered(callWith(call, option, value));
  expect(set.issues.some((issue) => issue.startsWith(`${option} ->`))).toBe(true);
  expect(set.box).toBe(lowered(call).box);
});

test("Reverse is retired: it is reported, with the Wolfram spelling that replaces it", () => {
  for (const call of [
    "Plot(Sin(x), (x, 0, 1), Reverse -> True)",
    "DensityPlot(x * y, (x, 0, 1), (y, 0, 1), Reverse -> True)",
    "ArrayPlot([[1, 2], [3, 4]], Reverse -> True)",
  ]) {
    const { box, issues } = lowered(call);
    expect(issues, call).toHaveLength(1);
    expect(issues[0], call).toContain('ColorData(["Name", "Reverse"])');
    expect(box, call).toEqual(lowered(call.replace(", Reverse -> True", "")).box);
  }
});
