// A field shader's source and its uniforms: what the page's WebGL draws a region plot from.

import { ComputeEngine } from "@cortex-js/compute-engine";
import { emitComplexGLSL, MAX_SLOTS } from "@notatio/ce-patches/glsl-complex";
import { expect, test } from "vite-plus/test";
import type { BoxNode } from "@notatio/boxes";
import { contourPlotBox, LINE_OPACITY, LINE_WIDTH } from "../src/contour.ts";
import { complexRegionOf, PORTRAIT_VALUE, regionGLSL } from "../src/complex-region.ts";
import { resolveColor } from "../src/css-color.ts";
import { densityPlotBox, normalize } from "../src/densityplot.ts";
import {
  complexFieldUnit,
  fieldShader,
  fieldUniform,
  fitsFieldShader,
  MAX_FIELDS,
  MAX_LEVELS,
  MAX_PARAMS,
  paintsOnPage,
  rampBytes,
  rampColors,
} from "../src/field-shader.ts";
import { rgbToHex } from "../src/palettes.ts";
import { renderPlot } from "../src/plot-box.ts";
import { onPage } from "../src/plot-color.ts";
import { compilePlot } from "../src/plot-compile.ts";
import {
  fieldOptionsOf,
  fieldPaintsOf,
  fieldScalePaintsOf,
  fieldShaderKind,
  fieldValueKind,
} from "../src/plot-lowering.ts";

const unit = "float field0(float x, float y, float _a) { return _a - x * x - y * y; }\n";

test("regions are filled in order and their edges drawn over the fills", () => {
  const source = fieldShader(unit + unit.replace("field0", "field1"), {
    kind: "regions",
    count: 2,
    params: 1,
    mask: false,
  });
  expect(source.startsWith("#version 300 es")).toBe(true);
  expect(source).toContain("float m1 = field1(x, y, prm.k[0][0]);");
  const order = ["cover(m0)", "cover(m1)", "stroke(m0", "stroke(m1"].map((part) => source.indexOf(part));
  expect(order.every((at) => at > 0)).toBe(true);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
});

test("curves have no fill, and a mask bounds a fill and stops an edge", () => {
  const curves = fieldShader(unit, { kind: "curves", count: 1, params: 1, mask: false });
  expect(curves).not.toContain("cover(m0)");
  expect(curves).toContain("stroke(m0, prm.edge[0].a)");
  const masked = fieldShader(unit + unit.replace("field0", "field1"), {
    kind: "regions",
    count: 1,
    params: 1,
    mask: true,
  });
  expect(masked).toContain("float inside = field1(x, y, prm.k[0][0]);");
  expect(masked).toContain("cover(min(m0, inside))");
  expect(masked).toContain("stroke(m0, prm.edge[0].a) * step(0.0, inside)");
});

test("a parameter past the fourth reads the next slot", () => {
  const source = fieldShader(unit, { kind: "curves", count: 1, params: 6, mask: false });
  expect(source).toContain("prm.k[1][1])");
});

test("the uniform block holds the view, the size, the parameters and the paints", () => {
  const f = fieldUniform({ x: [-3, 3], y: [-2, 2] }, 600, 400, [1.5], {
    fills: [{ color: "#ff0000", opacity: 0.35 }],
    edges: ["#0000ff", null],
    width: 1.5,
  });
  expect(Array.from(f.slice(0, 6))).toEqual([-3, -2, 3, 2, 600, 400]);
  expect(f[8]).toBe(1.5);
  const fill = 8 + MAX_PARAMS;
  expect(Array.from(f.slice(fill, fill + 4))).toEqual([1, 0, 0, Math.fround(0.35)]);
  const edge = fill + MAX_FIELDS * 4;
  expect(Array.from(f.slice(edge, edge + 8))).toEqual([0, 0, 1, 1.5, 0, 0, 0, 0]);
});

