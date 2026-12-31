import { type BoxNode, graphicsOf, optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { densityColor, densityPlotBox, densitySvg, normalize } from "../src/densityplot.ts";
import { hexToRgb } from "../src/palettes.ts";
import { compilePlot, engineRuntime } from "../src/plot-compile.ts";
import { fieldAxes, fieldScalePaintsOf } from "../src/plot-lowering.ts";
import { COLOR_KIND, CURVE_SPEC, functionOptionsOf, loadCompiled } from "../src/plot-sample.ts";
import { plotOfText } from "../src/symbols.ts";
import { imagesIn } from "./png.ts";

const count = (s: string, tag: string): number => s.split(`<${tag}`).length - 1;

/** z = x + y on an n x n unit grid. */
function rampGrid(n: number): { grid: number[][]; xs: number[]; ys: number[] } {
  const xs = Array.from({ length: n }, (_, i) => i);
  const ys = xs.slice();
  return { grid: ys.map((y) => xs.map((x) => x + y)), xs, ys };
}

// ---------------------------------------------------------------------------
// normalize
// ---------------------------------------------------------------------------

test("normalize maps the range onto [0, 1] and clamps outside it", () => {
  expect(normalize(5, 0, 10)).toBe(0.5);
  expect(normalize(-3, 0, 10)).toBe(0);
  expect(normalize(30, 0, 10)).toBe(1);
});

test("a degenerate range maps to the middle of the ramp", () => {
  expect(normalize(7, 7, 7)).toBe(0.5);
  expect(normalize(7, 10, 0)).toBe(0.5);
});

test("a non-finite value stays non-finite", () => {
  expect(Number.isNaN(normalize(Number.NaN, 0, 1))).toBe(true);
});

test("densityColor runs along the gradient, viridis by default", () => {
  expect(densityColor(0)).toBe("#440154");
  expect(densityColor(1)).toBe("#fde725");
  // Out-of-range values are clamped, not extrapolated.
  expect(densityColor(4)).toBe(densityColor(1));
});

// ---------------------------------------------------------------------------
// densityPlotBox / densitySvg
// ---------------------------------------------------------------------------

/** The `Colors` of a density box's raster, and its options. */
function rasterOf(box: BoxNode): { colors: string[][]; range: unknown } {
  const tagged = (box[1] as BoxNode[])[0] as BoxNode;
  const o = optionsOfBox(tagged[1] as BoxNode);
  return { colors: o.Colors as string[][], range: o.DataRange };
}

test("one cell per sample, in one raster on the default viewBox", () => {
  const { grid, xs, ys } = rampGrid(5);
  const s = densitySvg(grid, xs, ys, { frame: false });
  expect(s).toContain('viewBox="0 0 340 326"'); // a 292 px square plot area: 12 + 292 + 22 tall
  expect(count(s, "image")).toBe(1);
  const [image] = imagesIn(s);
  expect([image!.width, image!.height]).toEqual([5, 5]);
});

test("the raster is the plot area, and its rows run bottom to top", () => {
  const { grid, xs, ys } = rampGrid(2);
  const s = densitySvg(grid, xs, ys, { frame: false });
  // 340 - 38 - 10 = 292 wide, and as tall: the default aspect ratio is 1.
  expect(s).toContain('x="38" y="12" width="292" height="292"');
  // z = x + y: the least value is at the bottom left, the greatest at the top right.
  const [image] = imagesIn(s);
  expect(image!.pixels[1]![0]).toEqual([0x44, 0x01, 0x54, 255]);
  expect(image!.pixels[0]![1]).toEqual([0xfd, 0xe7, 0x25, 255]);
});

test("a non-finite sample leaves its cell clear", () => {
  const grid = [
    [0, 1],
    [Number.NaN, 3],
  ];
  const [image] = imagesIn(densitySvg(grid, [0, 1], [0, 1], { frame: false }));
  const clear = image!.pixels.flat().filter((p) => p[3] === 0);
  expect(clear).toHaveLength(1);
  expect(image!.pixels[0]![0]![3]).toBe(0);
});

test("Frame -> False leaves the frame out, and Axes -> True then draws the axes through the origin", () => {
  const chrome = (options: string) => {
    const { json } = parseExpression(`DensityPlot(x * y, (x, -1, 1), (y, -1, 1)${options})`, { ce });
    const { Axes, Frame } = optionsOfBox(graphicsOf(boxOfExample(ce, json as never) as BoxNode)!.box);
    return { Axes, Frame };
  };
  expect(chrome("")).toEqual({ Axes: false, Frame: true });
  expect(chrome(", Frame -> False")).toEqual({ Axes: false, Frame: false });
  expect(chrome(", Frame -> False, Axes -> True")).toEqual({ Axes: true, Frame: false });
  expect(chrome(", Axes -> True")).toEqual({ Axes: false, Frame: true });
});

test("the axis frame and its range labels appear by default", () => {
  const { grid, xs, ys } = rampGrid(4);
  const withAxes = densitySvg(grid, xs, ys);
  const without = densitySvg(grid, xs, ys, { frame: false });
  expect(count(withAxes, "text")).toBe(4);
  expect(count(without, "text")).toBe(0);
  expect(count(withAxes, "path")).toBe(1);
  expect(count(without, "path")).toBe(0);
});

test("legend adds a color bar with min/max labels", () => {
  const { grid, xs, ys } = rampGrid(3);
  const s = densitySvg(grid, xs, ys, { frame: false, legend: true });
  expect(count(s, "image")).toBe(2);
  const bar = imagesIn(s)[1]!;
  expect([bar.width, bar.height]).toEqual([1, 16]);
  expect(s).toContain(">4<");
  expect(s).toContain(">0<");
});

test("zRange pins the color scale instead of using the sampled extremes", () => {
  const { grid, xs, ys } = rampGrid(3);
  const auto = densitySvg(grid, xs, ys, { frame: false });
  const pinned = densitySvg(grid, xs, ys, { frame: false, zRange: [-10, 10] });
  expect(auto).not.toBe(pinned);
  // With the scale pinned wide, nothing reaches either end of the ramp.
  const colors = imagesIn(pinned)[0]!.pixels.flat();
  expect(colors).not.toContainEqual([0x44, 0x01, 0x54, 255]);
  expect(colors).not.toContainEqual([0xfd, 0xe7, 0x25, 255]);
});

test("an empty grid yields a bare frame", () => {
  expect(count(densitySvg([], [], []), "image")).toBe(0);
  expect(count(densitySvg([[Number.NaN]], [0], [0]), "image")).toBe(0);
});

test("descending axes still render bottom-up", () => {
  const grid = [
    [0, 0],
    [1, 1],
  ];
  const asc = densityPlotBox(grid, [0, 1], [0, 1], { frame: false });
  // The same field with its rows and `ys` both reversed is the same box.
  const desc = densityPlotBox([grid[1]!, grid[0]!], [0, 1], [1, 0], { frame: false });
  expect(rasterOf(desc as BoxNode)).toEqual(rasterOf(asc as BoxNode));
  const swapped = densityPlotBox([[1, 0]], [1, 0], [0], { frame: false });
  expect(rasterOf(swapped as BoxNode).colors[0]).toEqual(
    rasterOf(densityPlotBox([[0, 1]], [0, 1], [0], {}) as BoxNode).colors[0],
  );
});

test("a title renders centred above the frame", () => {
  const { grid, xs, ys } = rampGrid(3);
  expect(densitySvg(grid, xs, ys, { title: "sin x cos y" })).toContain(">sin x cos y<");
});

test("axis labels are escaped, not injected", () => {
  const { grid, xs, ys } = rampGrid(3);
  const s = densitySvg(grid, xs, ys, { yLabel: "<y>" });
  expect(s).toContain("&lt;y&gt;");
  expect(s).not.toContain("<y>");
});

test("a hostile title, label or gradient name cannot reach the markup", () => {
  const { grid, xs, ys } = rampGrid(3);
  const nasty = `"><script>alert('x')</script>&`;
  const s = densitySvg(grid, xs, ys, { title: nasty, xLabel: nasty, yLabel: nasty, gradient: nasty, legend: true });
  expect(s).not.toContain("<script");
  expect(s).not.toContain("alert('x')");
  expect(s).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;&amp;");
  // The only attribute values besides numbers are the image's bytes.
  for (const [, href] of s.matchAll(/href="([^"]*)"/g))
    expect(href).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/);
});

