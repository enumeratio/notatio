// The rest of the surface options (the wiki's Speculative-Plotting, §10.6 slice 4): `MeshFunctions` and `MeshShading`,
// `Exclusions`, `ClippingStyle`, `Filling` and `Lighting`, held to what the box says. The reference rows hold the shapes.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample, shapeOf } from "../scripts/example-boxes.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { bandPieces, levelRuns, levelsOf } from "../src/mesh-levels.ts";
import { optionIssuesOf } from "../src/symbols.ts";

const ce = declaredEngine();

const boxOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return boxOfExample(ce, json as never);
};
const rolesOf = (text: string) => shapeOf(boxOf(text), { head: "", marks: {}, roles: {} }).roles;

/** The complex's coordinates, and its primitives' options by role. */
function parts(text: string) {
  const drawing = (boxOf(text) as { [k: number]: unknown })[1] as unknown[];
  const [, coordinates, primitives] = drawing[0] as [string, number[][], [string, unknown, string][]];
  const byRole: Record<string, Record<string, unknown>[]> = {};
  for (const [, inner, role] of primitives) (byRole[role] ??= []).push(optionsOfBox(inner as never));
  return { coordinates: coordinates!, byRole };
}

/** The points of a role's primitives, run by run. */
const runs = (text: string, role: string): number[][][] => {
  const { coordinates, byRole } = parts(text);
  return (byRole[role] ?? []).flatMap((o) =>
    Array.isArray((o.Indices as unknown[])[0])
      ? (o.Indices as number[][]).map((ring) => ring.map((i) => coordinates[i]!))
      : [(o.Indices as number[]).map((i) => coordinates[i]!)],
  );
};

const UNIT = "Plot3D(x*y, (x, 0, 1), (y, 0, 1)";

test("levels are strictly inside the range, evenly spaced", () => {
  expect(levelsOf([0, 3, 10], 4)).toEqual([2, 4, 6, 8]);
  expect(levelsOf([5, 5], 3)).toEqual([]);
});

test("a level crosses a quad's fan as one run", () => {
  const square = {
    ids: [0, 1, 2, 3],
    points: [
      [0, 0, 0],
      [1, 0, 0],
      [1, 1, 0],
      [0, 1, 0],
    ] as never,
    values: [0, 1, 2, 1],
  };
  const [run] = levelRuns([square], 0.5);
  // Through the fan's diagonal: the line is two segments, one a triangle.
  expect(run!.map((p) => p.p)).toEqual([
    [0.5, 0, 0],
    [0.25, 0.25, 0],
    [0, 0.5, 0],
  ]);
  expect(levelRuns([square], 1.5)).toHaveLength(1);
});

test("a face a level crosses is cut into bands that keep its area", () => {
  const ring = [
    [0, 0],
    [2, 0],
    [2, 2],
    [0, 2],
  ].map(([x, y]) => ({ p: [x!, y!, 0] as const, v: [x!] }));
  const pieces = bandPieces(ring, [{ slot: 0, levels: [0.5, 1.5] }]);
  expect(new Set(pieces.map((p) => p.band[0]))).toEqual(new Set([0, 1, 2]));
  const area = (corners: readonly { p: readonly number[] }[]): number =>
    Math.abs(
      corners.reduce(
        (sum, c, k) =>
          sum +
          (c.p[0]! * corners[(k + 1) % corners.length]!.p[1]! - corners[(k + 1) % corners.length]!.p[0]! * c.p[1]!),
        0,
      ),
    ) / 2;
  expect(pieces.reduce((sum, p) => sum + area(p.corners), 0)).toBeCloseTo(4, 12);
  expect(pieces.every((p) => !p.whole)).toBe(true);
});

