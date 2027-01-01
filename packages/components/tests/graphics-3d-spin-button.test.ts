// @vitest-environment happy-dom
// The button that stops and starts a figure's turning is under every figure in space, whatever its head, and a
// caption, which stands in for the toolbar, still leaves it under a figure set turning.

import { afterEach, beforeAll, expect, test, vi } from "vite-plus/test";

// The element loads the symbols lazily. Loaded here, that first load is not raced by a test's wait.
beforeAll(async () => {
  await Promise.all([import("../src/graphics-3d-box.ts"), import("@notatio/frontend/symbols")]);
});

afterEach(() => document.body.replaceChildren());

type Figure = HTMLElement & { updateComplete: Promise<unknown>; azimuth: number };

const buttonOf = (el: Element): HTMLButtonElement | null => el.querySelector("button.notatio-spin");

async function mount(value: string): Promise<Figure> {
  const el = document.createElement("graphics-3d-box") as Figure;
  el.setAttribute("value", value);
  document.body.append(el);
  await vi.waitFor(async () => {
    await el.updateComplete;
    expect(el.querySelector(".graphics-3d-box-view svg")).not.toBeNull();
  });
  return el;
}

// Heads that hold their data, so no kernel samples them here.
const FIGURES = [
  "BarChart3D([[1, 2, 3], [2, 4, 3]])",
  "Histogram3D([[0, 0], [1, 1], [1, 2], [2, 1]])",
  "ListPointPlot3D([[0, 0, 0], [1, 1, 1], [2, 0, 1]])",
  "ListLinePlot3D([[0, 0, 0], [1, 1, 1], [2, 0, 1]])",
];

test.each(FIGURES)("%s has the auto-rotate button, off until asked", async (value) => {
  const el = await mount(value);
  const button = buttonOf(el)!;
  expect(button.getAttribute("aria-label")).toBe("auto-rotate");
  expect(button.getAttribute("aria-pressed")).toBe("false");
});

test("Spin -> True turns a bar chart, and its button stops the turning and starts it again", async () => {
  const el = await mount("BarChart3D([[1, 2, 3], [2, 4, 3]], Spin -> True)");
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("true");
  const start = Number(el.azimuth);
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(start));

  buttonOf(el)!.click();
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("false");
  const stopped = Number(el.azimuth);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(Number(el.azimuth)).toBe(stopped);

  buttonOf(el)!.click();
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("true");
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(stopped));
});

const pointer = (type: string, init: PointerEventInit): PointerEvent =>
  new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, ...init });

test("a drag stops the turning and sets the button off, and the view stays where the hand put it", async () => {
  const el = await mount("BarChart3D([[1, 2, 3], [2, 4, 3]], Spin -> True)");
  const view = el.querySelector(".graphics-3d-box-view")!;
  const start = Number(el.azimuth);
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(start));

  view.dispatchEvent(pointer("pointerdown", { clientX: 100, clientY: 100 }));
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("false");
  const held = Number(el.azimuth);
  view.dispatchEvent(pointer("pointermove", { clientX: 140, clientY: 100 }));
  view.dispatchEvent(pointer("pointerup", { clientX: 140, clientY: 100 }));
  const dragged = Number(el.azimuth);
  expect(dragged).toBe((held + 20) % 360);
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(Number(el.azimuth)).toBe(dragged);

  buttonOf(el)!.click();
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("true");
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(dragged));
});

test("neither a view set from outside nor a press of another button stops the turning", async () => {
  const el = await mount("BarChart3D([[1, 2, 3], [2, 4, 3]], Spin -> True)");
  el.azimuth = 200;
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("true");
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(200));

  el.querySelector(".graphics-3d-box-view")!.dispatchEvent(pointer("pointerdown", { button: 2 }));
  await el.updateComplete;
  expect(buttonOf(el)!.getAttribute("aria-pressed")).toBe("true");
  const now = Number(el.azimuth);
  await vi.waitFor(() => expect(Number(el.azimuth)).not.toBe(now));
});

test("a caption takes the toolbar's place, but a captioned figure set turning keeps the button", async () => {
  const still = await mount('BarChart3D([[1, 2, 3], [2, 4, 3]], Caption -> "bars")');
  expect(still.querySelector("figcaption")!.textContent).toBe("bars");
  expect(buttonOf(still)).toBeNull();

  const turning = await mount('BarChart3D([[1, 2, 3], [2, 4, 3]], Caption -> "bars", Spin -> True)');
  expect(turning.querySelector("figcaption")!.textContent).toBe("bars");
  expect(buttonOf(turning)!.getAttribute("aria-pressed")).toBe("true");
});
