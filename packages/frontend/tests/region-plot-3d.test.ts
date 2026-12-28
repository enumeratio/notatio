// `RegionPlot3D` through the surface plan every host shares (`surfacePlanOf`, by `boxOfExample`): the region's
// surface is one complex of vertices with their normals and one role-tagged polygon of triangles, closed, with
// every vertex on the boundary (the predicate's margin is 0 there) or on a wall of the box.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample, shapeOf } from "../scripts/example-boxes.ts";
import { CONTOUR_3D_POINTS } from "../src/contour-plot-3d.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { gridAxis } from "../src/graphics-3d-lowering.ts";
import { drawsOnGpu, sceneOfBox } from "../src/graphics-3d-scene.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { compilePlot, engineRuntime } from "../src/plot-compile.ts";
import { spanOf } from "../src/plot-lowering.ts";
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

/** The one surface of a figure: a `GraphicsComplex3DBox` holding a `Surface` polygon. */
const surfaceOf = (box: unknown): Surface => {
  const entries = (box as unknown[])[1] as unknown[];
  expect(entries.length).toBe(1);
  const [head, vertices, primitives, options] = entries[0] as [string, number[][], unknown[], Record<string, unknown>];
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
};

/**
 * The Euler characteristic of a surface whose every edge is in two triangles, once each way, counting the vertices
 * at one position as one (a cap's rim repeats the boundary's); undefined for a surface that is not closed so.
 */
function closedEuler(surface: Surface): number | undefined {
  const known = new Map<string, number>();
  const at = surface.vertices.map((p) => {
    const key = p.join(",");
    if (!known.has(key)) known.set(key, known.size);
    return known.get(key)!;
  });
  const [directed, edges] = [new Map<string, number>(), new Set<string>()];
  for (const t of surface.triangles)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [at[t[k]!]!, at[t[(k + 1) % 3]!]!];
      directed.set(`${a}>${b}`, (directed.get(`${a}>${b}`) ?? 0) + 1);
      edges.add(`${Math.min(a, b)}-${Math.max(a, b)}`);
    }
  const paired = [...directed.entries()].every(([key, uses]) => {
    const [a, b] = key.split(">");
    return uses === 1 && directed.get(`${b}>${a}`) === 1;
  });
  return paired ? known.size - edges.size + surface.triangles.length : undefined;
}

/** The volume a closed surface wound outward holds. */
const volume = (surface: Surface): number =>
  surface.triangles.reduce((sum, [a, b, c]) => {
    const [p, q, r] = [surface.vertices[a!]!, surface.vertices[b!]!, surface.vertices[c!]!];
    return (
      sum +
      (p[0]! * (q[1]! * r[2]! - q[2]! * r[1]!) +
        p[1]! * (q[2]! * r[0]! - q[0]! * r[2]!) +
        p[2]! * (q[0]! * r[1]! - q[1]! * r[0]!)) /
        6
    );
  }, 0);

const BOX = "(x, -1.3, 1.3), (y, -1.3, 1.3), (z, -1.3, 1.3)";
const SMALL = "(x, -0.8, 0.8), (y, -0.8, 0.8), (z, -0.8, 0.8)";
const BALL = (4 / 3) * Math.PI;
const radius = (p: readonly number[]): number => Math.hypot(p[0]!, p[1]!, p[2]!);

