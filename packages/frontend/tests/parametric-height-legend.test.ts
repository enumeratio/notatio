// A parametric surface a gradient colors by height (`ColorFunction` names the gradient, and no `PlotStyle` color or
// function of the point replaces it) draws the height key a `Plot3D` draws for `PlotLegends -> True` or `Automatic`.
// The cases with no key are `no-legend-option.test.ts`'s.

import { type BoxNode, optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { parametricSurfaceBox } from "../src/parametric-surface.ts";
import { graphics3dSettingsOf, optionIssuesOf } from "../src/symbols.ts";

const ce = declaredEngine();
const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: graphics3dSettingsOf(plain)!, issues: optionIssuesOf(plain) };
};
const options = (call: string): Record<string, unknown> =>
  optionsOfBox(boxOfExample(ce, parseExpression(call, { ce }).json as never) as BoxNode);

const SURFACES = {
  ParametricPlot3D: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 1)",
  RevolutionPlot3D: "RevolutionPlot3D(t^2, (t, 0, 1)",
  SphericalPlot3D: "SphericalPlot3D(1 + Cos(t), (t, 0, Pi), (p, 0, 2*Pi)",
};

for (const [head, call] of Object.entries(SURFACES)) {
  test(`${head} on a gradient reads PlotLegends -> True and Automatic as the height key`, () => {
    for (const gradient of ['"viridis"', 'ColorData("Magma")', 'ColorData(["Magma", "Reverse"])'])
      for (const value of ["True", "Automatic"]) {
        const { settings, issues } = read(`${call}, ColorFunction -> ${gradient}, PlotLegends -> ${value})`);
        expect(issues, `${gradient} ${value}`).toEqual([]);
        expect(settings["color-legend"], `${gradient} ${value}`).toBe("true");
      }
  });

  test(`${head} on a gradient says a PlotLegends of names, and draws no key for None or False`, () => {
    const colored = `${call}, ColorFunction -> "viridis"`;
    const named = read(`${colored}, PlotLegends -> ["a"])`);
    expect(named.issues).toHaveLength(1);
    expect(named.issues[0]).toMatch(/^PlotLegends -> \["a"\]: /);
    expect(named.settings["color-legend"]).toBeUndefined();
    for (const none of ["None", "False"]) {
      const { settings, issues } = read(`${colored}, PlotLegends -> ${none})`);
      expect(issues, none).toEqual([]);
      expect(settings["color-legend"], none).toBeUndefined();
      expect(options(`${colored}, PlotLegends -> ${none})`).PlotLegends, none).toBeUndefined();
    }
    expect(options(`${colored})`).PlotLegends).toBeUndefined();
  });
}

test("the key spans the surface's heights, in the gradient's colors from the top down", () => {
  const sphere = 'SphericalPlot3D(2, (t, 0, Pi), (p, 0, 2*Pi), ColorFunction -> "viridis"';
  const [colors, ends] = options(`${sphere}, PlotLegends -> Automatic)`).PlotLegends as [string[], string[]];
  expect(ends).toEqual(["2", "-2"]);
  expect(new Set(colors).size).toBe(colors.length);
  const reversed = options(
    'SphericalPlot3D(2, (t, 0, Pi), (p, 0, 2*Pi), ColorFunction -> ColorData(["viridis", "Reverse"]), PlotLegends -> Automatic)',
  ).PlotLegends as [string[], string[]];
  expect(reversed[0]).not.toEqual(colors);
  const cut = options(`${sphere}, PlotRange -> (-1, 1), PlotLegends -> True)`).PlotLegends as [string[], string[]];
  expect(cut[1]).toEqual(["1", "-1"]);
});

test("the box keys only the gradient by height: one color or a function of the point has no key", () => {
  const flat = [
    [0, 0],
    [1, 1],
  ];
  const grids = {
    us: [0, 1],
    vs: [0, 1],
    x: [
      [0, 1],
      [0, 1],
    ],
    y: flat,
    z: flat,
  };
  const asked = { colorLegend: true, gradient: "viridis" };
  const key = (o: Parameters<typeof parametricSurfaceBox>[1]) =>
    optionsOfBox(parametricSurfaceBox(grids, o) as never)["PlotLegends"];
  expect(key(asked)).toBeDefined();
  expect(key({ gradient: "viridis" })).toBeUndefined();
  expect(key({ ...asked, color: "red" })).toBeUndefined();
  expect(key({ ...asked, colorFunction: () => 0.5 })).toBeUndefined();
});
