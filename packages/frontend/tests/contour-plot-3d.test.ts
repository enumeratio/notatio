// `ContourPlot3D` through the surface plan every host shares (`surfacePlanOf`, by `boxOfExample`): a level
// surface is a complex of vertices on the level with their normals and one role-tagged polygon of triangles,
// an equation is the level 0 of its sides' difference, and `Contours`, `ContourStyle`, `PlotPoints`, `ColorFunction`,
// `PlotRange` and `RegionFunction` are read.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample, shapeOf } from "../scripts/example-boxes.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { drawsOnGpu, sceneOfBox } from "../src/graphics-3d-scene.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { CONTOUR_3D_POINTS } from "../src/contour-plot-3d.ts";
import { compilePlot, engineRuntime } from "../src/plot-compile.ts";
import { CURVE_SPEC, loadCompiled } from "../src/plot-sample.ts";
import { colorOfHead } from "../src/point-function.ts";
import { graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";
import { readEntries } from "@notatio/entry/node";

const ce = declaredEngine();

const jsonOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return json;
};
const boxOf = (text: string) => boxOfExample(ce, jsonOf(text) as never);
const settingsOf = (text: string) => graphics3dSettingsOf(plainJson(jsonOf(text) as never) as never)!;
const issuesOf = (text: string) => optionIssuesOf(plainJson(jsonOf(text) as never) as never);

interface Surface {
  readonly vertices: number[][];
  readonly normals: number[][];
  readonly triangles: number[][];
  readonly colors: string[];
  readonly vertexColors: string[];
  readonly opacity: unknown;
}

/** The level surfaces of a figure: one `GraphicsComplex3DBox` each. */
const surfacesOf = (box: unknown): Surface[] =>
  ((box as unknown[])[1] as unknown[]).map((entry) => {
    const [head, vertices, primitives, options] = entry as [string, number[][], unknown[], Record<string, unknown>];
    expect(head).toBe("GraphicsComplex3DBox");
    const [tagHead, polygon, role] = primitives[0] as [string, unknown, string];
    expect([tagHead, role]).toEqual(["TagBox", "Surface"]);
    const drawn = optionsOfBox(polygon as never);
    return {
      vertices,
      normals: options["VertexNormals"] as number[][],
      triangles: drawn.Indices as number[][],
      colors: drawn.FaceColors as string[],
      vertexColors: options["VertexColors"] as string[],
      opacity: drawn.Opacity,
    };
  });

const BOX = "(x, -1.3, 1.3), (y, -1.3, 1.3), (z, -1.3, 1.3)";
const radius = (p: readonly number[]): number => Math.hypot(p[0]!, p[1]!, p[2]!);
/**
 * How far x² + y² + z² may be from its level at a vertex on the default grid over `BOX`: the function is off its chord
 * along an edge of length L by L²/4, and a vertex is on a cell's edge of length h, so h²/4.
 */
const OFF_LEVEL = (2.6 / (CONTOUR_3D_POINTS - 1)) ** 2 / 3;
/** The same as a distance from the sphere of radius `r`, where the function's slope is 2r. */
const offSphere = (r: number): number => OFF_LEVEL / (2 * r);

