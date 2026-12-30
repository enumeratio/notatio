// `ColorFunction` and `MeshFunctions` on the heads that do not sample through the surface plan (`ListPlot3D`, the space
// curve, `ComplexPlot3D`), held to the colors and lines the box says. They reach the compiled code through the same
// point function as a surface's; the reference rows hold the shapes.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { complexFaceColors, complexSurfaceOf } from "../src/complex-plot-3d.ts";
import { optionIssuesOf } from "../src/symbols.ts";
import { gradientOf } from "../src/plot-color.ts";

const ce = declaredEngine();

const boxOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return boxOfExample(ce, json as never);
};

/** The options of the first mark named `head` in a drawing's primitives. */
function markOptions(text: string, head: string): Record<string, unknown> {
  const find = (node: unknown): unknown[] | undefined => {
    if (!Array.isArray(node)) return undefined;
    if (node[0] === head) return node;
    for (const child of node) {
      const found = find(child);
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return optionsOfBox(find(boxOf(text))! as never);
}

const GRID = "[[0, 1, 2, 3], [1, 3, 4, 3], [2, 4, 6, 4]]";
const HELIX = "(Cos(t), Sin(t), t), (t, 0, 4*Pi)";

test("a list's ColorFunction is read at its nodes, scaled to 0..1 over the data", () => {
  // Columns 1..4, so a face's x is 1.5, 2.5, 3.5: hues 1/6, 1/2, 5/6.
  expect(markOptions(`ListPlot3D(${GRID}, ColorFunction -> Hue(x))`, "Polygon3DBox")["FaceColors"]).toEqual([
    "#ffff00",
    "#00ffff",
    "#ff00ff",
    "#ffff00",
    "#00ffff",
    "#ff00ff",
  ]);
});

test("ColorFunctionScaling -> False gives a list's function its own indices", () => {
  // A face's x is 1.5, 2.5, 3.5: hues 0, 1/2, 1.
  const colors = markOptions(
    `ListPlot3D(${GRID}, ColorFunction -> Hue((x - 1.5)/2), ColorFunctionScaling -> False)`,
    "Polygon3DBox",
  )["FaceColors"] as string[];
  expect(colors.slice(0, 3)).toEqual(["#ff0000", "#00ffff", "#ff0000"]);
});

test("scattered points give a list's functions their data coordinates, not indices", () => {
  const points =
    "[[10, 0, 1], [12, 0, 2], [14, 0, 1], [10, 1, 2], [12, 1, 4], [14, 1, 2], [10, 2, 1], [12, 2, 2], [14, 2, 1]]";
  // Hue(x/100) at x in 10..14 is an orange to yellow-green; at an index (0..2) it would be red.
  const colors = markOptions(
    `ListPlot3D(${points}, ColorFunction -> Hue(x/100), ColorFunctionScaling -> False)`,
    "Polygon3DBox",
  )["FaceColors"] as string[];
  expect(colors.length).toBeGreaterThan(0);
  for (const color of colors) expect(Number.parseInt(color.slice(3, 5), 16)).toBeGreaterThan(0x40);
});

test("a list's MeshFunctions draw level sets of the function, not lines through the data", () => {
  const { Indices, ...rest } = markOptions(`ListPlot3D(${GRID}, MeshFunctions -> [z], Mesh -> 3)`, "Line3DBox");
  expect(rest["Role"]).toBe("Mesh");
  expect(Indices).toBeDefined();
});

test("a space curve's ColorFunction colors each point from (x, y, z, u)", () => {
  const colors = markOptions(`ParametricPlot3D(${HELIX}, ColorFunction -> Hue(t/2))`, "Line3DBox")[
    "VertexColors"
  ] as string[];
  // u scaled over the domain: red at the start, cyan (a half turn) at the end.
  expect([colors[0], colors.at(-1)]).toEqual(["#ff0000", "#00ffff"]);
  expect(new Set(colors).size).toBeGreaterThan(10);
});

test("a Function binds a curve's arguments by position", () => {
  const byZ = markOptions(`ParametricPlot3D(${HELIX}, ColorFunction -> Function(Hue(c/2), a, b, c, d))`, "Line3DBox")[
    "VertexColors"
  ] as string[];
  const byU = markOptions(`ParametricPlot3D(${HELIX}, ColorFunction -> Hue(t/2))`, "Line3DBox")["VertexColors"];
  // z is t on this helix, so the two agree.
  expect(byZ).toEqual(byU);
});

test("a ComplexPlot3D's ColorFunction gets Wolfram's eight arguments, scaled over the figure", () => {
  // f(z) = 2z + 1 over the unit square: one face, at z = 1/2 + i/2, where f = 2 + i.
  const f = (x: number, y: number): [number, number] => [2 * x + 1, 2 * y];
  const values = [f(0, 0), f(1, 0), f(0, 1), f(1, 1)];
  const surface = complexSurfaceOf(values, [0, 1], [0, 1]);
  const seen: { scaled: readonly number[]; raw: readonly number[] }[] = [];
  const color = complexFaceColors(
    (scaled, raw) => {
      seen.push({ scaled, raw });
      return "#123456";
    },
    surface,
    gradientOf({}),
  )(0, 0);
  expect(color).toBe("#123456");
  const { raw, scaled } = seen[0]!;
  // Re z, Im z, |z|, Arg z, then the same of f(z).
  expect(raw).toEqual([0.5, 0.5, Math.SQRT1_2, Math.PI / 4, 2, 1, Math.sqrt(5), Math.atan2(1, 2)]);
  // x and y over the square, |z| from 0 to its far corner, the arguments over the turn, f's over its samples (Re f in 1..3).
  expect(scaled[0]).toBe(0.5);
  expect(scaled[2]).toBeCloseTo(0.5, 12);
  expect(scaled[3]).toBeCloseTo(0.625, 12);
  expect(scaled[4]).toBe(0.5);
});

test("a ComplexPlot3D colors by a function of its point", () => {
  const colors = markOptions("ComplexPlot3D(z^3 - 1, (z, -2 - 2*I, 2 + 2*I), ColorFunction -> Hue(r))", "Polygon3DBox")[
    "FaceColors"
  ] as string[];
  // Hue by |z|: the corners (|z| near 2.8) and the center (near 0) are different hues.
  expect(new Set(colors).size).toBeGreaterThan(10);
});

test("a DensityPlot's ColorFunction is a function of the value, scaled to 0..1 over the plot", () => {
  const rows = markOptions(
    "DensityPlot(x, (x, 0, 1), (y, 0, 1), PlotPoints -> 3, ColorFunction -> Hue(z/2))",
    "RasterBox",
  )["Colors"] as string[][];
  // Red at the least value, cyan (a half turn) at the greatest.
  expect([rows[0]![0], rows[0]!.at(-1)]).toEqual(["#ff0000", "#00ffff"]);
});

test("a Function of the value takes it as it is under ColorFunctionScaling -> False", () => {
  const rows = markOptions(
    "DensityPlot(x, (x, 0, 4), (y, 0, 1), PlotPoints -> 3, ColorFunction -> Function(GrayLevel(c/4), c), ColorFunctionScaling -> False)",
    "RasterBox",
  )["Colors"] as string[][];
  expect([rows[0]![0], rows[0]!.at(-1)]).toEqual(["#000000", "#ffffff"]);
});

test("a ContourPlot colors each contour by its level through ColorFunction", () => {
  const edges = new Set(
    JSON.stringify(
      boxOf(
        "ContourPlot(x, (x, 0, 1), (y, 0, 1), Contours -> 3, ContourShading -> False, ColorFunction -> Function(GrayLevel(c), c))",
      ),
    ).match(/"#[0-9a-f]{6}"/g),
  );
  // Each level is a gray of its place in the range: 1/5, 2/5, 3/5 and 4/5.
  expect([...edges].toSorted()).toEqual(['"#333333"', '"#666666"', '"#999999"', '"#cccccc"']);
});

test("a ComplexContourPlot of a real function colors each contour through ColorFunction as ContourPlot does", () => {
  const grays = (text: string): string[] =>
    [...new Set(JSON.stringify(boxOf(text)).match(/"#[0-9a-f]{6}"/g))].toSorted();
  const options = "Contours -> 3, ContourShading -> False, ColorFunction -> Function(GrayLevel(c), c)";
  // Re z over the unit square is `ContourPlot`'s x: the same levels, the same grays.
  expect(grays(`ComplexContourPlot(Re(z), (z, 0, 1 + I), ${options})`)).toEqual(
    grays(`ContourPlot(x, (x, 0, 1), (y, 0, 1), ${options})`),
  );
  expect(grays(`ComplexContourPlot(Re(z), (z, 0, 1 + I), ${options})`)).toEqual([
    '"#333333"',
    '"#666666"',
    '"#999999"',
    '"#cccccc"',
  ]);
  // Unscaled, the function reads the value itself: |z| to 2 across the square of side 4.
  const filled = grays(
    "ComplexContourPlot(Abs(z), (z, -2 - 2*I, 2 + 2*I), ContourLines -> False, ColorFunction -> Function(GrayLevel(c/4), c), ColorFunctionScaling -> False)",
  );
  expect(filled.length).toBeGreaterThan(3);
  expect(filled.every((color) => /^"#([0-9a-f]{2})\1\1"$/.test(color) && color < '"#c0c0c0"')).toBe(true);
  // The value has no name here: `z` is the point.
  expect(() => boxOf("ComplexContourPlot(Abs(z), (z, -2 - 2*I, 2 + 2*I), ColorFunction -> Hue(z))")).toThrow(
    /no value for z/,
  );
});

test("a color head alone is the head applied to the function's arguments", () => {
  const same = (bare: string, applied: string): void =>
    expect(JSON.stringify(boxOf(bare)), bare).toBe(JSON.stringify(boxOf(applied)));
  // The value alone, on the plots of a value.
  const density = "DensityPlot(x, (x, 0, 1), (y, 0, 1), PlotPoints -> 3, ColorFunction -> ";
  same(`${density}Hue)`, `${density}Function(Hue(c), c))`);
  const rows = markOptions(`${density}GrayLevel)`, "RasterBox")["Colors"] as string[][];
  expect([rows[0]![0], rows[0]!.at(-1)]).toEqual(["#000000", "#ffffff"]);
  const contour = "ContourPlot(x, (x, 0, 1), (y, 0, 1), Contours -> 3, ContourShading -> False, ColorFunction -> ";
  same(`${contour}GrayLevel)`, `${contour}Function(GrayLevel(c), c))`);
  const complex = "ComplexContourPlot(Re(z), (z, 0, 1 + I), Contours -> 3, ColorFunction -> ";
  same(`${complex}Hue)`, `${complex}Function(Hue(c), c))`);
  // The point, on a height field: hue, saturation and brightness, or red, green and blue.
  for (const head of [`ListPlot3D(${GRID}`, "Plot3D(x*y, (x, 0, 1), (y, 0, 1), PlotPoints -> 4"]) {
    same(`${head}, ColorFunction -> Hue)`, `${head}, ColorFunction -> Function(Hue(a, b, c), a, b, c))`);
    same(`${head}, ColorFunction -> RGBColor)`, `${head}, ColorFunction -> Function(RGBColor(a, b, c), a, b, c))`);
  }
  const region = "RegionPlot3D(x^2 + y^2 + z^2 < 1, (x, -1, 1), (y, -1, 1), (z, -1, 1), PlotPoints -> 6";
  same(`${region}, ColorFunction -> RGBColor)`, `${region}, ColorFunction -> Function(RGBColor(a, b, c), a, b, c))`);
});

test("a color head alone that does not take the function's arguments is said, not drawn", () => {
  const issues = (text: string): string[] => optionIssuesOf(parseExpression(text, { ce }).json as never);
  const unread = [
    "DensityPlot(x, (x, 0, 1), (y, 0, 1), ColorFunction -> RGBColor)",
    `ListPlot3D(${GRID}, ColorFunction -> GrayLevel)`,
    "Plot3D(x*y, (x, 0, 1), (y, 0, 1), ColorFunction -> GrayLevel)",
    "ContourPlot3D(x^2 + y^2 + z^2 == 1, (x, -1, 1), (y, -1, 1), (z, -1, 1), ColorFunction -> Hue)",
    "ParametricPlot3D((u, v, u*v), (u, 0, 1), (v, 0, 1), ColorFunction -> Hue)",
    "SphericalPlot3D(1, (θ, 0, Pi), (φ, 0, 2*Pi), ColorFunction -> Hue)",
    "ComplexPlot3D(z, (z, -1 - I, 1 + I), ColorFunction -> Hue)",
    "VectorPlot((y, -x), (x, -1, 1), (y, -1, 1), VectorColorFunction -> Hue)",
    "StreamPlot((y, -x), (x, -1, 1), (y, -1, 1), StreamColorFunction -> Hue)",
  ];
  for (const text of unread) expect(issues(text), text).toHaveLength(1);
  expect(issues(unread[0]!)[0]).toMatch(/RGBColor does not take the arguments this function gets/);
});

test("a ColorFunction over names the head does not have is said, not drawn", () => {
  expect(() => boxOf(`ListPlot3D(${GRID}, ColorFunction -> Hue(w))`)).toThrow(/no value for w/);
});

test("the options are read as options of the heads", () => {
  for (const head of ["ListPlot3D(" + GRID, "ParametricPlot3D(" + HELIX, "ComplexPlot3D(z, (z, -1 - I, 1 + I)"]) {
    const { json } = parseExpression(`${head}, ColorFunction -> Hue(1))`, { ce });
    expect(optionIssuesOf(json as never), head).toEqual([]);
  }
});
