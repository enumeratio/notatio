// The parametric heads through the one surface plan (`surfacePlanOf`): a surface is one complex with its
// vertex normals and colors, a role-tagged polygon for the surface and a line per mesh line; the two
// heads that rewrite onto it draw what the direct parametric form draws; and the routes agree: the Node
// lowering (`boxOfExample`), the page's way (code compiled by an engine, sampled by `loadCompiled`) and the
// build's (the same through a kernel's `compile`, which is `compilePlot`).

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample, shapeOf } from "../scripts/example-boxes.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { compilePlot, engineRuntime } from "../src/plot-compile.ts";
import { CURVE_SPEC, loadCompiled, surfacePlanOf } from "../src/plot-sample.ts";
import { graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";
import { eulerCharacteristic } from "../src/mesh.ts";

const ce = declaredEngine();

const boxOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return boxOfExample(ce, json as never);
};

/** The complex of a figure's single `GraphicsComplex3DBox`: coordinates, primitives, options. */
const complexOf = (box: unknown) => {
  const drawing = (box as { [k: number]: unknown })[1] as unknown[];
  const complex = drawing[0] as [string, number[][], unknown[], Record<string, unknown>];
  expect(complex[0]).toBe("GraphicsComplex3DBox");
  return { coordinates: complex[1], primitives: complex[2], options: complex[3] };
};

/** The surface polygon's options: the first primitive, a `TagBox` of role `Surface` around a `Polygon3DBox`. */
const surfaceOf = (primitives: unknown[]): { Indices: number[][]; FaceColors: string[] } => {
  const tagged = primitives[0] as ["TagBox", unknown, string];
  expect(tagged[0]).toBe("TagBox");
  expect(tagged[2]).toBe("Surface");
  return optionsOfBox(tagged[1] as never) as never;
};

const SPHERE =
  "ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotPoints -> (17, 24))";
const TORUS = "ParametricPlot3D(((2 + Cos(v))*Cos(u), (2 + Cos(v))*Sin(u), Sin(v)), (u, 0, 2*Pi), (v, 0, 2*Pi))";

test("a surface is a complex with vertex normals and colors, one surface polygon and its mesh lines", () => {
  const box = boxOf(SPHERE);
  const shape = shapeOf(box, { head: "", marks: {}, roles: {} });
  expect(shape.head).toBe("Graphics3DBox");
  // Mesh -> Automatic is 15 lines each way.
  expect(shape.marks).toEqual({ Polygon3DBox: 1, Line3DBox: 30 });
  expect(shape.roles).toEqual({ Surface: 1, Mesh: 30 });
  const { coordinates, options } = complexOf(box);
  expect((options["VertexNormals"] as unknown[]).length).toBe(coordinates.length);
  expect((options["VertexColors"] as unknown[]).length).toBe(coordinates.length);
});

test("the welded sphere has Euler characteristic 2 and the torus 0 as the plan draws them", () => {
  for (const [text, chi] of [
    [SPHERE, 2],
    [TORUS, 0],
  ] as const) {
    const { coordinates, primitives } = complexOf(boxOf(text));
    const { Indices: faces } = surfaceOf(primitives);
    // Mesh-line vertices come after the mesh's: the mesh's are those a face names.
    const vertices = Math.max(...faces.flat()) + 1;
    expect(vertices).toBeLessThanOrEqual(coordinates.length);
    expect(eulerCharacteristic({ vertices: new Array(vertices).fill([0, 0, 0]), faces })).toBe(chi);
  }
});

test("the sphere's normals, as the box holds them, are unit and point outward", () => {
  const { coordinates, options } = complexOf(boxOf(SPHERE));
  const normals = options["VertexNormals"] as number[][];
  coordinates.forEach((p, k) => {
    const n = normals[k]!;
    expect(Math.hypot(n[0]!, n[1]!, n[2]!)).toBeCloseTo(1, 9);
    expect((n[0]! * p[0]! + n[1]! * p[1]! + n[2]! * p[2]!) / Math.hypot(p[0]!, p[1]!, p[2]!)).toBeGreaterThan(0.99);
  });
});

