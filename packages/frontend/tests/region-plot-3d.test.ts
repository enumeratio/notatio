// `RegionPlot3D` through the surface plan every host shares (`surfacePlanOf`, by `boxOfExample`): the region's
// surface is one complex of vertices with their normals and one role-tagged polygon of triangles, closed, with
// every vertex on the boundary (the predicate's margin is 0 there) or on a wall of the box. `ColorFunction` colors
// it and `PlotRange` cuts and frames its box.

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
    vertexColors: options["VertexColors"] as string[],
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

test("conditions that meet keep their edge: a cube's faces, edges and corners, and a cylinder's rim", () => {
  const call = `RegionPlot3D(Abs(x) <= 1 && Abs(y) <= 1 && Abs(z) <= 1, ${BOX})`;
  const settings = settingsOf(call);
  // Each `Abs` is two planes of its own.
  expect(settings["gaps"]).toBe("[1 - x, 1 - -x, 1 - y, 1 - -y, 1 - z, 1 - -z]");
  expect(settings["joined"]).toBe('["Min",["Min",["Min",0,1],["Min",2,3]],["Min",4,5]]');
  const cube = surfaceOf(boxOf(call));
  expect(closedEuler(cube)).toBe(2);
  expect(volume(cube)).toBeCloseTo(8, 9);
  for (const p of cube.vertices) expect(Math.abs(Math.max(...p.map(Math.abs)) - 1)).toBeLessThan(1e-12);
  for (const corner of [0, 1, 2, 3, 4, 5, 6, 7].map((c) => [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1]))
    expect(cube.vertices.some((p) => p.every((c, axis) => Math.abs(c - corner[axis]!) < 1e-12))).toBe(true);
  // A vertex is lit by its own face: every normal is along an axis.
  for (const n of cube.normals) expect(Math.max(...n.map(Math.abs))).toBeCloseTo(1, 12);

  // A chain's two gaps are two faces, and the same gap written twice is one.
  const can = `RegionPlot3D(x^2 + y^2 <= 1 && 0 <= z <= 1, ${BOX})`;
  expect(settingsOf(can)["gaps"]).toBe("[1 - (x ^ 2 + y ^ 2), z - 0, 1 - z]");
  const cylinder = surfaceOf(boxOf(can));
  expect(closedEuler(cylinder)).toBe(2);
  expect(volume(cylinder) / Math.PI).toBeGreaterThan(0.985);
  expect(volume(cylinder) / Math.PI).toBeLessThan(1.005);
  for (const p of cylinder.vertices) expect(p[2]! > -1e-12 && p[2]! < 1 + 1e-12).toBe(true);
  expect(settingsOf(`RegionPlot3D(z <= 1 && z < 1, ${BOX})`)["joined"]).toBeUndefined();
  expect(settingsOf(`RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX})`)["gaps"]).toBeUndefined();

  // A gap that is not finite at a node leaves the margin meshed as one function: closed, its edge cut off.
  const pole = surfaceOf(
    boxOf(
      "RegionPlot3D(1 / x^2 >= 4 && Abs(y) <= 0.5 && Abs(z) <= 0.5, (x, -1, 1), (y, -1, 1), (z, -1, 1), PlotPoints -> 21)",
    ),
  );
  expect(closedEuler(pole)).toBe(2);
  expect(volume(pole)).toBeGreaterThan(0.8);
  expect(volume(pole)).toBeLessThan(1);
});

