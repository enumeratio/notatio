// @vitest-environment happy-dom
// A `ComplexContourPlot` of a function whose values are complex says each contour option its two families of level
// curves leave unread, on the element, once the samples tell its values are not real; a real function reads them.
// A list's functions and an equation's curve say theirs.

import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

vi.mock("@notatio/frontend/core", async (original) => ({ ...(await original<object>()), getGpu: async () => null }));
// The functions as the page's kernel hands them over, canonical.
const CANONICAL: Record<string, unknown> = {
  "z ^ 2": ["Power", "z", 2],
  "abs(z)": ["Abs", "z"],
  "[abs(z), re(z)]": ["List", ["Abs", "z"], ["Real", "z"]],
  "abs(z) == 1": ["Equal", ["Abs", "z"], 1],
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

async function mount(value: string) {
  const el = document.createElement("graphics-box") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.querySelector("svg")).not.toBeNull();
  });
  return el;
}

const why = "not read for a function of complex values, drawn by its real and imaginary parts' level curves";
const over = "(z, -2 - 2*I, 2 + 2*I)";

test("a complex function's families say the contour options they leave unread", async () => {
  const el = await mount(`ComplexContourPlot(z^2, ${over}, ContourStyle -> Red, PlotLegends -> Automatic)`);
  expect(el.getAttribute("data-option-issues")).toBe(`ContourStyle: ${why}; PlotLegends: ${why}`);
});

test("they are said after what the lowering could not read", async () => {
  const el = await mount(`ComplexContourPlot(z^2, ${over}, ContourLines -> Maybe, Gpu -> True)`);
  expect(el.getAttribute("data-option-issues")).toBe(`ContourLines -> Maybe: read are True and False; Gpu: ${why}`);
});

test("a complex function with no such option, and a real function with them, have no issue", async () => {
  const plain = await mount(`ComplexContourPlot(z^2, ${over}, Contours -> 5)`);
  expect(plain.hasAttribute("data-option-issues")).toBe(false);
  const real = await mount(`ComplexContourPlot(Abs(z), ${over}, ContourStyle -> Red, PlotLegends -> Automatic)`);
  expect(real.hasAttribute("data-option-issues")).toBe(false);
});

test("a list's functions and an equation's curve say the contour options they leave unread", async () => {
  const list = await mount(
    `ComplexContourPlot([Abs(z), Re(z)], ${over}, ContourStyle -> Red, PlotLegends -> Automatic)`,
  );
  expect(list.getAttribute("data-option-issues")).toBe(
    "PlotLegends: not read for a list of functions, drawn by the level curves of each",
  );
  const curve = await mount(`ComplexContourPlot(Abs(z) == 1, ${over}, ContourLines -> Maybe, Contours -> 5)`);
  expect(curve.getAttribute("data-option-issues")).toBe(
    "ContourLines -> Maybe: read are True and False; " +
      "Contours: not read for an equation, drawn by the curve where its sides agree",
  );
});
