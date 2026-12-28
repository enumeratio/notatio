// `Gpu` on every head that declares it: `False` reaches the settings as `gpu="false"` (the CPU, also where a head
// samples on the GPU by default), `True` and a grid side ask for the GPU, and `Automatic` is the head's own choice.

import { parseExpression } from "@notatio/formats/expression";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { plainJson } from "../src/graphics-rules.ts";
import { surfacePlanOf } from "../src/plot-sample.ts";
import { complexPlotSettingsOf, graphics3dSettingsOf, OPTION_ISSUES } from "../src/symbols.ts";

const ce = declaredEngine();

const settingsOf = (text: string): Record<string, string> => {
  const { json, errors } = parseExpression(text, { ce });
  expect(errors).toEqual([]);
  const plain = plainJson(json as never) as never;
  return (graphics3dSettingsOf(plain) ?? complexPlotSettingsOf(plain))!;
};

/** Each head's call, open for an option. */
const SURFACES = {
  Plot3D: "Plot3D(x*y, (x, 0, 1), (y, 0, 1)",
  ParametricPlot3D: "ParametricPlot3D((Cos(u), Sin(u), v), (u, 0, 1), (v, 0, 1)",
  RevolutionPlot3D: "RevolutionPlot3D(t^2, (t, 0, 1)",
  SphericalPlot3D: "SphericalPlot3D(1, (t, 0, Pi), (p, 0, 2*Pi)",
};
const HEADS = {
  ...SURFACES,
  ComplexPlot3D: "ComplexPlot3D(z^2, (z, -1 - I, 1 + I)",
  ComplexPlot: "ComplexPlot(z^2, (z, -1 - I, 1 + I)",
};

test.each(Object.entries(HEADS))("%s lowers Gpu to what its element reads", (_head, call) => {
  expect(settingsOf(`${call})`)["gpu"]).toBeUndefined();
  expect(settingsOf(`${call}, Gpu -> False)`)["gpu"]).toBe("false");
  expect(settingsOf(`${call}, Gpu -> True)`)["gpu"]).toBe("true");
  expect(settingsOf(`${call}, Gpu -> 64)`)["gpu"]).toBe("64");
  expect(settingsOf(`${call}, Gpu -> Automatic)`)["gpu"]).toBeUndefined();
  const unread = settingsOf(`${call}, Gpu -> "fast")`);
  expect(unread["gpu"]).toBeUndefined();
  expect(unread[OPTION_ISSUES]).toContain("Gpu");
});

test.each(Object.entries(SURFACES))("%s samples on the GPU only when asked", (head, call) => {
  const side = (option: string): number | undefined => surfacePlanOf(head, settingsOf(`${call}${option})`)).gpu;
  expect(side("")).toBeUndefined();
  expect(side(", Gpu -> False")).toBeUndefined();
  expect(side(", Gpu -> Automatic")).toBeUndefined();
  expect(side(", Gpu -> True")).toBe(120);
  expect(side(", Gpu -> 64")).toBe(64);
});
