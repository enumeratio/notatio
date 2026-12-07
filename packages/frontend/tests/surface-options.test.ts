// The options of the surface heads that need no new drawer (`Mesh`, `MeshStyle`, `PlotStyle`, `PlotRange`, `PlotPoints`,
// `BoxRatios`, `Boxed`, `AxesLabel`, `ViewPoint`), read from the expression and lowered through the one surface
// plan (`Plot3D`) or the data lowering (`ListPlot3D`). Each is held to what the box says; nothing here looks at pixels.

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample, shapeOf } from "../scripts/example-boxes.ts";
import { graphics3dSvg } from "../src/graphics-3d-draw.ts";
import { optionIssuesOf } from "../src/symbols.ts";
import { NAMED_COLORS, plainJson } from "../src/graphics-rules.ts";
import { clipPolygon, clipPolyline, type Bounds } from "../src/range-cut.ts";
import { meshLines, meshSettingOf } from "../src/mesh-lines.ts";

const ce = declaredEngine();

const boxOf = (text: string) => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  return boxOfExample(ce, json as never);
};

/** Marks and roles of the box, and its options. */
const shape = (text: string) => shapeOf(boxOf(text), { head: "", marks: {}, roles: {} });
const complexOf = (box: unknown) => {
  const drawing = (box as { [k: number]: unknown })[1] as unknown[];
  const complex = drawing[0] as [string, number[][], unknown[], Record<string, unknown>];
  return { coordinates: complex[1], primitives: complex[2] };
};
const boxOptions = (text: string): Record<string, unknown> => optionsOfBox(boxOf(text) as never);

const SURFACE = "Plot3D(x*y, (x, 0, 1), (y, 0, 1)";
const GRID = "ListPlot3D([[0, 1, 2, 3], [1, 3, 4, 3], [2, 4, 6, 4]]";

test("a Plot3D draws 15 lines of constant x and y each way unless Mesh says otherwise", () => {
  expect(shape(`${SURFACE})`).roles).toEqual({ Surface: 1, Mesh: 30 });
  expect(shape(`${SURFACE}, Mesh -> None)`).roles).toEqual({ Surface: 1 });
  expect(shape(`${SURFACE}, Mesh -> 3)`).roles).toEqual({ Surface: 1, Mesh: 6 });
  expect(shape(`${SURFACE}, Mesh -> (2, 5))`).roles).toEqual({ Surface: 1, Mesh: 7 });
  // `All` is every grid line of the sample: 26 each way by default, `PlotPoints` more or fewer.
  expect(shape(`${SURFACE}, Mesh -> All)`).roles).toEqual({ Surface: 1, Mesh: 52 });
  expect(shape(`${SURFACE}, Mesh -> All, PlotPoints -> (4, 6))`).roles).toEqual({ Surface: 1, Mesh: 10 });
});

test("a ListPlot3D draws no mesh until asked, and Full is every line through its data", () => {
  expect(shape(`${GRID})`).roles).toEqual({ Surface: 1 });
  expect(shape(`${GRID}, Mesh -> Full)`).roles).toEqual({ Surface: 1, Mesh: 7 });
  expect(shape(`${GRID}, Mesh -> 1)`).roles).toEqual({ Surface: 1, Mesh: 2 });
});

test("Full is read on a list head only, and is said where it is not", () => {
  const { json } = parseExpression(`${SURFACE}, Mesh -> Full)`, { ce });
  expect(optionIssuesOf(plainJson(json as never) as never).join()).toContain("Mesh -> Full");
});

test("a mesh line between grid lines is interpolated along the faces, on the surface", () => {
  const { coordinates, primitives } = complexOf(boxOf(`${SURFACE}, Mesh -> 1, PlotPoints -> 4)`));
  // One line each way, at the middle of the domain, where the surface is x * y.
  const lines = primitives.slice(1).map((line) => optionsOfBox((line as [string, unknown])[1] as never));
  expect(lines).toHaveLength(2);
  for (const { Indices } of lines)
    for (const i of Indices as number[]) {
      const [x, y, z] = coordinates[i]!;
      expect(z).toBeCloseTo(x! * y!, 9);
    }
});

test("MeshStyle gives the lines their color, thickness and opacity", () => {
  const { primitives } = complexOf(
    boxOf(`${SURFACE}, Mesh -> 1, MeshStyle -> Directive(Red, Thickness(0.01), Opacity(0.5)))`),
  );
  const line = optionsOfBox((primitives[1] as [string, unknown])[1] as never);
  expect(line).toMatchObject({ Color: NAMED_COLORS["Red"], Opacity: 0.5, Role: "Mesh" });
  expect(Number(line["Thickness"])).toBeGreaterThan(0.7);
  // The painter draws it in that color.
  expect(graphics3dSvg(boxOf(`${SURFACE}, Mesh -> 1, MeshStyle -> Red)`))).toContain(`stroke="${NAMED_COLORS["Red"]}"`);
});