test("MeshFunctions draws each function's level sets in place of the parameter lines", () => {
  expect(rolesOf(`${UNIT}, MeshFunctions -> [x + y], Mesh -> 3)`)).toEqual({ Surface: 1, Mesh: 3 });
  // x + y runs 0..2, so three levels are 0.5, 1 and 1.5; every point of a line is on one.
  for (const line of runs(`${UNIT}, MeshFunctions -> [x + y], Mesh -> 3)`, "Mesh"))
    for (const [x, y] of line) expect([0.5, 1, 1.5].some((l) => Math.abs(x! + y! - l) < 1e-9)).toBe(true);
  // A Function binds by position whatever the call's names are, and `Mesh` counts per function.
  expect(runs(`${UNIT}, MeshFunctions -> [Function(c, a, b, c)], Mesh -> 3)`, "Mesh")).toHaveLength(3);
  expect(rolesOf(`${UNIT}, MeshFunctions -> [x, y], Mesh -> (2, 4))`)).toEqual({ Surface: 1, Mesh: 6 });
});

test("MeshFunctions on a parametric surface reads the point's own coordinates", () => {
  const sphere =
    "ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotPoints -> (17, 24)";
  for (const line of runs(`${sphere}, MeshFunctions -> [z], Mesh -> 3)`, "Mesh"))
    for (const [, , z] of line) expect([-0.5, 0, 0.5].some((l) => Math.abs(z! - l) < 1e-9)).toBe(true);
});

test("MeshShading colors the bands between the mesh lines, and None leaves a hole", () => {
  const striped = `${UNIT}, MeshFunctions -> [x], Mesh -> 1, MeshShading -> [Red, Blue])`;
  const { byRole } = parts(striped);
  expect(new Set(byRole.Surface![0]!.FaceColors as string[]).size).toBe(2);
  const holed = `${UNIT}, MeshFunctions -> [x], Mesh -> 1, MeshShading -> [Red, None])`;
  expect(new Set(parts(holed).byRole.Surface![0]!.FaceColors as string[]).size).toBe(1);
  // Only the band x <= 1/2 is left, and its edge is the line.
  const xs = runs(holed, "Surface").flatMap((ring) => ring.map((p) => p[0]!));
  expect(Math.max(...xs)).toBeCloseTo(0.5, 12);
  // A matrix is the first function's rows by the second's.
  const checker = `${UNIT}, Mesh -> (1, 1), MeshShading -> [[Red, Blue], [Blue, Red]])`;
  expect(new Set(parts(checker).byRole.Surface![0]!.FaceColors as string[]).size).toBe(2);
});

test("Exclusions leaves out the faces an excluded curve crosses", () => {
  const pole = "Plot3D(1/x, (x, -1, 1), (y, 0, 1), PlotPoints -> (4, 3), Mesh -> None";
  const faces = (text: string) => (parts(text).byRole.Surface![0]!.Indices as number[][]).length;
  expect(faces(`${pole})`)).toBe(6);
  expect(faces(`${pole}, Exclusions -> [x == 0])`)).toBe(4);
  expect(faces(`${pole}, Exclusions -> None)`)).toBe(6);
});

test("Exclusions -> Automatic is said until the interval compile reads it", () => {
  const { json } = parseExpression(`${UNIT}, Exclusions -> Automatic)`, { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).join()).toContain("Exclusions -> Automatic");
});

test("ClippingStyle stands a flat cap on the wall a face was cut at", () => {
  const cut = `${UNIT}, PlotRange -> (0, 0.5), Mesh -> None`;
  expect(rolesOf(`${cut})`)).toEqual({ Surface: 1 });
  expect(rolesOf(`${cut}, ClippingStyle -> None)`)).toEqual({ Surface: 1 });
  expect(rolesOf(`${cut}, ClippingStyle -> Automatic)`)).toEqual({ Surface: 1, Cap: 1 });
  const caps = runs(`${cut}, ClippingStyle -> Directive(Red, Opacity(0.4)))`, "Cap");
  expect(caps.length).toBeGreaterThan(0);
  for (const cap of caps) for (const p of cap) expect(p[2]).toBe(0.5);
  expect(parts(`${cut}, ClippingStyle -> Directive(Red, Opacity(0.4)))`).byRole.Cap![0]!.Opacity).toBe(0.4);
  // A parametric surface caps too, on its own vertices.
  const sphere =
    "ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotRange -> ((-1, 1), (-1, 1), (-0.5, 0.5)), Mesh -> None";
  expect(rolesOf(`${sphere}, ClippingStyle -> Automatic)`)?.["Cap"]).toBe(1);
  for (const cap of runs(`${sphere}, ClippingStyle -> Automatic)`, "Cap"))
    for (const p of cap) expect(Math.abs(p[2]!)).toBeCloseTo(0.5, 12);
});

