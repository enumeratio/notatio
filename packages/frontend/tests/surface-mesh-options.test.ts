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

test("Lighting -> None draws every face in its own color, and the neutral light shades them", () => {
  const body = "Plot3D(x*y, (x, 0, 1), (y, 0, 1), Mesh -> None, PlotStyle -> Orange";
  expect(graphics3dSvg(boxOf(`${body})`))).toContain("color-mix");
  expect(graphics3dSvg(boxOf(`${body}, Lighting -> None)`))).not.toContain("color-mix");
  expect(graphics3dSvg(boxOf(`${body}, Lighting -> "Neutral")`))).toBe(graphics3dSvg(boxOf(`${body})`)));
  expect(optionsOfBox(boxOf(`${body}, Lighting -> None)`) as never).Lighting).toBe("None");
  const { json } = parseExpression(`${body}, Lighting -> "Soft")`, { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).join()).toContain("Lighting");
});