test("determinism: the same grid renders byte-identical SVG twice", () => {
  const { grid, xs, ys } = rampGrid(12);
  const opts = { legend: true, title: "z" };
  expect(densitySvg(grid, xs, ys, opts)).toBe(densitySvg(grid, xs, ys, opts));
});

// ---------------------------------------------------------------------------
// ColorFunction, from the plot as written
// ---------------------------------------------------------------------------

const ce = declaredEngine();
const WRITTEN = "DensityPlot(Sin(x)*Cos(y), (x, -Pi, Pi), (y, -Pi, Pi), PlotPoints -> 4";
const COLORED = {
  none: "",
  hue: ", ColorFunction -> Hue(z)",
  gray: ", ColorFunction -> Function(GrayLevel(c), c)",
  magma: ', ColorFunction -> "Magma"',
};
const written = (option: string): string => `${WRITTEN}${option})`;

/** The colors of the plot's `RasterBox`, as a page with a kernel draws it. */
const cellsOf = (text: string): string[][] => {
  const box = boxOfExample(ce, parseExpression(text, { ce }).json as never);
  const raster = ((graphicsOf(box)?.box ?? box) as BoxNode)[1] as unknown as [[string, BoxNode]];
  return optionsOfBox(raster[0][1]).Colors as string[][];
};

