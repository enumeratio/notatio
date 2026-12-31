// A complex function drawn by its parts: two curves, a curve colored by argument, two families of contours.

import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { complexFunction, complexMargin } from "../src/complex-eval.ts";
import { argColor, complexContourBoxOf, complexContourSourceOf, complexPartSeries } from "../src/complex-parts.ts";
import { complexRegionOf } from "../src/complex-region.ts";
import { plotBox } from "../src/plot-box.ts";
import { plotOptionsOf } from "../src/plot-lowering.ts";
import { optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const at = (...parts: unknown[]): unknown[] => ["Tuple", ...parts];
const sourceOf = (f: unknown) => complexContourSourceOf(f, (body) => complexFunction(body, "z"))!;
const square = sourceOf(["Power", "z", 2]);
const root = complexFunction(["Sqrt", "x"], "x")!;

test("ReImPlot's settings fix its parts, and its series are the real and the imaginary part", () => {
  const settings = plotSettingsOf(["ReImPlot", ["Sqrt", "x"], at("x", -4, 4)] as never)!;
  expect(settings).toMatchObject({ parts: "reim", var: "x", domain: "-4,4", legend: "true" });
  const [re, im] = complexPartSeries("reim", root, settings);
  expect([re!.label, im!.label]).toEqual(["Re", "Im"]);
  const near = (points: readonly { x: number; y: number }[], x: number): number =>
    points.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best.x - x) ? p : best)).y;
  // Real to the right of 0, imaginary to the left.
  expect(near(re!.points, 4)).toBeCloseTo(2);
  expect(near(im!.points, 4)).toBeCloseTo(0);
  expect(near(re!.points, -4)).toBeCloseTo(0);
  expect(near(im!.points, -4)).toBeCloseTo(2);
});

test("AbsArgPlot is the modulus, each point colored by the argument", () => {
  const settings = plotSettingsOf(["AbsArgPlot", ["Sqrt", "x"], at("x", -4, 4)] as never)!;
  const [abs] = complexPartSeries("absarg", root, settings);
  const left = abs!.points.find((p) => p.x < -1)!;
  const right = abs!.points.find((p) => p.x > 1)!;
  expect(left.y).toBeCloseTo(Math.sqrt(-left.x));
  // Arg 0 is red; arg π/2 a quarter turn round the wheel.
  expect(right.color).toBe(argColor([1, 0]));
  expect(left.color).toBe(argColor([0, 1]));
  expect(argColor([Number.NaN, 0])).toBeUndefined();
});

/** A parts plot of √x under a `PlotLegends` value: its settings, what was left unread, and the legend it draws. */
const legendOf = (head: "ReImPlot" | "AbsArgPlot", legends: unknown) => {
  const expr = [head, ["Sqrt", "x"], at("x", -4, 4), ["Rule", "PlotLegends", legends]];
  const settings = plotSettingsOf(expr as never)!;
  const series = complexPartSeries(head === "ReImPlot" ? "reim" : "absarg", root, settings);
  const drawn = optionsOfBox(plotBox(series, plotOptionsOf(settings)) as BoxNode).PlotLegends as
    | unknown[][]
    | undefined;
  return { settings, issues: optionIssuesOf(expr as never), names: drawn?.map(([name]) => name) };
};

test("a list of names in PlotLegends names a parts plot's curves, as it does a Plot's", () => {
  const two = legendOf("ReImPlot", ["List", { str: "real" }, { str: "imaginary" }]);
  expect(two.settings).toMatchObject({ legend: "true", "legend-names": '["real","imaginary"]' });
  expect(two.issues).toEqual([]);
  expect(two.names).toEqual(["real", "imaginary"]);
  // AbsArgPlot, with no legend unless asked, gets one from its names.
  expect(legendOf("AbsArgPlot", ["List", { str: "modulus" }]).names).toEqual(["modulus"]);
  expect(legendOf("ReImPlot", "Automatic").names).toEqual(["Re", "Im"]);
  // One curve alone has no name of its own to list, as in a Plot of one function.
  expect(legendOf("AbsArgPlot", "Automatic").names).toBeUndefined();
  expect(legendOf("ReImPlot", "None").names).toBeUndefined();
});