test("a comparison that bends keeps its edges: Abs, Max and Min are sampled piece by piece", () => {
  // The cube again, as one comparison: the same six planes, so the same surface.
  const cube = surfaceOf(boxOf(`RegionPlot3D(Abs(x) <= 1 && Abs(y) <= 1 && Abs(z) <= 1, ${BOX})`));
  const byMax = `RegionPlot3D(Max(Abs(x), Abs(y), Abs(z)) <= 1, ${BOX})`;
  expect(settingsOf(byMax)["gaps"]).toBe("[1 - x, 1 - -x, 1 - y, 1 - -y, 1 - z, 1 - -z]");
  expect(surfaceOf(boxOf(byMax)).vertices).toEqual(cube.vertices);

  // A square prism on its corner, through the walls: flat faces and four edges, each exact.
  const prism = surfaceOf(boxOf(`RegionPlot3D(Abs(x) < 1 - Abs(y), ${BOX})`));
  expect(closedEuler(prism)).toBe(2);
  expect(volume(prism)).toBeCloseTo(2 * 2.6, 9);
  for (const p of prism.vertices)
    expect(Math.abs(p[2]!) === 1.3 || Math.abs(1 - Math.abs(p[0]!) - Math.abs(p[1]!)) < 1e-12).toBe(true);
  for (const [x, y] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const)
    for (const z of [-1.3, 1.3])
      expect(prism.vertices.some((p) => Math.hypot(p[0]! - x, p[1]! - y, p[2]! - z) < 1e-12)).toBe(true);
  for (const n of prism.normals)
    expect(Math.abs(n[2]!) === 1 || (n[2] === 0 && Math.abs(Math.abs(n[0]!) - Math.abs(n[1]!)) < 1e-12)).toBe(true);

  // An octahedron's edges are askew to the grid. Meshed as one function it has no vertex within 0.08 of an edge
  // and 0.96 of its volume; in pieces it has vertices on every edge, and what is still cut off is within a cell.
  const call = `RegionPlot3D(Abs(x) + Abs(y) + Abs(z) <= 1, ${BOX})`;
  expect(settingsOf(call)["joined"]).toBe('["Min",["Min",["Min",0,1],["Min",2,3]],["Min",["Min",4,5],["Min",6,7]]]');
  const octahedron = surfaceOf(boxOf(call));
  expect(closedEuler(octahedron)).toBe(2);
  const off = (p: readonly number[]): number => 1 - Math.abs(p[0]!) - Math.abs(p[1]!) - Math.abs(p[2]!);
  const cell = 2.6 / (CONTOUR_3D_POINTS - 1);
  for (const p of octahedron.vertices) {
    expect(off(p)).toBeGreaterThan(-1e-12);
    expect(off(p)).toBeLessThan(cell);
  }
  expect(octahedron.vertices.filter((p) => off(p) < 1e-12).length / octahedron.vertices.length).toBeGreaterThan(0.8);
  // An edge is where one coordinate is 0 and the others' sizes sum to 1: twelve of them, by the coordinate and signs.
  const edges = new Set<string>();
  for (const p of octahedron.vertices) {
    const flat = p.findIndex((c) => Math.abs(c) < 1e-12);
    if (flat !== -1 && off(p) < 1e-12 && p.every((c, axis) => axis === flat || Math.abs(c) > 0.2))
      edges.add([flat, ...p.map((c, axis) => (axis === flat ? 0 : Math.sign(c)))].join());
  }
  expect(edges.size).toBe(12);
  expect(volume(octahedron) / (4 / 3)).toBeGreaterThan(0.985);
  expect(volume(octahedron) / (4 / 3)).toBeLessThanOrEqual(1);

  // A bend that is not read, or too many pieces, is meshed as one function.
  expect(settingsOf(`RegionPlot3D(Sin(Abs(x)) < z, ${BOX})`)["gaps"]).toBeUndefined();
  expect(settingsOf(`RegionPlot3D(Abs(x) + Abs(y) + Abs(z) + Abs(x + y + z) < 1, ${BOX})`)["gaps"]).toBeUndefined();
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

test("ColorFunction colors by the point, of (x, y, z) scaled over the box, and wins over PlotStyle's color", () => {
  const call = (option: string): string => `RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}${option})`;
  const scaled = (v: number): number => (v + 1.3) / 2.6;
  expect(issuesOf(call(", ColorFunction -> Hue(z)"))).toEqual([]);
  const plain = surfaceOf(boxOf(call("")));
  const hued = surfaceOf(boxOf(call(", ColorFunction -> Hue(z)")));
  expect(hued.triangles).toEqual(plain.triangles);
  hued.vertices.forEach((p, k) => expect(hued.vertexColors[k]).toBe(colorOfHead("hue", [scaled(p[2]!)])));
  hued.triangles.forEach((t, k) => {
    const middle = t.reduce((sum, v) => sum + hued.vertices[v]![2]!, 0) / 3;
    expect(hued.colors[k]).toBe(colorOfHead("hue", [scaled(middle)]));
  });
  expect(surfaceOf(boxOf(call(", ColorFunction -> Function(Hue(c), a, b, c)"))).vertexColors).toEqual(
    hued.vertexColors,
  );
  const raw = surfaceOf(boxOf(call(", ColorFunction -> Hue(x), ColorFunctionScaling -> False")));
  raw.vertices.forEach((p, k) => expect(raw.vertexColors[k]).toBe(colorOfHead("hue", [p[0]!])));
  // A gradient's name alone colors by height, as a number placed on that gradient does.
  expect(surfaceOf(boxOf(call(', ColorFunction -> "Magma"'))).vertexColors).toEqual(
    surfaceOf(boxOf(call(', ColorFunction -> ColorData("Magma", z)'))).vertexColors,
  );
  const styled = surfaceOf(boxOf(call(", ColorFunction -> Hue(z), PlotStyle -> Opacity(0.4, Red)")));
  expect(styled.vertexColors).toEqual(hued.vertexColors);
  expect(styled.opacity).toBe(0.4);
  // A region has no fourth argument, and no value to cut by.
  expect(issuesOf(call(", ColorFunction -> Function(Hue(d), a, b, c, d)"))[0]).toMatch(/^ColorFunction ->/);
  expect(issuesOf(call(", RegionFunction -> z > 0"))[0]).toMatch(/^RegionFunction ->/);
  expect(new Set(sceneOfBox(boxOf(call(", ColorFunction -> Hue(z)")) as never)!.colors).size).toBeGreaterThan(20);
});

test("PlotRange's ends cut the box: the region is closed on the walls drawn; Automatic frames what it spans", () => {
  const call = (option: string): string => `RegionPlot3D(x^2 + y^2 + z^2 <= 1, ${BOX}${option})`;
  const upper = call(", PlotRange -> (Full, (-2, 2), (0, 1.3))");
  expect(issuesOf(upper)).toEqual([]);
  const box = boxOf(upper);
  expect(optionsOfBox(box as never)["PlotRange"]).toEqual([
    [-1.3, 1.3],
    [-2, 2],
    [0, 1.3],
  ]);
  const dome = surfaceOf(box);
  expect(closedEuler(dome)).toBe(2);
  expect(Math.min(...dome.vertices.map((p) => p[2]!))).toBe(0);
  // Half the ball, and its flat face on the wall z = 0, whose normals point down out of it.
  expect(volume(dome)).toBeGreaterThan(0.95 * (BALL / 2));
  expect(volume(dome)).toBeLessThan(BALL / 2);
  expect(dome.normals.filter((n) => n[2] === -1).length).toBeGreaterThan(50);

  const whole = surfaceOf(boxOf(call("")));
  for (const word of ["Automatic", "All"]) {
    const fitted = boxOf(call(`, PlotRange -> ${word}`));
    expect(surfaceOf(fitted).triangles).toEqual(whole.triangles);
    for (const [lo, hi] of optionsOfBox(fitted as never)["PlotRange"] as number[][]) {
      expect(lo).toBeCloseTo(-1, 1);
      expect(hi).toBeCloseTo(1, 1);
    }
  }
  expect(boxOf(call(", PlotRange -> Full"))).toEqual(boxOf(call("")));
  expect(issuesOf(call(", PlotRange -> (0, 1)"))[0]).toMatch(/^PlotRange ->/);
  expect(() => boxOf(call(", PlotRange -> ((2, 3), Full, Full)"))).toThrow(/leaves none/);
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
  cylinder: 2,
  "bitten-cube": 2,
  octahedron: 2,
  // The walls and the hole.
  "box-less-ball": 4,
  "plot-style": 2,
  "plot-points": 0,
  // The four octants where the product is positive: a solid in each.
  "color-function": 8,
  "plot-range": 2,
};

/** The examples whose region reaches the box. */
const WALLED: ReadonlySet<string> = new Set([
  "capped-ball",
  "frame",
  "slab",
  "box-less-ball",
  "color-function",
  "plot-range",
]);
/**
 * How far the margin may be from 0 at a vertex inside the box. A ball's margin is off its chord along a cell's edge
 * by a quarter of the edge squared: under 0.01 for these, whose edges are 0.18 at most. A vertex on a crease is
 * where the tangent planes of its conditions meet, which is off a ball by the square of its distance to where a
 * plane touches: that is within a cell, 0.15 at most here, so 0.03 covers a crease on a ball. The octahedron's edges
 * are askew to the grid, and where one reaches into a cell past none of its nodes its vertex is held to the cell
 * before: inside the solid by a cell's edge at most, 0.137 there, and 0.111 as its grid falls.
 */
const SMOOTH = 0.01;
const CREASED: Readonly<Record<string, number>> = { "half-space-cut": 0.03, "plot-style": 0.03, octahedron: 0.12 };

test("the record has a ball, a box less a ball, a union, a half-space cut, a slab and three with edges", () => {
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
    const box = boxOfExample(ce, example.expr as never);
    const surface = surfaceOf(box);
    expect(closedEuler(surface)).toBe(EULER[id]);
    expect(surface.triangles.length).toBeGreaterThan(50);
    expect(surface.vertices.flat().every(Number.isFinite)).toBe(true);
    expect(surface.normals.flat().every((c) => Number.isFinite(c))).toBe(true);
    const names = [settings["xvar"]!, settings["yvar"]!, settings["zvar"]!];
    // The walls are the drawn box's: the iterators', or where `PlotRange` cuts them.
    const walls = optionsOfBox(box as never)["PlotRange"] as number[][];
    const scope = loaded.scope();
    const margin = (p: readonly number[]): number => {
      names.forEach((name, axis) => (scope[name] = p[axis]!));
      return loaded.samplers[0]!(scope);
    };
    const tolerance = CREASED[id] ?? SMOOTH;
    let [onWalls, most] = [0, 0];
    for (const p of surface.vertices) {
      if (p.some((c, axis) => walls[axis]!.includes(c))) {
        onWalls++;
        // A cap is inside the region, to the error of its rim.
        expect(margin(p)).toBeGreaterThan(-tolerance);
      } else most = Math.max(most, Math.abs(margin(p)));
    }
    expect(most).toBeLessThan(tolerance);
    expect(onWalls > 0).toBe(WALLED.has(id));
  },
);
