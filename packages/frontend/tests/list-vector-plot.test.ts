// `ListVectorPlot` and `ListStreamPlot`: the field their data gives, and the box it lowers to.

import { optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { vectorBoxOfData } from "../src/plot-lowering.ts";
import { fieldOfData } from "../src/vectorplot.ts";

const grid = [
  [
    [1, 0],
    [2, 0],
    [3, 0],
  ],
  [
    [1, 2],
    [2, 2],
    [3, 2],
  ],
];
const points = [
  [
    [0, 0],
    [1, 0],
  ],
  [
    [2, 0],
    [0, 1],
  ],
  [
    [0, 2],
    [-1, 0],
  ],
  [
    [2, 2],
    [0, -1],
  ],
];
const marks = (box: unknown): string[] => {
  const found: string[] = [];
  const walk = (node: unknown): void => {
    if (!Array.isArray(node)) return;
    if (typeof node[0] === "string" && /^(Arrow|Line)Box$/.test(node[0])) found.push(node[0]);
    node.forEach(walk);
  };
  walk(box);
  return found;
};

test("a grid is its vectors at the whole numbers from 1, rows up and columns across, bilinear between", () => {
  const data = fieldOfData(grid)!;
  expect(data.x).toEqual([1, 3]);
  expect(data.y).toEqual([1, 2]);
  expect(data.field(1, 1)).toEqual([1, 0]);
  expect(data.field(3, 2)).toEqual([3, 2]);
  expect(data.field(1.5, 1.5)).toEqual([1.5, 1]);
  // Outside the grid the field is its edge's.
  expect(data.field(9, 9)).toEqual([3, 2]);
});

test("vectors at points give the vector at each point, and a blend between them", () => {
  const data = fieldOfData(points)!;
  expect(data.x).toEqual([0, 2]);
  expect(data.y).toEqual([0, 2]);
  expect(data.field(2, 0)).toEqual([0, 1]);
  // The four vectors cancel at the center of the square they turn about.
  const [u, v] = data.field(1, 1);
  expect(u).toBeCloseTo(0);
  expect(v).toBeCloseTo(0);
  // Nearer a point, more of its vector.
  expect(data.field(0.2, 0.1)[0]).toBeGreaterThan(0.8);
});

test("data that is neither form has no field", () => {
  expect(fieldOfData([1, 2, 3])).toBeUndefined();
  expect(fieldOfData([[[1, 0]], [[0, 1]]])).toBeUndefined();
  expect(
    fieldOfData([
      [
        [1, 0],
        [0, 1],
        [1, 1],
      ],
      [
        [1, 0],
        [0, 1],
      ],
    ]),
  ).toBeUndefined();
  // Points on one line span no rectangle.
  expect(
    fieldOfData([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 0],
        [1, 0],
      ],
    ]),
  ).toBeUndefined();
});

test("the box is over the data's rectangle: arrows for a vector plot, lines for a stream plot", () => {
  const vector = vectorBoxOfData({ data: JSON.stringify(grid) });
  expect(optionsOfBox(vector as never).PlotRange).toEqual([
    [1, 3],
    [1, 2],
  ]);
  expect(marks(vector)).toContain("ArrowBox");
  expect(marks(vector)).not.toContain("LineBox");
  const stream = vectorBoxOfData({ data: JSON.stringify(grid), type: "stream" });
  expect(marks(stream)).toContain("LineBox");
});

test("data that does not read draws an empty frame and says so", () => {
  const box = vectorBoxOfData({ data: "[1, 2, 3]" });
  expect(marks(box)).toEqual([]);
  expect((optionsOfBox(box as never).Notes as string[])[0]).toContain("neither");
});