test("a parts plot's name list of another length, a placement and an unread value are a Plot's", () => {
  // A curve with no name has no entry; a name with no curve is dropped.
  expect(legendOf("ReImPlot", ["List", { str: "real" }]).names).toEqual(["real"]);
  expect(legendOf("AbsArgPlot", ["List", { str: "modulus" }, { str: "spare" }]).names).toEqual(["modulus"]);
  // A name that is not a string is written as its expression.
  expect(legendOf("ReImPlot", ["List", ["Sqrt", "x"], 2]).settings["legend-names"]).toBe(
    plotSettingsOf(["Plot", "x", at("x", 0, 1), ["Rule", "PlotLegends", ["List", ["Sqrt", "x"], 2]]] as never)![
      "legend-names"
    ],
  );
  const placed = legendOf("ReImPlot", ["Placed", ["List", { str: "real" }, { str: "imaginary" }], "Below"]);
  expect(placed.settings).toMatchObject({ "legend-at": "below", "legend-names": '["real","imaginary"]' });
  // A value that is no word or list is said, and ReImPlot keeps the legend it has by default.
  const unread = legendOf("ReImPlot", 5);
  expect(unread.issues.length).toBe(1);
  expect(unread.names).toEqual(["Re", "Im"]);
});

test("a zoomed parts plot samples its window", () => {
  const settings = plotSettingsOf(["ReImPlot", ["Sqrt", "x"], at("x", -4, 4)] as never)!;
  const [re] = complexPartSeries("reim", root, settings, { x: [1, 2] }, 200);
  expect(Math.min(...re!.points.map((p) => p.x))).toBeGreaterThanOrEqual(1 - 1e-9);
  expect(Math.max(...re!.points.map((p) => p.x))).toBeLessThanOrEqual(2 + 1e-9);
});

test("ComplexContourPlot draws both parts' levels over its rectangle, and a window keeps them", () => {
  const settings = plotSettingsOf([
    "ComplexContourPlot",
    ["Power", "z", 2],
    at("z", ["Complex", -2, -2], ["Complex", 2, 2]),
  ] as never)!;
  expect(settings).toMatchObject({ parts: "contours", var: "z", xrange: "-2,2", yrange: "-2,2" });
  const whole = complexContourBoxOf(square, settings)!;
  expect(optionsOfBox(whole.box as BoxNode).PlotRange).toEqual([
    [-2, 2],
    [-2, 2],
  ]);
  // z² has real part x² − y² and imaginary part 2xy: both families are there.
  expect(whole.levels.length).toBe(2);
  expect(whole.levels[0]!.length).toBeGreaterThan(2);
  expect(whole.levels[1]!.length).toBeGreaterThan(2);
  const marks = (whole.box as BoxNode)[1] as BoxNode[];
  expect(marks.length).toBe(whole.levels[0]!.length + whole.levels[1]!.length);
  // Two families are lines whatever the shading says.
  expect(JSON.stringify(whole.box)).not.toContain("RasterBox");
  const colors = new Set(marks.map((mark) => ((mark[2] as { EdgeForm: unknown[][] }).EdgeForm[0] as unknown[])[0]));
  expect(colors.size).toBe(2);
  // Nor is there a box of them under a color function.
  expect(whole.colored).toBeUndefined();
  const zoomed = complexContourBoxOf(square, { ...settings, xrange: "0,1", yrange: "0,1" }, whole.levels)!;
  expect(zoomed.levels).toBe(whole.levels);
  expect(((zoomed.box as BoxNode)[1] as BoxNode[]).length).toBeLessThan(marks.length);
});