test("Mesh -> None draws no lines, a count draws that many each way, All every grid line", () => {
  const lines = (mesh: string): number => {
    const shape = shapeOf(boxOf(`${SPHERE.slice(0, -1)}, Mesh -> ${mesh})`), { head: "", marks: {}, roles: {} });
    return shape.marks!["Line3DBox"] ?? 0;
  };
  expect(lines("None")).toBe(0);
  expect(lines("4")).toBe(8);
  expect(lines("All")).toBe(17 + 24);
});

test("BoxRatios is true scale by default, so a sphere's sides are equal, and a triple is read", () => {
  const ratios = (text: string): number[] => {
    const drawing = (boxOf(text) as unknown as unknown[])[2] as Record<string, unknown>;
    return drawing["BoxRatios"] as number[];
  };
  const [a, b, c] = ratios(SPHERE);
  // The sphere's own extent, to what the grid reaches of it.
  expect(a).toBeCloseTo(2, 1);
  expect(b).toBeCloseTo(2, 1);
  expect(c).toBeCloseTo(2, 1);
  expect(ratios(`${SPHERE.slice(0, -1)}, BoxRatios -> (1, 1, 3))`)).toEqual([1, 1, 3]);
});

test("Gpu -> n alone is the grid side, as PlotPoints -> n alone is; with both PlotPoints is the grid", () => {
  const base = SPHERE.replace(", PlotPoints -> (17, 24))", ")");
  const withOption = (option: string): string => JSON.stringify(boxOf(`${base.slice(0, -1)}, ${option})`));
  expect(withOption("Gpu -> 20")).toBe(withOption("PlotPoints -> 20"));
  expect(withOption("Gpu -> 30, PlotPoints -> 10")).toBe(withOption("PlotPoints -> 10"));
  expect(withOption("Gpu -> 20")).not.toBe(withOption("PlotPoints -> 10"));
});

test("a surface with a hole draws a hole: the faces around a non-finite node go and nothing else", () => {
  // The square root has no real value for t < 0: the left half of the sheet is a hole.
  const whole = complexOf(boxOf("ParametricPlot3D((u, v, 0), (u, 0, 1), (v, 0, 1), PlotPoints -> 11)"));
  const half = complexOf(boxOf("ParametricPlot3D((u, v, Sqrt(u - 0.5)), (u, 0, 1), (v, 0, 1), PlotPoints -> 11)"));
  const count = (c: ReturnType<typeof complexOf>): number => surfaceOf(c.primitives).Indices.length;
  expect(count(whole)).toBe(100);
  expect(count(half)).toBe(50);
});

test("a space curve is one line", () => {
  const shape = shapeOf(boxOf("ParametricPlot3D((Cos(t), Sin(t), t/4), (t, 0, 6*Pi))"), {
    head: "",
    marks: {},
    roles: {},
  });
  expect(shape.marks).toEqual({ Line3DBox: 1 });
});

test("a surface is one color by default; ColorFunction names a gradient or is a function of an argument; PlotStyle sets the color", () => {
  const faceColors = (text: string): string[] => {
    return surfaceOf(complexOf(boxOf(text)).primitives).FaceColors;
  };
  const withOption = (option: string): string => `${SPHERE.slice(0, -1)}, ${option})`;
  const plain = faceColors(SPHERE);
  expect(new Set(plain).size).toBe(1);
  expect(new Set(faceColors(withOption("PlotStyle -> Red"))).size).toBe(1);
  expect(faceColors(withOption("PlotStyle -> Red"))).not.toEqual(plain);
  // A gradient name or an argument opts into a ramp.
  for (const option of ['ColorFunction -> "Magma"', "ColorFunction -> p", "ColorFunction -> z"])
    expect(new Set(faceColors(withOption(option))).size, option).toBeGreaterThan(5);
  // The same on every parametric head, and on the vertices the shaded drawer reads.
  for (const text of [
    "RevolutionPlot3D(Sin(t), (t, 0, Pi))",
    "SphericalPlot3D(1 + Cos(t)/4, (t, 0, Pi), (p, 0, 2*Pi))",
    TORUS,
  ]) {
    expect(new Set(faceColors(text)).size, text).toBe(1);
    expect(new Set(complexOf(boxOf(text)).options["VertexColors"] as string[]).size, text).toBe(1);
  }
  expect(
    new Set(complexOf(boxOf(withOption('ColorFunction -> "Magma"'))).options["VertexColors"] as string[]).size,
  ).toBeGreaterThan(5);
});

