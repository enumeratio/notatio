// `LogPlot`, `ListLogPlot` and `ListLogLogPlot` are thin heads: each lowers to the plain head's box with
// `ScalingFunctions` set, and every option of the plain head passes through. They have no drawer of
// their own, so each is held to the box of the plain head written out with the scales.

import { parseExpression } from "@notatio/formats/expression";
import type { BoxNode } from "@notatio/boxes";
import { optionsOfBox, graphicsOf } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";

const ce = declaredEngine();
const lower = (text: string): BoxNode => {
  const { json } = parseExpression(text, { ce });
  const box = boxOfExample(ce, json as never);
  return (graphicsOf(box)?.box ?? box) as BoxNode;
};
const scales = (box: BoxNode): unknown => optionsOfBox(box).ScalingFunctions;

const PAIRS = "[(1, 2), (2, 4), (3, 9), (4, 17), (5, 40)]";

test("LogPlot is Plot with a log y axis", () => {
  const box = lower("LogPlot(Exp(x), (x, 0, 10))");
  expect(box[0]).toBe("GraphicsBox");
  expect(scales(box)).toEqual(["linear", "log"]);
  expect(box).toEqual(lower('Plot(Exp(x), (x, 0, 10), ScalingFunctions -> "Log")'));
});

test("ListLogPlot is ListPlot with a log y axis", () => {
  const box = lower(`ListLogPlot(${PAIRS})`);
  expect(scales(box)).toEqual(["linear", "log"]);
  expect(box).toEqual(lower(`ListPlot(${PAIRS}, ScalingFunctions -> ("Linear", "Log"))`));
  expect(lower("ListLogPlot([2, 4, 8, 16, 32])")).toEqual(
    lower('ListPlot([2, 4, 8, 16, 32], ScalingFunctions -> ("Linear", "Log"))'),
  );
});

test("ListLogLogPlot is ListPlot with log x and log y axes", () => {
  const box = lower(`ListLogLogPlot(${PAIRS})`);
  expect(scales(box)).toEqual(["log", "log"]);
  expect(box).toEqual(lower(`ListPlot(${PAIRS}, ScalingFunctions -> ("Log", "Log"))`));
});

test("the options of the plain head pass through", () => {
  const written = 'PlotStyle -> Red, PlotRange -> ((0, 10), (1, 1000)), PlotLabel -> "growth"';
  const curve = lower(`LogPlot(2^x, (x, 0, 10), ${written})`);
  expect(curve).toEqual(lower(`Plot(2^x, (x, 0, 10), ScalingFunctions -> "Log", ${written})`));
  expect(JSON.stringify(curve)).toContain("growth");
  const [x, y] = optionsOfBox(curve).PlotRange as number[][];
  expect(x).toEqual([0, 10]);
  expect(y![0]).toBeCloseTo(1, 9);
  expect(y![1]).toBeCloseTo(1000, 9);
  const dots = lower(`ListLogLogPlot(${PAIRS}, PlotStyle -> Red, PlotRange -> ((1, 5), (1, 100)))`);
  expect(dots).toEqual(
    lower(`ListPlot(${PAIRS}, ScalingFunctions -> ("Log", "Log"), PlotStyle -> Red, PlotRange -> ((1, 5), (1, 100)))`),
  );
  const [dx, dy] = optionsOfBox(dots).PlotRange as number[][];
  expect(dx).toEqual([1, 5]);
  expect(dy![1]).toBeCloseTo(100, 9);
});
