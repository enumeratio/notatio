// What a plot's own canvas holds when a page has many (BL-662): one shared WebGL context copies each frame to a 2-D
// canvas per plot. Run with playwright.gpu.config.ts under `xvfb-run -a`.
//
// These stories read each canvas's backing store, not a screenshot, so they stay on the config's default arguments
// (`GPU_BROWSER_ARGS`): readers have an accelerated 2-D canvas, and the copy into it is what they cover.

import type { Locator, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

/** Writes `values` as cards, one plot each, at the top of the page, and waits for every plot to be mounted. */
async function stage(page: Page, values: string[]): Promise<Locator> {
  await page.goto("/explore/zeta/");
  const write = (values: string[]) => {
    document.querySelector("#plot-stage")?.remove();
    const root = document.createElement("div");
    root.id = "plot-stage";
    root.style.cssText = "position:relative;z-index:1000;background:#fff;padding:8px";
    for (const value of values) {
      const card = document.createElement("div");
      card.className = "stage-card";
      card.style.cssText = "margin:0 0 24px;border:1px solid #ddd;background:#fff";
      const plot = document.createElement("graphics-box");
      plot.setAttribute("value", value);
      card.append(plot);
      root.append(card);
    }
    document.body.prepend(root);
  };
  const cards = page.locator("#plot-stage .stage-card");
  // A cold dev server may reload the page once while it optimizes the plot's modules, which drops the cards: write them again.
  await expect(async () => {
    await page.evaluate(write, values);
    await expect(cards.locator("graphics-box[data-rendered]")).toHaveCount(values.length, { timeout: 30_000 });
  }).toPass();
  return cards;
}

/** How many pixels of the plot canvas are drawn, from its backing store. */
const drawnPixels = (canvas: Locator) =>
  canvas.evaluate((node) => {
    const c = node as HTMLCanvasElement;
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    let drawn = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) drawn++;
    return drawn;
  });

test("twenty WebGL plots on one page all draw, over a scroll to the end and back", async ({ page }) => {
  const cards = await stage(
    page,
    Array.from({ length: 20 }, (_, k) => `ContourPlot(y^2 == x^3 - x + ${k / 50}, (x, -2, 2), (y, -2, 2))`),
  );
  const drawn = async (k: number) => {
    const canvas = cards.nth(k).locator("canvas.graphics-box-field");
    await canvas.scrollIntoViewIfNeeded();
    await expect(async () => expect(await drawnPixels(canvas)).toBeGreaterThan(50)).toPass();
  };
  // The browser keeps about sixteen live WebGL contexts; the plots share one, so none is lost along the way.
  for (let k = 0; k < 20; k++) await drawn(k);
  for (let k = 19; k >= 0; k--) await drawn(k);
  for (const k of [0, 9, 19]) await drawn(k);
});