test("a ball inside the box: one closed surface polygon over a complex, with normals out of the region", () => {
  const box = boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX})`);
  const shape = shapeOf(box, { head: "", marks: {}, roles: {} });
  expect(shape.head).toBe("Graphics3DBox");
  expect(shape.marks).toEqual({ Polygon3DBox: 1 });
  expect(shape.roles).toEqual({ Surface: 1 });
  const ball = surfaceOf(box);
  expect(closedEuler(ball)).toBe(2);
  expect(ball.triangles.length).toBeGreaterThan(1000);
  expect(ball.triangles.length).toBeLessThan(2500);
  expect(ball.normals.length).toBe(ball.vertices.length);
  expect(ball.colors.length).toBe(ball.triangles.length);
  // The margin 1 - r² is off its chord along a cell's edge of length h by h²/4 at most, which is h²/8 of radius.
  const h = 2.6 / (CONTOUR_3D_POINTS - 1);
  ball.vertices.forEach((p, k) => {
    expect(Math.abs(radius(p) - 1)).toBeLessThan((h * h) / 6);
    const n = ball.normals[k]!;
    expect((n[0]! * p[0]! + n[1]! * p[1]! + n[2]! * p[2]!) / radius(p)).toBeGreaterThan(0.99);
  });
  expect(volume(ball) / BALL).toBeGreaterThan(0.97);
  expect(volume(ball) / BALL).toBeLessThan(1);
  const options = optionsOfBox(box as never);
  expect(options["PlotRange"]).toEqual([
    [-1.3, 1.3],
    [-1.3, 1.3],
    [-1.3, 1.3],
  ]);
  expect(options["BoxRatios"]).toEqual([1, 1, 1]);
  expect(options["Description"]).toBe("3-D region plot");
  expect(graphics3dSvg(box as never)).toContain("<polygon");
});

test("a ball that passes the walls is capped on them: a closed surface with flat faces on the box", () => {
  const capped = surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${SMALL})`));
  expect(closedEuler(capped)).toBe(2);
  const wall = gridAxis(-0.8, 0.8, CONTOUR_3D_POINTS).at(-1)!;
  const onWall = (p: readonly number[]): boolean => p.some((c) => c === -0.8 || c === wall);
  const h = 1.6 / (CONTOUR_3D_POINTS - 1);
  for (const p of capped.vertices)
    if (!onWall(p)) expect(Math.abs(radius(p) - 1)).toBeLessThan((h * h) / 6);
    else expect(radius(p)).toBeLessThan(1 + (h * h) / 6);
  // A vertex on a wall whose normal is the wall's is a cap's: there are some on each of the six.
  for (let axis = 0; axis < 3; axis++)
    for (const [at, out] of [
      [-0.8, -1],
      [wall, 1],
    ] as const)
      expect(
        capped.vertices.filter((p, k) => p[axis] === at && capped.normals[k]![axis] === out).length,
      ).toBeGreaterThan(20);
  // The box less its eight corners outside the ball: more than the ball's inscribed cube, less than the box.
  expect(volume(capped)).toBeGreaterThan((2 / Math.sqrt(3)) ** 3);
  expect(volume(capped)).toBeLessThan(1.6 ** 3);
});

test("And, Or and Not join regions, and a chain is the least of its gaps", () => {
  const half = surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1 && z <= 0, ${BOX})`));
  expect(closedEuler(half)).toBe(2);
  expect(volume(half) / (BALL / 2)).toBeGreaterThan(0.93);
  expect(volume(half) / (BALL / 2)).toBeLessThan(1.02);
  expect(Math.max(...half.vertices.map((p) => p[2]!))).toBeLessThan(0.07);

  // Two balls apart: two closed surfaces, Euler characteristic 2 each.
  const pair = surfaceOf(
    boxOf(
      "RegionPlot3D(x^2 + y^2 + z^2 <= 0.25 || (x - 1.5)^2 + y^2 + z^2 <= 0.25, (x, -1, 2.5), (y, -1, 1), (z, -1, 1))",
    ),
  );
  expect(closedEuler(pair)).toBe(4);

  // The box less a ball inside it: the walls, and the hole.
  const less = surfaceOf(boxOf(`RegionPlot3D(!(x^2 + y^2 + z^2 <= 1), ${BOX})`));
  expect(closedEuler(less)).toBe(4);
  expect(volume(less)).toBeGreaterThan(2.6 ** 3 - BALL);
  expect(volume(less)).toBeLessThan(2.6 ** 3 - 0.97 * BALL);
  expect(surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 > 1, ${BOX})`)).triangles).toEqual(less.triangles);

  // A shell: two spheres, the inner one wound the other way.
  const shell = surfaceOf(boxOf(`RegionPlot3D(0.25 <= x^2 + y^2 + z^2 <= 1, ${BOX})`));
  expect(closedEuler(shell)).toBe(4);
  expect(settingsOf(`RegionPlot3D(0.25 <= x^2 + y^2 + z^2 <= 1, ${BOX})`)["value"]).toBe(
    "min(x ^ 2 + y ^ 2 + z ^ 2 - 0.25, 1 - (x ^ 2 + y ^ 2 + z ^ 2))",
  );
});