const byte = (v: number): string =>
  Math.round(v * 255)
    .toString(16)
    .padStart(2, "0");

test("a ColorFunction colors a density's cells: a hue, a gray level, a named gradient", () => {
  const cells = Object.fromEntries(Object.entries(COLORED).map(([name, option]) => [name, cellsOf(written(option))]));
  const all = Object.values(cells).map((rows) => rows.flat().join());
  expect(new Set(all).size).toBe(all.length);
  // The sample at (-Pi, -Pi) is 0, the middle of the range: half a turn of hue, and half gray.
  expect(cells["none"]![0]![0]).toBe(densityColor(0.5));
  expect(cells["hue"]![0]![0]).toBe("#00ffff");
  expect(cells["gray"]![0]![0]).toBe("#808080");
  expect(cells["magma"]![0]![0]).not.toBe(cells["none"]![0]![0]);
  // A gray level is the value's place in the range, cell by cell.
  const { xs, ys } = fieldAxes("DensityPlot", plotOfText(written(""))!.settings);
  const grid = ys.map((y) => xs.map((x) => Math.sin(x) * Math.cos(y)));
  const [min, max] = [Math.min(...grid.flat()), Math.max(...grid.flat())];
  expect(cells["gray"]).toEqual(grid.map((row) => row.map((v) => `#${byte(normalize(v, min, max)).repeat(3)}`)));
});

test("a shader's ramp gives each sample the color its ColorFunction gives the cell", () => {
  for (const option of Object.values(COLORED)) {
    const { settings } = plotOfText(written(option))!;
    const colors = functionOptionsOf(settings, COLOR_KIND);
    // A color function's parts are a list, each compiled on its own (`CURVE_SPEC`), as a page compiles them.
    const loaded = colors.sources.map((text) =>
      loadCompiled(compilePlot(ce, parseExpression(text, { ce }).json, CURVE_SPEC), engineRuntime(ce)),
    );
    const read = colors.read(loaded, [["z", 0]]);
    if ("unbound" in read) throw new Error(`no value for ${read.unbound.join(", ")}`);
    expect(read.colorFunction === undefined).toBe(colors.sources.length === 0);
    const { xs, ys } = fieldAxes("DensityPlot", settings);
    const grid = ys.map((y) => xs.map((x) => Math.sin(x) * Math.cos(y)));
    const { scale } = fieldScalePaintsOf("DensityPlot", settings, grid, read.colorFunction)!;
    const [zmin, zmax] = scale!.range!;
    const last = scale!.colors.length - 1;
    // The shader's pick: the nearest of the ramp's colors to the value's place in the range.
    const picked = grid.map((row) => row.map((v) => scale!.colors[Math.floor(normalize(v, zmin, zmax) * last + 0.5)]!));
    const cells = cellsOf(written(option));
    // The gradient's own colors are the ramp's, one each; a function is sampled along it, to within a channel's step.
    const apart = picked.flatMap((row, j) =>
      row.flatMap((color, i) => hexToRgb(color).map((c, k) => Math.abs(c - hexToRgb(cells[j]![i]!)[k]!) * 255)),
    );
    expect(Math.max(...apart)).toBeLessThanOrEqual(read.colorFunction === undefined ? 0 : 1 + 1e-9);
  }
});
