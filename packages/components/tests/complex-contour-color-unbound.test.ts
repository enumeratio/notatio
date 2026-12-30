// @vitest-environment happy-dom
// A `ComplexContourPlot` compiles a function-valued `ColorFunction` only for the one real function it colors: a
// list's functions, an equation's curves and a complex function's two families keep their own colors, so a name it
// leaves unbound declines none of them.

import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vite-plus/test";

vi.mock("@notatio/frontend/core", async (original) => ({ ...(await original<object>()), getGpu: async () => null }));
// The functions as the page's kernel hands them over, canonical, keyed by their text without spaces.
const CANONICAL: Record<string, unknown> = {
  "abs(z)": ["Abs", "z"],
  "z^2": ["Power", "z", 2],
  "[abs(z),abs(z-1)]": ["List", ["Abs", "z"], ["Abs", ["Subtract", "z", 1]]],
  "abs(z)==1": ["Equal", ["Abs", "z"], 1],
};
/** The color function as the kernel compiles it: it reads `q`, which nothing binds. */
const plotFunctions = vi.fn(async () => ({
  plot: { unknowns: ["q", "z"] },
  samplers: [() => 0],
  pieceSamplers: [],
  scope: () => ({}),
}));
vi.mock("../src/plot-kernel.ts", async (original) => ({
  ...(await original<object>()),
  canonicalOf: async (text: string) => {
    const key = text.replace(/\s/g, "").toLowerCase();
    if (!(key in CANONICAL)) throw new Error(`no reading of ${text}`);
    return CANONICAL[key];
  },
  plotFunctions,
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

beforeEach(() => plotFunctions.mockClear());
afterEach(() => document.body.replaceChildren());

async function mount(value: string, drawn: string) {
  const el = document.createElement("graphics-box") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.querySelector(drawn)).not.toBeNull();
  });
  return el;
}

const options = "(z, -2 - 2*I, 2 + 2*I), ColorFunction -> Function(Hue(q * z), z)";

test("a list's functions and an equation's curves are drawn whatever the ColorFunction leaves unbound", async () => {
  for (const first of ["[Abs(z), Abs(z - 1)]", "Abs(z) == 1"]) {
    const el = await mount(`ComplexContourPlot(${first}, ${options})`, "svg");
    expect(el.querySelector(".graphics-box-unbound"), first).toBeNull();
  }
  expect(plotFunctions).not.toHaveBeenCalled();
});

test("a complex function's families are drawn, and say the ColorFunction they leave unread", async () => {
  const el = await mount(`ComplexContourPlot(z^2, ${options})`, "svg");
  expect(el.querySelector(".graphics-box-unbound")).toBeNull();
  expect(el.getAttribute("data-option-issues")).toBe(
    "ColorFunction: not read for a function of complex values, drawn by its real and imaginary parts' level curves",
  );
  expect(plotFunctions).not.toHaveBeenCalled();
});

test("one real function is colored by it, and says the name it has no value for", async () => {
  const el = await mount(`ComplexContourPlot(Abs(z), ${options})`, ".graphics-box-unbound");
  expect(el.querySelector(".graphics-box-unbound")!.textContent).toBe("Nothing to plot: q has no value.");
  expect(plotFunctions).toHaveBeenCalledTimes(1);
});