test("ComplexContourPlot of a real function is a contour plot, its bands filled unless ContourShading says not", () => {
  const plot = (f: unknown, ...options: unknown[]) => {
    const settings = plotSettingsOf([
      "ComplexContourPlot",
      f,
      at("z", ["Complex", -2, -2], ["Complex", 2, 2]),
      ...options,
    ] as never)!;
    return { settings, ...complexContourBoxOf(sourceOf(f), settings)! };
  };
  const rasters = (box: unknown): number => JSON.stringify(box).split('"RasterBox"').length - 1;
  const lines = (box: unknown): number => JSON.stringify(box).split('"LineBox"').length - 1;
  // The real part of z² comes out of complex arithmetic real to rounding, as |z| does exactly.
  for (const f of [
    ["Abs", "z"],
    ["Real", ["Power", "z", 2]],
    ["Power", ["Real", "z"], 2],
  ]) {
    const filled = plot(f);
    expect(filled.levels.length).toBe(1);
    expect(filled.levels[0]!.length).toBeGreaterThan(2);
    expect(rasters(filled.box)).toBe(1);
    expect(lines(filled.box)).toBe(filled.levels[0]!.length);
    for (const word of ["False", "None"]) {
      const bare = plot(f, ["Rule", "ContourShading", word]);
      expect(bare.settings["contour-shading"]).toBe("false");
      expect(rasters(bare.box)).toBe(0);
      expect(lines(bare.box)).toBe(filled.levels[0]!.length);
    }
    // A window keeps the whole plot's levels, and stays a contour plot where the function is real.
    const zoomed = complexContourBoxOf(
      sourceOf(f),
      { ...filled.settings, xrange: "0,1", yrange: "0,1" },
      filled.levels,
    )!;
    expect(zoomed.levels).toBe(filled.levels);
    expect(rasters(zoomed.box)).toBe(1);
  }
  expect(plot(["Abs", "z"], ["Rule", "ContourShading", "True"]).settings["contour-shading"]).toBeUndefined();
});

const rectangle = at("z", ["Complex", -2, -2], ["Complex", 2, 2]);
const drawn = (f: unknown, ...options: unknown[]) => {
  const expr = ["ComplexContourPlot", f, rectangle, ...options];
  const settings = plotSettingsOf(expr as never)!;
  const source = sourceOf(f);
  return { settings, source, issues: optionIssuesOf(expr as never), plot: complexContourBoxOf(source, settings) };
};
const count = (box: unknown, word: string): number => JSON.stringify(box).split(`"${word}"`).length - 1;
const edgeColors = (box: unknown): Set<unknown> =>
  new Set(
    ((box as BoxNode)[1] as BoxNode[])
      .filter((mark) => JSON.stringify(mark).includes('"LineBox"'))
      .map((mark) => ((mark[2] as { EdgeForm: unknown[][] }).EdgeForm[0] as unknown[])[0]),
  );