test("a function draws where it is 0: one surface polygon over a complex with normals", () => {
  const box = boxOf(`ContourPlot3D(x^2 + y^2 + z^2 - 1, ${BOX})`);
  const shape = shapeOf(box, { head: "", marks: {}, roles: {} });
  expect(shape.head).toBe("Graphics3DBox");
  expect(shape.marks).toEqual({ Polygon3DBox: 1 });
  expect(shape.roles).toEqual({ Surface: 1 });
  const [sphere] = surfacesOf(box);
  expect(sphere!.triangles.length).toBeGreaterThan(1000);
  expect(sphere!.triangles.length).toBeLessThan(2500);
  expect(sphere!.normals.length).toBe(sphere!.vertices.length);
  expect(sphere!.colors.length).toBe(sphere!.triangles.length);
  for (const p of sphere!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(offSphere(1));
  sphere!.vertices.forEach((p, k) => {
    const n = sphere!.normals[k]!;
    expect((n[0]! * p[0]! + n[1]! * p[1]! + n[2]! * p[2]!) / radius(p)).toBeGreaterThan(0.99);
  });
  const options = optionsOfBox(box as never);
  expect(options["PlotRange"]).toEqual([
    [-1.3, 1.3],
    [-1.3, 1.3],
    [-1.3, 1.3],
  ]);
  expect(options["BoxRatios"]).toEqual([1, 1, 1]);
  expect(graphics3dSvg(box as never)).toContain("<polygon");
});

test("the WebGL backend draws it from the boxes it has: every triangle, the vertices shared, a batch for each opacity", () => {
  const box = boxOf(
    `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1), ContourStyle -> (Red, Opacity(0.4, Blue)))`,
  );
  expect(drawsOnGpu(box as never)).toBe(true);
  const scene = sceneOfBox(box as never)!;
  const surfaces = surfacesOf(box);
  expect(scene.indices.length / 3).toBe(surfaces.reduce((sum, s) => sum + s.triangles.length, 0));
  expect(scene.positions.length / 3).toBe(surfaces.reduce((sum, s) => sum + s.vertices.length, 0));
  expect(scene.triangles.map((batch) => batch.opacity)).toEqual([1, 0.4]);
  expect([...scene.normals].every(Number.isFinite)).toBe(true);
});

test("an equation is the level 0 of its sides' difference", () => {
  const equation = `ContourPlot3D(x^2 + y^2 + z^2 == 1, ${BOX})`;
  expect(settingsOf(equation)).toMatchObject({
    xvar: "x",
    yvar: "y",
    zvar: "z",
    "x-domain": "-1.3,1.3",
    "z-domain": "-1.3,1.3",
  });
  const [byEquation] = surfacesOf(boxOf(equation));
  const [byFunction] = surfacesOf(boxOf(`ContourPlot3D(x^2 + y^2 + z^2 - 1, ${BOX})`));
  expect(byEquation!.triangles).toEqual(byFunction!.triangles);
  byEquation!.vertices.forEach((p, k) =>
    p.forEach((coordinate, axis) => expect(coordinate).toBeCloseTo(byFunction!.vertices[k]![axis]!, 12)),
  );
});

test("the variables are the iterators', whatever their names", () => {
  const [sphere] = surfacesOf(
    boxOf("ContourPlot3D(u^2 + v^2 + w^2 == 1, (u, -1.3, 1.3), (v, -1.3, 1.3), (w, -1.3, 1.3))"),
  );
  for (const p of sphere!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(offSphere(1));
});

test("Contours lists levels: a surface each, on its own level", () => {
  const box = boxOf(`ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1))`);
  const surfaces = surfacesOf(box);
  expect(surfaces.length).toBe(2);
  for (const p of surfaces[0]!.vertices) expect(Math.abs(radius(p) - 0.5)).toBeLessThan(offSphere(0.5));
  for (const p of surfaces[1]!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(offSphere(1));
  expect(surfaces[0]!.colors[0]).not.toBe(surfaces[1]!.colors[0]);
});

test("Contours counts levels, evenly spaced inside the function's values", () => {
  const surfaces = surfacesOf(boxOf(`ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> 3)`));
  expect(surfaces.length).toBe(3);
  // The samples run from 3 (h/2)², at the nodes nearest the origin (none is on it), to 3 * 1.3² at the corners:
  // the levels are a quarter, a half and three quarters of the way.
  const [least, most] = [3 * (1.3 / (CONTOUR_3D_POINTS - 1)) ** 2, 3 * 1.3 ** 2];
  surfaces.forEach((surface, k) => {
    const level = least + ((most - least) * (k + 1)) / 4;
    for (const p of surface.vertices) expect(Math.abs(radius(p) ** 2 - level)).toBeLessThan(OFF_LEVEL);
  });
});

test("a list is a surface each", () => {
  const surfaces = surfacesOf(boxOf(`ContourPlot3D([x^2 + y^2 + z^2 == 1, z == x/2], ${BOX})`));
  expect(surfaces.length).toBe(2);
  for (const p of surfaces[1]!.vertices) expect(p[2]! - p[0]! / 2).toBeCloseTo(0, 12);
});

test("ContourStyle colors each level and sets its opacity", () => {
  const styled = surfacesOf(
    boxOf(`ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1), ContourStyle -> (Red, Opacity(0.4, Blue)))`),
  );
  const plain = surfacesOf(boxOf(`ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1))`));
  expect(styled.map((s) => s.colors[0])).not.toEqual(plain.map((s) => s.colors[0]));
  expect(styled[0]!.colors[0]).not.toBe(styled[1]!.colors[0]);
  expect(styled.map((s) => s.opacity)).toEqual([undefined, 0.4]);
});

test("None in a ContourStyle list draws no surface for its level, on the box and in the WebGL scene", () => {
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1, 1.44)`;
  const plain = surfacesOf(boxOf(`${levels})`));
  const each = surfacesOf(boxOf(`${levels}, ContourStyle -> (Red, Green, Blue))`));
  expect(each.length).toBe(3);
  for (const list of ["(Red, None, Blue)", "[Red, None, Blue]"]) {
    const text = `${levels}, ContourStyle -> ${list})`;
    expect(issuesOf(text)).toEqual([]);
    const box = boxOf(text);
    // The levels 0.25 and 1.44 are drawn as they are with a style each; the level 1 is not.
    const surfaces = surfacesOf(box);
    expect(surfaces).toEqual([each[0], each[2]]);
    for (const p of surfaces[1]!.vertices) expect(Math.abs(radius(p) - 1.2)).toBeLessThan(offSphere(1.2));
    expect(shapeOf(box, { head: "", marks: {}, roles: {} }).roles).toEqual({ Surface: 2 });
    const scene = sceneOfBox(box as never)!;
    expect(scene.indices.length / 3).toBe(surfaces.reduce((sum, s) => sum + s.triangles.length, 0));
    expect(scene.positions.length / 3).toBe(surfaces.reduce((sum, s) => sum + s.vertices.length, 0));
  }
  // The styles are cycled over every level, and a level drawn keeps the color of its place among them.
  const middle = surfacesOf(boxOf(`${levels}, ContourStyle -> (None, Opacity(0.4)))`));
  expect(middle).toEqual([{ ...plain[1]!, opacity: 0.4 }]);
  // A list of functions: the second keeps its own color.
  const pair = `ContourPlot3D([x^2 + y^2 + z^2 == 1, z == x/2], ${BOX}`;
  expect(surfacesOf(boxOf(`${pair}, ContourStyle -> (None, Opacity(1)))`))).toEqual([
    { ...surfacesOf(boxOf(`${pair})`))[1]!, opacity: 1 },
  ]);
  // A level hidden is not asked of the function: one it does not reach is said only where it is drawn.
  const far = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 9)`;
  expect(surfacesOf(boxOf(`${far}, ContourStyle -> (Red, None))`))).toEqual([each[0]]);
  expect(() => boxOf(`${far}, ContourStyle -> (None, Red))`)).toThrow(/does not reach 9 /);
  // Every level hidden is an empty frame.
  const none = boxOf(`${levels}, ContourStyle -> (None, None))`);
  expect(shapeOf(none, { head: "", marks: {}, roles: {} })).toMatchObject({ head: "Graphics3DBox", marks: {} });
});

