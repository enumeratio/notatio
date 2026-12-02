// `ListPolarPlot` of a bare list puts radius k at the angle 2 Pi (k - 1)/n, as Wolfram's does: the end of
// the turn is not reached, so the first and the last point do not share an angle. Explicit (angle,
// radius) pairs are drawn at the angles given, and each list of several keeps its own count.

import { parseExpression } from "@notatio/formats/expression";
import type { BoxNode } from "@notatio/boxes";
import { optionsOfBox, graphicsOf } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";

const ce = declaredEngine();

/** The points of every `PointBox` in a lowered plot, one list per box. */
const dotsOf = (text: string): number[][][] => {
  const { json } = parseExpression(text, { ce });
  const box = boxOfExample(ce, json as never);
  const root = (graphicsOf(box)?.box ?? box) as BoxNode;
  return (root[1] as BoxNode[]).flatMap(function walk(node: unknown): number[][][] {
    if (!Array.isArray(node)) return [];
    if (node[0] === "PointBox") return [(optionsOfBox(node as unknown as BoxNode).Points as number[][]) ?? []];
    return node.slice(1).flatMap(walk);
  });
};

const near = (found: number[][] | undefined, expected: number[][]): void => {
  expect(found).toHaveLength(expected.length);
  for (const [k, [x, y]] of expected.entries()) {
    expect(found![k]![0]).toBeCloseTo(x!, 9);
    expect(found![k]![1]).toBeCloseTo(y!, 9);
  }
};

test("a bare list of four radii sits at the angles 0, Pi/2, Pi and 3 Pi/2", () => {
  near(dotsOf("ListPolarPlot([1, 2, 3, 4])")[0], [
    [1, 0],
    [0, 2],
    [-3, 0],
    [0, -4],
  ]);
});

test("a single radius sits at angle 0", () => {
  near(dotsOf("ListPolarPlot([2])")[0], [[2, 0]]);
});

test("explicit pairs are drawn at the angles given", () => {
  near(dotsOf("ListPolarPlot([[0, 1], [1.5707963267948966, 2], [3.141592653589793, 3]])")[0], [
    [1, 0],
    [0, 2],
    [-3, 0],
  ]);
});

test("each bare list of several is spread over its own count", () => {
  const [first, second] = dotsOf("ListPolarPlot([[1, 1], [2, 2, 2]])");
  near(first, [
    [1, 0],
    [-1, 0],
  ]);
  expect(second).toHaveLength(3);
  near(second?.slice(0, 1), [[2, 0]]);
});
