// `RegionPlot`, `ComplexPlot3D`, `ListPointPlot3D` and the parametric heads' curves and one-color surfaces draw no
// legend: a `PlotLegends` that asks for one is said, not lowered to an attribute nothing reads, and one that asks for
// none is read as nothing. A parametric surface colored by height has a key (`parametric-height-legend.test.ts`).

import { optionsOfBox } from "@notatio/boxes";
import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { curveBox, meshBox } from "../src/graphics-3d-box.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { parametricSurfaceBox } from "../src/parametric-surface.ts";
import { graphics3dSettingsOf, optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: (plotSettingsOf(plain) ?? graphics3dSettingsOf(plain))!, issues: optionIssuesOf(plain) };
};

const PARAMETRIC =
  "a parametric surface has a key of its heights only where ColorFunction names a gradient and no PlotStyle is set; a curve has none";

const HEADS = {
  RegionPlot: {
    call: "RegionPlot(x^2 + y^2 < 1, (x, -1, 1), (y, -1, 1)",
    why: "a region is one fill, with no values for a legend to key",
  },
  ComplexPlot3D: {
    call: "ComplexPlot3D(z^2, (z, -2 - 2*I, 2 + 2*I)",
    why: "the surface is colored by the argument, with no height for a legend to key",
  },
  ListPointPlot3D: {
    call: "ListPointPlot3D([[1, 2, 3], [3, 4, 5]]",
    why: "points have no surface for a height legend to key",
  },
  ParametricPlot3D: {
    call: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 1)",
    why: PARAMETRIC,
  },
  "ParametricPlot3D of a curve": {
    call: "ParametricPlot3D((Cos(u), Sin(u), u), (u, 0, 2*Pi)",
    why: PARAMETRIC,
  },
  "ParametricPlot3D of a curve on a gradient": {
    call: 'ParametricPlot3D((Cos(u), Sin(u), u), (u, 0, 2*Pi), ColorFunction -> "viridis"',
    why: PARAMETRIC,
  },
  "ParametricPlot3D colored by a function": {
    call: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 1), ColorFunction -> Hue(u)",
    why: PARAMETRIC,
  },
  "ParametricPlot3D on a gradient placed by a parameter": {
    call: 'ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 1), ColorFunction -> ColorData("viridis", u)',
    why: PARAMETRIC,
  },
  "ParametricPlot3D in a PlotStyle color": {
    call: 'ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 2*Pi), (v, 0, 1), ColorFunction -> "viridis", PlotStyle -> Red',
    why: PARAMETRIC,
  },
  RevolutionPlot3D: {
    call: "RevolutionPlot3D(t^2, (t, 0, 1)",
    why: PARAMETRIC,
  },
  SphericalPlot3D: {
    call: "SphericalPlot3D(1 + Cos(t), (t, 0, Pi), (p, 0, 2*Pi)",
    why: PARAMETRIC,
  },
};

for (const [head, { call, why }] of Object.entries(HEADS)) {
  test(`${head} says a PlotLegends that asks for a legend`, () => {
    for (const value of ["Automatic", "True", '["a"]']) {
      const { settings, issues } = read(`${call}, PlotLegends -> ${value})`);
      expect(issues, value).toEqual([`PlotLegends -> ${value}: ${why}`]);
      expect(settings["plot-legends"], value).toBeUndefined();
      expect(settings["color-legend"], value).toBeUndefined();
    }
  });

  test(`${head} reads a PlotLegends that asks for none, and has no issue without one`, () => {
    for (const options of [", PlotLegends -> None", ", PlotLegends -> False", ""]) {
      const { settings, issues } = read(`${call}${options})`);
      expect(issues, options).toEqual([]);
      expect(settings["plot-legends"], options).toBeUndefined();
    }
  });
}

test("a one-color parametric surface's and a space curve's box has no key, where a height field's has one", () => {
  const asked = { colorLegend: true, gradient: "viridis" };
  const flat = [
    [0, 0],
    [1, 1],
  ];
  const surface = parametricSurfaceBox(
    {
      us: [0, 1],
      vs: [0, 1],
      x: [
        [0, 1],
        [0, 1],
      ],
      y: flat,
      z: flat,
    },
    { ...asked, color: "red" },
  );
  const curve = curveBox(
    [
      [0, 0, 0],
      [1, 1, 1],
      [2, 0, 1],
    ],
    asked,
  );
  expect(optionsOfBox(surface as never)["PlotLegends"]).toBeUndefined();
  expect(optionsOfBox(curve as never)["PlotLegends"]).toBeUndefined();
  expect(optionsOfBox(meshBox(flat, asked) as never)["PlotLegends"]).toBeDefined();
});