test("the painter draws the surface, its mesh lines under their role, and the box's ratios", () => {
  const svg = graphics3dSvg(boxOf(SPHERE));
  expect(svg).toContain("<polygon");
  expect(svg).toContain("<path");
  // A sphere is as wide as it is tall at its own view: the painter drew a true-scale cube.
  expect(graphics3dSvg(boxOf(`${SPHERE.slice(0, -1)}, BoxRatios -> (1, 1, 3))`))).not.toEqual(svg);
});

// ── the rewrites and the routes ────────────────────────────────────────────────────────────

/** Two calls lower to the same box. */
const sameBox = (a: string, b: string): void => {
  expect(JSON.stringify(boxOf(a))).toBe(JSON.stringify(boxOf(b)));
};

test("RevolutionPlot3D is its parametric form over a turn", () => {
  sameBox(
    "RevolutionPlot3D(Sin(t), (t, 0, Pi))",
    "ParametricPlot3D((t*Cos(a), t*Sin(a), Sin(t)), (t, 0, Pi), (a, 0, 2*Pi))",
  );
  // The pair form, and a third argument for the angle's range.
  sameBox(
    "RevolutionPlot3D((1 + t^2, t), (t, 0, 1), (a, 0, Pi))",
    "ParametricPlot3D(((1 + t^2)*Cos(a), (1 + t^2)*Sin(a), t), (t, 0, 1), (a, 0, Pi))",
  );
});

test("SphericalPlot3D is its parametric form, and without ranges the whole sphere", () => {
  sameBox(
    "SphericalPlot3D(1 + Cos(t)/4, (t, 0, Pi), (p, 0, 2*Pi))",
    "ParametricPlot3D((1 + Cos(t)/4)*(Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi))".replace(
      "(1 + Cos(t)/4)*(Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t))",
      "((1 + Cos(t)/4)*Sin(t)*Cos(p), (1 + Cos(t)/4)*Sin(t)*Sin(p), (1 + Cos(t)/4)*Cos(t))",
    ),
  );
  sameBox("SphericalPlot3D(1, t, p)", "SphericalPlot3D(1, (t, 0, Pi), (p, 0, 2*Pi))");
});

test("the Node lowering, the page's code and the build's kernel compile draw the same surface", () => {
  const text = "ParametricPlot3D((Cos(u)*Cos(v), Sin(u)*Cos(v), Sin(v)), (u, 0, 2*Pi), (v, -1, 1), PlotPoints -> 9)";
  const { json } = parseExpression(text, { ce });
  const settings = graphics3dSettingsOf(plainJson(json as never) as never)!;
  const plan = surfacePlanOf("ParametricPlot3D", settings);
  // The page: each source compiled by the engine in its own scope, then sampled.
  const page = plan.draw(
    plan.sources.map((source) =>
      loadCompiled(compilePlot(ce, parseExpression(source, { ce }).json, CURVE_SPEC), engineRuntime(ce)),
    ),
  );
  // The build: a kernel's `compile` is `compilePlot` over the parsed source, handed to `loadCompiled` with the kernel's engine.
  const build = plan.draw(
    plan.sources.map((source) => {
      const compiled = compilePlot(ce, parseExpression(source, { ce }).json, CURVE_SPEC);
      return loadCompiled(JSON.parse(JSON.stringify(compiled)), engineRuntime(ce, {}));
    }),
  );
  expect("box" in page && "box" in build).toBe(true);
  const node = boxOf(text);
  expect(JSON.stringify((page as { box: unknown }).box)).toBe(JSON.stringify(node));
  expect(JSON.stringify((build as { box: unknown }).box)).toBe(JSON.stringify(node));
});