test("the variables are the iterators', whatever their names", () => {
  const ball = surfaceOf(boxOf("RegionPlot3D(u^2 + v^2 + w^2 <= 1, (u, -1.3, 1.3), (v, -1.3, 1.3), (w, -1.3, 1.3))"));
  expect(closedEuler(ball)).toBe(2);
});

test("an equation has no volume: it is false, an inequation true, and a region false for that is said", () => {
  expect(() => boxOf(`RegionPlot3D(x^2 + y^2 + z^2 == 1, ${BOX})`)).toThrow(/holds on no volume.*ContourPlot3D/);
  expect(() => boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1 && z == 0, ${BOX})`)).toThrow(/holds on no volume/);
  expect(() => boxOf(`RegionPlot3D(!(z != 0), ${BOX})`)).toThrow(/holds on no volume/);
  // The equation adds nothing to a union, and an inequation takes nothing from an intersection.
  const ball = surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX})`));
  expect(surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1 || z == 1.2, ${BOX})`))).toEqual(ball);
  expect(surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1 && z != 0, ${BOX})`))).toEqual(ball);
});

test("a predicate with no margin, a region that holds nowhere, and a free symbol are said", () => {
  expect(() => boxOf(`RegionPlot3D(Element(x, Integers), ${BOX})`)).toThrow(/no region is read from/);
  expect(() => boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= -1, ${BOX})`)).toThrow(/holds nowhere/);
  expect(() => boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= a, ${BOX})`)).toThrow(/no value for a/);
});

test("PlotStyle is the surface's color and opacity", () => {
  const call = (option: string): string => `RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}${option})`;
  const plain = surfaceOf(boxOf(call("")));
  const red = surfaceOf(boxOf(call(", PlotStyle -> Red")));
  const faint = surfaceOf(boxOf(call(", PlotStyle -> Opacity(0.4, Red)")));
  expect(new Set(red.colors).size).toBe(1);
  expect(red.colors[0]).not.toBe(plain.colors[0]);
  expect(faint.colors[0]).toBe(red.colors[0]);
  expect([plain.opacity, red.opacity, faint.opacity]).toEqual([undefined, undefined, 0.4]);
  expect(surfaceOf(boxOf(call(", PlotStyle -> Opacity(0.4)"))).colors[0]).toBe(plain.colors[0]);
});

test("PlotPoints sets the grid: a count, or one for each variable", () => {
  const faces = (option: string): number =>
    surfaceOf(boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}${option})`)).triangles.length;
  expect(faces(", PlotPoints -> 10")).toBeLessThan(faces(""));
  expect(faces(`, PlotPoints -> ${CONTOUR_3D_POINTS}`)).toBe(faces(""));
  expect(faces(", PlotPoints -> (10, 10, 20)")).toBeGreaterThan(faces(", PlotPoints -> 10"));
});

test("Mesh -> None is read; MaxRecursion, another Mesh and an option it does not name are said", () => {
  const call = (option: string): string => `RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}${option})`;
  expect(issuesOf(call(", Mesh -> None"))).toEqual([]);
  expect(issuesOf(call(", MaxRecursion -> 2")).some((issue) => issue.startsWith("MaxRecursion ->"))).toBe(true);
  expect(issuesOf(call(", Mesh -> 5")).some((issue) => issue.startsWith("Mesh ->"))).toBe(true);
  expect(issuesOf(call(", BoundaryStyle -> Red")).some((issue) => issue.startsWith("BoundaryStyle ->"))).toBe(true);
  expect(boxOf(call(", MaxRecursion -> 2"))).toEqual(boxOf(call("")));
});

test("the chrome is the box's: BoxRatios, ViewPoint, Boxed, Axes, AxesLabel and PlotLabel", () => {
  const options = optionsOfBox(
    boxOf(
      `RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}, BoxRatios -> (1, 2, 3), ViewPoint -> Top, Boxed -> False, Axes -> False, AxesLabel -> ("a", "b", "c"), PlotLabel -> "ball")`,
    ) as never,
  );
  expect(options).toMatchObject({
    BoxRatios: [1, 2, 3],
    Boxed: false,
    Axes: false,
    AxesLabel: ["a", "b", "c"],
    PlotLabel: "ball",
    Elevation: 90,
  });
});

test("the WebGL backend draws it from the boxes it has: every triangle, and a batch at the surface's opacity", () => {
  const box = boxOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${SMALL}, PlotStyle -> Opacity(0.4))`);
  expect(drawsOnGpu(box as never)).toBe(true);
  const scene = sceneOfBox(box as never)!;
  const surface = surfaceOf(box);
  expect(scene.indices.length / 3).toBe(surface.triangles.length);
  expect(scene.positions.length / 3).toBe(surface.vertices.length);
  expect(scene.triangles.map((batch) => batch.opacity)).toEqual([0.4]);
  expect([...scene.normals].every(Number.isFinite)).toBe(true);
});