test("ContourStyle -> None draws no surface, as a list that hides every level does", () => {
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1)`;
  const text = `${levels}, ContourStyle -> None)`;
  expect(issuesOf(text)).toEqual([]);
  expect(surfacesOf(boxOf(text))).toEqual([]);
  expect(boxOf(text)).toEqual(boxOf(`${levels}, ContourStyle -> (None, None))`));
  // No level is asked of the function, so one it does not reach is not said.
  expect(surfacesOf(boxOf(`ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> [9], ContourStyle -> None)`))).toEqual(
    [],
  );
  expect(surfacesOf(boxOf(`${levels}, ContourStyle -> Automatic)`))).toEqual(surfacesOf(boxOf(`${levels})`)));
});

test("a ContourStyle with an entry that is no style is said and not read", () => {
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1, 1.44)`;
  for (const style of ["(Red, None, 3)", "[Red, None, 3]", "3"]) {
    const text = `${levels}, ContourStyle -> ${style})`;
    expect(settingsOf(text)["contour-style"]).toBeUndefined();
    expect(issuesOf(text).join(" ")).toContain("ContourStyle");
    expect(surfacesOf(boxOf(text))).toEqual(surfacesOf(boxOf(`${levels})`)));
  }
});

test("PlotPoints sets the grid: a count, or one for each variable", () => {
  const faces = (option: string): number =>
    surfacesOf(boxOf(`ContourPlot3D(x^2 + y^2 + z^2 == 1, ${BOX}${option})`))[0]!.triangles.length;
  expect(faces(", PlotPoints -> 10")).toBeLessThan(faces(""));
  expect(faces(`, PlotPoints -> ${CONTOUR_3D_POINTS}`)).toBe(faces(""));
  expect(faces(", PlotPoints -> (10, 10, 20)")).toBeGreaterThan(faces(", PlotPoints -> 10"));
});