test("PlotStyle colors every face and gives the surface its opacity", () => {
  const { primitives } = complexOf(boxOf(`${SURFACE}, PlotStyle -> Directive(Orange, Opacity(0.6)))`));
  const surface = optionsOfBox((primitives[0] as [string, unknown])[1] as never);
  expect(new Set(surface["FaceColors"] as string[]).size).toBe(1);
  expect(surface["Opacity"]).toBe(0.6);
  // Several surfaces take one each.
  const two = complexOf(boxOf("Plot3D([x*y, x + y], (x, 0, 1), (y, 0, 1), PlotStyle -> [Red, Blue])"));
  expect(two.coordinates.length).toBeGreaterThan(0);
  const colors = (text: string): string[] => {
    const drawing = (boxOf(text) as unknown as { [k: number]: unknown })[1] as unknown[][];
    return drawing.map(
      (c) =>
        new Set(optionsOfBox((c[2] as unknown[][])[0]![1] as never)["FaceColors"] as string[]).values().next().value!,
    );
  };
  expect(colors("Plot3D([x*y, x + y], (x, 0, 1), (y, 0, 1), PlotStyle -> [Red, Blue])")).toEqual([
    NAMED_COLORS["Red"],
    NAMED_COLORS["Blue"],
  ]);
});

test("PlotRange states the box and cuts the surface at its walls instead of dropping faces whole", () => {
  const text = "Plot3D(x*y, (x, 0, 1), (y, 0, 1), PlotRange -> (0.25, 0.5), Mesh -> None, PlotPoints -> 6)";
  const options = boxOptions(text);
  expect((options["PlotRange"] as number[][])[2]).toEqual([0.25, 0.5]);
  const { coordinates, primitives } = complexOf(boxOf(text));
  const surface = optionsOfBox((primitives[0] as [string, unknown])[1] as never);
  const faces = surface["Indices"] as number[][];
  for (const face of faces) for (const v of face) expect(coordinates[v]![2]).toBeGreaterThanOrEqual(0.25 - 1e-12);
  for (const face of faces) for (const v of face) expect(coordinates[v]![2]).toBeLessThanOrEqual(0.5 + 1e-12);
  // A face the wall crosses is clipped, so the cut surface reaches the wall: z = 0.5 is there, and so is 0.25.
  const zs = coordinates.map((p) => p[2]!);
  expect(Math.max(...zs)).toBeCloseTo(0.5, 12);
  expect(Math.min(...zs)).toBeCloseTo(0.25, 12);
  // More faces are cut than the one whole cell the 5 x 5 sample has between the two heights.
  expect(faces.length).toBeGreaterThan(1);
});

test("PlotRange -> Automatic drops the outliers a pole sets, and All keeps them", () => {
  const f = "Plot3D(1/(x^2 + y^2 + 0.001), (x, -1, 1), (y, -1, 1), Mesh -> None";
  const automatic = (boxOptions(`${f}, PlotRange -> Automatic)`)["PlotRange"] as number[][])[2]!;
  const all = (boxOptions(`${f}, PlotRange -> All)`)["PlotRange"] as number[][])[2]!;
  expect(all[1]).toBeGreaterThan(automatic[1]!);
  // `All` is what a surface with no `PlotRange` shows.
  expect((boxOptions(`${f})`)["PlotRange"] as number[][])[2]).toEqual(all);
});

test("PlotRange names x and y as well, and a ListPlot3D is cut by it", () => {
  const options = boxOptions("Plot3D(x*y, (x, 0, 1), (y, 0, 1), PlotRange -> ((0.2, 0.8), All, (0, 0.5)))");
  expect(options["PlotRange"]).toEqual([
    [0.2, 0.8],
    [0, 1],
    [0, 0.5],
  ]);
  const list = complexOf(boxOf(`${GRID}, PlotRange -> (1, 3))`));
  const zs = list.coordinates.map((p) => p[2]!);
  expect(Math.max(...zs)).toBeLessThanOrEqual(3 + 1e-12);
  expect(Math.min(...zs)).toBeGreaterThanOrEqual(1 - 1e-12);
});

test("ViewPoint is the camera's turn and climb, in the box's own fields", () => {
  const view = (point: string) => {
    const o = boxOptions(`${SURFACE}, ViewPoint -> ${point})`);
    return [o["Azimuth"], o["Elevation"]];
  };
  expect(view("Top")).toEqual([0, 90]);
  expect(view("Front")).toEqual([180, 0]);
  expect(view("Right")).toEqual([90, 0]);
  expect(view("(1, 1, 0)")).toEqual([45, 0]);
  // The default view of the head is what the box says with no `ViewPoint`.
  expect(boxOptions(`${SURFACE})`)["Azimuth"]).toBe(45);
});