test("a plot past the shader's slots takes the CPU route", () => {
  expect(fitsFieldShader(MAX_FIELDS, 0, false)).toBe(true);
  expect(fitsFieldShader(MAX_FIELDS, 0, true)).toBe(false);
  expect(fitsFieldShader(1, MAX_PARAMS + 1, false)).toBe(false);
  expect(fitsFieldShader(0, 0, false)).toBe(false);
});

test("a region plot's paints are its box's, and a plot only the box can paint has none", () => {
  const regions = { field: "regions" };
  const paints = fieldPaintsOf("RegionPlot", regions, 2)!;
  expect(paints.fills).toHaveLength(2);
  expect(paints.edges).toEqual(paints.fills!.map((fill) => fill.color));
  expect(fieldPaintsOf("RegionPlot", { ...regions, "boundary-style": '"None"' }, 1)!.edges).toEqual([null]);
  expect(fieldPaintsOf("RegionPlot", { ...regions, "color-mixing": "Screen" }, 2)).toBeUndefined();
  const curves = fieldPaintsOf("ContourPlot", { field: "curves" }, 3)!;
  expect(curves.fills).toBeUndefined();
  expect(curves.edges).toHaveLength(3);
  expect(fieldPaintsOf("ContourPlot", {}, 1)).toBeUndefined();
});

test("a RegionFunction that compiles is the unit's last field, over its own names by position", () => {
  const spec = { target: "glsl", vars: ["x", "y"], each: true, fields: true, params: ["_a"] } as const;
  const disk = ["Subtract", "_a", ["Add", ["Power", "x", 2], ["Power", "y", 2]]];
  const mask = { json: ["Subtract", "b", "s"], vars: ["s", "b"] } as const;
  const { unit } = compilePlot(new ComputeEngine(), disk, { ...spec, mask });
  expect(unit).toContain("float regionMargin(float s, float b, float _a)");
  expect(unit).toContain("float field1(float x, float y, float _a) { return regionMargin(x, y, _a); }");
  const source = fieldShader(unit!, { kind: "regions", count: 1, params: 1, mask: true });
  expect(source).toContain("float inside = field1(x, y, prm.k[0][0]);");
  expect(source).toContain("cover(min(m0, inside))");
});

test("a RegionFunction with no shader gives no unit, so the box draws the plot", () => {
  const spec = { target: "glsl", vars: ["x", "y"], each: true, fields: true } as const;
  const vars = ["x", "y"] as const;
  // No GLSL for the head, and a name no argument carries.
  for (const json of [
    ["Subtract", ["PrimeCount", "x"], "y"],
    ["Subtract", "x", "q"],
  ])
    expect(compilePlot(new ComputeEngine(), "x", { ...spec, mask: { json, vars } }).unit).toBeUndefined();
});

// ── Value plots: a density's colors and a filled contour's bands ─────────────────────────

const valueSpec = { target: "glsl", vars: ["x", "y"], fields: true } as const;
const saddle = ["Subtract", ["Power", "x", 2], ["Power", "y", 2]];
const filled = { "contour-shading": "true" };
/** A contour plot fills its bands unless `ContourShading` says not. */
const lines = { "contour-shading": "false" };

/** `x^2 - y^2` on a grid of `n` a side over [-2, 2]^2. */
const sampled = (n = 9): { grid: number[][]; axis: number[] } => {
  const axis = Array.from({ length: n }, (_, k) => -2 + (4 * k) / (n - 1));
  return { grid: axis.map((y) => axis.map((x) => x * x - y * y)), axis };
};

/** The colors of a box's `RasterBox`, row by row. */
const cellsOf = (box: unknown): string[][] =>
  (box as [string, [[string, [string, { Colors: string[][] }]]]])[1][0][1][1].Colors;

test("a density's shader reads the value's color from the ramp, and leaves no fill or edge", () => {
  const { unit } = compilePlot(new ComputeEngine(), saddle, valueSpec);
  expect(unit).toContain("float field0(float x, float y)");
  const source = fieldShader(unit!, { kind: "density", count: 1, params: 0, mask: false });
  expect(source).toContain("uniform highp sampler2D ramp;");
  expect(source).toContain("float v = field0(x, y);");
  expect(source).toContain("texelFetch(ramp, ivec2(int(floor(t * last + 0.5)), 0), 0)");
  expect(source).toContain("float shown = v == v && abs(v) < 3.0e38 ? 1.0 : 0.0;");
  expect(source).not.toContain("prm.fill[0]");
  expect(source).not.toContain("stroke(m0");
});

