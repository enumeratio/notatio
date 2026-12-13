// `Exclusions -> Automatic` on a surface: the function's `interval-js` enclosure over each grid cell leaves out
// the cells it is unbounded or undefined over. A host compiles the interval code beside the plot's JavaScript
// (`CompiledItem.interval`); `compiled` stands in for it here.

import { createIntervalRuntime } from "@cortex-js/compute-engine/interval";
import { compile } from "@cortex-js/compute-engine/compile";
import { optionsOfBox } from "@notatio/boxes";
import { expect, test } from "vite-plus/test";
import { declaredEngine } from "../../reference/scripts/engines.ts";
import { boxOfExample } from "../scripts/example-boxes.ts";
import { compilePlot } from "../src/plot-compile.ts";
import { CURVE_SPEC, loadCompiled, surfacePlanOf } from "../src/plot-sample.ts";
import { leavesOut } from "../src/surface-exclusions.ts";
import { graphics3dOfText, optionIssuesOf } from "../src/symbols.ts";
import { parseExpression } from "@notatio/formats/expression";
import { plainJson } from "../src/graphics-rules.ts";

const ce = declaredEngine();

/** `plan`'s sources compiled as a host does: the plot's JavaScript, and the interval code of the first source's items. */
function loadedOf(plan: ReturnType<typeof surfacePlanOf>, withInterval: boolean) {
  return plan.sources.map((source, k) => {
    const plot = compilePlot(ce, parseExpression(source, { ce }).json, CURVE_SPEC);
    if (k > 0 || !withInterval) return loadCompiled(plot);
    ce.pushScope();
    try {
      for (const name of plot.unknowns) ce.declare(name, "real");
      const items = plot.items.map((item) => ({
        ...item,
        interval: compile(ce.box(item.json as never), { to: "interval-js", fallback: false }) as never,
      }));
      return loadCompiled({ ...plot, items });
    } finally {
      ce.popScope();
    }
  });
}

/** The faces of the surface a call draws. */
function facesOf(text: string, withInterval = true): number {
  const plan = surfacePlanOf(text.slice(0, text.indexOf("(")), graphics3dOfText(text)!.settings);
  const drawn = plan.draw(loadedOf(plan, withInterval), { intervalRuntime: createIntervalRuntime() });
  if (!("box" in drawn)) throw new Error(JSON.stringify(drawn));
  const [, , primitives] = (drawn.box as unknown as { [k: number]: unknown[][] })[1]![0] as unknown as [
    string,
    unknown,
    [string, unknown, string][],
  ];
  const surface = primitives.find(([, , role]) => role === "Surface")!;
  return (optionsOfBox(surface[1] as never).Indices as number[][]).length;
}

const POLE = "Plot3D(1/x, (x, -1, 1), (y, 0, 1), PlotPoints -> (4, 3), Mesh -> None";

test("a pole is a gap: the cells the enclosure is unbounded over are left out", () => {
  expect(facesOf(`${POLE})`)).toBe(6);
  // x = 0 is inside the middle cell, which the nodes' finite values hide.
  expect(facesOf(`${POLE}, Exclusions -> Automatic)`)).toBe(4);
  expect(facesOf(`${POLE}, Exclusions -> None)`)).toBe(6);
});

test("a pole inside a cell, not at a node, is found where the nodes see none", () => {
  const tangent = "Plot3D(Tan(x) + Tan(y), (x, 0, 3), (y, 0, 1), PlotPoints -> (4, 3), Mesh -> None";
  const [plain, found] = [facesOf(`${tangent})`), facesOf(`${tangent}, Exclusions -> Automatic)`)];
  // Pi/2 lies in the cell [1, 2], whatever the nodes' values are.
  expect(found).toBe(plain - 2);
});

test("explicit equations and Automatic combine", () => {
  const grid = "Plot3D(1/x, (x, -1, 1), (y, 0, 1), PlotPoints -> (4, 4), Mesh -> None";
  const faces = (exclusions: string) => facesOf(`${grid}, Exclusions -> ${exclusions})`);
  // The pole takes the middle column, the curve y == 1/2 the middle row, and they share a cell.
  expect([faces("None"), faces("Automatic"), faces("[y == 0.5]"), faces("[Automatic, y == 0.5]")]).toEqual([
    9, 6, 6, 4,
  ]);
});

test("a function with no interval code draws as it does without the option", () => {
  expect(facesOf(`${POLE}, Exclusions -> Automatic)`, false)).toBe(6);
});

test("a domain edge is not a pole: Sqrt keeps the cells it has values over", () => {
  const root = "Plot3D(Sqrt(x), (x, -1, 1), (y, 0, 1), PlotPoints -> (5, 3), Mesh -> None";
  expect(facesOf(`${root}, Exclusions -> Automatic)`)).toBe(facesOf(`${root})`));
});

