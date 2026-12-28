// `ContourPlot3D` through the surface plan every host shares (`surfacePlanOf`, by `boxOfExample`): a level
// surface is a complex of vertices on the level with their normals and one role-tagged polygon of triangles,
// an equation is the level 0 of its sides' difference, and `Contours`, `ContourStyle` and `PlotPoints` are read.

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

// The record's examples: every vertex of every surface is where its function is at one level, to the grid's error.
const examples = readEntries(new URL("../../formats/reference", import.meta.url)).find(
  (entry) => entry.name === "ContourPlot3D",
)!.examples!;

/** The levels the record's examples name, by id; the rest draw the level 0. */
const LEVELS: Readonly<Record<string, readonly number[]>> = {
  "two-contours": [-1, 1],
  "contour-style-each": [0.25, 1],
  // A quarter, a half and three quarters of the way from 0 to 3 * 1.5².
  "contours-count": [1.6875, 3.375, 5.0625],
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