test("a filled contour's shader steps through the levels, and a mask clears the outside", () => {
  const mask = { json: ["Subtract", 1, "x"], vars: ["x", "y"] } as const;
  const { unit } = compilePlot(new ComputeEngine(), saddle, { ...valueSpec, mask });
  const source = fieldShader(unit!, { kind: "bands", count: 1, params: 0, mask: true });
  expect(source).toContain("float inside = field1(x, y);");
  expect(source).toContain("coverBy(v - prm.level[k >> 2][k & 3], w)");
  expect(source).toContain("? cover(inside) : 0.0;");
  // A region shader declares no sampler: it has no texture to read.
  expect(fieldShader(unit!, { kind: "regions", count: 1, params: 0, mask: true })).not.toContain("sampler2D");
});

test("a value plot whose function has no shader gives no unit, so the box draws the plot", () => {
  expect(compilePlot(new ComputeEngine(), ["PrimeCount", ["Add", "x", "y"]], valueSpec).unit).toBeUndefined();
});

test("a complex expression's real part is a unit over the analytic kernels, its literals the block's slots", () => {
  // |z^2 - 1|, as ComplexContourPlot draws a real function of the plane.
  const emitted = emitComplexGLSL(["Abs", ["Add", ["Power", "z", 2], -1]], "z")!;
  const unit = complexFieldUnit(emitted, "z");
  expect(unit).toContain("float field0(float fieldRe, float fieldIm) {");
  expect(unit).toContain("vec2 z = vec2(fieldRe, fieldIm);");
  expect(unit).toContain("float fieldValue = (cabs((cmul(z, z) + prm.p[0].xy))).x;");
  // The kernels the expression reaches come before it, and it reads the block, which stands before both.
  expect(unit.indexOf("vec2 cabs(")).toBeGreaterThanOrEqual(0);
  expect(unit.indexOf("vec2 cabs(")).toBeLessThan(unit.indexOf("float field0("));
  const source = fieldShader(unit, { kind: "bands", count: 1, params: 0, mask: false, lines: true });
  expect(source.indexOf("vec4 p[")).toBeLessThan(source.indexOf("vec2 cabs("));
  expect(source).toContain("float v = field0(x, y);");
  const paints = { edges: [], width: 1 };
  const f = fieldUniform({ x: [-2, 2], y: [-2, 2] }, 300, 300, [], paints, emitted.literals);
  expect(f[7]).toBe(1);
  expect(Array.from(f.slice(-4 * MAX_SLOTS, 4 - 4 * MAX_SLOTS))).toEqual([-1, 0, 0, 0]);
  // A real unit's frame leaves the slots empty.
  expect(Array.from(fieldUniform({ x: [-2, 2], y: [-2, 2] }, 300, 300, [], paints).slice(-4 * MAX_SLOTS))).toEqual(
    Array.from({ length: 4 * MAX_SLOTS }, () => 0),
  );
});