test.each([
  "ParametricPlot3D((Cos(t), Sin(t), t/4), (t, 0, 6*Pi))",
  "ParametricPlot3D((Sin(t) + 2*Sin(2*t), Cos(t) - 2*Cos(2*t), -Sin(3*t)), (t, 0, 2*Pi))",
  "ParametricPlot3D(((2 + Cos(5*t))*Cos(3*t), (2 + Cos(5*t))*Sin(3*t), Sin(5*t)), (t, 0, 2*Pi))",
  "ParametricPlot3D((1 + Cos(t), Sin(t), 2*Sin(t/2)), (t, 0, 4*Pi))",
])("a space curve is one continuous line in one color: %s", (text) => {
  const drawing = (boxOf(text) as unknown as unknown[])[1] as unknown[];
  expect(drawing).toHaveLength(1);
  const line = optionsOfBox(drawing[0] as never) as { Points: number[][]; VertexColors: string[]; Casing?: boolean };
  // No casing (it breaks a strand into dashes) and one color along the whole curve.
  expect(line.Casing).toBeUndefined();
  expect(new Set(line.VertexColors).size).toBe(1);
  expect(line.VertexColors).toHaveLength(line.Points.length);
  // The box does not close an open curve back to its start.
  if (text.includes("6*Pi")) expect(line.Points[0]!.join(",")).not.toBe(line.Points.at(-1)!.join(","));
  // The painter strokes it in one color, as a few long arcs.
  const svg = graphics3dSvg(boxOf(text));
  expect(svg.match(/<path /g)?.length ?? 0).toBeLessThanOrEqual(70);
  expect(new Set(svg.match(/stroke="[^"]*"/g)).size).toBeLessThanOrEqual(2);
});

test("PlotStyle colors a space curve", () => {
  const box = boxOf("ParametricPlot3D((Cos(t), Sin(t), t/4), (t, 0, 6*Pi), PlotStyle -> Red)");
  const line = optionsOfBox(((box as unknown as unknown[])[1] as unknown[])[0] as never) as { VertexColors: string[] };
  expect(new Set(line.VertexColors)).toEqual(new Set(["#ff5a5f"]));
});

test("a Gpu grid draws: the painter takes a figure with tens of thousands of vertices", () => {
  expect(
    graphics3dSvg(boxOf(`${SPHERE.replace(", PlotPoints -> (17, 24))", ")").slice(0, -1)}, Gpu -> 120)`)).length,
  ).toBeGreaterThan(0);
});

// A `ColorFunction` as a function of the point (the wiki's Speculative-Plotting, §10.8).
test("ColorFunction is an expression over the head's names, or a Function of its arguments by position", () => {
  const faceColors = (option: string): string[] =>
    surfaceOf(complexOf(boxOf(`${SPHERE.slice(0, -1)}, ${option})`)).primitives).FaceColors;
  const byZ = faceColors("ColorFunction -> z");
  // The call's own names are the variables: `t` here is the sphere's polar angle, scaled like z.
  expect(faceColors("ColorFunction -> t")).not.toEqual(byZ);
  // A Function reaches the argument by position whatever its parameter is called: the fifth is `v`, the call's `p`.
  expect(faceColors("ColorFunction -> Function(q, a, b, c, d, q)")).toEqual(faceColors("ColorFunction -> p"));
  // The third parameter is z, whatever it is called.
  expect(faceColors("ColorFunction -> Function(c, a, b, c)")).toEqual(byZ);
  // A color-valued body is that color; `Hue(0)` is red.
  expect(new Set(faceColors("ColorFunction -> Hue(0)"))).toEqual(new Set(["#ff0000"]));
  expect(new Set(faceColors("ColorFunction -> RGBColor(0, 0, 1)"))).toEqual(new Set(["#0000ff"]));
  expect(new Set(faceColors("ColorFunction -> GrayLevel(1)"))).toEqual(new Set(["#ffffff"]));
  // A number is placed on the head's gradient, clamped; ColorData(name, t) on the named one, run backwards by "Reverse".
  const placed = faceColors("ColorFunction -> 2 * z");
  expect(placed.length).toBe(byZ.length);
  const magma = faceColors('ColorFunction -> ColorData("Magma", z)');
  expect(magma).not.toEqual(byZ);
  expect(faceColors('ColorFunction -> ColorData(["Magma", "Reverse"], z)')).not.toEqual(magma);
});

test("ColorFunctionScaling -> False hands a ColorFunction the coordinates as they are", () => {
  const faceColors = (option: string): string[] =>
    surfaceOf(complexOf(boxOf(`${SPHERE.slice(0, -1)}, ${option})`)).primitives).FaceColors;
  // z runs -1..1 on the sphere: scaled it is 0..1, and unscaled 0..1 only on the upper half.
  expect(faceColors("ColorFunction -> GrayLevel(z), ColorFunctionScaling -> False")).not.toEqual(
    faceColors("ColorFunction -> GrayLevel(z)"),
  );
});

test("a ColorFunction that reads a name nothing binds is reported", () => {
  const plan = surfacePlanOf("ParametricPlot3D", {
    ...graphics3dSettingsOf(parseExpression(SPHERE).json as never)!,
    "color-function": "[w]",
  });
  const loaded = plan.sources.map((text) =>
    loadCompiled(compilePlot(ce, parseExpression(text, { ce }).json, CURVE_SPEC), engineRuntime(ce)),
  );
  expect(plan.draw(loaded)).toEqual({ unbound: ["w"] });
});

// A `RegionFunction` on a surface cuts its faces where the predicate's margin crosses zero.
test("RegionFunction keeps the part of a surface where its predicate holds, cut at the boundary", () => {
  const zs = (option: string): number[] => {
    const { coordinates, primitives } = complexOf(boxOf(`${SPHERE.slice(0, -1)}, ${option})`));
    const faces = surfaceOf(primitives).Indices;
    return [...new Set(faces.flat())].map((v) => coordinates[v]![2]!);
  };
  const whole = zs("Mesh -> None");
  expect(Math.min(...whole)).toBeLessThan(-0.9);
  const upper = zs("Mesh -> None, RegionFunction -> (z > 0)");
  // Nothing below the equator, and the faces that crossed it end exactly on it.
  expect(Math.min(...upper)).toBeGreaterThan(-1e-9);
  expect(upper.some((z) => Math.abs(z) < 1e-9)).toBe(true);
  expect(upper.length).toBeLessThan(whole.length);
  // A Function binds by position: its third parameter is z.
  expect(zs("Mesh -> None, RegionFunction -> Function(c > 0, a, b, c)")).toEqual(upper);
  // The coordinates are as they are, not scaled to the figure: the sphere's x runs -1..1.
  const right = zs("Mesh -> None, RegionFunction -> (x > 0.5)");
  expect(right.length).toBeGreaterThan(0);
  expect(right.length).toBeLessThan(whole.length);
});

test("RegionFunction cuts the mesh lines too, and a height field's faces", () => {
  const roles = (text: string): Record<string, number> =>
    shapeOf(boxOf(text), { head: "", marks: {}, roles: {} }).roles ?? {};
  const whole = roles(SPHERE);
  const upper = roles(`${SPHERE.slice(0, -1)}, RegionFunction -> (z > 0))`);
  expect(upper["Surface"]).toBe(1);
  expect(upper["Mesh"]).toBeGreaterThan(0);
  const disc = boxOf(
    "Plot3D(x*y, (x, -1, 1), (y, -1, 1), PlotPoints -> 24, Mesh -> None, RegionFunction -> (x^2 + y^2 < 1))",
  );
  const faces = surfaceOf(complexOf(disc).primitives).Indices;
  const { coordinates } = complexOf(disc);
  for (const face of faces)
    for (const v of face) expect(Math.hypot(coordinates[v]![0]!, coordinates[v]![1]!)).toBeLessThan(1.5);
  expect(faces.length).toBeLessThan(23 * 23);
  expect(whole["Surface"]).toBe(1);
});

test("a RegionFunction with no margin is reported, and one that reads an unbound name too", () => {
  expect(
    optionIssuesOf(
      plainJson(
        parseExpression(`${SPHERE.slice(0, -1)}, RegionFunction -> Element(x, Integers))`).json as never,
      ) as never,
    ),
  ).toHaveLength(1);
  const plan = surfacePlanOf("ParametricPlot3D", {
    ...graphics3dSettingsOf(parseExpression(SPHERE).json as never)!,
    "region-function": "w",
  });
  const loaded = plan.sources.map((text) =>
    loadCompiled(compilePlot(ce, parseExpression(text, { ce }).json, CURVE_SPEC), engineRuntime(ce)),
  );
  expect(plan.draw(loaded)).toEqual({ unbound: ["w"] });
});
