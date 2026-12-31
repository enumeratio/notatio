// @vitest-environment happy-dom
// A 2-D field head given a first argument it draws nothing of says why in the plot's place and on the element,
// and samples nothing.

import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vite-plus/test";

vi.mock("@notatio/frontend/core", async (original) => ({ ...(await original<object>()), getGpu: async () => null }));
const plotFunctions = vi.fn(async () => {
  throw new Error("a declined plot samples nothing");
});
const canonicalOf = vi.fn(async () => {
  throw new Error("a declined plot reads nothing");
});
vi.mock("../src/plot-kernel.ts", async (original) => ({ ...(await original<object>()), canonicalOf, plotFunctions }));

// The element loads these lazily. Loaded here, that first load is not raced by a test's wait.
beforeAll(async () => {
  await Promise.all([
    import("../src/graphics-box.ts"),
    import("@notatio/frontend/symbols"),
    import("@notatio/frontend"),
  ]);
  // A plot's view is the element's own lazy load. It reaches the mocked modules, so it is loaded after the rest.
  await import("../src/plot-view.ts");
});

beforeEach(() => {
  plotFunctions.mockClear();
  canonicalOf.mockClear();
});
afterEach(() => document.body.replaceChildren());

async function said(value: string): Promise<{ text: string; issues: string | null }> {
  const el = document.createElement("graphics-box") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.querySelector(".graphics-box-unbound")).not.toBeNull();
  });
  expect(el.querySelector("svg"), value).toBeNull();
  return {
    text: el.querySelector(".graphics-box-unbound")!.textContent!,
    issues: el.getAttribute("data-option-issues"),
  };
}

const CASES: readonly (readonly [string, string])[] = [
  [
    "DensityPlot(x == y, (x, 0, 1), (y, 0, 1))",
    "DensityPlot: x == y is an equation, and DensityPlot draws a function's values: ContourPlot draws an equation's curve",
  ],
  [
    "ContourPlot(x < y, (x, 0, 1), (y, 0, 1))",
    "ContourPlot: x < y is an inequality, and ContourPlot draws a function's levels or an equation's curve: RegionPlot draws where it holds",
  ],
  [
    "RegionPlot(x == y, (x, 0, 1), (y, 0, 1))",
    "RegionPlot: x == y holds on no area: an equation holds on a curve at most, which ContourPlot draws",
  ],
  [
    "ComplexContourPlot(Abs(z) < 1, (z, -1 - I, 1 + I))",
    "ComplexContourPlot: abs(z) < 1 is an inequality, and ComplexContourPlot draws a function's levels or an equation's curve: RegionPlot draws where it holds",
  ],
  [
    "VectorPlot(x == y, (x, -2, 2), (y, -2, 2))",
    "VectorPlot: x == y is an equation, and VectorPlot draws a field's two components: ContourPlot draws an equation's curve",
  ],
  [
    "ListDensityPlot(x < y)",
    "ListDensityPlot: x < y is an inequality, and ListDensityPlot draws a grid of values: RegionPlot draws where it holds",
  ],
  [
    "ListStreamPlot(x == y)",
    "ListStreamPlot: x == y is an equation, and ListStreamPlot draws vectors at points or a grid of vectors: ContourPlot draws an equation's curve",
  ],
];

test.each(CASES)("%s says why it draws nothing", async (value, issue) => {
  const { text, issues } = await said(value);
  expect(text).toBe(`Nothing to plot: ${issue}`);
  expect(issues).toBe(issue);
  expect(plotFunctions).not.toHaveBeenCalled();
  expect(canonicalOf).not.toHaveBeenCalled();
});

test("what the options left unread follows on the element", async () => {
  const { text, issues } = await said("DensityPlot(x < y, (x, 0, 1), (y, 0, 1), Bogus -> 1)");
  const issue =
    "DensityPlot: x < y is an inequality, and DensityPlot draws a function's values: RegionPlot draws where it holds";
  expect(text).toBe(`Nothing to plot: ${issue}`);
  expect(issues).toBe(`${issue}; Bogus -> 1: DensityPlot has no option of that name`);
});