test("a complex unit's RegionFunction is its second field, the shader's mask, its literals after the expression's", () => {
  const emitted = emitComplexGLSL(["Abs", ["Add", ["Power", "z", 2], -1]], "z")!;
  // |z| < 2 and |f| < 3: a margin of the point and of the value.
  const region = complexRegionOf(["Min", ["Subtract", 2, ["Abs", "z"]], ["Subtract", 3, ["Abs", "f"]]], "z");
  const mask = regionGLSL(region, "z", emitted.literals.length)!;
  const unit = complexFieldUnit(emitted, "z", "plain", mask);
  expect(unit).toContain("float field0(float fieldRe, float fieldIm) {");
  expect(unit).toContain("float field1(float fieldRe, float fieldIm) {");
  // The value the region reads is the expression's, both its parts.
  expect(unit).toContain(`vec2 ${PORTRAIT_VALUE} = ${emitted.code};`);
  expect(unit).toContain("float fieldValue = min(regionGap0, regionGap1);");
  expect(mask.literals.length).toBe(2);
  expect(unit).toContain("prm.p[1].xy");
  expect(unit).toContain("prm.p[2].xy");
  const source = fieldShader(unit, { kind: "bands", count: 1, params: 0, mask: true, lines: true });
  expect(source).toContain("field1(x, y)");
  // A region of the point alone evaluates no value.
  const point = regionGLSL(complexRegionOf(["Subtract", 2, ["Abs", "z"]], "z"), "z", emitted.literals.length)!;
  expect(complexFieldUnit(emitted, "z", "plain", point)).not.toContain(PORTRAIT_VALUE);
  // With no region the unit is the one field.
  expect(complexFieldUnit(emitted, "z")).not.toContain("field1");
});

test("a head with no complex GLSL has no unit to write", () => {
  expect(emitComplexGLSL(["Abs", ["PrimeCount", "z"]], "z")).toBeUndefined();
});

test("which value plots a shader draws", () => {
  expect(fieldValueKind("DensityPlot", {})).toBe("density");
  expect(fieldValueKind("ContourPlot", filled)).toBe("bands");
  expect(fieldValueKind("ContourPlot", {})).toBe("bands");
  expect(fieldValueKind("ContourPlot", lines)).toBe("contours");
  expect(fieldValueKind("ContourPlot", { ...filled, field: "curves" })).toBeUndefined();
  expect(fieldValueKind("ListDensityPlot", {})).toBeUndefined();
  expect(fieldValueKind("ListContourPlot", {})).toBeUndefined();
});

test("Gpu -> False keeps every field plot on its box", () => {
  expect(fieldShaderKind("ContourPlot", {})).toBe("bands");
  expect(fieldShaderKind("ContourPlot", lines)).toBe("contours");
  expect(fieldShaderKind("ContourPlot", { ...lines, gpu: "true" })).toBe("contours");
  expect(fieldShaderKind("ContourPlot", { field: "curves" })).toBe("curves");
  expect(fieldShaderKind("RegionPlot", { field: "regions" })).toBe("regions");
  for (const settings of [{}, filled, lines, { field: "curves" }, { field: "regions" }] as Record<string, string>[])
    for (const head of ["ContourPlot", "DensityPlot", "RegionPlot"])
      expect(fieldShaderKind(head, { ...settings, gpu: "false" })).toBeUndefined();
});

test("a density's ramp gives each sample the color its box's cell has", () => {
  const { grid, axis } = sampled();
  for (const settings of [{}, { zrange: "-1,2" }, { gradient: "magma", reverse: "true" }] as Record<string, string>[]) {
    const { scale } = fieldScalePaintsOf("DensityPlot", settings, grid)!;
    const [zmin, zmax] = scale!.range!;
    // The shader's pick: the nearest of the ramp's colors to the value's place in the range.
    const picked = grid.map((row) =>
      row.map((v) => scale!.colors[Math.floor(normalize(v, zmin, zmax) * (scale!.colors.length - 1) + 0.5)]),
    );
    expect(picked).toEqual(cellsOf(densityPlotBox(grid, axis, axis, fieldOptionsOf("DensityPlot", settings))));
  }
});

test("a filled contour's bands are its box's, by the levels at or under a value", () => {
  // Cells of one value each, so a cell's mean is the value the shader reads there.
  const values = [-3.5, -2, -0.5, 0, 0.7, 1, 2.2, 3.9];
  const grid = [0, 1].map(() => values.flatMap((v) => [v, v]));
  const xs = grid[0]!.map((_, k) => k);
  for (const settings of [filled, { ...filled, contours: "[-2, 0, 1]" }, { ...filled, contours: "3" }]) {
    const { scale } = fieldScalePaintsOf("ContourPlot", settings, grid)!;
    expect(scale!.colors).toHaveLength(scale!.levels!.length + 1);
    const band = (v: number): string => scale!.colors[scale!.levels!.filter((level) => v >= level).length]!;
    const cells = cellsOf(contourPlotBox(grid, xs, [0, 1], fieldOptionsOf("ContourPlot", settings)))[0]!;
    expect(values.map(band)).toEqual(values.map((_, k) => cells[2 * k]));
  }
});