// The record's examples: each is a closed surface whose every vertex is on the region's boundary or on a wall.
const examples = readEntries(new URL("../../formats/reference", import.meta.url)).find(
  (entry) => entry.name === "RegionPlot3D",
)!.examples!;

/** The Euler characteristic of each example's surface: 2 for each sphere, less 2 for each handle. */
const EULER: Readonly<Record<string, number>> = {
  ball: 2,
  "capped-ball": 2,
  "half-space-cut": 2,
  union: 2,
  // A cube's edges as one solid: a sphere with five handles.
  frame: -8,
  slab: 2,
  // The walls and the hole.
  "box-less-ball": 4,
  "plot-style": 2,
  "plot-points": 0,
};

/** The examples whose region reaches the box. */
const WALLED: ReadonlySet<string> = new Set(["capped-ball", "frame", "slab", "box-less-ball"]);
/**
 * How far the margin may be from 0 at a vertex inside the box. A ball's margin is off its chord along a cell's edge
 * by a quarter of the edge squared: under 0.01 for these, whose edges are 0.18 at most. Where two conditions meet
 * in a crease the least (or greatest) of their margins bends inside an edge, and the vertex is off by up to a
 * quarter of the edge times the slope: 0.13 / 4 * 2 for a ball's margin at its surface on the default grid.
 */
const SMOOTH = 0.01;
const CREASED: Readonly<Record<string, number>> = { "half-space-cut": 0.07, union: 0.07, "plot-style": 0.07 };

test("the record has a ball, a box less a ball, a union, a half-space cut and a slab", () => {
  expect(examples.map((example) => example.id).toSorted()).toEqual(Object.keys(EULER).toSorted());
});

test.each(examples.map((example) => [example.id, example] as const))(
  "%s: a closed surface, its vertices where the margin is 0 or on the box's walls",
  (id, example) => {
    const settings = graphics3dSettingsOf(plainJson(example.expr as never) as never)!;
    const loaded = loadCompiled(
      compilePlot(ce, parseExpression(settings["value"]!, { ce }).json, CURVE_SPEC),
      engineRuntime(ce),
    );
    const surface = surfaceOf(boxOfExample(ce, example.expr as never));
    expect(closedEuler(surface)).toBe(EULER[id]);
    expect(surface.triangles.length).toBeGreaterThan(50);
    expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
    expect(surface.normals.flat().every((c) => Number.isFinite(c))).toBe(true);
    const names = [settings["xvar"]!, settings["yvar"]!, settings["zvar"]!];
    const sides = (settings["plot-points"] ?? String(CONTOUR_3D_POINTS)).split(",").map(Number);
    const axes = (["x-domain", "y-domain", "z-domain"] as const).map((key, k) => {
      const [lo, hi] = spanOf(settings[key])!;
      return gridAxis(lo, hi, sides[k] ?? sides[0]!);
    });
    const scope = loaded.scope();
    const margin = (p: readonly number[]): number => {
      names.forEach((name, axis) => (scope[name] = p[axis]!));
      return loaded.samplers[0]!(scope);
    };
    const tolerance = CREASED[id] ?? SMOOTH;
    let [onWalls, most] = [0, 0];
    for (const p of surface.vertices) {
      if (p.some((c, axis) => c === axes[axis]![0] || c === axes[axis]!.at(-1))) {
        onWalls++;
        // A cap is inside the region, to the error of its rim.
        expect(margin(p)).toBeGreaterThan(-tolerance);
      } else most = Math.max(most, Math.abs(margin(p)));
    }
    expect(most).toBeLessThan(tolerance);
    expect(onWalls > 0).toBe(WALLED.has(id));
  },
);
