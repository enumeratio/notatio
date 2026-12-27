// `ListPlot3D` of data: a grid of heights, or scattered triples as the Delaunay triangles of their positions (E#12).

import { expect, test } from "vite-plus/test";
import { listBoxOfSettings } from "../src/graphics-3d-lowering.ts";
import { graphics3dOfText } from "../src/symbols.ts";

/** The mesh's quads, and its PlotRange along x and y. */
function meshOf(text: string): { quads: number; x: number[]; y: number[] } {
  const box = listBoxOfSettings(graphics3dOfText(text)!.settings) as unknown as [
    string,
    [[string, unknown, [[string, [string, { Indices: unknown[] }, string] | { Indices: unknown[] }]]]],
    { PlotRange: number[][] },
  ];
  const { PlotRange } = box[2];
  // The surface is a polygon tagged `Surface`.
  const surface = box[1][0][2][0]!;
  const polygon = (surface[0] === "TagBox" ? surface[1] : surface) as [string, { Indices: unknown[] }];
  return { quads: polygon[1].Indices.length, x: PlotRange[0]!, y: PlotRange[1]! };
}

const SCATTERED =
  "ListPlot3D([[0, 0, 1], [1, 0, 2], [2, 0, 1], [0, 1, 2], [1, 1, 4], [2, 1, 2], [0, 2, 1], [1, 2, 2], [2, 2, 1], [0.4, 0.4, 1.5], [1.6, 1.4, 3]])";

test("eleven triples are scattered points: 12 triangles (2n - 2 - h for 8 on the hull), axes 0 to 2", () => {
  expect(meshOf(SCATTERED)).toEqual({ quads: 12, x: [0, 2], y: [0, 2] });
});

test("a few points still draw a surface: a square and its middle make four triangles", () => {
  expect(meshOf("ListPlot3D([[0, 0, 0], [1, 0, 1], [0, 1, 1], [1, 1, 3], [0.4, 0.6, 2]])")).toEqual({
    quads: 4,
    x: [0, 1],
    y: [0, 1],
  });
  // Three triples are a 3 x 3 array of heights, so a lone triangle needs a fourth that shares a position.
  expect(meshOf("ListPlot3D([[0, 0, 0], [1, 0, 1], [0, 1, 1], [0, 1, 5]])").quads).toBe(1);
});

test("points that give no triangle draw nothing: two, one line, one position", () => {
  const drawn = (text: string) => (listBoxOfSettings(graphics3dOfText(text)!.settings) as unknown as unknown[][])[1];
  expect(drawn("ListPlot3D([[0, 0, 0], [1, 1, 1]])")).toEqual([]);
  expect(drawn("ListPlot3D([[0, 0, 0], [1, 1, 1], [2, 2, 0], [3, 3, 1]])")).toEqual([]);
  expect(drawn("ListPlot3D([[0, 0, 0], [0, 0, 1], [0, 0, 2], [0, 0, 3]])")).toEqual([]);
});

test("of triples at one position the first stands", () => {
  expect(meshOf("ListPlot3D([[0, 0, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1]])").quads).toBe(1);
});

test("a 3 x 3 array is a small grid of heights", () => {
  expect(meshOf("ListPlot3D([[1, 2, 1], [2, 4, 2], [1, 2, 1]])")).toEqual({ quads: 4, x: [1, 3], y: [1, 3] });
});

test("a grid of heights with four columns stays a grid", () => {
  expect(meshOf("ListPlot3D([[1, 2, 1, 0], [2, 4, 2, 1]])")).toEqual({ quads: 3, x: [1, 4], y: [1, 2] });
});

test("a grid of heights is never triangulated: a 4 x 4 grid is 9 quads, indexed from 1", () => {
  expect(meshOf("ListPlot3D([[1, 2, 1, 0], [2, 4, 2, 1], [1, 2, 1, 0], [0, 1, 0, 0]])")).toEqual({
    quads: 9,
    x: [1, 4],
    y: [1, 4],
  });
});