test("a ColorFunction of the scaled value shapes the ramp; one of the value itself is the box's alone", () => {
  const { grid } = sampled();
  const red = (scaled: readonly number[]): string => (scaled[0]! > 0.5 ? "#ff0000" : "#0000ff");
  const { scale } = fieldScalePaintsOf("DensityPlot", {}, grid, red)!;
  expect(scale!.colors.at(0)).toBe("#0000ff");
  expect(scale!.colors.at(-1)).toBe("#ff0000");
  expect(fieldScalePaintsOf("ContourPlot", filled, grid, red)!.scale!.colors.at(-1)).toBe("#ff0000");
  expect(fieldScalePaintsOf("DensityPlot", { "color-scaling": "false" }, grid, red)).toBeUndefined();
  // A color only CSS reads has no bytes for a texture.
  expect(fieldScalePaintsOf("DensityPlot", {}, grid, () => "tomato")).toBeUndefined();
});

test("a value plot only the box can color has no paints", () => {
  const { grid } = sampled();
  const flat = grid.map((row) => row.map(() => 2));
  expect(fieldScalePaintsOf("ListContourPlot", {}, grid)).toBeUndefined();
  expect(fieldScalePaintsOf("DensityPlot", {}, [[Number.NaN]])).toBeUndefined();
  // The box shades no band of a constant; a density of one is the gradient's middle.
  expect(fieldScalePaintsOf("ContourPlot", filled, flat)).toBeUndefined();
  expect(fieldScalePaintsOf("DensityPlot", {}, flat)!.scale!.range).toEqual([2, 2]);
  const many = JSON.stringify(Array.from({ length: MAX_LEVELS + 1 }, (_, k) => k / 100));
  expect(fieldScalePaintsOf("ContourPlot", { ...filled, contours: many }, grid)).toBeUndefined();
  // Single floats cannot place a color in a range this narrow about its values.
  const narrow = grid.map((row) => row.map((v) => 1e6 + v));
  expect(fieldScalePaintsOf("DensityPlot", {}, narrow)).toBeUndefined();
});

test("the uniform block ends with a value plot's range and levels, and the ramp is one opaque row", () => {
  const f = fieldUniform({ x: [0, 1], y: [0, 1] }, 10, 10, [], {
    edges: [],
    width: 0,
    scale: { colors: ["#ff0000", "#00ff80"], range: [-1, 3], levels: [0.5, 1.5] },
  });
  const at = 8 + MAX_PARAMS + 2 * MAX_FIELDS * 4;
  expect(Array.from(f.slice(at, at + 6))).toEqual([-1, 3, 2, 0, 0.5, 1.5]);
  // After the levels, a complex unit's literal slots.
  expect(f).toHaveLength(at + 4 + MAX_LEVELS + 4 * MAX_SLOTS);
  expect(Array.from(rampBytes(["#ff0000", "#00ff80"]))).toEqual([255, 0, 0, 255, 0, 255, 128, 255]);
});

// ── Contour lines: a line where the value crosses a level ────────────────────────────────

/** A contour plot's box's marks: a styled, tagged `LineBox` a level. */
type LineMark = [
  string,
  [string, [string, { Points: [number, number][] }], string],
  { EdgeForm: [[string, number, number, unknown]] },
];
const marksOf = (box: unknown): LineMark[] => (box as [string, LineMark[]])[1];

/** The lines of a contour plot's box, each with its color, width and opacity. */
const linesOf = (box: unknown): { color: string; width: number; opacity: number }[] =>
  marksOf(box).map(([, , { EdgeForm }]) => ({
    color: EdgeForm[0][0],
    width: EdgeForm[0][1],
    opacity: EdgeForm[0][2],
  }));