test("Azimuth and Elevation are no options any more: the view is ViewPoint", () => {
  for (const option of ["Azimuth -> 30", "Elevation -> 30"]) {
    const { json } = parseExpression(`${SURFACE}, ${option})`, { ce });
    expect(optionIssuesOf(plainJson(json as never) as never).join()).toContain("ViewPoint");
    expect(boxOptions(`${SURFACE}, ${option})`)["Azimuth"]).toBe(45);
  }
});

test("BoxRatios, Boxed and AxesLabel reach the box and the chrome", () => {
  const text = `${SURFACE}, BoxRatios -> (1, 1, 1), Boxed -> False, AxesLabel -> ("t", "u", "v"))`;
  const options = boxOptions(text);
  expect(options["BoxRatios"]).toEqual([1, 1, 1]);
  expect(options["Boxed"]).toBe(false);
  expect(options["AxesLabel"]).toEqual(["t", "u", "v"]);
  const svg = graphics3dSvg(boxOf(text));
  for (const name of ["t", "u", "v"]) expect(svg).toContain(`>${name}</text>`);
  // Without `Boxed -> False` the floor's outline is a polygon of the chrome.
  const outlined =
    graphics3dSvg(boxOf(`${SURFACE}, Mesh -> None)`)).match(/<polygon points="[^"]*" fill="none"/g) ?? [];
  const bare =
    graphics3dSvg(boxOf(`${SURFACE}, Mesh -> None, Boxed -> False)`)).match(/<polygon points="[^"]*" fill="none"/g) ??
    [];
  expect(outlined.length - bare.length).toBe(1);
});

test("PlotPoints is the samples along each variable", () => {
  const { coordinates } = complexOf(boxOf(`${SURFACE}, Mesh -> None, PlotPoints -> (5, 7))`));
  expect(coordinates).toHaveLength(35);
});

test("the parametric heads cut at PlotRange and take MeshStyle, ViewPoint and the chrome", () => {
  const sphere = (extra: string) =>
    `ParametricPlot3D((Sin(t)*Cos(p), Sin(t)*Sin(p), Cos(t)), (t, 0, Pi), (p, 0, 2*Pi), PlotPoints -> (13, 24), Mesh -> 3${extra})`;
  const { coordinates, primitives } = complexOf(boxOf(sphere(", PlotRange -> ((-1, 1), (-1, 1), (-0.5, 0.5))")));
  const surface = optionsOfBox((primitives[0] as [string, unknown])[1] as never);
  for (const face of surface["Indices"] as number[][])
    for (const v of face) expect(Math.abs(coordinates[v]![2]!)).toBeLessThanOrEqual(0.5 + 1e-12);
  expect(boxOptions(sphere(", ViewPoint -> Top"))["Elevation"]).toBe(90);
  const line = optionsOfBox((primitives[1] as [string, unknown])[1] as never);
  expect(line["Role"]).toBe("Mesh");
  const styled = complexOf(boxOf(sphere(", MeshStyle -> Blue")));
  expect(optionsOfBox((styled.primitives[1] as [string, unknown])[1] as never)["Color"]).toBe(NAMED_COLORS["Blue"]);
});

// ── The pieces ───────────────────────────────────────────────────────────────────────────

const SLAB: Bounds = [
  [-Infinity, Infinity],
  [-Infinity, Infinity],
  [0, 1],
];

test("a polygon is clipped at the wall, a polyline cut where it crosses, and nothing outside is left", () => {
  const quad = clipPolygon(
    [
      [0, 0, -1],
      [1, 0, -1],
      [1, 1, 3],
      [0, 1, 3],
    ],
    SLAB,
  );
  expect(quad.every((p) => p[2] >= 0 && p[2] <= 1)).toBe(true);
  expect(quad.length).toBeGreaterThanOrEqual(4);
  expect(
    clipPolygon(
      [
        [0, 0, 2],
        [1, 0, 2],
        [1, 1, 3],
      ],
      SLAB,
    ),
  ).toEqual([]);
  const runs = clipPolyline(
    [
      [0, 0, -1],
      [0, 0, 0.5],
      [0, 0, 2],
      [0, 0, 0.25],
    ],
    SLAB,
  );
  expect(runs).toHaveLength(2);
  expect(runs[0]!.at(0)![2]).toBe(0);
  expect(runs[0]!.at(-1)![2]).toBe(1);
});

test("mesh lines run along the grid, skip holes, and the settings read as written", () => {
  const at = (i: number, j: number): [number, number, number] => [i, j, j === 1 && i === 2 ? Number.NaN : 0];
  // `All` on a 3 x 3 grid: three lines each way, and the hole at (2, 1) breaks the ones through it.
  const runs = meshLines("All", 3, 3, at);
  expect(runs.length).toBeGreaterThan(0);
  expect(runs.every((r) => r.every((q) => q.p.every(Number.isFinite)))).toBe(true);
  expect(meshSettingOf("5,8")).toEqual([5, 8]);
  expect(meshSettingOf("Full")).toBe("Full");
  expect(meshSettingOf(undefined)).toBe("Automatic");
});