test("ParametricPlot3D leaves out the cells a component is unbounded over", () => {
  const strip = "ParametricPlot3D((u, v, 1/u), (u, -1, 1), (v, 0, 1), PlotPoints -> (4, 3), Mesh -> None";
  expect(facesOf(`${strip})`)).toBe(6);
  expect(facesOf(`${strip}, Exclusions -> Automatic)`)).toBe(4);
});

test("what an enclosure says: poles, jumps and no value leave a cell out; bounded and clipped ones stay", () => {
  expect(leavesOut({ kind: "singular" })).toBe(true);
  expect(leavesOut({ kind: "singular", value: { lo: 0, hi: 1 } })).toBe(true);
  expect(leavesOut({ kind: "empty" })).toBe(true);
  expect(leavesOut({ kind: "partial", value: { lo: 4, hi: Infinity }, domainClipped: "hi" })).toBe(true);
  expect(leavesOut({ kind: "partial", value: { lo: 0, hi: 2 }, domainClipped: "lo" })).toBe(false);
  expect(leavesOut({ kind: "interval", value: { lo: -1, hi: 1 } })).toBe(false);
  expect(leavesOut({ kind: "entire" })).toBe(false);
});

test("Automatic is read, alone or among equations; anything else is still said", () => {
  const issues = (option: string) => {
    const { json } = parseExpression(`${POLE}, Exclusions -> ${option})`, { ce });
    return optionIssuesOf(plainJson(json as never) as never).filter((i) => i.startsWith("Exclusions ->"));
  };
  expect(issues("Automatic")).toEqual([]);
  expect(issues("[Automatic, x == 0.5]")).toEqual([]);
  expect(issues("Sin(x)")).not.toEqual([]);
});

/** The faces of the surface in the box the example path draws (`boxOfExample`: the compile a host does). */
function exampleFaces(text: string): number {
  const { json } = parseExpression(text, { ce });
  const drawing = (boxOfExample(ce, json as never) as { [k: number]: unknown })[1] as unknown[];
  const [, , primitives] = drawing[0] as [string, number[][], [string, unknown, string][]];
  const surface = primitives.find(([, , role]) => role === "Surface")!;
  return (optionsOfBox(surface[1] as never).Indices as number[][]).length;
}

test("the example path compiles the interval code: the cells over the axes and the poles drop", () => {
  const faces = (body: string, option = "") => exampleFaces(`Plot3D(${body}, PlotPoints -> 26, Mesh -> None${option})`);
  const hyperbola = "1/(x*y), (x, -2, 2), (y, -2, 2)";
  // x = 0 and y = 0 fall inside the middle cells of a 26-node grid: a row and a column of cells.
  expect(faces(hyperbola)).toBe(25 * 25);
  expect(faces(hyperbola, ", Exclusions -> Automatic")).toBe(25 * 25 - 49);
  const tangent = "Tan(x) + Tan(y), (x, -3, 3), (y, -3, 3)";
  expect(faces(tangent, ", Exclusions -> Automatic")).toBeLessThan(faces(tangent));
  expect(faces(tangent, ", Exclusions -> None")).toBe(faces(tangent));
});

test("tan x + tan y within a PlotRange has no wall standing across the box", () => {
  const text = (option: string) =>
    `Plot3D(Tan(x) + Tan(y), (x, -3, 3), (y, -3, 3), PlotRange -> (-5, 5), Mesh -> None${option})`;
  // The tallest face's rise, in z: a cell beside both poles is bounded, so only the window sees it.
  const rise = (option: string): number => {
    const { json } = parseExpression(text(option), { ce });
    const drawing = (boxOfExample(ce, json as never) as { [k: number]: unknown })[1] as unknown[];
    const [, coordinates, primitives] = drawing[0] as [string, number[][], [string, unknown, string][]];
    const surface = primitives.find(([, , role]) => role === "Surface")!;
    const faces = optionsOfBox(surface[1] as never).Indices as number[][];
    return Math.max(
      ...faces.map(
        (f) => Math.max(...f.map((i) => coordinates[i]![2]!)) - Math.min(...f.map((i) => coordinates[i]![2]!)),
      ),
    );
  };
  expect(rise("")).toBe(10);
  expect(rise(", Exclusions -> Automatic")).toBeLessThan(10);
});

test("an enclosure that runs past both ends of the window is a wall", () => {
  expect(leavesOut({ kind: "interval", value: { lo: -100, hi: 100 } }, [-5, 5])).toBe(true);
  expect(leavesOut({ kind: "interval", value: { lo: -100, hi: 3 } }, [-5, 5])).toBe(false);
  expect(leavesOut({ kind: "interval", value: { lo: -100, hi: 100 } })).toBe(false);
});