test("ComplexContourPlot of a real function reads ContourPlot's own contour options", () => {
  const modulus = ["Abs", "z"];
  const plain = drawn(modulus).plot!;
  // `Contours`: those levels, or about that many.
  expect(drawn(modulus, ["Rule", "Contours", ["List", 0.5, 1, 1.5]]).plot!.levels).toEqual([[0.5, 1, 1.5]]);
  expect(drawn(modulus, ["Rule", "Contours", 20]).plot!.levels[0]!.length).toBeGreaterThan(plain.levels[0]!.length);
  // `ContourLines -> False` and `ContourStyle -> None` leave the bands alone.
  for (const off of [
    ["Rule", "ContourLines", "False"],
    ["Rule", "ContourStyle", "None"],
  ]) {
    const { plot, issues } = drawn(modulus, off);
    expect(issues).toEqual([]);
    expect(count(plot!.box, "RasterBox")).toBe(1);
    expect(count(plot!.box, "LineBox")).toBe(0);
  }
  // `ContourStyle`: one look for every level's line.
  const red = drawn(modulus, ["Rule", "ContourStyle", "Red"]);
  expect(red.issues).toEqual([]);
  expect(edgeColors(red.plot!.box).size).toBe(1);
  expect(edgeColors(red.plot!.box)).not.toEqual(edgeColors(plain.box));
  expect(drawn(modulus, ["Rule", "ContourStyle", { str: "wavy" }]).issues.length).toBe(1);
  // `PlotLegends`: a color bar for the bands.
  expect(optionsOfBox(plain.box as BoxNode).BarLegend).toBeUndefined();
  expect(
    optionsOfBox(drawn(modulus, ["Rule", "PlotLegends", "Automatic"]).plot!.box as BoxNode).BarLegend,
  ).toBeDefined();
  // `ColorFunction`: a gradient's name recolors the bands; a color head alone is applied to the value, and one that
  // takes no single value is said, not drawn.
  const named = drawn(modulus, ["Rule", "ColorFunction", { str: "Magma" }]);
  expect(named.issues).toEqual([]);
  expect(JSON.stringify(named.plot!.box)).not.toBe(JSON.stringify(plain.box));
  const hue = drawn(modulus, ["Rule", "ColorFunction", "Hue"]);
  expect(hue.issues).toEqual([]);
  expect(hue.settings).toEqual(drawn(modulus, ["Rule", "ColorFunction", ["Function", ["Hue", "f"], "f"]]).settings);
  expect(drawn(modulus, ["Rule", "ColorFunction", "RGBColor"]).issues.length).toBe(1);
});

test("ComplexContourPlot reads a Function of the value as ContourPlot does, by position alone", () => {
  const modulus = ["Abs", "z"];
  const gray = ["Rule", "ColorFunction", ["Function", ["GrayLevel", "c"], "c"]];
  const read = drawn(modulus, gray, ["Rule", "ColorFunctionScaling", "False"]);
  expect(read.issues).toEqual([]);
  expect(read.settings).toMatchObject({
    "color-function": "[c]",
    "color-function-kind": "gray",
    "color-function-vars": "c",
    "color-scaling": "false",
  });
  // The value is the function's one argument.
  expect(drawn(modulus, ["Rule", "ColorFunction", ["Function", ["Hue", "a"], "a", "b"]]).issues.length).toBe(1);
  expect(drawn(modulus, ["Rule", "ColorFunction", ["Function", ["Hue", "c", "c", "c", "c"], "c"]]).issues.length).toBe(
    1,
  );
});