test("a contour plot's shader draws a line at each level, of one width in pixels, and no fill", () => {
  const { unit } = compilePlot(new ComputeEngine(), saddle, valueSpec);
  const source = fieldShader(unit!, { kind: "contours", count: 1, params: 0, mask: false });
  expect(source).toContain("float v = field0(x, y);");
  // The distance to a level's crossing, in pixels: the value's distance from the level over its gradient's length.
  expect(source).toContain("float slope = length(vec2(dFdx(v), dFdy(v)));");
  expect(source).toContain("abs(m) / g");
  expect(source).toContain("float on = strokeBy(v - prm.level[k >> 2][k & 3], slope, prm.scale.w);");
  expect(source).toContain("float lined = v == v && abs(v) < 3.0e38 ? 1.0 : 0.0;");
  expect(source).toContain("int first = 0;");
  expect(source).toContain("vec4 ink = texelFetch(ramp, ivec2(first + k, 0), 0);");
  expect(source).toContain("color = over(color, ink.rgb, ink.a * prm.shape.z * on * lined);");
  expect(source).not.toContain("vec3 paint");
  expect(source).not.toContain("coverBy(v -");
});

test("lines over a filled contour's bands come after them, their colors after the bands' in the ramp", () => {
  const { unit } = compilePlot(new ComputeEngine(), saddle, valueSpec);
  const source = fieldShader(unit!, { kind: "bands", count: 1, params: 0, mask: false, lines: true });
  const order = ["coverBy(v -", "color = vec4(paint * shown, shown);", "strokeBy(v -"].map((part) =>
    source.indexOf(part),
  );
  expect(order.every((at) => at > 0)).toBe(true);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  expect(source).toContain("int first = levels + 1;");
  // One declaration each of what the bands and the lines both read.
  expect(source.split("float w = fwidth(v);")).toHaveLength(2);
  expect(source.split("int levels = int(prm.scale.z);")).toHaveLength(2);
  // Bands alone draw no line.
  expect(fieldShader(unit!, { kind: "bands", count: 1, params: 0, mask: false })).not.toContain("strokeBy(v -");
});

test("a contour line stops at a RegionFunction's edge", () => {
  const mask = { json: ["Subtract", 1, "x"], vars: ["x", "y"] } as const;
  const { unit } = compilePlot(new ComputeEngine(), saddle, { ...valueSpec, mask });
  const source = fieldShader(unit!, { kind: "contours", count: 1, params: 0, mask: true });
  expect(source).toContain("float lined = v == v && abs(v) < 3.0e38 ? step(0.0, inside) : 0.0;");
});

/** The strokes of the lines a box's SVG draws in its plot area, in order. */
const svgStrokes = (box: unknown): string[] => {
  const area = /<g clip-path[^>]*>(.*?)<\/g>/s.exec(renderPlot(box as BoxNode).svg)?.[1] ?? "";
  return [...area.matchAll(/<path[^>]*\sstroke="([^"]+)"/g)].map((m) => m[1]!);
};

/** A page's colors read as `#rrggbb`, its foreground `fg`: what a host hands `paintsOnPage`. */
const hexOn =
  (fg: string) =>
  (colors: readonly string[]): string[] =>
    colors.map((css) => {
      const [r, g, b] = resolveColor(css, {
        variable: (name) => (name === "--notatio-fg" ? fg : undefined),
        current: fg,
      })!;
      return rgbToHex([r / 255, g / 255, b / 255]);
    });