test("Mesh -> None is read; MaxRecursion and another Mesh are said, and draw the same", () => {
  const call = (option: string): string => `ContourPlot3D(x^2 + y^2 + z^2 == 1, ${BOX}${option})`;
  expect(issuesOf(call(", Mesh -> None"))).toEqual([]);
  expect(issuesOf(call(", MaxRecursion -> 2")).some((issue) => issue.startsWith("MaxRecursion ->"))).toBe(true);
  expect(issuesOf(call(", Mesh -> 5")).some((issue) => issue.startsWith("Mesh ->"))).toBe(true);
  expect(issuesOf(call(", Exclusions -> None")).some((issue) => issue.startsWith("Exclusions ->"))).toBe(true);
  expect(boxOf(call(", MaxRecursion -> 2"))).toEqual(boxOf(call("")));
});

test("a level the function does not reach, and a free symbol, are said", () => {
  expect(() => boxOf(`ContourPlot3D(x^2 + y^2 + z^2 == -1, ${BOX})`)).toThrow(/does not reach/);
  expect(() => boxOf(`ContourPlot3D(x^2 + y^2 + z^2 == a, ${BOX})`)).toThrow(/no value for a/);
});

const SPHERE = `ContourPlot3D(x^2 + y^2 + z^2 == 1, ${BOX}`;
/** A coordinate's place in `BOX`, 0 to 1. */
const scaled = (v: number): number => (v + 1.3) / 2.6;
const middleOf = (surface: Surface, triangle: readonly number[]): number[] =>
  [0, 1, 2].map((axis) => triangle.reduce((sum, v) => sum + surface.vertices[v]![axis]!, 0) / 3);