test("Filling walls the surface's boundary down to the box's bottom, its top, the axis or a height", () => {
  const surface = `Plot3D(x + 1, (x, 0, 1), (y, 0, 1), Mesh -> None`;
  expect(rolesOf(`${surface}, Filling -> Bottom)`)).toEqual({ Surface: 1, Filling: 1 });
  const floor = (filling: string) =>
    Math.min(...runs(`${surface}, Filling -> ${filling})`, "Filling").flatMap((ring) => ring.map((p) => p[2]!)));
  expect(floor("Bottom")).toBe(1);
  expect(floor("Axis")).toBe(0);
  expect(floor("0.5")).toBe(0.5);
  expect(Math.max(...runs(`${surface}, Filling -> Top)`, "Filling").flatMap((r) => r.map((p) => p[2]!)))).toBe(2);
  expect(rolesOf(`${surface}, Filling -> None)`)).toEqual({ Surface: 1 });
  const { byRole } = parts(`${surface}, Filling -> Axis, FillingStyle -> Directive(Orange, Opacity(0.5)))`);
  expect(byRole.Filling![0]!.Opacity).toBe(0.5);
});

test("ComplexPlot3D walls its boundary down to the zero plane, as the kernel's z range starts at 0", () => {
  const plot = `ComplexPlot3D(1/(z^2 + 1), (z, -2 - 2*I, 2 + 2*I), Mesh -> None`;
  expect(rolesOf(`${plot})`)).toEqual({ Surface: 1 });
  expect(rolesOf(`${plot}, Filling -> None)`)).toEqual({ Surface: 1 });
  const floor = (filling: string) =>
    Math.min(...runs(`${plot}, Filling -> ${filling})`, "Filling").flatMap((ring) => ring.map((p) => p[2]!)));
  expect(rolesOf(`${plot}, Filling -> Bottom)`)).toEqual({ Surface: 1, Filling: 1 });
  expect(floor("Bottom")).toBe(0);
  expect(floor("Axis")).toBe(0);
  const top = Math.max(...runs(`${plot}, Filling -> Top)`, "Filling").flatMap((ring) => ring.map((p) => p[2]!)));
  expect(top).toBeGreaterThan(1.8);
  const { byRole } = parts(`${plot}, Filling -> Bottom, FillingStyle -> Directive(Orange, Opacity(0.5)))`);
  expect(byRole.Filling![0]!.Opacity).toBe(0.5);
});

