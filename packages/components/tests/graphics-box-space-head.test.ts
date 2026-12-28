// @vitest-environment happy-dom
// A figure in space given to the plane's element is said to be no plot, in the figure and on the element, with
// the heads the element draws; another text that is no `Show` keeps its own line.

import { GRAPHICS_3D_HEADS } from "@notatio/frontend/core";
import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

// The element loads the symbols lazily on a figure in space. Loaded here, that first load is not raced by a test's wait.
beforeAll(async () => {
  await Promise.all([import("../src/graphics-box.ts"), import("@notatio/frontend/symbols")]);
});

afterEach(() => document.body.replaceChildren());

const statusOf = (el: Element): string | undefined =>
  el.querySelector(".graphics-box-status")?.textContent ?? undefined;

async function mount(value: string) {
  const el = document.createElement("graphics-box") as HTMLElement & { updateComplete: Promise<unknown> };
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(statusOf(el)).toBeDefined();
  });
  return el;
}

test.each(GRAPHICS_3D_HEADS)("%s is not a plot, and the element says which heads are", async (head) => {
  const el = await mount(`${head}(x*y, (x, 0, 1), (y, 0, 1))`);
  expect(statusOf(el)).toBe(`${head}(…) is not a plot`);
  expect(el.getAttribute("data-option-issues")).toMatch(
    new RegExp(`^${head}\\(…\\) is not a plot; a plot is one of Graphics, Plot, .*, Show$`),
  );
  expect(el.hasAttribute("data-plot")).toBe(false);
});

test("a text that is neither a plot nor a Show keeps its line, with no issue on the element", async () => {
  const el = await mount("Sin(x)");
  expect(statusOf(el)).toBe("Not a Show(…) expression.");
  expect(el.hasAttribute("data-option-issues")).toBe(false);
});
