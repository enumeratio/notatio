// @vitest-environment happy-dom
// A portrait whose text does not parse says the parser's code, message and position, in the figure and on
// the element, as the plot elements do.

import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

const mocks = vi.hoisted(() => ({ fails: true, lowered: 0 }));

vi.mock("@notatio/frontend/core", async (original) => ({
  ...(await original<object>()),
  getGpu: async () => null,
  renderPortrait: async () => ({ step: 0, complete: true }),
}));
vi.mock("@notatio/frontend", () => ({
  complexFunction: () => {
    mocks.lowered++;
    return () => [0, 0];
  },
}));
vi.mock("../src/plot-kernel.ts", () => ({
  canonicalOf: async () => {
    if (mocks.fails) throw new Error("the kernel's own words");
    return ["Sin", "z"];
  },
  bindWildcards: (json: unknown) => json,
}));

// The element loads the symbols lazily on a failed read. Loaded here, that first load is not raced by a test's wait.
beforeAll(async () => {
  await Promise.all([import("../src/notatio-complex-plot.ts"), import("@notatio/frontend/symbols")]);
});

afterEach(() => document.body.replaceChildren());

const statusOf = (el: Element): string | undefined =>
  el.querySelector(".notatio-complex-plot-status")?.textContent ?? undefined;

async function mount(value: string, settled: (el: Element) => boolean) {
  const el = document.createElement("notatio-complex-plot") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(settled(el)).toBe(true);
  });
  return el;
}

test("a portrait whose text does not parse shows the diagnostic", async () => {
  mocks.fails = true;
  const el = await mount("z |-> z^2", (shown) => statusOf(shown) !== undefined);
  const said = "mapsto-arrow-legacy: Use `=>` for a function literal (at 3)";
  expect(statusOf(el)).toBe(`Could not parse: ${said}`);
  expect(el.getAttribute("data-option-issues")).toContain(said);
});

test("a failure that is not the text's syntax is said as it was thrown", async () => {
  mocks.fails = true;
  const el = await mount("Sin(z)", (shown) => statusOf(shown) !== undefined);
  expect(statusOf(el)).toBe("Could not parse: the kernel's own words");
  expect(el.getAttribute("data-option-issues")).toBe("the kernel's own words");
});

test("a portrait whose text parses draws, with no issue on it", async () => {
  mocks.fails = false;
  mocks.lowered = 0;
  const el = await mount("Sin(z)", () => mocks.lowered > 0);
  expect(statusOf(el)).toBeUndefined();
  expect(el.hasAttribute("data-option-issues")).toBe(false);
});