test("the shader's lines are the box's: the same levels, each in its line's color, width and opacity", () => {
  const { grid, axis } = sampled(41);
  const red = (scaled: readonly number[]): string => (scaled[0]! > 0.5 ? "#ff0000" : "#0000ff");
  for (const [settings, colorFunction] of [
    [lines, undefined],
    [{ ...lines, contours: "[-3, -1, 0, 2]" }, undefined],
    [{ ...lines, contours: "5", gradient: "magma", reverse: "true" }, undefined],
    [lines, red],
    // A line's color is its level's own, so a `ColorFunction` of the value unscaled is the shader's too.
    [
      { ...lines, "color-scaling": "false" },
      (_: readonly number[], value: readonly number[]) => (value[0]! > 0 ? "#ff0000" : "#0000ff"),
    ],
  ] as const) {
    const paints = fieldScalePaintsOf("ContourPlot", settings, grid, colorFunction)!;
    const { levels, lines, colors } = paints.scale!;
    const options = { ...fieldOptionsOf("ContourPlot", settings), ...(colorFunction && { colorFunction }) };
    const drawn = linesOf(contourPlotBox(grid, axis, axis, options));
    // Every level crosses this saddle, so the box holds a line for each.
    expect(drawn).toHaveLength(levels!.length);
    // A level's own color is the gradient's, which the page draws mixed toward its foreground: on both routes.
    expect(lines!.colors).toEqual(drawn.map((line) => onPage(line.color)));
    expect(lines!.colors).toEqual(svgStrokes(contourPlotBox(grid, axis, axis, options)));
    expect(colors).toEqual([]);
    expect(rampColors(paints.scale!)).toEqual(lines!.colors);
    for (const line of drawn) expect([line.width, line.opacity]).toEqual([paints.width, lines!.opacity]);
    expect([paints.width, lines!.opacity]).toEqual([LINE_WIDTH, LINE_OPACITY]);
  }
});