test("ColorFunction colors each vertex by its point, scaled over the box, and each triangle at its middle", () => {
  const box = boxOf(`${SPHERE}, ColorFunction -> Hue(z))`);
  expect(issuesOf(`${SPHERE}, ColorFunction -> Hue(z))`)).toEqual([]);
  const [sphere] = surfacesOf(box);
  sphere!.vertices.forEach((p, k) => expect(sphere!.vertexColors[k]).toBe(colorOfHead("hue", [scaled(p[2]!)])));
  sphere!.triangles.forEach((t, k) =>
    expect(sphere!.colors[k]).toBe(colorOfHead("hue", [scaled(middleOf(sphere!, t)[2]!)])),
  );
  expect(new Set(sphere!.vertexColors).size).toBeGreaterThan(20);
  // The mesh is the plain call's: the option colors it and no more.
  const [plain] = surfacesOf(boxOf(`${SPHERE})`));
  expect(sphere!.triangles).toEqual(plain!.triangles);
  expect(new Set(plain!.vertexColors).size).toBe(1);
  // Both drawers show it: the painter fills each triangle with its own color, the scene holds one per vertex.
  const fills = (drawn: unknown): number => new Set(graphics3dSvg(drawn as never).match(/fill="[^"]+"/g)).size;
  expect(fills(box)).toBeGreaterThan(10 * fills(boxOf(`${SPHERE})`)));
  const scene = sceneOfBox(box as never)!;
  expect(new Set(scene.colors).size).toBeGreaterThan(20);
});

test("a Function's arguments are (x, y, z, f), and ColorFunctionScaling -> False gives them as they are", () => {
  const byPosition = surfacesOf(boxOf(`${SPHERE}, ColorFunction -> Function(Hue(c), a, b, c))`))[0]!;
  const byName = surfacesOf(boxOf(`${SPHERE}, ColorFunction -> Hue(z))`))[0]!;
  expect(byPosition.vertexColors).toEqual(byName.vertexColors);
  const raw = surfacesOf(boxOf(`${SPHERE}, ColorFunction -> Hue(z), ColorFunctionScaling -> False)`))[0]!;
  raw.vertices.forEach((p, k) => expect(raw.vertexColors[k]).toBe(colorOfHead("hue", [p[2]!])));
  // The fourth argument is the function's value: one color a level, the value's place among those sampled.
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1)`;
  const byValue = surfacesOf(boxOf(`${levels}, ColorFunction -> Function(Hue(f), x, y, z, f))`));
  const [least, most] = [3 * (1.3 / (CONTOUR_3D_POINTS - 1)) ** 2, 3 * 1.3 ** 2];
  byValue.forEach((surface, k) => {
    const at = ([0.25, 1][k]! - least) / (most - least);
    expect(new Set([...surface.vertexColors, ...surface.colors])).toEqual(new Set([colorOfHead("hue", [at])]));
  });
  const asWritten = surfacesOf(
    boxOf(`${levels}, ColorFunction -> Function(Hue(f), x, y, z, f), ColorFunctionScaling -> False)`),
  );
  expect(asWritten.map((surface) => surface.colors[0])).toEqual([colorOfHead("hue", [0.25]), colorOfHead("hue", [1])]);
  expect(issuesOf(`${SPHERE}, ColorFunction -> Function(Hue(e), a, b, c, d, e))`)[0]).toMatch(/^ColorFunction ->/);
});

test("a number is placed on the gradient, a gradient's name colors by level, and ContourStyle keeps its opacity", () => {
  const byHeight = surfacesOf(boxOf(`${SPHERE}, ColorFunction -> z)`))[0]!;
  const named = surfacesOf(boxOf(`${SPHERE}, ColorFunction -> ColorData("Magma", z))`))[0]!;
  expect(new Set(byHeight.vertexColors).size).toBeGreaterThan(20);
  expect(named.vertexColors).not.toEqual(byHeight.vertexColors);
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1)`;
  const gradient = surfacesOf(boxOf(`${levels}, ColorFunction -> "Magma")`));
  const byValue = surfacesOf(boxOf(`${levels}, ColorFunction -> Function(ColorData("Magma", f), x, y, z, f))`));
  expect(gradient.map((surface) => [...new Set(surface.colors)])).toEqual(
    byValue.map((surface) => [surface.colors[0]]),
  );
  expect(gradient[0]!.colors[0]).not.toBe(gradient[1]!.colors[0]);
  const styled = surfacesOf(boxOf(`${levels}, ColorFunction -> Hue(z), ContourStyle -> (Red, Opacity(0.4, Blue)))`));
  expect(styled.map((surface) => surface.opacity)).toEqual([undefined, 0.4]);
  expect(new Set(styled[1]!.vertexColors).size).toBeGreaterThan(20);
  expect(() => boxOf(`${SPHERE}, ColorFunction -> Hue(a))`)).toThrow(/no value for a/);
});