test("Filling walls the hull of scattered data, the edges one triangle stands on", () => {
  const scatter = `ListPlot3D([[0.134,0.847,0.247],[0.764,0.255,0.959],[0.495,0.449,0.717],[0.652,0.789,1.166],[0.094,0.028,0.097],[0.836,0.433,1.198],[0.762,0.002,0.764],[0.445,0.722,0.766],[0.229,0.945,0.445],[0.901,0.031,0.929],[0.025,0.541,0.039],[0.939,0.381,1.297],[0.217,0.422,0.309],[0.029,0.222,0.035],[0.438,0.496,0.655],[0.233,0.231,0.287],[0.219,0.46,0.32],[0.29,0.021,0.296],[0.838,0.556,1.304],[0.642,0.186,0.761],[0.993,0.86,1.847],[0.121,0.333,0.161],[0.721,0.711,1.234],[0.936,0.422,1.331],[0.83,0.67,1.386],[0.303,0.588,0.481],[0.882,0.846,1.628],[0.505,0.589,0.802],[0.035,0.243,0.044],[0.797,0.414,1.127],[0.173,0.549,0.268],[0.703,0.674,1.177],[0.375,0.439,0.54],[0.508,0.778,0.903],[0.521,0.393,0.726],[0.49,0.03,0.505],[0.043,0.703,0.073],[0.983,0.593,1.566],[0.394,0.17,0.461],[0.502,0.982,0.995],[0.771,0.54,1.187],[0.86,0.232,1.06],[0.514,0.952,1.003],[0.578,0.459,0.843],[0.269,0.548,0.416],[0.957,0.006,0.963],[0.784,0.82,1.427],[0.886,0.741,1.543],[0.809,0.519,1.229],[0.561,0.426,0.8],[0.056,0.87,0.105],[0.57,0.2,0.684],[0.505,0.485,0.75],[0.357,0.346,0.481],[0.538,0.623,0.873],[0.612,0.458,0.892],[0.028,0.23,0.034],[0.177,0.584,0.28],[0.861,0.798,1.548],[0.797,0.816,1.447]], Filling -> Bottom)`;
  const walls = runs(scatter, "Filling");
  expect(walls.length).toBeGreaterThan(4);
  // Each wall drops from its edge straight to the bottom.
  for (const [a, b, c, d] of walls) {
    expect(c![2]).toBe(walls[0]![2]![2]);
    expect(c![2]).toBeLessThanOrEqual(Math.min(a![2]!, b![2]!));
    expect([c![0], c![1]]).toEqual([b![0], b![1]]);
    expect([d![0], d![1]]).toEqual([a![0], a![1]]);
  }
});

test("Filling walls a triangulated surface along its hull only: a square and its middle give four walls", () => {
  const square = "ListPlot3D([[0, 0, 0], [1, 0, 1], [0, 1, 1], [1, 1, 3], [0.4, 0.6, 2]], Filling -> Axis)";
  expect(runs(square, "Filling")).toHaveLength(4);
  expect(rolesOf(square)).toEqual({ Surface: 1, Filling: 1 });
});

test("Mesh -> All on scattered data draws the triangles' edges, each once", () => {
  // Four triangles on a square and its middle share eight edges.
  expect(rolesOf("ListPlot3D([[0, 0, 0], [1, 0, 1], [0, 1, 1], [1, 1, 3], [0.4, 0.6, 2]], Mesh -> All)")).toMatchObject(
    { Mesh: 8 },
  );
  expect(rolesOf("ListPlot3D([[0, 0, 0], [1, 0, 1], [0, 1, 1], [1, 1, 3], [0.4, 0.6, 2]])")).toEqual({ Surface: 1 });
});

test("a PlotRange cuts a triangulated surface and ClippingStyle caps the cut", () => {
  const data = "[[0, 0, 0], [1, 0, 1], [0, 1, 1], [1, 1, 3], [0.4, 0.6, 2]]";
  const { coordinates } = parts(`ListPlot3D(${data}, PlotRange -> (0.5, 2))`);
  for (const [, , z] of coordinates) expect(z).toBeGreaterThanOrEqual(0.5 - 1e-9);
  for (const [, , z] of coordinates) expect(z).toBeLessThanOrEqual(2 + 1e-9);
  expect(rolesOf(`ListPlot3D(${data}, PlotRange -> (0.5, 2), ClippingStyle -> Automatic)`)).toHaveProperty("Cap");
});

test("Lighting -> None draws every face in its own color, and the neutral light shades them", () => {
  const body = "Plot3D(x*y, (x, 0, 1), (y, 0, 1), Mesh -> None, PlotStyle -> Orange";
  expect(graphics3dSvg(boxOf(`${body})`))).toContain("color-mix");
  expect(graphics3dSvg(boxOf(`${body}, Lighting -> None)`))).not.toContain("color-mix");
  expect(graphics3dSvg(boxOf(`${body}, Lighting -> "Neutral")`))).toBe(graphics3dSvg(boxOf(`${body})`)));
  expect(optionsOfBox(boxOf(`${body}, Lighting -> None)`) as never).Lighting).toBe("None");
  const { json } = parseExpression(`${body}, Lighting -> "Soft")`, { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).join()).toContain("Lighting");
});
