// `RegionPlot`, `ComplexPlot3D` and `ListPointPlot3D` draw no legend: a `PlotLegends` that asks for one is said, not lowered to an
// attribute nothing reads, and one that asks for none is read as nothing.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { plainJson } from "../src/graphics-rules.ts";
import { graphics3dSettingsOf, optionIssuesOf, plotSettingsOf } from "../src/symbols.ts";

const read = (call: string) => {
  const plain = plainJson(parseExpression(call).json as never) as never;
  return { settings: (plotSettingsOf(plain) ?? graphics3dSettingsOf(plain))!, issues: optionIssuesOf(plain) };
};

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
};

for (const [head, { call, why }] of Object.entries(HEADS)) {
  test(`${head} says a PlotLegends that asks for a legend`, () => {
    for (const value of ["Automatic", "True", '["a"]']) {
      const { settings, issues } = read(`${call}, PlotLegends -> ${value})`);
      expect(issues, value).toEqual([`PlotLegends -> ${value}: ${why}`]);
      expect(settings["plot-legends"], value).toBeUndefined();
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