test("a ColorFunction colors a real function's bands and lines, and leaves a complex one's families alone", () => {
  const grayOf = (t: number): string =>
    `#${Math.round(255 * t)
      .toString(16)
      .padStart(2, "0")
      .repeat(3)}`;
  const calls: (readonly [number, number])[] = [];
  const colorFunction = ([scaled]: readonly number[], [raw]: readonly number[]): string => {
    calls.push([scaled!, raw!]);
    return grayOf(scaled!);
  };
  // The lines over the bands are black: a band's gray is any other.
  const grays = (box: unknown): string[] =>
    (JSON.stringify(box).match(/#([0-9a-f]{2})\1\1/g) ?? []).filter((color) => color !== "#000000");
  const { settings, source, plot: plain } = drawn(["Abs", "z"]);
  expect(grays(plain!.box)).toEqual([]);
  const filled = complexContourBoxOf(source, settings, undefined, colorFunction)!;
  expect(filled.levels).toEqual(plain!.levels);
  // Every band is a gray of its place among the bands, each scaled value in 0..1 beside the value itself.
  expect(new Set(grays(filled.box)).size).toBeGreaterThan(filled.levels[0]!.length / 2);
  expect(calls.length).toBeGreaterThan(0);
  expect(calls.every(([scaled, raw]) => scaled >= 0 && scaled <= 1 && raw >= 0 && raw <= Math.hypot(2, 2) + 1e-9)).toBe(
    true,
  );
  // Unfilled, each line is the gray of its level over the plot's range.
  const lines = drawn(["Abs", "z"], ["Rule", "ContourShading", "False"]);
  const bare = complexContourBoxOf(lines.source, lines.settings, undefined, colorFunction)!;
  expect(edgeColors(bare.box).size).toBe(bare.levels[0]!.length);
  expect([...edgeColors(bare.box)].every((color) => /^#([0-9a-f]{2})\1\1$/.test(String(color)))).toBe(true);
  // A zoomed view keeps the levels and still colors by the function.
  const zoomed = complexContourBoxOf(
    source,
    { ...settings, xrange: "0,1", yrange: "0,1" },
    filled.levels,
    colorFunction,
  )!;
  expect(zoomed.levels).toBe(filled.levels);
  expect(grays(zoomed.box).length).toBeGreaterThan(0);
  // Two families keep a color each.
  const square = drawn(["Power", "z", 2]);
  expect(JSON.stringify(complexContourBoxOf(square.source, square.settings, undefined, colorFunction)!.box)).toBe(
    JSON.stringify(square.plot!.box),
  );
});

test("ComplexContourPlot of a complex function keeps its two families whatever the contour options say", () => {
  const f = ["Power", "z", 2];
  const plain = drawn(f).plot!;
  for (const option of [
    ["Rule", "ContourStyle", "Red"],
    ["Rule", "ContourLines", "False"],
    ["Rule", "ContourShading", "True"],
    ["Rule", "PlotLegends", "Automatic"],
  ])
    expect(drawn(f, option).plot!.box).toEqual(plain.box);
  // `Contours` gives each part's levels.
  expect(drawn(f, ["Rule", "Contours", ["List", -1, 0, 1]]).plot!.levels).toEqual([
    [-1, 0, 1],
    [-1, 0, 1],
  ]);
});

test("ComplexContourPlot of a complex function says each contour option its two families leave unread", () => {
  const f = ["Power", "z", 2];
  const unread = (...options: unknown[]) => drawn(f, ...options).plot!.unread!.map((issue) => issue.split(":")[0]);
  expect(unread()).toEqual([]);
  expect(drawn(f, ["Rule", "ContourLines", "False"]).plot!.unread).toEqual([
    "ContourLines: not read for a function of complex values, drawn by its real and imaginary parts' level curves",
  ]);
  for (const [name, value] of [
    ["ContourStyle", "Red"],
    ["ContourStyle", "None"],
    ["ContourLines", "False"],
    ["PlotLegends", "Automatic"],
    ["ColorFunction", { str: "viridis" }],
    ["ColorFunction", ["Function", ["GrayLevel", "v"], "v"]],
    ["ColorFunctionScaling", "False"],
    ["Gpu", "True"],
    ["Gpu", 64],
  ] as const)
    expect(unread(["Rule", name, value])).toEqual([name]);
  expect(unread(["Rule", "ContourStyle", "Red"], ["Rule", "Gpu", "True"])).toEqual(["ContourStyle", "Gpu"]);
  // What the families do anyway, or read, is not said: lines alone on the sampled grid, at the levels asked for.
  for (const option of [
    ["Rule", "ContourLines", "True"],
    ["Rule", "ContourShading", "False"],
    ["Rule", "PlotLegends", "False"],
    ["Rule", "ColorFunctionScaling", "True"],
    ["Rule", "Gpu", "False"],
    ["Rule", "Contours", 5],
    ["Rule", "PlotPoints", 20],
  ])
    expect(unread(option)).toEqual([]);
  // A zoomed view's families say the same.
  const { source, settings, plot } = drawn(f, ["Rule", "ContourStyle", "Red"]);
  expect(complexContourBoxOf(source, { ...settings, xrange: "0,1" }, plot!.levels)!.unread).toEqual(plot!.unread);
});

test("ComplexContourPlot of real values leaves no contour option unread", () => {
  const options = [
    ["Rule", "ContourStyle", "Red"],
    ["Rule", "Contours", 5],
    ["Rule", "PlotLegends", "Automatic"],
    ["Rule", "ColorFunction", { str: "viridis" }],
    ["Rule", "Gpu", "True"],
  ];
  expect(drawn(["Abs", "z"], ...options).plot!.unread).toBeUndefined();
});

test("ComplexContourPlot of a list or an equation says each contour option its lines leave unread", () => {
  const list = ["List", ["Abs", "z"], ["Real", "z"]];
  const equation = ["Equal", ["Abs", "z"], 1];
  const unread = (f: unknown, ...options: unknown[]) =>
    drawn(f, ...options).plot!.unread!.map((issue) => issue.split(":")[0]);
  expect(drawn(list, ["Rule", "PlotLegends", "Automatic"]).plot!.unread).toEqual([
    "PlotLegends: not read for a list of functions, drawn by the level curves of each",
  ]);
  expect(drawn(equation, ["Rule", "Contours", 5]).plot!.unread).toEqual([
    "Contours: not read for an equation, drawn by the curve where its sides agree",
  ]);
  for (const f of [list, equation, ["List", equation, ["Equal", ["Real", "z"], 0]]]) {
    expect(unread(f)).toEqual([]);
    for (const [name, value] of [
      ["PlotLegends", "Automatic"],
      ["ColorFunction", { str: "viridis" }],
      ["ColorFunction", ["Function", ["GrayLevel", "v"], "v"]],
      ["ColorFunctionScaling", "False"],
      ["Gpu", "True"],
      ["Gpu", 64],
    ] as const)
      expect(unread(f, ["Rule", name, value])).toEqual([name]);
    // Both read the lines' styles and whether they are drawn; neither is filled, and what they do anyway is not said.
    for (const option of [
      ["Rule", "ContourStyle", "Red"],
      ["Rule", "ContourStyle", "None"],
      ["Rule", "ContourLines", "False"],
      ["Rule", "ContourShading", "False"],
      ["Rule", "PlotLegends", "False"],
      ["Rule", "ColorFunctionScaling", "True"],
      ["Rule", "Gpu", "False"],
      ["Rule", "PlotPoints", 20],
    ])
      expect(unread(f, option)).toEqual([]);
  }
  // A list reads `Contours`, each function's levels; an equation has the one level.
  expect(unread(list, ["Rule", "Contours", 5])).toEqual([]);
  expect(unread(equation, ["Rule", "Contours", 5], ["Rule", "Gpu", "True"])).toEqual(["Contours", "Gpu"]);
  // The options a list reads change what it draws, and the ones it says do not.
  const plain = drawn(list).plot!;
  expect(drawn(list, ["Rule", "ContourStyle", "Red"]).plot!.box).not.toEqual(plain.box);
  expect(drawn(list, ["Rule", "PlotLegends", "Automatic"], ["Rule", "Gpu", "True"]).plot!.box).toEqual(plain.box);
  expect(drawn(list, ["Rule", "ColorFunction", { str: "magma" }]).plot!.box).toEqual(plain.box);
  const curve = drawn(equation).plot!;
  expect(drawn(equation, ["Rule", "ContourLines", "False"]).plot!.box).not.toEqual(curve.box);
  for (const option of [
    ["Rule", "Contours", 5],
    ["Rule", "PlotLegends", "Automatic"],
    ["Rule", "ColorFunction", { str: "magma" }],
  ])
    expect(drawn(equation, option).plot!.box).toEqual(curve.box);
  // A zoomed view says the same.
  const { source, settings, plot } = drawn(list, ["Rule", "Gpu", "True"]);
  expect(complexContourBoxOf(source, { ...settings, xrange: "0,1" }, plot!.levels)!.unread).toEqual(plot!.unread);
});

test("ComplexContourPlot of a list draws each real function's level curves, never filled", () => {
  const list = ["List", ["Abs", "z"], ["Real", "z"], ["Imaginary", "z"]];
  const { source, settings, plot } = drawn(list);
  expect(source.kind).toBe("each");
  expect(plot!.levels.length).toBe(3);
  expect(count(plot!.box, "RasterBox")).toBe(0);
  expect(count(plot!.box, "LineBox")).toBe(plot!.levels.flat().length);
  expect(edgeColors(plot!.box).size).toBe(3);
  // A legend has no bands to key, and shading none to fill.
  const asked = drawn(list, ["Rule", "PlotLegends", "Automatic"], ["Rule", "ContourShading", "True"]).plot!;
  expect(asked.box).toEqual(plot!.box);
  // `ContourStyle` is a look per function, and `None` hides one.
  const styled = drawn(list, ["Rule", "ContourStyle", ["List", "Red", "None", "Blue"]]).plot!;
  expect(edgeColors(styled.box).size).toBe(2);
  expect(count(styled.box, "LineBox")).toBe(plot!.levels[0]!.length + plot!.levels[2]!.length);
  // A window keeps the whole plot's levels.
  const zoomed = complexContourBoxOf(source, { ...settings, xrange: "0,1", yrange: "0,1" }, plot!.levels)!;
  expect(zoomed.levels).toBe(plot!.levels);
  expect(count(zoomed.box, "LineBox")).toBeLessThan(count(plot!.box, "LineBox"));
  // A function with complex values has no one family of levels: nothing is drawn.
  expect(drawn(["List", ["Abs", "z"], ["Power", "z", 2]]).plot).toBeUndefined();
  expect(complexContourSourceOf(["List"], (body) => complexFunction(body, "z"))).toBeUndefined();
});

test("ComplexContourPlot of an equation draws the curve where its real sides are equal", () => {
  const circle = drawn(["Equal", ["Abs", "z"], 1]);
  expect(circle.source.kind).toBe("curves");
  expect(circle.plot!.levels).toEqual([]);
  expect(count(circle.plot!.box, "RasterBox")).toBe(0);
  expect(count(circle.plot!.box, "LineBox")).toBe(1);
  // The unit circle: every point of the curve is at distance 1 from 0, to the grid's interpolation.
  const points = JSON.stringify(circle.plot!.box)
    .match(/\[(-?[\d.e-]+),(-?[\d.e-]+)\]/g)!
    .map((p) => JSON.parse(p) as number[]);
  const onCircle = points.filter(([x, y]) => Math.abs(Math.hypot(x!, y!) - 1) < 1e-2);
  expect(onCircle.length).toBeGreaterThan(50);
  // A list of equations is a curve each, in its own color.
  const pair = drawn(["List", ["Equal", ["Abs", "z"], 1], ["Equal", ["Real", "z"], ["Imaginary", "z"]]]);
  expect(count(pair.plot!.box, "LineBox")).toBe(2);
  expect(edgeColors(pair.plot!.box).size).toBe(2);
  // Complex sides are equal at points, not along a curve: nothing is drawn.
  expect(drawn(["Equal", ["Power", "z", 2], 1]).plot).toBeUndefined();
});

/** The unit disk, and where the value is under a half: margins as the lowering writes them, canonical. */
const disk = complexMargin(complexRegionOf(["Subtract", 1, ["Abs", "z"]], "z"), "z")!;
const small = complexMargin(complexRegionOf(["Subtract", 0.5, ["Abs", "f"]], "z"), "z")!;
/** The farthest from 0 a line of `box` goes. */
const reach = (box: unknown): number => {
  const points = [...JSON.stringify(box).matchAll(/"Points":(\[\[.*?\]\])/g)].flatMap(
    ([, list]) => JSON.parse(list!) as [number, number][],
  );
  return Math.max(...points.map(([x, y]) => Math.hypot(x, y)));
};

test("RegionFunction lowers to the margin of the point and the value, as a portrait's does", () => {
  const read = (region: unknown) => drawn(["Abs", "z"], ["Rule", "RegionFunction", region]);
  const inside = read(["Less", ["Abs", "z"], 1]);
  expect(inside.issues).toEqual([]);
  expect(inside.settings["region-function"]).toBeDefined();
  expect(inside.settings["declined"]).toBeUndefined();
  // A `Function`'s parameters are the point, then the value.
  const named = read(["Function", ["Less", ["Abs", "w"], 1], "p", "w"]);
  expect(named.settings["region-function-vars"]).toBe("p,w");
  // A predicate with no margin is said, and declines the plot.
  const none = read(["Element", "z", "Integers"]);
  expect(none.issues).toHaveLength(1);
  expect(none.issues[0]).toMatch(/^RegionFunction -> /);
  expect(none.settings["declined"]).toBe("RegionFunction");
  // So is a `Function` of more than the two.
  expect(read(["Function", ["Less", "a", 1], "a", "b", "c"]).settings["declined"]).toBe("RegionFunction");
});

test("a real function is drawn inside its RegionFunction alone, its levels fitted to the values there", () => {
  const { source, settings, plot: whole } = drawn(["Abs", "z"]);
  const masked = complexContourBoxOf(source, settings, undefined, undefined, disk)!;
  // |z| reaches 2√2 over the square and 1 over the disk.
  expect(Math.max(...whole!.levels[0]!)).toBeGreaterThan(1);
  expect(Math.max(...masked.levels[0]!)).toBeLessThan(1);
  expect(masked.shown!.flat().some(Number.isNaN)).toBe(true);
  expect(Math.max(...masked.shown!.flat().filter(Number.isFinite))).toBeLessThan(1);
  expect(count(masked.box, "RasterBox")).toBe(1);
  // A region of the value: |z| < 1/2 is the disk of that radius.
  const byValue = complexContourBoxOf(source, settings, undefined, undefined, small)!;
  expect(Math.max(...byValue.shown!.flat().filter(Number.isFinite))).toBeLessThan(0.5);
  // A window keeps the whole plot's levels, and the mask.
  const zoomed = complexContourBoxOf(
    source,
    { ...settings, xrange: "0,2", yrange: "0,2" },
    masked.levels,
    undefined,
    disk,
  )!;
  expect(zoomed.levels).toBe(masked.levels);
  expect(Math.max(...zoomed.shown!.flat().filter(Number.isFinite))).toBeLessThan(1);
});

test("a complex function's two families, a list's functions and an equation's curve stop at the RegionFunction", () => {
  const lines = (f: unknown, region?: typeof disk) => {
    const { source, settings } = drawn(f);
    return complexContourBoxOf(source, settings, undefined, undefined, region)!;
  };
  for (const f of [
    ["Power", "z", 2],
    ["List", ["Real", "z"], ["Imaginary", "z"]],
  ]) {
    expect(reach(lines(f).box)).toBeGreaterThan(2);
    const masked = lines(f, disk);
    expect(masked.levels.length).toBe(2);
    expect(count(masked.box, "LineBox")).toBeGreaterThan(2);
    expect(reach(masked.box)).toBeLessThanOrEqual(1);
  }
  // The circle of radius 3/2 lies outside the disk: nothing of it is drawn there, and all of it without the region.
  const circle = ["Equal", ["Abs", "z"], 1.5];
  expect(count(lines(circle).box, "LineBox")).toBeGreaterThan(0);
  expect(count(lines(circle, disk).box, "LineBox")).toBe(0);
});

test("whether a function is real is told by its values inside the RegionFunction", () => {
  // √(1 − |z|²) is real on the unit disk and imaginary outside it.
  const cap = ["Sqrt", ["Subtract", 1, ["Power", ["Abs", "z"], 2]]];
  const { source, settings, plot: whole } = drawn(cap);
  expect(whole!.levels.length).toBe(2);
  const masked = complexContourBoxOf(source, settings, undefined, undefined, disk)!;
  expect(masked.levels.length).toBe(1);
  expect(count(masked.box, "RasterBox")).toBe(1);
});
