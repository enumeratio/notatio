// @vitest-environment happy-dom
// A `ComplexContourPlot` is drawn inside its `RegionFunction` alone, a predicate of the point and the value there.
// One with no margin is said and nothing drawn; one the complex evaluator has no reading of, or one of the value
// over a list or an equation, says why there is nothing to plot.

import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

vi.mock("@notatio/frontend/core", async (original) => ({ ...(await original<object>()), getGpu: async () => null }));
// The functions and the regions' margins as the page's kernel hands them over, canonical.
const CANONICAL: Record<string, unknown> = {
  "abs(z)": ["Abs", "z"],
  "z ^ 2": ["Power", "z", 2],
  "[abs(z), re(z)]": ["List", ["Abs", "z"], ["Real", "z"]],
  "abs(z) == 1": ["Equal", ["Abs", "z"], 1],
  "1 - abs(z)": ["Subtract", 1, ["Abs", "z"]],
  "1 - abs(f)": ["Subtract", 1, ["Abs", "f"]],
  "1 - abs(w)": ["Subtract", 1, ["Abs", "w"]],
  "1 - PrimeCount(z)": ["Subtract", 1, ["PrimeCount", "z"]],
};
vi.mock("../src/plot-kernel.ts", async (original) => ({
  ...(await original<object>()),
  canonicalOf: async (text: string) => {
    if (!(text in CANONICAL)) throw new Error(`no reading of ${text}`);
    return CANONICAL[text];
  },
}));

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

afterEach(() => document.body.replaceChildren());

type Plot = HTMLElement & { updateComplete: Promise<unknown> };

async function mount(value: string, settled: (el: Plot) => void) {
  const el = document.createElement("graphics-box") as Plot;
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    settled(el);
  });
  return el;
}

const drawn = (value: string) => mount(value, (el) => expect(el.querySelector("svg")).not.toBeNull());
const declined = (value: string) =>
  mount(value, (el) => expect(el.querySelector(".graphics-box-unbound")).not.toBeNull());
const over = "(z, -2 - 2*I, 2 + 2*I)";
const lines = (el: Element): number => el.querySelectorAll("svg path, svg polyline, svg line").length;

test("a real function and a complex one are drawn inside the region, with no issue", async () => {
  for (const f of ["Abs(z)", "z^2"]) {
    const whole = await drawn(`ComplexContourPlot(${f}, ${over})`);
    const masked = await drawn(`ComplexContourPlot(${f}, ${over}, RegionFunction -> Abs(z) < 1)`);
    expect(masked.hasAttribute("data-option-issues")).toBe(false);
    expect(lines(masked)).toBeGreaterThan(0);
    expect(masked.querySelector("svg")!.innerHTML).not.toBe(whole.querySelector("svg")!.innerHTML);
  }
});

test("the region reads the value by the name f, or as a Function's second parameter", async () => {
  const byName = await drawn(`ComplexContourPlot(Abs(z), ${over}, RegionFunction -> Abs(f) < 1)`);
  const byPlace = await drawn(`ComplexContourPlot(Abs(z), ${over}, RegionFunction -> Function(Abs(w) < 1, p, w))`);
  // |z| is its own value: the same disk either way, and as a region of the point.
  const byPoint = await drawn(`ComplexContourPlot(Abs(z), ${over}, RegionFunction -> Abs(z) < 1)`);
  expect(byName.querySelector("svg")!.innerHTML).toBe(byPoint.querySelector("svg")!.innerHTML);
  expect(byPlace.querySelector("svg")!.innerHTML).toBe(byPoint.querySelector("svg")!.innerHTML);
});

test("a predicate with no margin is said, and nothing is drawn", async () => {
  const el = await mount(`ComplexContourPlot(Abs(z), ${over}, RegionFunction -> Element(z, Integers))`, (plot) =>
    expect(plot.getAttribute("data-option-issues")).toMatch(/^RegionFunction -> /),
  );
  expect(el.querySelector("svg")).toBeNull();
});

test("a region the complex evaluator has no reading of says there is nothing to plot", async () => {
  const el = await declined(`ComplexContourPlot(Abs(z), ${over}, RegionFunction -> PrimeCount(z) < 1)`);
  expect(el.textContent).toContain("its RegionFunction is outside what a complex plot evaluates");
  expect(el.querySelector("svg")).toBeNull();
});

test("a list and an equation read a region of the point, and decline one of the value", async () => {
  for (const f of ["[Abs(z), Re(z)]", "Abs(z) == 1"]) {
    const masked = await drawn(`ComplexContourPlot(${f}, ${over}, RegionFunction -> Abs(z) < 1)`);
    expect(masked.hasAttribute("data-option-issues")).toBe(false);
    const el = await declined(`ComplexContourPlot(${f}, ${over}, RegionFunction -> Abs(f) < 1)`);
    expect(el.textContent).toContain("a RegionFunction of the value is read over one function");
  }
});
