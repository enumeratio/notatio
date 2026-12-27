// How a vector field's arrows are scaled and colored (Speculative-Plotting §11): one length by
// default with the magnitude in the color, the color's cap below a pole, and the options that ask
// for something else.

import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { plotItems } from "../src/plot-box.ts";
import { vectorOptionsOf } from "../src/plot-lowering.ts";
import { optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";
import { type Field2d, type VectorPlotOptions, vectorPlotBox } from "../src/vectorplot.ts";

/** A field with a pole at the origin: |F| = 1 / r². */
const pole: Field2d = (x, y) => {
  const r3 = Math.hypot(x, y) ** 3;
  return [x / r3, y / r3];
};
/** A source: |F| = r. */
const source: Field2d = (x, y) => [x, y];

const arrows = (field: Field2d, opts: VectorPlotOptions = {}): { length: number; color: string }[] =>
  plotItems(vectorPlotBox(field, -2, 2, -2, 2, { n: 10, ...opts }) as BoxNode).map(({ prim, look }) => {
    const [[x0, y0], [x1, y1]] = optionsOfBox(prim as never).Points as number[][] as [number[], number[]];
    return { length: Math.hypot(x1! - x0!, y1! - y0!), color: String(look.FaceForm) };
  });
const spread = (values: readonly number[]): number => Math.max(...values) / Math.min(...values);

test("by default every arrow is one length, also beside a pole", () => {
  const drawn = arrows(pole);
  expect(drawn).toHaveLength(100);
  expect(spread(drawn.map((a) => a.length))).toBeCloseTo(1, 6);
});

test("the color carries the magnitude, and a pole does not spend the gradient", () => {
  const colors = new Set(arrows(pole).map((a) => a.color));
  // Capped at a quantile, the far field still spans many colors; scaled to the largest it would be one.
  expect(colors.size).toBeGreaterThan(8);
  // The strongest few share the top color.
  const top = arrows(pole)
    .map((a) => a.color)
    .reduce((count, c, _, all) => Math.max(count, all.filter((d) => d === c).length), 0);
  expect(top).toBeGreaterThanOrEqual(4);
});

test("VectorScaling -> Automatic follows the magnitude up to the cap, and never falls under a fifth", () => {
  const lengths = arrows(pole, { scaling: "auto" }).map((a) => a.length);
  expect(spread(lengths)).toBeGreaterThan(2);
  expect(spread(lengths)).toBeLessThanOrEqual(5 + 1e-9);
  // Past the cap an arrow is full length: several share the longest.
  const longest = Math.max(...lengths);
  expect(lengths.filter((l) => Math.abs(l - longest) < 1e-9).length).toBeGreaterThanOrEqual(4);
});

test('VectorScaling -> "Linear" is proportional to the largest, so a pole leaves the rest short or undrawn', () => {
  const linear = arrows(pole, { scaling: "linear" }).map((a) => a.length);
  expect(linear.length).toBeLessThanOrEqual(100);
  expect(spread(linear)).toBeGreaterThan(20);
  // On a field without a pole it is the plain proportion: twice as far out, twice as long.
  const lengths = arrows(source, { scaling: "linear", n: 2 }).map((a) => a.length);
  expect(spread(lengths)).toBeCloseTo(1, 6);
});

test("a zero vector draws nothing in any mode", () => {
  const still: Field2d = (x, y) => (Math.abs(x) < 1 && Math.abs(y) < 1 ? [0, 0] : [1, 0]);
  for (const scaling of [undefined, "auto", "linear"] as const)
    expect(arrows(still, { scaling }).length, String(scaling)).toBeLessThan(100);
});

test("VectorColorFunction -> None is one color", () => {
  expect(new Set(arrows(source, { uncolored: true }).map((a) => a.color)).size).toBe(1);
  expect(new Set(arrows(source).map((a) => a.color)).size).toBeGreaterThan(1);
});

test("VectorPoints is the arrow grid: one count, or one each way", () => {
  expect(arrows(source, { n: 6 })).toHaveLength(36);
  expect(arrows(source, { points: [4, 8] })).toHaveLength(32);
});

const settingsOf = (text: string): { settings: Record<string, string>; issues: string[] } => {
  const json = plainJson(parseExpression(text).json as never);
  return { settings: plotSettingsOf(json as never)!, issues: optionIssuesOf(json as never) };
};

test("the options lower to the settings the box is drawn from", () => {
  const call = (options: string): string => `VectorPlot((-y, x), (x, -2, 2), (y, -2, 2), ${options})`;
  expect(vectorOptionsOf(settingsOf(call("VectorScaling -> Automatic")).settings).options.scaling).toBe("auto");
  expect(vectorOptionsOf(settingsOf(call('VectorScaling -> "Linear"')).settings).options.scaling).toBe("linear");
  expect(vectorOptionsOf(settingsOf(call("VectorScaling -> None")).settings).options.scaling).toBeUndefined();
  expect(vectorOptionsOf(settingsOf(call("VectorPoints -> 8")).settings).options.n).toBe(8);
  expect(vectorOptionsOf(settingsOf(call("VectorPoints -> (6, 9)")).settings).options.points).toEqual([6, 9]);
  expect(vectorOptionsOf(settingsOf(call("VectorColorFunction -> None")).settings).options.uncolored).toBe(true);
});

test("a value that does not read is said, and an arrow option on a stream plot is too", () => {
  const vector = (options: string): string[] =>
    settingsOf(`VectorPlot((-y, x), (x, -2, 2), (y, -2, 2), ${options})`).issues;
  expect(vector("VectorScaling -> 3")[0]).toContain("VectorScaling");
  expect(vector("VectorPoints -> 1")[0]).toContain("VectorPoints");
  expect(settingsOf("StreamPlot((-y, x), (x, -2, 2), (y, -2, 2), StreamPoints -> 5)").issues).toEqual([]);
  expect(
    vectorOptionsOf(settingsOf("StreamPlot((-y, x), (x, -2, 2), (y, -2, 2), StreamPoints -> 5)").settings).options.n,
  ).toBe(5);
});

test("a color function gets (x, y, vx, vy, norm), scaled to 0..1 unless asked otherwise", () => {
  const seen: (readonly number[])[][] = [[], []];
  const colors = arrows(source, {
    n: 2,
    colorFunction: (scaled, raw) => {
      seen[0]!.push(scaled);
      seen[1]!.push(raw);
      return `#${raw[4]!.toFixed(0)}`;
    },
  }).map((a) => a.color);
  expect(seen[1]![0]).toEqual([-1, -1, -1, -1, Math.SQRT2]);
  expect(seen[0]![0]).toEqual([0.25, 0.25, 0, 0, 0.5]);
  expect(colors).toEqual(Array<string>(4).fill("#1"));
});

test("a color function of the norm varies the colors, on both kinds of plot", () => {
  for (const [head, option] of [
    ["VectorPlot", "VectorColorFunction"],
    ["StreamPlot", "StreamColorFunction"],
  ]) {
    const box = boxOfExample(
      declaredEngine(),
      parseExpression(`${head}((x, y), (x, -2, 2), (y, -2, 2), ${option} -> Function(Hue(s), a, b, c, d, s))`)
        .json as never,
    );
    const colors = new Set(plotItems(box as BoxNode).map(({ look }) => String(look.FaceForm)));
    expect(colors.size, head).toBeGreaterThan(2);
    expect(settingsOf(`${head}((x, y), (x, -2, 2), (y, -2, 2), ${option} -> Hue(norm))`).issues[0]).toContain(option);
  }
});