test("PlotRange's ends cut the box sampled and drawn; Automatic and All frame what the surface spans", () => {
  const upper = `${SPHERE}, PlotRange -> ((-1.3, 1.3), (-2, 2), (0, 1.3)))`;
  expect(issuesOf(upper)).toEqual([]);
  const box = boxOf(upper);
  // The box is the range, wider than the iterator's along y; the surface is sampled where both are.
  expect(optionsOfBox(box as never)["PlotRange"]).toEqual([
    [-1.3, 1.3],
    [-2, 2],
    [0, 1.3],
  ]);
  const [dome] = surfacesOf(box);
  expect(Math.min(...dome!.vertices.map((p) => p[2]!))).toBe(0);
  expect(Math.max(...dome!.vertices.map((p) => p[2]!))).toBeGreaterThan(0.99);
  for (const p of dome!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(offSphere(1));
  const whole = surfacesOf(boxOf(`${SPHERE})`))[0]!;
  expect(dome!.triangles.length).toBeGreaterThan(whole.triangles.length / 2);

  for (const word of ["Automatic", "All"]) {
    const fitted = boxOf(`${SPHERE}, PlotRange -> ${word})`);
    expect(issuesOf(`${SPHERE}, PlotRange -> ${word})`)).toEqual([]);
    expect(surfacesOf(fitted)[0]!.triangles).toEqual(whole.triangles);
    for (const [lo, hi] of optionsOfBox(fitted as never)["PlotRange"] as number[][]) {
      expect(lo).toBeCloseTo(-1, 1);
      expect(hi).toBeCloseTo(1, 1);
      expect(lo).toBeGreaterThan(-1.3);
    }
  }
  expect(boxOf(`${SPHERE}, PlotRange -> Full)`)).toEqual(boxOf(`${SPHERE})`));
  expect(boxOf(`${SPHERE}, PlotRange -> (Full, Full, (0, 1.3), Automatic))`)).toEqual(
    boxOf(`${SPHERE}, PlotRange -> (Full, Full, (0, 1.3)))`),
  );
  // A color scaled over the box follows the range.
  const colored = surfacesOf(boxOf(`${SPHERE}, PlotRange -> (Full, Full, (0, 1.3)), ColorFunction -> Hue(z))`))[0]!;
  colored.vertices.forEach((p, k) => expect(colored.vertexColors[k]).toBe(colorOfHead("hue", [p[2]! / 1.3])));
  expect(issuesOf(`${SPHERE}, PlotRange -> (0, 1))`)[0]).toMatch(/^PlotRange ->/);
  expect(issuesOf(`${SPHERE}, PlotRange -> (Full, Full, (1, 0)))`)[0]).toMatch(/^PlotRange ->/);
  expect(() => boxOf(`${SPHERE}, PlotRange -> (Full, Full, (2, 3)))`)).toThrow(/leaves none/);
});

test("RegionFunction trims the surface where its margin is zero, of (x, y, z, f)", () => {
  const wedge = `${SPHERE}, RegionFunction -> Function(a < 0 || b > 0, a, b, c))`;
  expect(issuesOf(wedge)).toEqual([]);
  const [trimmed] = surfacesOf(boxOf(wedge));
  const [whole] = surfacesOf(boxOf(`${SPHERE})`));
  expect(trimmed!.triangles.length).toBeGreaterThan(whole!.triangles.length * 0.7);
  expect(trimmed!.triangles.length).toBeLessThan(whole!.triangles.length * 0.85);
  expect(trimmed!.normals.length).toBe(trimmed!.vertices.length);
  // Every vertex is in the region, some on its edge (a cut triangle's new corners), and all still on the sphere:
  // a cut is along a triangle's edge, a chord no longer than a cell's diagonal.
  const margin = (p: readonly number[]): number => Math.max(-p[0]!, p[1]!);
  for (const p of trimmed!.vertices) expect(margin(p)).toBeGreaterThan(-1e-12);
  expect(trimmed!.vertices.filter((p) => Math.abs(margin(p)) < 1e-12).length).toBeGreaterThan(20);
  for (const p of trimmed!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(3 * offSphere(1));
  trimmed!.vertices.forEach((p, k) => {
    const n = trimmed!.normals[k]!;
    expect((n[0]! * p[0]! + n[1]! * p[1]! + n[2]! * p[2]!) / radius(p)).toBeGreaterThan(0.98);
  });
  // No cracks: an edge inside the trimmed surface is two triangles', and only the trim's own edges are one's.
  const edges = new Map<string, number>();
  for (const t of trimmed!.triangles)
    t.forEach((a, n) => {
      const key = [a, t[(n + 1) % 3]!].toSorted((x, y) => x - y).join(",");
      edges.set(key, (edges.get(key) ?? 0) + 1);
    });
  expect([...edges.values()].every((count) => count <= 2)).toBe(true);
  for (const [key, count] of edges) {
    if (count !== 1) continue;
    for (const v of key.split(",")) expect(Math.abs(margin(trimmed!.vertices[Number(v)]!))).toBeLessThan(1e-12);
  }

  const byName = surfacesOf(boxOf(`${SPHERE}, RegionFunction -> z < x/2)`))[0]!;
  for (const p of byName.vertices) expect(p[0]! / 2 - p[2]!).toBeGreaterThan(-1e-12);
  // The fourth argument is the level: a surface the predicate fails on is not drawn.
  const levels = `ContourPlot3D(x^2 + y^2 + z^2, ${BOX}, Contours -> (0.25, 1)`;
  const outer = surfacesOf(boxOf(`${levels}, RegionFunction -> Function(f > 0.5, x, y, z, f))`));
  expect(outer.length).toBe(1);
  for (const p of outer[0]!.vertices) expect(Math.abs(radius(p) - 1)).toBeLessThan(offSphere(1));
  expect(() => boxOf(`${SPHERE}, RegionFunction -> z > 2)`)).toThrow(/RegionFunction holds nowhere/);
  expect(issuesOf(`${SPHERE}, RegionFunction -> x^2)`)[0]).toMatch(/^RegionFunction ->/);
});

// The record's examples: every vertex of every surface is where its function is at one level, to the grid's error.
const examples = readEntries(new URL("../../formats/reference", import.meta.url)).find(
  (entry) => entry.name === "ContourPlot3D",
)!.examples!;

/** The levels the record's examples name, by id; the rest draw the level 0. */
const LEVELS: Readonly<Record<string, readonly number[]>> = {
  "two-contours": [-1, 1],
  "contour-style-each": [0.25, 1],
  // The level 1 between them is hidden.
  "contour-style-none": [0.25, 2],
  // A quarter, a half and three quarters of the way from 0 to 3 * 1.5².
  "contours-count": [1.6875, 3.375, 5.0625],
  // Fifths of the way from 0 to 3 * 1.5².
  "color-function-gradient": [1.35, 2.7, 4.05, 5.4],
  "region-function": [0.25, 1],
};

test("the record has the sphere, the torus, two contours and an implicit equation", () => {
  expect(examples.map((example) => example.id)).toEqual(
    expect.arrayContaining(["unit-sphere", "torus", "two-contours", "schwarz-p"]),
  );
});

test.each(examples.map((example) => [example.id, example] as const))(
  "%s: the mesh's vertices are on the level",
  (id, example) => {
    const settings = graphics3dSettingsOf(plainJson(example.expr as never) as never)!;
    const loaded = loadCompiled(
      compilePlot(ce, parseExpression(settings["value"]!, { ce }).json, CURVE_SPEC),
      engineRuntime(ce),
    );
    const surfaces = surfacesOf(boxOfExample(ce, example.expr as never));
    const levels = LEVELS[id] ?? [0];
    expect(surfaces.length).toBe(loaded.samplers.length * levels.length);
    const scope = loaded.scope();
    // The function is off its chord along a cell's edge by the square of the edge: 0.04 at most on the default grid
    // for these functions, which span several units over their boxes.
    const side = Number(settings["plot-points"] ?? CONTOUR_3D_POINTS);
    const tolerance = 0.05 * (CONTOUR_3D_POINTS / side) ** 2;
    for (const [k, surface] of surfaces.entries()) {
      const sampler = loaded.samplers[Math.floor(k / levels.length)]!;
      const level = levels[k % levels.length]!;
      const at = (p: readonly number[]): number => {
        [settings["xvar"]!, settings["yvar"]!, settings["zvar"]!].forEach((name, axis) => (scope[name] = p[axis]!));
        return sampler(scope);
      };
      expect(surface.triangles.length).toBeGreaterThan(50);
      expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
      expect(surface.normals.flat().every(Number.isFinite)).toBe(true);
      for (const p of surface.vertices) expect(Math.abs(at(p) - level)).toBeLessThan(tolerance);
    }
  },
);