test("a frame's line colors are the page's: a level's own mixed toward the foreground, a written one as it is", () => {
  const { grid } = sampled(41);
  const settings = { ...lines, contours: "[-3, -1, 0, 2]" };
  const paints = fieldScalePaintsOf("ContourPlot", settings, grid)!;
  const own = fieldOptionsOf("ContourPlot", settings);
  const raw = linesOf(contourPlotBox(grid, sampled(41).axis, sampled(41).axis, own)).map((line) => line.color);
  const [light, dark] = [paintsOnPage(paints, hexOn("#000000")), paintsOnPage(paints, hexOn("#ffffff"))];
  for (const [k, color] of raw.entries()) {
    const [onLight, onDark] = [light.scale!.lines!.colors[k]!, dark.scale!.lines!.colors[k]!];
    expect(onLight).toMatch(/^#[0-9a-f]{6}$/);
    expect(onDark).toMatch(/^#[0-9a-f]{6}$/);
    // Darker than the gradient's own on a light page, lighter on a dark one.
    const sum = (hex: string): number => [1, 3, 5].reduce((n, at) => n + Number.parseInt(hex.slice(at, at + 2), 16), 0);
    expect(sum(onLight)).toBeLessThan(sum(color));
    expect(sum(onDark)).toBeGreaterThan(sum(color));
  }
  // Only the colors change: the levels, the width and the opacity are the paints' own, and the ramp reads hex.
  expect(light).toEqual({
    ...paints,
    scale: { ...paints.scale, lines: { ...paints.scale!.lines, colors: light.scale!.lines!.colors } },
  });
  expect(rampBytes(rampColors(light.scale!))).toHaveLength(4 * raw.length);

  const written = fieldScalePaintsOf("ContourPlot", { ...settings, "contour-style": '"Red"' }, grid)!;
  expect(paintsOnPage(written, hexOn("#ffffff")).scale!.lines!.colors).toEqual(written.scale!.lines!.colors);
  // Paints without a scale's lines pass as they are.
  const bare = fieldScalePaintsOf("ContourPlot", { ...settings, ...filled, "contour-lines": "false" }, grid)!;
  expect(paintsOnPage(bare, hexOn("#ffffff"))).toBe(bare);
  // A line over bands is one dark color on any page; a hidden one has none, and is clear in the ramp.
  const hiding = { ...settings, ...filled, "contour-style": '["List", "None", "Black"]' };
  const banded = paintsOnPage(fieldScalePaintsOf("ContourPlot", hiding, grid)!, hexOn("#ffffff"));
  expect(banded.scale!.lines!.colors).toEqual([null, "#000000", null, "#000000"]);
  expect(Array.from(rampBytes(rampColors(banded.scale!)).slice(4 * 5))).toEqual([
    0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 255,
  ]);
});

test("a pixel is on a line where the box's line passes: the level's crossing between two samples", () => {
  // Along y = 0 the saddle is x^2: the shader's test at a point, with the change across a pixel of 'h'.
  const { grid, axis } = sampled(81);
  const { scale, width } = fieldScalePaintsOf("ContourPlot", { ...lines, contours: "[1, 2.25]" }, grid)!;
  const h = 4 / 800;
  const covered = (x: number, level: number): boolean => Math.abs(x * x - level) / (2 * Math.abs(x) * h) < width / 2;
  const box = contourPlotBox(grid, axis, axis, fieldOptionsOf("ContourPlot", { ...lines, contours: "[1, 2.25]" }));
  const marks = marksOf(box);
  expect(marks).toHaveLength(scale!.levels!.length);
  for (const [k, level] of scale!.levels!.entries()) {
    // Where the box's line meets the row y = 0, to within a cell.
    const row = marks[k]![1][1][1].Points.filter(([, y]) => Math.abs(y) < 0.03).map(([x]) => x);
    expect(row.length).toBeGreaterThan(0);
    for (const x of row) expect(Math.abs(Math.abs(x) - Math.sqrt(level))).toBeLessThan(0.01);
    expect(covered(Math.sqrt(level), level)).toBe(true);
    // A pixel and a half off the crossing is clear of a line of 1.3 px.
    expect(covered(Math.sqrt(level) + 1.5 * h, level)).toBe(false);
  }
});

test("a contour plot only the box can draw has no paints", () => {
  const { grid } = sampled();
  const flat = grid.map((row) => row.map(() => 2));
  // The box draws no line through a constant, and none where no level lies inside the extent.
  expect(fieldScalePaintsOf("ContourPlot", lines, flat)).toBeUndefined();
  expect(fieldScalePaintsOf("ContourPlot", { ...lines, contours: "[2]" }, flat)).toBeUndefined();
  const many = JSON.stringify(Array.from({ length: MAX_LEVELS + 1 }, (_, k) => k / 100));
  expect(fieldScalePaintsOf("ContourPlot", { ...lines, contours: many }, grid)).toBeUndefined();
  expect(fieldScalePaintsOf("ContourPlot", lines, grid, () => "tomato")).toBeUndefined();
  // Filled bands keep to a ramp, which a `ColorFunction` of the value unscaled reads past.
  const red = (): string => "#ff0000";
  expect(fieldScalePaintsOf("ContourPlot", { "color-scaling": "false" }, grid, red)).toBeUndefined();
  expect(fieldScalePaintsOf("ContourPlot", { ...lines, "color-scaling": "false" }, grid, red)).toBeDefined();
});

test("the uniform block carries the lines' width and opacity, and the ramp their colors after the bands'", () => {
  const scale = {
    colors: ["#000000", "#808080", "#ffffff"],
    levels: [0.5, 1.5],
    lines: { colors: ["#ff0000", "#0000ff"], opacity: 0.85 },
  };
  const f = fieldUniform({ x: [0, 1], y: [0, 1] }, 10, 10, [], { edges: [], width: 2.6, scale });
  // The last is 1.0, which a complex unit reads as `dfOne`.
  expect(Array.from(f.slice(4, 8))).toEqual([10, 10, Math.fround(0.85), 1]);
  const at = 8 + MAX_PARAMS + 2 * MAX_FIELDS * 4;
  expect(Array.from(f.slice(at, at + 6))).toEqual([0, 0, 2, Math.fround(2.6), 0.5, 1.5]);
  expect(rampColors(scale)).toEqual(["#000000", "#808080", "#ffffff", "#ff0000", "#0000ff"]);
  // Bands without lines ask for no line: a width of 0.
  const bare = fieldUniform({ x: [0, 1], y: [0, 1] }, 10, 10, [], {
    edges: [],
    width: 2.6,
    scale: { colors: scale.colors, levels: scale.levels },
  });
  expect(bare[at + 3]).toBe(0);
  expect(bare[6]).toBe(0);
});
